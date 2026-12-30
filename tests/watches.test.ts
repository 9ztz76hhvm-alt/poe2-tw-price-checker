import { describe, expect, it } from "vitest";
import type { CurrencyPanel, PriceListing } from "../src/shared/types";
import {
  clampWatchIntervalMin,
  defaultWatchTarget,
  listingAtOrBelowTarget,
  staggerDelayMs,
  unseenWatchHits,
} from "../src/shared/watches";

const panel: CurrencyPanel = {
  league: "瓦爾克拉斯征服者",
  fetchedAt: "2026-12-30T00:00:00.000Z",
  unit: "exalted",
  unitName: "崇高石",
  source: "trade2-exchange",
  sourceNote: "",
  rates: [
    { id: "exalted", name: "崇高石", exaltedPerUnit: 1 },
    { id: "chaos", name: "混沌石", exaltedPerUnit: 50 },
    { id: "divine", name: "神聖石", exaltedPerUnit: 800 },
  ],
};

function listing(partial: Partial<PriceListing> & Pick<PriceListing, "amount" | "currency">): PriceListing {
  return {
    id: partial.id,
    amount: partial.amount,
    currency: partial.currency,
    currencyName: partial.currencyName || partial.currency,
    account: partial.account || "賣家",
    itemName: partial.itemName || "戒指",
    indexed: partial.indexed,
    convertedAmount: partial.convertedAmount,
    convertedCurrency: partial.convertedCurrency,
  };
}

describe("降價提醒", () => {
  it("預設目標價是目前最低價減 1", () => {
    expect(defaultWatchTarget(5, "chaos", "混沌石")).toEqual({ amount: 4, currency: "chaos", currencyName: "混沌石" });
    expect(defaultWatchTarget(1, "chaos", "混沌石").amount).toBe(1);
  });

  it("檢查間隔最少 3 分鐘，預設 5 分鐘", () => {
    expect(clampWatchIntervalMin(5)).toBe(5);
    expect(clampWatchIntervalMin(1)).toBe(3);
    expect(clampWatchIntervalMin(Number.NaN)).toBe(5);
  });

  it("不同通貨用崇高石換算後比較", () => {
    expect(listingAtOrBelowTarget(listing({ amount: 1, currency: "chaos" }), 60, "exalted", panel)).toBe(true);
    expect(listingAtOrBelowTarget(listing({ amount: 2, currency: "chaos" }), 1, "chaos", panel)).toBe(false);
    expect(listingAtOrBelowTarget(listing({ amount: 1, currency: "divine" }), 900, "exalted", panel)).toBe(true);
  });

  it("只提醒沒看過的達標掛單", () => {
    const hits = unseenWatchHits(
      [
        listing({ id: "old", amount: 1, currency: "chaos", currencyName: "混沌石", account: "甲" }),
        listing({ id: "new", amount: 1, currency: "chaos", currencyName: "混沌石", account: "乙" }),
        listing({ id: "dear", amount: 5, currency: "chaos", currencyName: "混沌石", account: "丙" }),
      ],
      { targetAmount: 1, targetCurrency: "chaos", seenIds: ["old"] },
      panel,
    );
    expect(hits.map((hit) => hit.id)).toEqual(["new"]);
    expect(hits[0].seller).toBe("乙");
  });

  it("多筆提醒會錯開檢查", () => {
    expect(staggerDelayMs(0)).toBe(0);
    expect(staggerDelayMs(2)).toBe(40_000);
  });
});
