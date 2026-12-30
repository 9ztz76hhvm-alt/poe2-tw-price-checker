import { describe, expect, it } from "vitest";
import type { CurrencyPanel, PriceListing } from "../src/shared/types";
import {
  clampWatchIntervalMin,
  defaultWatchTarget,
  listingAtOrBelowTarget,
  listingCheaperThanListed,
  sellWatchAlertText,
  sellWatchSuggestionText,
  staggerDelayMs,
  unseenWatchHits,
  watchExpired,
} from "../src/shared/watches";
import { suggestSellFromListings, undercutPrice } from "../src/shared/sell";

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
      { kind: "buy", targetAmount: 1, targetCurrency: "chaos", seenIds: ["old"] },
      panel,
    );
    expect(hits.map((hit) => hit.id)).toEqual(["new"]);
    expect(hits[0].seller).toBe("乙");
  });

  it("被削價只在有人掛得比我便宜時提醒，並建議再少一點", () => {
    expect(listingCheaperThanListed(listing({ amount: 12, currency: "chaos" }), 13, "chaos", panel)).toBe(true);
    expect(listingCheaperThanListed(listing({ amount: 13, currency: "chaos" }), 13, "chaos", panel)).toBe(false);
    expect(sellWatchAlertText({ amount: 12, currencyName: "混沌石" }, undercutPrice(12))).toBe("有人掛 12 混沌石了，建議改成 11");
    const ring = [
      listing({ id: "c1", amount: 1, currency: "chaos", currencyName: "混沌石", convertedAmount: 50, convertedCurrency: "exalted" }),
      listing({ id: "d5", amount: 5, currency: "divine", currencyName: "神聖石", convertedAmount: 4000, convertedCurrency: "exalted" }),
      listing({ id: "d65", amount: 65, currency: "divine", currencyName: "神聖石", convertedAmount: 52000, convertedCurrency: "exalted" }),
      listing({ id: "d87", amount: 87, currency: "divine", currencyName: "神聖石", convertedAmount: 69600, convertedCurrency: "exalted" }),
      listing({ id: "d120", amount: 120, currency: "divine", currencyName: "神聖石", convertedAmount: 96000, convertedCurrency: "exalted" }),
    ];
    const suggestion = suggestSellFromListings(ring, panel);
    expect(sellWatchSuggestionText({ currency: "chaos", currencyName: "混沌石" }, suggestion, 1)).toBe("4 神聖石");
    expect(sellWatchAlertText({ amount: 1, currencyName: "混沌石" }, "4 神聖石")).toBe("有人掛 1 混沌石了，建議改成 4 神聖石");
    const hits = unseenWatchHits(
      [listing({ id: "cheap", amount: 12, currency: "chaos", currencyName: "混沌石", account: "乙" })],
      { kind: "sell", targetAmount: 13, targetCurrency: "chaos", seenIds: [] },
      panel,
    );
    expect(hits).toHaveLength(1);
  });

  it("提醒滿 24 小時就過期", () => {
    const createdAt = "2026-12-29T00:00:00.000Z";
    expect(watchExpired({ createdAt, expiresAt: "2026-12-30T00:00:00.000Z" }, Date.parse("2026-12-30T00:00:00.000Z"))).toBe(true);
    expect(watchExpired({ createdAt, expiresAt: "2026-12-30T00:00:00.000Z" }, Date.parse("2026-12-29T12:00:00.000Z"))).toBe(false);
  });

  it("多筆提醒會錯開檢查", () => {
    expect(staggerDelayMs(0)).toBe(0);
    expect(staggerDelayMs(2)).toBe(40_000);
  });
});
