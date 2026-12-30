import { describe, expect, it } from "vitest";
import { defaultSearchFilters } from "../src/shared/filters";
import { DEFAULT_SETTINGS } from "../src/shared/defaults";
import { buildCatalog } from "../src/shared/catalog";
import { parseItemText } from "../src/shared/parser";
import {
  checkedMods,
  explainRemoval,
  filtersWithoutMod,
  rankValuableMods,
  valuableCacheKey,
  valuableSummary,
} from "../src/shared/valuable";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const fixtureDir = join(__dirname, "fixtures");
const catalog = buildCatalog(
  JSON.parse(readFileSync(join(fixtureDir, "items.json"), "utf8")),
  JSON.parse(readFileSync(join(fixtureDir, "stats.json"), "utf8")),
  JSON.parse(readFileSync(join(fixtureDir, "static.json"), "utf8")),
);

describe("最值錢的詞", () => {
  it("只取消指定的那一條勾選詞綴", () => {
    const item = parseItemText(readFileSync(join(fixtureDir, "rare-ring.txt"), "utf8"), catalog);
    const filters = defaultSearchFilters(item, DEFAULT_SETTINGS);
    const life = checkedMods(filters).find((mod) => mod.text.includes("最大生命"));
    expect(life).toBeTruthy();
    const next = filtersWithoutMod(filters, life!.key);
    expect(next.mods.find((mod) => mod.key === life!.key)?.enabled).toBe(false);
    expect(next.mods.filter((mod) => mod.enabled).length).toBe(filters.mods.filter((mod) => mod.enabled).length - 1);
  });

  it("拿掉後筆數增加最多的詞綴標成最值錢", () => {
    const rows = rankValuableMods(
      { total: 5, lowestExalted: 50, lowestText: "1 混沌石" },
      [
        { key: "life", text: "+48 最大生命", total: 40, lowestText: "1 混沌石", lowestExalted: 50 },
        { key: "fire", text: "+28% 火焰抗性", total: 8, lowestText: "1 混沌石", lowestExalted: 50 },
      ],
    );
    expect(rows.find((row) => row.key === "life")?.valuable).toBe(true);
    expect(rows.find((row) => row.key === "fire")?.valuable).toBe(false);
    expect(rows.find((row) => row.key === "life")?.explanation).toBe("拿掉這條→ 40 筆、最低 1 混沌石");
    expect(valuableSummary(rows)).toContain("+48 最大生命");
  });

  it("筆數相同時，拿掉後最低價掉最多的詞綴才算最值錢", () => {
    const rows = rankValuableMods(
      { total: 5, lowestExalted: 100, lowestText: "2 混沌石" },
      [
        { key: "life", text: "+48 最大生命", total: 5, lowestText: "1 混沌石", lowestExalted: 50 },
        { key: "fire", text: "+28% 火焰抗性", total: 5, lowestText: "2 混沌石", lowestExalted: 100 },
      ],
    );
    expect(rows.find((row) => row.key === "life")?.valuable).toBe(true);
    expect(explainRemoval(0, "")).toBe("拿掉這條→ 0 筆、沒有掛單");
  });

  it("同一件物品與同一組條件會得到相同快取鍵", () => {
    const item = parseItemText(readFileSync(join(fixtureDir, "rare-ring.txt"), "utf8"), catalog);
    const filters = defaultSearchFilters(item, DEFAULT_SETTINGS);
    const first = valuableCacheKey(item.raw, "瓦爾克拉斯征服者", filters);
    const second = valuableCacheKey(item.raw, "瓦爾克拉斯征服者", filters);
    expect(first).toBe(second);
    expect(valuableCacheKey(item.raw, "標準模式", filters)).not.toBe(first);
  });
});
