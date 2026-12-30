import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/shared/defaults";
import { sanitizeSettings } from "../src/shared/settings-sanitize";
import { dropCheapOutliers, shouldOfferRelax, undercutPrice, buildSellSummary } from "../src/shared/sell";
import { overlaySizeForFont, stepFontSize } from "../src/shared/font";
import type { CurrencyPanel, PriceGroup, PriceListing } from "../src/shared/types";

const RATES: Record<string, { name: string; exaltedPerUnit: number }> = {
  exalted: { name: "崇高石", exaltedPerUnit: 1 },
  chaos: { name: "混沌石", exaltedPerUnit: 50 },
  divine: { name: "神聖石", exaltedPerUnit: 820 },
};

function panel(): CurrencyPanel {
  return {
    league: "標準模式",
    fetchedAt: "",
    unit: "exalted",
    unitName: "崇高石",
    rates: Object.entries(RATES).map(([id, rate]) => ({ id, name: rate.name, exaltedPerUnit: rate.exaltedPerUnit })),
    source: "trade2-exchange",
    sourceNote: "",
  };
}

function listing(amount: number, currency = "chaos", account = "a"): PriceListing {
  const rate = RATES[currency];
  return {
    amount,
    currency,
    currencyName: rate?.name || currency,
    account,
    itemName: "x",
    convertedAmount: rate ? Math.round(amount * rate.exaltedPerUnit * 100) / 100 : undefined,
  };
}

function group(currency: string, amounts: number[]): PriceGroup {
  const listings = amounts.map((amount, index) => listing(amount, currency, `${currency}-${index}`));
  const sorted = [...amounts].sort((a, b) => a - b);
  return {
    currency,
    currencyName: RATES[currency]?.name || currency,
    count: listings.length,
    min: sorted[0],
    secondMin: sorted.length > 1 ? sorted[1] : null,
    samples: sorted.slice(0, 5),
    listings,
  };
}

describe("快速出售建議價", () => {
  it("會略過明顯低得不合理的掛單，再少 1 當作建議價", () => {
    expect(dropCheapOutliers([1, 10, 11, 12]).kept[0]).toBe(10);
    expect(dropCheapOutliers([1, 10, 11, 12]).ignored).toBe(1);
    expect(dropCheapOutliers([4, 5, 11, 38, 40, 42]).kept[0]).toBe(4);
    expect(dropCheapOutliers([4, 5, 11, 38, 40, 42]).ignored).toBe(0);
    expect(undercutPrice(10)).toBe(9);
    expect(undercutPrice(1)).toBe(1);
  });

  it("掛單太少時仍用換算後最低價，並提供放寬", () => {
    const groups = [group("chaos", [10, 12]), group("divine", [1])];
    const sell = buildSellSummary({
      total: 2,
      listings: groups.flatMap((entry) => entry.listings),
      groups,
      exchange: [],
      itemIsCurrency: false,
      relaxed: false,
      usedStatCount: 4,
      panel: panel(),
    });
    expect(sell.headlineCurrency).toBe("chaos");
    expect(sell.lowestAmount).toBe(10);
    expect(sell.lowestText).toBe("10 混沌石");
    expect(sell.suggestedAmount).toBe(9);
    expect(sell.suggestedText).toBe("9 混沌石");
    expect(sell.fewListings).toBe(true);
    expect(sell.offerRelax).toBe(true);
    expect(sell.speech).toContain("很少");
  });

  it("神聖石賣家比較多時，標題仍用換算後更便宜的混沌石", () => {
    const groups = [group("chaos", [10, 15, 30]), group("divine", [4, 5, 11, 38, 40, 42])];
    const sell = buildSellSummary({
      total: 9,
      listings: groups.flatMap((entry) => entry.listings),
      groups,
      exchange: [],
      itemIsCurrency: false,
      relaxed: false,
      usedStatCount: 5,
      panel: panel(),
    });
    expect(groups.find((entry) => entry.currency === "divine")?.count).toBeGreaterThan(
      groups.find((entry) => entry.currency === "chaos")?.count || 0,
    );
    expect(listing(10, "chaos").convertedAmount).toBe(500);
    expect(listing(4, "divine").convertedAmount).toBe(3280);
    expect(sell.headlineCurrency).toBe("chaos");
    expect(sell.lowestAmount).toBe(10);
    expect(sell.lowestText).toBe("10 混沌石");
    expect(sell.lowestEquivalentText).toBe("≈ 0.61 神聖石");
    expect(sell.suggestedAmount).toBe(9);
    expect(sell.suggestedText).toBe("9 混沌石");
    expect(sell.suggestedEquivalentText).toBe("≈ 0.55 神聖石");
    expect(sell.speech).toContain("最低賣 10 混沌石（約 0.61 神聖石）");
    expect(sell.speech).toContain("建議掛 9 混沌石（約 0.55 神聖石）");
    expect(sell.speech).not.toContain("最低賣 4 神聖石");
    expect(sell.rule).toContain("所有通貨");
    expect(sell.otherLows.some((row) => row.text === "4 神聖石")).toBe(true);
  });

  it("底材模式沿用跨通貨最低價，並改口語", () => {
    const groups = [group("chaos", [10, 15, 30]), group("divine", [4, 5, 11, 38, 40, 42])];
    const sell = buildSellSummary({
      total: 9,
      listings: groups.flatMap((entry) => entry.listings),
      groups,
      exchange: [],
      itemIsCurrency: false,
      relaxed: false,
      usedStatCount: 2,
      panel: panel(),
      searchMode: "base",
    });
    expect(sell.lowestText).toBe("10 混沌石");
    expect(sell.suggestedText).toBe("9 混沌石");
    expect(sell.speech).toContain("同底材、同詞綴的魔法裝有 9 筆");
    expect(sell.speech).toContain("最低賣 10 混沌石（約 0.61 神聖石）");
  });

  it("建議價用跨通貨換算後的真實賣家，並略過明顯低價", () => {
    const groups = [group("chaos", [1, 10, 11]), group("divine", [4, 5, 11, 38])];
    const sell = buildSellSummary({
      total: 7,
      listings: groups.flatMap((entry) => entry.listings),
      groups,
      exchange: [],
      itemIsCurrency: false,
      relaxed: false,
      usedStatCount: 4,
      panel: panel(),
    });
    expect(sell.lowestAmount).toBe(1);
    expect(sell.lowestText).toBe("1 混沌石");
    expect(sell.ignoredOutliers).toBe(1);
    expect(sell.suggestedAmount).toBe(9);
    expect(sell.suggestedText).toBe("9 混沌石");
    expect(sell.headlineCurrency).toBe("chaos");
  });

  it("最便宜掛單已是最常用通貨時，不必再換算一次", () => {
    const groups = [group("divine", [4, 5, 11]), group("chaos", [80, 90])];
    const sell = buildSellSummary({
      total: 5,
      listings: groups.flatMap((entry) => entry.listings),
      groups,
      exchange: [],
      itemIsCurrency: false,
      relaxed: false,
      usedStatCount: 3,
      panel: panel(),
    });
    expect(sell.headlineCurrency).toBe("divine");
    expect(sell.lowestText).toBe("4 神聖石");
    expect(sell.lowestEquivalentText).toBe("");
    expect(sell.suggestedText).toBe("3 神聖石");
  });

  it("沒有一模一樣的掛單時不假裝有價格", () => {
    const sell = buildSellSummary({
      total: 0,
      listings: [],
      groups: [],
      exchange: [],
      itemIsCurrency: false,
      relaxed: false,
      usedStatCount: 3,
    });
    expect(sell.noIdentical).toBe(true);
    expect(sell.speech).toBe("市場上沒有一模一樣詞綴的掛單。");
    const base = buildSellSummary({
      total: 0,
      listings: [],
      groups: [],
      exchange: [],
      itemIsCurrency: false,
      relaxed: false,
      usedStatCount: 2,
      searchMode: "base",
    });
    expect(base.speech).toBe("市場上沒有同底材、同詞綴的魔法裝。");
    expect(shouldOfferRelax(0, 3, false)).toBe(true);
    expect(shouldOfferRelax(0, 3, true)).toBe(false);
  });
});

describe("字體與預設顯示", () => {
  it("預設字體是大，完整浮窗夠寬可放兩欄", () => {
    expect(DEFAULT_SETTINGS.fontSize).toBe("large");
    expect(DEFAULT_SETTINGS.priceView).toBe("mascot");
    expect(DEFAULT_SETTINGS.mascotSkin).toBe("girl");
    expect(DEFAULT_SETTINGS.showListingDetails).toBe(false);
    expect(DEFAULT_SETTINGS.statTolerance).toBe(0.9);
    expect(DEFAULT_SETTINGS.searchMode).toBe("normal");
    expect(overlaySizeForFont("large").width).toBeGreaterThanOrEqual(1000);
    expect(stepFontSize("large", 1)).toBe("xlarge");
  });

  it("設定消毒會留下小價與字體選項", () => {
    const clean = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      fontSize: "xlarge",
      priceView: "overlay",
      mascotSkin: "robot",
      mascotAutoHideSec: 8,
      mascotPosition: "bottom-left",
      searchMode: "base",
    });
    expect(clean.searchMode).toBe("base");
    expect(clean.fontSize).toBe("xlarge");
    expect(clean.priceView).toBe("overlay");
    expect(clean.mascotSkin).toBe("robot");
    expect(clean.mascotAutoHideSec).toBe(8);
    expect(clean.mascotPosition).toBe("bottom-left");
  });
});
