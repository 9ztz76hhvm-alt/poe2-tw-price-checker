import { describe, expect, it } from "vitest";
import { buildCheapList, glanceEquivalent, rateInspectText } from "../src/shared/cheap-list";
import { groupAndSortListings } from "../src/shared/sort";
import type { CurrencyPanel, PriceListing } from "../src/shared/types";

const panel: CurrencyPanel = {
  league: "瓦爾克拉斯征服者",
  fetchedAt: "2026-12-30T07:40:00.000Z",
  unit: "exalted",
  unitName: "崇高石",
  source: "trade2-exchange",
  sourceNote: "",
  rates: [
    { id: "exalted", name: "崇高石", exaltedPerUnit: 1 },
    { id: "chaos", name: "混沌石", exaltedPerUnit: 50 },
    { id: "divine", name: "神聖石", exaltedPerUnit: 820 },
  ],
};

function listing(amount: number, currency: string, account: string, itemLevel = 80): PriceListing {
  const names: Record<string, string> = { chaos: "混沌石", divine: "神聖石", exalted: "崇高石" };
  const rates: Record<string, number> = { chaos: 50, divine: 820, exalted: 1 };
  return {
    amount,
    currency,
    currencyName: names[currency] || currency,
    account,
    itemName: "金光戒指",
    itemLevel,
    convertedAmount: amount * (rates[currency] || 1),
  };
}

describe("前 10 便宜", () => {
  it("戒指跨通貨依換算值排序，並標出疑似誤標", () => {
    const listings = [
      listing(1, "chaos", "a", 82),
      listing(5, "divine", "b", 81),
      listing(65, "divine", "c", 83),
      listing(87, "divine", "d", 80),
      listing(120, "divine", "e", 79),
    ];
    const arranged = groupAndSortListings(listings, { view: "grouped", key: "price", dir: "asc" }, panel);
    const list = buildCheapList(arranged.listings, panel, 1);
    expect(list.rows.map((row) => row.priceText)).toEqual([
      "1 混沌石",
      "5 神聖石",
      "65 神聖石",
      "87 神聖石",
      "120 神聖石",
    ]);
    expect(list.rows[0].skippedOutlier).toBe(true);
    expect(list.rows.slice(1).every((row) => !row.skippedOutlier)).toBe(true);
    expect(list.rows[0].equivalentText).toBe("≈ 50 崇高石");
    expect(list.rows[1].equivalentText).toBe("≈ 5 神聖石");
    expect(list.rows[0].itemLevel).toBe(82);
    expect(list.rateText).toContain("1 神聖石 = 820 崇高石");
    expect(list.rows).toHaveLength(5);
  });

  it("同一賣家只留最低價，不足 10 筆就列出全部", () => {
    const listings = [
      listing(10, "chaos", "same"),
      listing(12, "chaos", "same"),
      listing(1, "divine", "other"),
    ];
    const arranged = groupAndSortListings(listings, { view: "grouped", key: "price", dir: "asc" }, panel);
    const list = buildCheapList(arranged.listings, panel, 0);
    expect(list.rows.map((row) => `${row.amount} ${row.currency}`)).toEqual(["10 chaos", "1 divine"]);
    expect(list.rows.every((row) => !row.skippedOutlier)).toBe(true);
  });

  it("超過 10 筆只留最便宜的 10 筆", () => {
    const listings = Array.from({ length: 12 }, (_, index) => listing(index + 1, "chaos", `s${index}`));
    const list = buildCheapList(listings, panel, 0);
    expect(list.rows).toHaveLength(10);
    expect(list.rows[0].amount).toBe(1);
    expect(list.rows[9].amount).toBe(10);
  });

  it("未滿 1 神聖石時改顯示崇高石", () => {
    expect(glanceEquivalent(50, panel)).toBe("≈ 50 崇高石");
    expect(glanceEquivalent(820, panel)).toBe("≈ 1 神聖石");
    expect(glanceEquivalent(4100, panel)).toBe("≈ 5 神聖石");
    expect(rateInspectText(panel)).toContain("1 神聖石 = 820 崇高石");
  });
});
