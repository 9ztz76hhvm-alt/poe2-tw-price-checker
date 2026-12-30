import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildCatalog } from "../src/shared/catalog";
import { parseItemText } from "../src/shared/parser";
import { buildTradeQuery } from "../src/shared/query";
import { signatureKeys, signatureOf } from "../src/shared/text";
import { groupPrices } from "../src/shared/prices";
import { DEFAULT_SETTINGS } from "../src/shared/defaults";

const fixtureDir = join(__dirname, "fixtures");

function loadJson(name: string) {
  return JSON.parse(readFileSync(join(fixtureDir, name), "utf8"));
}

function loadText(name: string) {
  return readFileSync(join(fixtureDir, name), "utf8");
}

const catalog = buildCatalog(loadJson("items.json"), loadJson("stats.json"), loadJson("static.json"));

describe("繁中物品文字解析", () => {
  it("解析已鑑定傳奇戒指", () => {
    const item = parseItemText(loadText("unique-ring.txt"), catalog);
    expect(item.rarity).toBe("unique");
    expect(item.name).toBe("幽暗之語");
    expect(item.baseType).toBe("鍛鐵戒指");
    expect(item.itemLevel).toBe(81);
    expect(item.identified).toBe(true);
    expect(item.mods.some((mod) => mod.kind === "implicit")).toBe(true);
    expect(item.mods.some((mod) => mod.statId === "explicit.stat_3299347043" || mod.text.includes("生命回復"))).toBe(true);
  });

  it("解析稀有弓的插槽、物等與詞綴", () => {
    const item = parseItemText(loadText("rare-bow.txt"), catalog);
    expect(item.rarity).toBe("rare");
    expect(item.name).toBe("精魂 寶記");
    expect(item.baseType).toBe("狂熱者之弓");
    expect(item.itemLevel).toBe(43);
    expect(item.runeSockets).toBe(2);
    const life = item.mods.find((mod) => mod.text.includes("最大生命"));
    expect(life?.statId).toBe("explicit.stat_3299347043");
    expect(life?.values).toEqual([45]);
    const fire = item.mods.find((mod) => mod.text.includes("火焰抗性"));
    expect(fire?.values).toEqual([32]);
    expect(item.mods.some((mod) => mod.kind === "rune")).toBe(true);
  });

  it("從無空白的魔法長矛名稱拆出基底，並讀進階複製格式", () => {
    const item = parseItemText(loadText("magic-spear.txt"), catalog);
    expect(item.rarity).toBe("magic");
    expect(item.baseType).toBe("分支長矛");
    expect(item.itemLevel).toBe(54);
    expect(item.requirementsLevel).toBe(54);
    expect(item.mods).toHaveLength(2);
    expect(item.mods[0].values[0]).toBe(99);
    expect(item.mods[1].values[0]).toBe(11);
  });

  it("解析稀有戒指的生命與抗性", () => {
    const item = parseItemText(loadText("rare-ring.txt"), catalog);
    expect(item.rarity).toBe("rare");
    expect(item.name).toBe("龍災 螺旋");
    expect(item.baseType).toBe("金光戒指");
    expect(item.mods.find((mod) => mod.text.includes("最大生命"))?.statId).toBe("explicit.stat_3299347043");
    expect(item.mods.find((mod) => mod.text.includes("火焰抗性"))?.values).toEqual([28]);
  });

  it("解析通貨堆疊", () => {
    const item = parseItemText(loadText("currency-divine.txt"), catalog);
    expect(item.baseType).toBe("神聖石");
    expect(item.stackSize).toBe(3);
    expect(item.stackMax).toBe(10);
    expect(catalog.currencyIdByName.get("神聖石")).toBe("divine");
  });

  it("解析技能寶石等級", () => {
    const item = parseItemText(loadText("gem.txt"), catalog);
    expect(item.rarity).toBe("gem");
    expect(item.baseType).toBe("先祖戰吼");
    expect(item.gemLevel).toBe(12);
    expect(item.quality).toBe(10);
  });

  it("寶石說明含消耗與使用時間時仍讀等級，不把需求等級當成寶石等級", () => {
    const item = parseItemText(
      `物品種類: 技能寶石
稀有度: 寶石
先祖戰吼
--------
等級: 18
品質: +20%
消耗: 39 魔力
使用時間: 0.80 秒
--------
需求:
等級: 78
力量: 137
`,
      catalog,
    );
    expect(item.gemLevel).toBe(18);
    expect(item.quality).toBe(20);
    expect(item.requirementsLevel).toBe(78);
    expect(item.mods.every((mod) => !mod.text.startsWith("等級:") && !mod.text.startsWith("品質:"))).toBe(true);
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS);
    const query = built.body.query as { filters?: { misc_filters?: { filters?: { gem_level?: { min?: number } } } } };
    expect(query.filters?.misc_filters?.filters?.gem_level?.min).toBe(18);
    const qualityQuery = built.body.query as { filters?: { type_filters?: { filters?: { quality?: { min?: number } } } } };
    expect(qualityQuery.filters?.type_filters?.filters?.quality?.min).toBe(20);
  });

  it("解析換界石階級與汙染", () => {
    const item = parseItemText(loadText("waystone.txt"), catalog);
    expect(item.baseType).toBe("換界石（階級 15）");
    expect(item.waystoneTier).toBe(15);
    expect(item.corrupted).toBe(true);
    expect(item.itemLevel).toBe(80);
  });

  it("解析未鑑定傳奇", () => {
    const item = parseItemText(loadText("unidentified-unique.txt"), catalog);
    expect(item.identified).toBe(false);
    expect(item.baseType).toBe("裹腳便鞋");
    expect(item.rarity).toBe("unique");
  });

  it("接受全形冒號與普通稀有度", () => {
    const item = parseItemText(loadText("fullwidth-normal.txt"), catalog);
    expect(item.itemClass).toBe("戒指");
    expect(item.rarity).toBe("normal");
    expect(item.baseType).toBe("金光戒指");
    expect(item.mods[0].kind).toBe("implicit");
  });

  it("分隔線長度不固定時仍能切開區塊", () => {
    const text = loadText("rare-bow.txt").replace(/--------/g, "----------------");
    const item = parseItemText(text, catalog);
    expect(item.baseType).toBe("狂熱者之弓");
    expect(item.itemLevel).toBe(43);
  });
});

describe("詞綴簽章與查詢", () => {
  it("把遊戲詞綴與交易站模板對成同一個簽章", () => {
    expect(signatureOf("+45 最大生命")).toBe(signatureOf("#最大生命"));
    expect(signatureOf("+32% 火焰抗性")).toBe(signatureOf("#%火焰抗性"));
    expect(signatureOf("攻擊附加 6 至 8 混沌傷害")).toBe(signatureOf("攻擊附加#至#混沌傷害"));
    expect(signatureOf("每擊中一個敵人，獲得 3 生命")).toBe(signatureOf("每擊中一名敵人，獲得#生命"));
  });

  it("傳奇查詢使用名稱與基底", () => {
    const item = parseItemText(loadText("unique-ring.txt"), catalog);
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS);
    const query = (built.body.query || {}) as { name?: string; type?: string };
    expect(query.name).toBe("幽暗之語");
    expect(query.type).toBe("鍛鐵戒指");
  });

  it("稀有裝備預設帶入已對上的詞綴下限", () => {
    const item = parseItemText(loadText("rare-bow.txt"), catalog);
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS);
    const filters = ((built.body.query as { stats: Array<{ filters: Array<{ id: string; value?: { min?: number } }> }> }).stats[0]
      .filters);
    const life = filters.find((filter) => filter.id === "explicit.stat_3299347043");
    expect(life?.value?.min).toBe(41);
  });

  it("符文詞綴對到 rune 代碼，而不是同名的 explicit", () => {
    const item = parseItemText(
      `物品種類: 鞋子
稀有度: 稀有
測試 鞋子
奢華便鞋
--------
物品等級: 80
--------
增加18%魔力回復率 (rune)
`,
      catalog,
    );
    expect(item.mods[0]?.statId).toBe("rune.stat_789117908");
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS);
    const filters = ((built.body.query as { stats: Array<{ filters: Array<{ id: string }> }> }).stats[0].filters);
    expect(filters.some((filter) => filter.id === "rune.stat_789117908")).toBe(true);
  });

  it("減少能力值需求對到增加詞綴，並用負值上限", () => {
    const item = parseItemText(
      `物品種類: 鞋子
稀有度: 稀有
測試 鞋子
奢華便鞋
--------
物品等級: 80
--------
減少35%能力值需求
`,
      catalog,
    );
    expect(item.mods[0]?.statId).toBe("explicit.stat_3639275092");
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS);
    const filters = ((built.body.query as { stats: Array<{ filters: Array<{ id: string; value?: { max?: number } }> }> }).stats[0]
      .filters);
    expect(filters.find((filter) => filter.id === "explicit.stat_3639275092")?.value?.max).toBe(-32);
  });

  it("同一段中文對到多個交易代碼時，查詢任一代碼都算符合", () => {
    const item = parseItemText(
      `物品種類: 弓
稀有度: 稀有
測試 弓
狂熱者之弓
--------
物品等級: 70
--------
增加15%暴擊率
`,
      catalog,
    );
    expect(item.mods[0]?.altStatIds).toEqual(["explicit.stat_587431675", "explicit.stat_2375316951"]);
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS);
    const stats = (built.body.query as { stats: Array<{ type: string; value?: { min?: number }; filters: Array<{ id: string; value?: { min?: number } }> }> }).stats;
    const group = stats.find((entry) => entry.type === "count");
    expect(group?.value?.min).toBe(1);
    expect(group?.filters.map((filter) => filter.id)).toEqual(["explicit.stat_587431675", "explicit.stat_2375316951"]);
    expect(group?.filters.every((filter) => filter.value?.min === 14)).toBe(true);
    expect(stats[0]?.filters).toEqual([]);
  });

  it("減少持續時間這類正向減免用下限，而不是上限", () => {
    const item = parseItemText(
      `物品種類: 鞋子
稀有度: 稀有
測試 鞋子
奢華便鞋
--------
物品等級: 80
--------
減少46%你身上的感電持續時間
`,
      catalog,
    );
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS);
    const filters = ((built.body.query as { stats: Array<{ filters: Array<{ id: string; value?: { min?: number; max?: number } }> }> }).stats[0]
      .filters);
    const shock = filters.find((filter) => filter.id === "explicit.stat_99927264");
    expect(shock?.value?.min).toBe(42);
    expect(shock?.value?.max).toBeUndefined();
  });

  it("技能等級寫在後面時仍能對上交易模板", () => {
    expect(signatureKeys("全部法術技能等級+1")).toContain(signatureOf("#全部法術技能等級"));
    const item = parseItemText(
      `物品種類: 法杖
稀有度: 稀有
測試 法杖
單挑法杖
--------
物品等級: 80
--------
全部法術技能等級+1
技能上限+1
`,
      catalog,
    );
    expect(item.mods.map((mod) => mod.statId)).toEqual(["explicit.stat_124131830", "explicit.stat_2942704390"]);
  });

  it("換界石讀怪物稀有度，並用階級與地圖數值查價", () => {
    const item = parseItemText(
      `物品種類: 換界石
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
20%更多怪物生命
--------
已汙染
`,
      catalog,
    );
    expect(item.waystoneTier).toBe(15);
    expect(item.mapItemRarity).toBe(25);
    expect(item.mapMonsterRarity).toBe(23);
    expect(item.mapDropChance).toBe(85);
    expect(item.itemLevel).toBe(82);
    expect(item.mods.every((mod) => !mod.text.includes("物品稀有度") && !mod.text.includes("怪物效能"))).toBe(true);
    const built = buildTradeQuery(item, catalog, DEFAULT_SETTINGS);
    const query = built.body.query as {
      stats: Array<{ filters: unknown[] }>;
      filters: { map_filters: { filters: Record<string, { min?: number; max?: number }> } };
    };
    expect(query.stats[0].filters).toEqual([]);
    expect(query.filters.map_filters.filters.map_tier).toEqual({ min: 15, max: 15 });
    expect(query.filters.map_filters.filters.map_iir).toEqual({ min: 25 });
    expect(query.filters.map_filters.filters.map_rare_monsters).toEqual({ min: 23 });
    expect(query.filters.map_filters.filters.map_bonus).toEqual({ min: 85 });
  });
});

describe("價格摘要", () => {
  it("同一賣家只保留最低價，並留下第二低的真實掛單價", () => {
    const groups = groupPrices([
      { amount: 1, currency: "divine", currencyName: "神聖石", account: "a", itemName: "x" },
      { amount: 1, currency: "divine", currencyName: "神聖石", account: "a", itemName: "x" },
      { amount: 3, currency: "divine", currencyName: "神聖石", account: "b", itemName: "x" },
      { amount: 8, currency: "divine", currencyName: "神聖石", account: "c", itemName: "x" },
    ]);
    expect(groups[0]?.count).toBe(3);
    expect(groups[0]?.min).toBe(1);
    expect(groups[0]?.secondMin).toBe(3);
    expect(groups[0]?.samples).toEqual([1, 3, 8]);
    expect(groups[0]?.listings.map((listing) => listing.amount)).toEqual([1, 3, 8]);
  });
});
