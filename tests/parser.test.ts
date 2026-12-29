import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildCatalog } from "../src/shared/catalog";
import { parseItemText } from "../src/shared/parser";
import { buildTradeQuery } from "../src/shared/query";
import { signatureOf } from "../src/shared/text";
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
    expect(life?.value?.min).toBe(36);
  });
});
