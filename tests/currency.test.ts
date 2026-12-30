import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildCatalog } from "../src/shared/catalog";
import { buildCurrencyPanel, rateFromQuotes } from "../src/shared/currency";

const catalog = buildCatalog(
  JSON.parse(readFileSync(join(__dirname, "fixtures/items.json"), "utf8")),
  JSON.parse(readFileSync(join(__dirname, "fixtures/stats.json"), "utf8")),
  JSON.parse(readFileSync(join(__dirname, "fixtures/static.json"), "utf8")),
);

describe("通貨比值", () => {
  it("用崇高石報價換算主要通貨", () => {
    expect(
      rateFromQuotes("divine", [
        { want: "divine", wantName: "神聖石", have: "exalted", haveName: "崇高石", ratio: 820, account: "a" },
      ]),
    ).toBe(820);
    const panel = buildCurrencyPanel("瓦爾克拉斯征服者", catalog, {
      divine: [{ want: "divine", wantName: "神聖石", have: "exalted", haveName: "崇高石", ratio: 820, account: "a" }],
      chaos: [{ want: "chaos", wantName: "混沌石", have: "exalted", haveName: "崇高石", ratio: 20, account: "b" }],
    });
    expect(panel.source).toBe("trade2-exchange");
    expect(panel.rates.find((rate) => rate.id === "divine")?.exaltedPerUnit).toBe(820);
    expect(panel.rates.find((rate) => rate.id === "chaos")?.divinePerUnit).toBeCloseTo(20 / 820);
    expect(panel.sourceNote).toMatch(/pathofexile\.tw/);
    expect(panel.sourceNote).toMatch(/遊戲內通貨交易所/);
  });

  it("沒有崇高石賣單時，用神聖石或混沌石報價換算", () => {
    const panel = buildCurrencyPanel("瓦爾克拉斯征服者", catalog, {
      divine: [{ want: "divine", wantName: "神聖石", have: "exalted", haveName: "崇高石", ratio: 820, account: "a" }],
      chaos: [{ want: "chaos", wantName: "混沌石", have: "exalted", haveName: "崇高石", ratio: 50, account: "b" }],
      regal: [{ want: "regal", wantName: "富豪石", have: "divine", haveName: "神聖石", ratio: 0.05, account: "c" }],
      alch: [{ want: "alch", wantName: "點金石", have: "chaos", haveName: "混沌石", ratio: 1, account: "d" }],
      mirror: [{ want: "mirror", wantName: "卡蘭德的魔鏡", have: "divine", haveName: "神聖石", ratio: 1580, account: "e" }],
    });
    expect(panel.rates.find((rate) => rate.id === "regal")?.exaltedPerUnit).toBeCloseTo(41);
    expect(panel.rates.find((rate) => rate.id === "alch")?.exaltedPerUnit).toBeCloseTo(50);
    expect(panel.rates.find((rate) => rate.id === "mirror")?.exaltedPerUnit).toBeCloseTo(1580 * 820);
    expect(panel.rates.find((rate) => rate.id === "regal")?.missing).toBe(false);
    expect(panel.rates.find((rate) => rate.id === "gcp")?.missing).toBe(true);
  });

  it("同一通貨有多種付款時，取換算後最低賣價", () => {
    const panel = buildCurrencyPanel("瓦爾克拉斯征服者", catalog, {
      divine: [{ want: "divine", wantName: "神聖石", have: "exalted", haveName: "崇高石", ratio: 820, account: "a" }],
      chaos: [{ want: "chaos", wantName: "混沌石", have: "exalted", haveName: "崇高石", ratio: 50, account: "b" }],
      chance: [
        { want: "chance", wantName: "機會石", have: "exalted", haveName: "崇高石", ratio: 250, account: "c" },
        { want: "chance", wantName: "機會石", have: "divine", haveName: "神聖石", ratio: 0.1, account: "d" },
      ],
    });
    expect(panel.rates.find((rate) => rate.id === "chance")?.exaltedPerUnit).toBeCloseTo(82);
    expect(panel.rates.find((rate) => rate.id === "chance")?.sampleHave).toBe("divine");
  });
});
