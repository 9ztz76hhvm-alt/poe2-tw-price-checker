import { describe, expect, it } from "vitest";
import { groupAndSortListings, normalizeSort } from "../src/shared/sort";
import type { CurrencyPanel, PriceListing } from "../src/shared/types";

const listings: PriceListing[] = [
  { amount: 10, currency: "chaos", currencyName: "混沌石", account: "a", itemName: "x", itemLevel: 80, indexed: "2026-12-29T00:00:00Z" },
  { amount: 15, currency: "chaos", currencyName: "混沌石", account: "b", itemName: "x", itemLevel: 70, indexed: "2026-12-28T00:00:00Z" },
  { amount: 1, currency: "divine", currencyName: "神聖石", account: "c", itemName: "x", itemLevel: 82, indexed: "2026-12-30T00:00:00Z" },
  { amount: 2, currency: "divine", currencyName: "神聖石", account: "a", itemName: "x", itemLevel: 75, indexed: "2026-12-27T00:00:00Z" },
  { amount: 10, currency: "chaos", currencyName: "混沌石", account: "a", itemName: "x", itemLevel: 81, indexed: "2026-12-29T01:00:00Z" },
];

const panel: CurrencyPanel = {
  league: "瓦爾克拉斯征服者",
  fetchedAt: "2026-12-30T00:00:00Z",
  unit: "exalted",
  unitName: "崇高石",
  source: "trade2-exchange",
  sourceNote: "",
  rates: [
    { id: "exalted", name: "崇高石", exaltedPerUnit: 1 },
    { id: "divine", name: "神聖石", exaltedPerUnit: 800 },
    { id: "chaos", name: "混沌石", exaltedPerUnit: 20 },
  ],
};

describe("掛單排序", () => {
  it("預設依通貨分組，各組內由低到高，同一賣家只留最低價", () => {
    const arranged = groupAndSortListings(listings, { view: "grouped", key: "price", dir: "asc" }, panel);
    expect(arranged.groups.map((group) => group.currency)).toEqual(["chaos", "divine"]);
    const chaos = arranged.groups.find((group) => group.currency === "chaos")!;
    expect(chaos.listings.map((listing) => listing.amount)).toEqual([10, 15]);
    expect(chaos.min).toBe(10);
    expect(chaos.secondMin).toBe(15);
    expect(chaos.samples).toEqual([10, 15]);
    expect(chaos.count).toBe(2);
    expect(chaos.listings[0].convertedAmount).toBe(200);
  });

  it("分組內可改依賣家或物品等級排序", () => {
    const bySeller = groupAndSortListings(listings, { view: "grouped", key: "seller", dir: "asc" }, panel);
    expect(bySeller.groups.find((group) => group.currency === "divine")?.listings.map((listing) => listing.account)).toEqual(["a", "c"]);
    const byLevel = groupAndSortListings(listings, { view: "grouped", key: "itemLevel", dir: "desc" }, panel);
    expect(byLevel.groups.find((group) => group.currency === "divine")?.listings.map((listing) => listing.itemLevel)).toEqual([82, 75]);
  });

  it("統一換算排序是可選模式，預設仍是分組", () => {
    expect(normalizeSort(undefined).view).toBe("grouped");
    const unified = groupAndSortListings(listings, { view: "unified", key: "value", dir: "asc" }, panel);
    expect(unified.listings.map((listing) => listing.convertedAmount)).toEqual([200, 300, 800, 1600]);
  });

  it("記住的排序設定會被正規化", () => {
    expect(normalizeSort({ view: "grouped", key: "age", dir: "desc" })).toEqual({ view: "grouped", key: "age", dir: "desc" });
    expect(normalizeSort({ view: "unified", key: "value", dir: "asc" }).key).toBe("value");
    expect(normalizeSort({ view: "grouped", key: "value", dir: "asc" }).key).toBe("price");
  });
});
