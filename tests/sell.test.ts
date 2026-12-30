import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/shared/defaults";
import { sanitizeSettings } from "../src/shared/settings-sanitize";
import { dropCheapOutliers, shouldOfferRelax, undercutPrice, buildSellSummary } from "../src/shared/sell";
import { overlaySizeForFont, stepFontSize } from "../src/shared/font";
import type { PriceGroup, PriceListing } from "../src/shared/types";

function listing(amount: number, currency = "chaos", account = "a"): PriceListing {
  return { amount, currency, currencyName: currency === "chaos" ? "混沌石" : "神聖石", account, itemName: "x" };
}

function group(currency: string, amounts: number[]): PriceGroup {
  const listings = amounts.map((amount, index) => listing(amount, currency, `s${index}`));
  return {
    currency,
    currencyName: currency === "chaos" ? "混沌石" : "神聖石",
    count: listings.length,
    min: Math.min(...amounts),
    median: amounts[0],
    samples: amounts,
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

  it("標題價用最常用的通貨，並在掛單太少時提供放寬", () => {
    const sell = buildSellSummary({
      total: 2,
      listings: [listing(10), listing(12), listing(1, "divine", "d")],
      groups: [group("chaos", [10, 12]), group("divine", [1])],
      exchange: [],
      itemIsCurrency: false,
      relaxed: false,
      usedStatCount: 4,
    });
    expect(sell.headlineCurrency).toBe("chaos");
    expect(sell.lowestAmount).toBe(10);
    expect(sell.suggestedAmount).toBe(9);
    expect(sell.fewListings).toBe(true);
    expect(sell.offerRelax).toBe(true);
    expect(sell.speech).toContain("很少");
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
    });
    expect(clean.fontSize).toBe("xlarge");
    expect(clean.priceView).toBe("overlay");
    expect(clean.mascotSkin).toBe("robot");
    expect(clean.mascotAutoHideSec).toBe(8);
    expect(clean.mascotPosition).toBe("bottom-left");
  });
});
