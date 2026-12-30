import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/shared/defaults";
import { sanitizeSettings } from "../src/shared/settings-sanitize";
import { dropCheapOutliers, shouldOfferRelax, suggestSellFromListings, undercutPrice, buildSellSummary } from "../src/shared/sell";
import { overlaySizeForFont, overlaySizeForWorkArea, overlayUsesTwoColumns, stepFontSize } from "../src/shared/font";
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

  it("戒指 1 混沌石與 5、65、87、120 神聖石只略過一筆，建議掛 4 神聖石", () => {
    const groups = [group("chaos", [1]), group("divine", [5, 65, 87, 120])];
    const sell = buildSellSummary({
      total: 5,
      listings: groups.flatMap((entry) => entry.listings),
      groups,
      exchange: [],
      itemIsCurrency: false,
      relaxed: false,
      usedStatCount: 5,
      panel: panel(),
    });
    expect(listing(1, "chaos").convertedAmount).toBe(50);
    expect(listing(5, "divine").convertedAmount).toBe(4100);
    expect(dropCheapOutliers([50, 4100, 53300, 71340, 98400]).ignored).toBe(1);
    expect(sell.lowestText).toBe("1 混沌石");
    expect(sell.ignoredOutliers).toBe(1);
    expect(sell.suggestedAmount).toBe(4);
    expect(sell.suggestedCurrency).toBe("divine");
    expect(sell.suggestedText).toBe("4 神聖石");
    expect(sell.speech).toContain("最低 1 混沌石（疑似誤標，已略過）");
    expect(sell.speech).toContain("建議掛 4 神聖石");
    expect(sell.speech).not.toContain("64 神聖石");
    const secondConverted = listing(5, "divine").convertedAmount || 0;
    const suggestedConverted = (sell.suggestedAmount || 0) * 820;
    expect(suggestedConverted).toBeLessThanOrEqual(secondConverted);
  });

  it("只有 2 筆時不略過最低價", () => {
    expect(dropCheapOutliers([1, 10]).ignored).toBe(0);
    const groups = [group("chaos", [1]), group("divine", [5])];
    const sell = buildSellSummary({
      total: 2,
      listings: groups.flatMap((entry) => entry.listings),
      groups,
      exchange: [],
      itemIsCurrency: false,
      relaxed: false,
      usedStatCount: 3,
      panel: panel(),
    });
    expect(sell.ignoredOutliers).toBe(0);
    expect(sell.suggestedText).toBe("1 混沌石");
    expect(sell.speech).not.toContain("疑似誤標");
  });

  it("價格接近時不略過", () => {
    expect(dropCheapOutliers([10, 11, 12, 13]).ignored).toBe(0);
    const groups = [group("chaos", [10, 11, 12])];
    const sell = buildSellSummary({
      total: 3,
      listings: groups.flatMap((entry) => entry.listings),
      groups,
      exchange: [],
      itemIsCurrency: false,
      relaxed: false,
      usedStatCount: 2,
      panel: panel(),
    });
    expect(sell.ignoredOutliers).toBe(0);
    expect(sell.suggestedText).toBe("9 混沌石");
  });

  it("兩筆都很便宜時仍只略過最便宜的一筆", () => {
    expect(dropCheapOutliers([1, 4, 20, 21, 22]).ignored).toBe(1);
    expect(dropCheapOutliers([1, 4, 20, 21, 22]).kept[0]).toBe(4);
    const groups = [group("chaos", [1, 4, 20, 21, 22])];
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
    expect(sell.ignoredOutliers).toBe(1);
    expect(sell.lowestText).toBe("1 混沌石");
    expect(sell.suggestedAmount).toBe(3);
    expect(sell.suggestedText).toBe("3 混沌石");
    expect(sell.speech).toContain("最低 1 混沌石（疑似誤標，已略過）");
  });

  it("被削價提醒用同一套略過規則來算建議價", () => {
    const groups = [group("chaos", [1]), group("divine", [5, 65, 87, 120])];
    const suggestion = suggestSellFromListings(groups.flatMap((entry) => entry.listings), panel());
    expect(suggestion?.amount).toBe(4);
    expect(suggestion?.currency).toBe("divine");
    expect(suggestion?.text).toBe("4 神聖石");
    expect(suggestion?.ignoredOutliers).toBe(1);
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
    expect(sell.junk).toBe(false);
    expect(sell.speech).toBe("沒有詞綴相同的掛單，可能很稀有");
    expect(sell.speech).not.toContain("賣商店");
    expect(sell.offerRelax).toBe(true);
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
    expect(base.junk).toBe(false);
    expect(base.speech).toBe("沒有同底材掛單");
    expect(shouldOfferRelax(0, 3, false)).toBe(true);
    expect(shouldOfferRelax(0, 3, true)).toBe(false);
  });

  it("最低相同掛單剛好 1 混沌石時不叫垃圾", () => {
    const groups = [group("chaos", [1, 2, 3])];
    const sell = buildSellSummary({
      total: 3,
      listings: groups.flatMap((entry) => entry.listings),
      groups,
      exchange: [],
      itemIsCurrency: false,
      relaxed: false,
      usedStatCount: 2,
      panel: panel(),
      junkChaosThreshold: 1,
    });
    expect(sell.lowestAmount).toBe(1);
    expect(sell.junk).toBe(false);
    expect(sell.speech).not.toContain("賣商店");
  });

  it("有相同掛單且最低價換算後低於 1 混沌石時才判定為垃圾", () => {
    const groups = [group("chaos", [0.5, 0.6, 0.8])];
    const sell = buildSellSummary({
      total: 3,
      listings: groups.flatMap((entry) => entry.listings),
      groups,
      exchange: [],
      itemIsCurrency: false,
      relaxed: false,
      usedStatCount: 2,
      panel: panel(),
      junkChaosThreshold: 1,
    });
    expect(sell.suggestedAmount).toBe(0.49);
    expect(sell.junk).toBe(true);
    expect(sell.speech).toContain("不太值錢，賣商店就好");
    expect(sell.junkReason).toContain("最低只要");
    expect(sell.junkReason).toContain("混沌石");
  });

  it("放寬後如果找得到有價值的掛單，不叫垃圾", () => {
    const groups = [group("chaos", [8, 10, 12])];
    const sell = buildSellSummary({
      total: 3,
      listings: groups.flatMap((entry) => entry.listings),
      groups,
      exchange: [],
      itemIsCurrency: false,
      relaxed: true,
      usedStatCount: 1,
      panel: panel(),
    });
    expect(sell.junk).toBe(false);
    expect(sell.relaxedOnly).toBe(true);
    expect(sell.speech).toContain("只找到放寬後的掛單");
    expect(sell.speech).not.toContain("賣商店");
  });

  it("通貨與寶石不做垃圾判定", () => {
    const gem = buildSellSummary({
      total: 0,
      listings: [],
      groups: [],
      exchange: [],
      itemIsCurrency: false,
      itemIsGem: true,
      relaxed: false,
      usedStatCount: 1,
    });
    expect(gem.junk).toBe(false);
    const currency = buildSellSummary({
      total: 0,
      listings: [],
      groups: [],
      exchange: [],
      itemIsCurrency: true,
      relaxed: false,
      usedStatCount: 0,
    });
    expect(currency.junk).toBe(false);
  });
});

describe("字體與預設顯示", () => {
  it("預設字體是特大，完整浮窗夠寬可放兩欄", () => {
    expect(DEFAULT_SETTINGS.fontSize).toBe("xlarge");
    expect(DEFAULT_SETTINGS.priceView).toBe("mascot");
    expect(DEFAULT_SETTINGS.mascotSkin).toBe("girl");
    expect(DEFAULT_SETTINGS.showListingDetails).toBe(false);
    expect(DEFAULT_SETTINGS.statTolerance).toBe(1);
    expect(DEFAULT_SETTINGS.searchMode).toBe("normal");
    expect(overlaySizeForFont("xlarge").width).toBeGreaterThanOrEqual(1000);
    expect(stepFontSize("xlarge", 1)).toBe("huge");
    expect(overlayUsesTwoColumns(1024)).toBe(true);
    expect(overlaySizeForWorkArea("xlarge", { width: 1280, height: 720 }).width).toBeGreaterThanOrEqual(1024);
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
