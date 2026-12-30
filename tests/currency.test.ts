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
});
