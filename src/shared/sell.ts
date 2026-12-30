import type { CurrencyPanel, ExchangeQuote, PriceGroup, PriceListing, SellSummary } from "./types";

export const FEW_LISTING_COUNT = 3;
export const SELL_RULE =
  "建議價會先略過明顯低得不合理的掛單（不到下一筆最便宜掛單的一半），再看同一通貨裡最便宜的真實賣家。建議價比這批最低價少 1（價格是 1 時維持 1），方便比較快賣掉。";

export function formatAmount(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

export function priceText(amount: number, currencyName: string): string {
  return `${formatAmount(amount)} ${currencyName}`.trim();
}

export function undercutPrice(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return amount;
  if (amount < 1) {
    const next = Math.round((amount - 0.01) * 100) / 100;
    return next > 0 ? next : amount;
  }
  if (amount === 1) return 1;
  if (Number.isInteger(amount)) return amount - 1;
  const next = Math.round((amount - 0.1) * 100) / 100;
  return next > 0 ? next : amount;
}

export function dropCheapOutliers(amounts: number[]): { kept: number[]; ignored: number } {
  const sorted = amounts.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  let ignored = 0;
  while (sorted.length >= 3) {
    const next = sorted[1];
    if (sorted[0] < next * 0.5) {
      sorted.shift();
      ignored += 1;
    } else {
      break;
    }
  }
  return { kept: sorted, ignored };
}

export function shouldOfferRelax(total: number, usedStatCount: number, alreadyRelaxed: boolean): boolean {
  return !alreadyRelaxed && usedStatCount > 0 && total < FEW_LISTING_COUNT;
}

export function relaxChangeList(modTexts: string[]): string[] {
  const changes = ["不再要求每一條詞綴都接近這件物品", "改查同基底或同一件傳奇，並保留稀有度與其他物品條件"];
  if (modTexts.length) {
    changes.push(`取消的詞綴：${modTexts.join("、")}`);
  }
  return changes;
}

export function buildSellSummary(input: {
  total: number;
  listings: PriceListing[];
  groups: PriceGroup[];
  exchange: ExchangeQuote[];
  itemIsCurrency: boolean;
  relaxed: boolean;
  usedStatCount: number;
  panel?: CurrencyPanel | null;
}): SellSummary {
  const comparableCount = input.total || 0;
  const fewListings = comparableCount > 0 && comparableCount < FEW_LISTING_COUNT;
  const noIdentical = comparableCount === 0 && !input.itemIsCurrency;
  const offerRelax = shouldOfferRelax(comparableCount, input.usedStatCount, input.relaxed);

  if (input.itemIsCurrency && input.exchange.length) {
    const best = [...input.exchange].sort((a, b) => a.ratio - b.ratio)[0];
    const suggested = undercutPrice(best.ratio);
    const lowestText = priceText(best.ratio, best.haveName);
    const suggestedText = priceText(suggested, best.haveName);
    return finishSummary({
      source: "exchange",
      comparableCount,
      fewListings,
      noIdentical: false,
      offerRelax: false,
      headlineCurrency: best.have,
      headlineCurrencyName: best.haveName,
      lowestAmount: best.ratio,
      lowestText,
      otherLows: input.exchange
        .filter((quote) => quote.have !== best.have)
        .slice(0, 3)
        .map((quote) => ({
          currency: quote.have,
          currencyName: quote.haveName,
          amount: quote.ratio,
          text: priceText(quote.ratio, quote.haveName),
        })),
      suggestedAmount: suggested,
      suggestedText,
      copyText: suggestedText,
      ignoredOutliers: 0,
      relaxed: input.relaxed,
    });
  }

  const group = pickHeadlineGroup(input.groups, input.panel);
  if (!group) {
    return finishSummary({
      source: "none",
      comparableCount,
      fewListings,
      noIdentical: noIdentical || comparableCount === 0,
      offerRelax,
      headlineCurrency: "",
      headlineCurrencyName: "",
      lowestAmount: null,
      lowestText: "",
      otherLows: [],
      suggestedAmount: null,
      suggestedText: "",
      copyText: "",
      ignoredOutliers: 0,
      relaxed: input.relaxed,
    });
  }

  const amounts = group.listings.map((listing) => listing.amount);
  const outliers = dropCheapOutliers(amounts);
  const realLowest = outliers.kept[0] ?? group.min;
  const marketLowest = group.min;
  const suggested = undercutPrice(realLowest);
  const otherLows = input.groups
    .filter((entry) => entry.currency !== group.currency)
    .map((entry) => ({
      currency: entry.currency,
      currencyName: entry.currencyName,
      amount: entry.min,
      text: priceText(entry.min, entry.currencyName),
    }));

  return finishSummary({
    source: "listings",
    comparableCount,
    fewListings,
    noIdentical: false,
    offerRelax,
    headlineCurrency: group.currency,
    headlineCurrencyName: group.currencyName,
    lowestAmount: marketLowest,
    lowestText: priceText(marketLowest, group.currencyName),
    otherLows,
    suggestedAmount: suggested,
    suggestedText: priceText(suggested, group.currencyName),
    copyText: priceText(suggested, group.currencyName),
    ignoredOutliers: outliers.ignored,
    relaxed: input.relaxed,
  });
}

function pickHeadlineGroup(groups: PriceGroup[], panel?: CurrencyPanel | null): PriceGroup | null {
  if (!groups.length) return null;
  return [...groups].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    const aValue = converted(a, panel);
    const bValue = converted(b, panel);
    if (aValue != null && bValue != null && aValue !== bValue) return aValue - bValue;
    return a.min - b.min;
  })[0];
}

function converted(group: PriceGroup, panel?: CurrencyPanel | null): number | undefined {
  const values = group.listings
    .map((listing) => listing.convertedAmount)
    .filter((value): value is number => value != null && Number.isFinite(value));
  if (values.length) return Math.min(...values);
  if (group.currency === "exalted") return group.min;
  const rate = panel?.rates.find((entry) => entry.id === group.currency)?.exaltedPerUnit;
  return rate != null ? group.min * rate : undefined;
}

function finishSummary(
  partial: Omit<SellSummary, "rule" | "speech">,
): SellSummary {
  return {
    ...partial,
    rule: SELL_RULE,
    speech: sellSpeech(partial),
  };
}

export function sellSpeech(summary: Pick<SellSummary, "source" | "noIdentical" | "fewListings" | "comparableCount" | "lowestText" | "suggestedText" | "relaxed">): string {
  if (summary.noIdentical || summary.source === "none") {
    return summary.relaxed
      ? "放寬之後還是沒找到可以對照的掛單。"
      : "市場上沒有一模一樣詞綴的掛單。";
  }
  if (summary.fewListings) {
    return `詞綴一模一樣的很少，只有 ${summary.comparableCount} 筆～最低賣 ${summary.lowestText}，建議掛 ${summary.suggestedText}。`;
  }
  return `詞綴一模一樣的有 ${summary.comparableCount} 筆～最低賣 ${summary.lowestText}，建議掛 ${summary.suggestedText} 就能快賣！`;
}
