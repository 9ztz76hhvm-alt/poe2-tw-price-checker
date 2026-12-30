import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildCatalog } from "../src/shared/catalog";
import { defaultModRange, defaultSearchFilters, resolveSearchMode } from "../src/shared/filters";
import { sanitizeSettings } from "../src/shared/settings-sanitize";
import type { ParsedMod } from "../src/shared/types";
import { parseItemText } from "../src/shared/parser";
import { buildTradeQuery } from "../src/shared/query";
import { DEFAULT_SETTINGS } from "../src/shared/defaults";

const fixtureDir = join(__dirname, "fixtures");
const catalog = buildCatalog(
  JSON.parse(readFileSync(join(fixtureDir, "items.json"), "utf8")),
  JSON.parse(readFileSync(join(fixtureDir, "stats.json"), "utf8")),
  JSON.parse(readFileSync(join(fixtureDir, "static.json"), "utf8")),
);

function itemFrom(text: string) {
  return parseItemText(text, catalog);
}

function modOf(text: string, values: number[], statText = text): ParsedMod {
  return {
    text,
    kind: "explicit",
    values,
    statText,
    unmatched: false,
  };
}

function queryOf(text: string, mutate?: (filters: ReturnType<typeof defaultSearchFilters>) => void) {
  const item = itemFrom(text);
  const filters = defaultSearchFilters(item, DEFAULT_SETTINGS);
  mutate?.(filters);
  return { item, filters, built: buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters) };
}

function statIds(built: ReturnType<typeof buildTradeQuery>) {
  const stats = (built.body.query as { stats: Array<{ filters: Array<{ id: string }> }> }).stats;
  return stats.flatMap((group) => group.filters.map((filter) => filter.id));
}

describe("各類詞綴解析與預設篩選", () => {
  it("固定詞綴會解析出來，稀有裝預設也要一起查", () => {
    const item = itemFrom(readFileSync(join(fixtureDir, "rare-ring.txt"), "utf8"));
    const implicit = item.mods.find((mod) => mod.kind === "implicit");
    expect(implicit?.statId).toBe("implicit.stat_3917489142");
    const filters = defaultSearchFilters(item, DEFAULT_SETTINGS);
    expect(filters.mods.find((mod) => mod.kind === "implicit")?.enabled).toBe(true);
    expect(statIds(buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters)).some((id) => id.startsWith("implicit."))).toBe(true);
  });

  it("預設下限與上限就是這件物品的實際數值", () => {
    const skill = modOf("+2全部法術技能等級", [2]);
    const flat = modOf("+4最大生命", [4]);
    const large = modOf("+45 最大生命", [45]);
    const armour = modOf("增加43%護甲值", [43]);
    const regen = modOf("3.1每秒生命回復", [3.1]);
    const precise = modOf("3.15每秒生命回復", [3.15]);
    const reduced = modOf("減少35%能力值需求", [35], "增加#%能力值需求");
    const smallReduced = modOf("減少8%能力值需求", [8], "增加#%能力值需求");
    expect(DEFAULT_SETTINGS.statTolerance).toBe(1);
    expect(defaultModRange(skill, 1)).toEqual({ min: 2 });
    expect(defaultModRange(flat, 1)).toEqual({ min: 4 });
    expect(defaultModRange(large, 1)).toEqual({ min: 45 });
    expect(defaultModRange(armour, 1)).toEqual({ min: 43 });
    expect(defaultModRange(regen, 1)).toEqual({ min: 3.1 });
    expect(defaultModRange(precise, 1)).toEqual({ min: 3.15 });
    expect(defaultModRange(reduced, 1)).toEqual({ max: -35 });
    expect(defaultModRange(smallReduced, 1)).toEqual({ max: -8 });
    expect(defaultModRange(modOf("+48 最大生命", [48]), 1)).toEqual({ min: 48 });
    expect(defaultModRange(modOf("增加 12% 找到的物品稀有度", [12]), 1)).toEqual({ min: 12 });
    expect(defaultModRange(modOf("+28% 火焰抗性", [28]), 1)).toEqual({ min: 28 });
  });

  it("稀有戒指的預設下限就是物品上的數值", () => {
    const item = itemFrom(readFileSync(join(fixtureDir, "rare-ring.txt"), "utf8"));
    const filters = defaultSearchFilters(item, DEFAULT_SETTINGS);
    const byText = (part: string) => filters.mods.find((mod) => mod.text.includes(part));
    expect(byText("12%")?.min).toBe(12);
    expect(byText("最大生命")?.min).toBe(48);
    expect(byText("火焰抗性")?.min).toBe(28);
    expect(byText("冰冷抗性")?.min).toBe(25);
    expect(byText("14%")?.min).toBe(14);
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters);
    const mins = ((built.body.query as { stats: Array<{ filters: Array<{ value?: { min?: number } }> }> }).stats[0].filters)
      .map((filter) => filter.value?.min);
    expect(mins).toEqual(expect.arrayContaining([12, 48, 28, 25, 14]));
    expect(mins).not.toContain(11);
    expect(mins).not.toContain(44);
    expect(mins).not.toContain(26);
  });

  it("舊設定的 0.9 會改成用實際數值", () => {
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, statTolerance: 0.9 }).statTolerance).toBe(1);
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, statTolerance: 0.85 }).statTolerance).toBe(0.85);
  });

  it("綜合屬性預設關閉，下限仍是實際加總", () => {
    const item = itemFrom(readFileSync(join(fixtureDir, "rare-ring.txt"), "utf8"));
    const filters = defaultSearchFilters(item, DEFAULT_SETTINGS);
    expect(filters.pseudoMode).toBe(false);
    expect(filters.pseudos.every((row) => row.enabled === false)).toBe(true);
    expect(filters.pseudos.find((row) => row.id === "pseudo.pseudo_total_life")?.min).toBe(48);
    expect(filters.pseudos.find((row) => row.id === "pseudo.pseudo_total_fire_resistance")?.min).toBe(28);
  });

  it("附加 X 至 Y 用交易站的平均值，並保留原本詞綴文字", () => {
    const item = itemFrom(readFileSync(join(fixtureDir, "rare-bow.txt"), "utf8"));
    const filters = defaultSearchFilters(item, DEFAULT_SETTINGS);
    const lightning = filters.mods.find((mod) => mod.text.includes("附加 2 至 49"));
    const rune = filters.mods.find((mod) => mod.kind === "rune");
    expect(lightning?.text).toContain("附加 2 至 49 閃電傷害");
    expect(lightning?.rangeAverage).toBe(true);
    expect(lightning?.min).toBe(25.5);
    expect(rune?.rangeAverage).toBe(true);
    expect(rune?.min).toBe(21);
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters);
    const queryFilters = (built.body.query as { stats: Array<{ filters: Array<{ id: string; value?: { min?: number } }> }> }).stats
      .flatMap((group) => group.filters);
    expect(queryFilters.find((filter) => filter.id === "explicit.stat_3336890334")?.value?.min).toBe(25.5);
  });

  it("隨機詞綴預設啟用並帶這件的實際下限", () => {
    const { filters, built } = queryOf(readFileSync(join(fixtureDir, "rare-bow.txt"), "utf8"));
    const life = filters.mods.find((mod) => mod.text.includes("最大生命"));
    expect(life?.kind).toBe("explicit");
    expect(life?.enabled).toBe(true);
    expect(life?.min).toBe(45);
    expect(statIds(built)).toContain("explicit.stat_3299347043");
  });

  it("汙染與插槽預設對上物品，裝備品質預設不拿去查", () => {
    const item = itemFrom(readFileSync(join(fixtureDir, "rare-bow.txt"), "utf8"));
    const filters = defaultSearchFilters(item, DEFAULT_SETTINGS);
    expect(filters.corrupted).toBe("false");
    expect(filters.runeSockets.enabled).toBe(true);
    expect(filters.runeSockets.min).toBe(2);
    expect(filters.runeSockets.max).toBe(2);
    expect(filters.quality.enabled).toBe(false);
    expect(filters.pseudoMode).toBe(false);
  });

  it("增幅詞綴對到 rune 並預設啟用", () => {
    const item = itemFrom(readFileSync(join(fixtureDir, "rare-bow.txt"), "utf8"));
    const rune = item.mods.find((mod) => mod.kind === "rune");
    expect(rune?.statId).toBe("rune.stat_3336890334");
    const filters = defaultSearchFilters(item, DEFAULT_SETTINGS);
    expect(filters.mods.find((mod) => mod.kind === "rune")?.enabled).toBe(true);
  });

  it.each([
    ["crafted", "crafted.stat_3299347043", "+40 最大生命 (crafted)"],
    ["fractured", "fractured.stat_3299347043", "+40 最大生命 (fractured)"],
    ["desecrated", "desecrated.stat_3299347043", "+40 最大生命 (desecrated)"],
    ["enchant", "enchant.stat_3299347043", "+40 最大生命 (enchant)"],
  ] as const)("%s 詞綴可解析，並依預設決定是否查詢", (kind, statId, line) => {
    const item = itemFrom(`物品種類: 戒指
稀有度: 稀有
測試 戒指
金光戒指
--------
物品等級: 70
--------
${line}
`);
    expect(item.mods[0]?.kind).toBe(kind);
    expect(item.mods[0]?.statId).toBe(statId);
    const filters = defaultSearchFilters(item, DEFAULT_SETTINGS);
    const row = filters.mods[0];
    expect(row.enabled).toBe(true);
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters);
    expect(statIds(built).includes(statId)).toBe(true);
  });

  it("取消單一詞綴後查詢不再包含該條件", () => {
    const { item, filters } = queryOf(readFileSync(join(fixtureDir, "rare-bow.txt"), "utf8"));
    const life = filters.mods.find((mod) => mod.statId === "explicit.stat_3299347043");
    expect(life).toBeTruthy();
    life!.enabled = false;
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters);
    expect(statIds(built)).not.toContain("explicit.stat_3299347043");
  });

  it("改上下限會寫進查詢", () => {
    const { item, filters } = queryOf(readFileSync(join(fixtureDir, "rare-bow.txt"), "utf8"));
    const life = filters.mods.find((mod) => mod.statId === "explicit.stat_3299347043")!;
    life.min = 40;
    life.max = 50;
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters);
    const found = ((built.body.query as { stats: Array<{ filters: Array<{ id: string; value?: { min?: number; max?: number } }> }> }).stats[0].filters)
      .find((filter) => filter.id === "explicit.stat_3299347043");
    expect(found?.value).toEqual({ min: 40, max: 50 });
  });
});

describe("物品條件開關", () => {
  it("可改查同物品種類、物品等級、品質、插槽與汙染", () => {
    const { item, filters } = queryOf(readFileSync(join(fixtureDir, "rare-bow.txt"), "utf8"));
    filters.baseMode = "class";
    filters.itemLevel = { enabled: true, min: 40, max: 50 };
    filters.quality = { enabled: true, min: 10 };
    filters.runeSockets = { enabled: true, min: 2 };
    filters.corrupted = "false";
    filters.rarityEnabled = false;
    const query = buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters).body.query as {
      type?: string;
      filters: {
        type_filters: { filters: Record<string, unknown> };
        equipment_filters: { filters: Record<string, unknown> };
        misc_filters: { filters: Record<string, unknown> };
      };
    };
    expect(query.type).toBeUndefined();
    expect(query.filters.type_filters.filters.category).toEqual({ option: "weapon.bow" });
    expect(query.filters.type_filters.filters.ilvl).toEqual({ min: 40, max: 50 });
    expect(query.filters.type_filters.filters.quality).toEqual({ min: 10 });
    expect(query.filters.type_filters.filters.rarity).toBeUndefined();
    expect(query.filters.equipment_filters.filters.rune_sockets).toEqual({ min: 2 });
    expect(query.filters.misc_filters.filters.corrupted).toEqual({ option: "false" });
  });

  it("寶石可開關等級與品質", () => {
    const item = itemFrom(readFileSync(join(fixtureDir, "gem.txt"), "utf8"));
    const filters = defaultSearchFilters(item, DEFAULT_SETTINGS);
    expect(filters.gemLevel.enabled).toBe(true);
    filters.gemLevel.enabled = false;
    filters.gemQuality = { enabled: true, min: 5, max: 15 };
    const query = buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters).body.query as {
      filters: { misc_filters?: { filters: Record<string, unknown> }; type_filters: { filters: Record<string, unknown> } };
    };
    expect(query.filters.misc_filters?.filters.gem_level).toBeUndefined();
    expect(query.filters.type_filters.filters.quality).toEqual({ min: 5, max: 15 });
  });

  it("換界石可開關階級與地圖數值", () => {
    const text = `物品種類: 換界石
稀有度: 稀有
褻瀆的秩序
換界石（階級 15）
--------
物品稀有度: +25%
怪群大小: +21%
怪物稀有度: +23%
怪物效能: +29%
換界石掉落機率: +85%
物品等級: 82
--------
已汙染
`;
    const item = itemFrom(text);
    expect(item.mapMagicMonsters).toBe(29);
    const filters = defaultSearchFilters(item, DEFAULT_SETTINGS);
    expect(filters.waystoneTier.enabled).toBe(true);
    expect(filters.mapMagicMonsters.enabled).toBe(false);
    filters.mapItemRarity.enabled = false;
    filters.mapMagicMonsters = { enabled: true, min: 20 };
    const query = buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters).body.query as {
      filters: { map_filters: { filters: Record<string, { min?: number; max?: number }> } };
    };
    expect(query.filters.map_filters.filters.map_iir).toBeUndefined();
    expect(query.filters.map_filters.filters.map_magic_monsters).toEqual({ min: 20 });
    expect(query.filters.map_filters.filters.map_tier).toEqual({ min: 15, max: 15 });
  });

  it("綜合屬性模式改查偽屬性，並可加上架時間與賣家摺疊", () => {
    const { item, filters } = queryOf(readFileSync(join(fixtureDir, "rare-ring.txt"), "utf8"));
    filters.pseudoMode = true;
    filters.pseudos.forEach((row) => {
      row.enabled = row.id === "pseudo.pseudo_total_life" || row.id === "pseudo.pseudo_total_fire_resistance";
    });
    filters.indexed = "1day";
    filters.collapse = true;
    filters.status = "available";
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters);
    const query = built.body.query as {
      status: { option: string };
      stats: Array<{ filters: Array<{ id: string }> }>;
      filters: { trade_filters: { filters: Record<string, unknown> } };
    };
    expect(query.status.option).toBe("available");
    expect(statIds(built)).toContain("pseudo.pseudo_total_life");
    expect(statIds(built)).not.toContain("explicit.stat_3299347043");
    expect(query.filters.trade_filters.filters.indexed).toEqual({ option: "1day" });
    expect(query.filters.trade_filters.filters.collapse).toEqual({ option: "true" });
  });

  it("傳奇預設也要求已對上的詞綴，取消後就不再查那一條", () => {
    const item = itemFrom(readFileSync(join(fixtureDir, "unique-ring.txt"), "utf8"));
    const filters = defaultSearchFilters(item, DEFAULT_SETTINGS);
    expect(filters.mods.length).toBeGreaterThan(0);
    expect(filters.mods.filter((mod) => mod.statId).every((mod) => mod.enabled)).toBe(true);
    const matched = filters.mods.find((mod) => mod.statId);
    expect(matched).toBeTruthy();
    matched!.enabled = false;
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters);
    expect(statIds(built)).not.toContain(matched!.statId);
  });

  it("底材模式的整數與小數詞綴都用這件的實際數值", () => {
    const item = itemFrom(`物品種類: 項鍊
稀有度: 魔法
圍城的附魔者之赤紅項鍊
赤紅項鍊
--------
物品等級: 80
--------
3.1每秒生命回復 (implicit)
增加43%護甲值
+2全部法術技能等級
`);
    const filters = defaultSearchFilters(item, DEFAULT_SETTINGS);
    expect(filters.searchMode).toBe("base");
    expect(filters.mods.find((mod) => mod.text.includes("技能等級"))?.min).toBe(2);
    expect(filters.mods.find((mod) => mod.text.includes("護甲"))?.min).toBe(43);
    expect(filters.mods.find((mod) => mod.text.includes("生命回復"))?.min).toBe(3.1);
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters);
    const stats = (built.body.query as { stats: Array<{ filters: Array<{ id: string; value?: { min?: number } }> }> }).stats;
    const mins = stats.flatMap((group) => group.filters.map((filter) => filter.value?.min));
    expect(mins).toContain(2);
    expect(mins).not.toContain(1.8);
  });

  it("魔法裝預設進底材模式，只查同底材魔法裝並帶物品等級下限", () => {
    const item = itemFrom(readFileSync(join(fixtureDir, "magic-spear.txt"), "utf8"));
    expect(resolveSearchMode(item, DEFAULT_SETTINGS)).toBe("base");
    const filters = defaultSearchFilters(item, DEFAULT_SETTINGS);
    expect(filters.searchMode).toBe("base");
    expect(filters.itemLevel).toEqual({ enabled: true, min: 54 });
    expect(filters.corrupted).toBe("false");
    expect(filters.quality.enabled).toBe(false);
    expect(filters.mods.every((mod) => !mod.statId || mod.enabled)).toBe(true);
    const query = buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters).body.query as {
      type?: string;
      filters: {
        type_filters: { filters: { rarity?: { option: string }; ilvl?: { min?: number }; quality?: unknown } };
        misc_filters: { filters: { corrupted?: { option: string } } };
      };
    };
    expect(query.type).toBe("分支長矛");
    expect(query.filters.type_filters.filters.rarity).toEqual({ option: "magic" });
    expect(query.filters.type_filters.filters.ilvl).toEqual({ min: 54 });
    expect(query.filters.type_filters.filters.quality).toBeUndefined();
    expect(query.filters.misc_filters.filters.corrupted).toEqual({ option: "false" });
  });

  it("稀有裝可手動切到底材，仍只查魔法且保留詞綴條件", () => {
    const item = itemFrom(readFileSync(join(fixtureDir, "rare-ring.txt"), "utf8"));
    expect(resolveSearchMode(item, DEFAULT_SETTINGS)).toBe("normal");
    expect(resolveSearchMode(item, { searchMode: "base" })).toBe("base");
    const filters = defaultSearchFilters(item, { ...DEFAULT_SETTINGS, searchMode: "base" }, "base");
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters);
    const query = built.body.query as {
      type?: string;
      name?: string;
      filters: { type_filters: { filters: { rarity?: { option: string }; ilvl?: { min?: number } } } };
    };
    expect(filters.searchMode).toBe("base");
    expect(query.type).toBe("金光戒指");
    expect(query.name).toBeUndefined();
    expect(query.filters.type_filters.filters.rarity).toEqual({ option: "magic" });
    expect(query.filters.type_filters.filters.ilvl?.min).toBe(item.itemLevel);
    expect(statIds(built).length).toBeGreaterThan(0);
    filters.mods[0].enabled = false;
    expect(statIds(buildTradeQuery(item, catalog, DEFAULT_SETTINGS, filters))).not.toContain(filters.mods[0].statId);
  });

  it("寶石預設帶等級與品質，裝備品質仍保持關閉", () => {
    const gem = defaultSearchFilters(itemFrom(readFileSync(join(fixtureDir, "gem.txt"), "utf8")), DEFAULT_SETTINGS);
    expect(gem.gemLevel.enabled).toBe(true);
    expect(gem.gemQuality.enabled).toBe(true);
    const bow = defaultSearchFilters(itemFrom(readFileSync(join(fixtureDir, "rare-bow.txt"), "utf8")), DEFAULT_SETTINGS);
    expect(bow.quality.enabled).toBe(false);
  });
});
