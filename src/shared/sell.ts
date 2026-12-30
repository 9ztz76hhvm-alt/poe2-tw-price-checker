import { exaltedPerUnit } from "./currency";
import type { CurrencyPanel, ExchangeQuote, PriceGroup, PriceListing, SearchMode, SellSummary } from "./types";

export const FEW_LISTING_COUNT = 3;
export const SELL_RULE =
  "市場最低價是詞綴相同的掛單裡，用台服即時比值換成崇高石後最便宜的那一筆，並顯示該掛單原本的通貨。建議價會把所有通貨的掛單都換成崇高石再由低到高排；若最便宜的一筆不到下一筆的一半，就視為明顯低價或假掛單並略過，而且至少要有 3 筆才能這樣判斷。建議價用剩下最便宜那筆的原通貨，整數價少 1（價格是 1 時維持 1）。";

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

export function relaxChangeList(modTexts: string[], searchMode: SearchMode = "normal"): string[] {
  const changes =
    searchMode === "base"
      ? ["不再要求每一條詞綴都符合這件物品的數值", "仍只查同底材的魔法裝，並保留物品等級與未汙染"]
      : ["不再要求每一條詞綴都符合這件物品的數值", "改查同基底或同一件傳奇，並保留稀有度與其他物品條件"];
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
  searchMode?: SearchMode;
  itemIsGem?: boolean;
  junkChaosThreshold?: number;
}): SellSummary {
  const searchMode = input.searchMode === "base" ? "base" : "normal";
  const comparableCount = input.total || 0;
  const fewListings = comparableCount > 0 && comparableCount < FEW_LISTING_COUNT;
  const noIdentical = comparableCount === 0 && !input.itemIsCurrency;
  const offerRelax = shouldOfferRelax(comparableCount, input.usedStatCount, input.relaxed);

  if (input.itemIsCurrency && input.exchange.length) {
    const rankedQuotes = [...input.exchange].sort((a, b) => a.ratio - b.ratio);
    const best = rankedQuotes[0];
    const secondQuote = rankedQuotes[1];
    const suggested = undercutPrice(best.ratio);
    const lowestText = priceText(best.ratio, best.haveName);
    const suggestedText = priceText(suggested, best.haveName);
    const currencySummary = finishSummary({
      source: "exchange",
      searchMode,
      comparableCount,
      fewListings,
      noIdentical: false,
      offerRelax: false,
      headlineCurrency: best.have,
      headlineCurrencyName: best.haveName,
      lowestAmount: best.ratio,
      lowestText,
      secondLowestText: secondQuote ? priceText(secondQuote.ratio, secondQuote.haveName) : "",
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
      suggestedCurrency: best.have,
      suggestedCurrencyName: best.haveName,
      suggestedText,
      copyText: suggestedText,
      ignoredOutliers: 0,
      relaxed: input.relaxed,
    });
    return withJunkVerdict(currencySummary, input);
  }

  const ranked = rankListings(input.listings, input.groups, input.panel);
  if (!ranked.length) {
    return withJunkVerdict(finishSummary({
      source: "none",
      searchMode,
      comparableCount,
      fewListings,
      noIdentical: noIdentical || comparableCount === 0,
      offerRelax,
      headlineCurrency: "",
      headlineCurrencyName: "",
      lowestAmount: null,
      lowestText: "",
      secondLowestText: "",
      otherLows: [],
      suggestedAmount: null,
      suggestedCurrency: "",
      suggestedCurrencyName: "",
      suggestedText: "",
      copyText: "",
      ignoredOutliers: 0,
      relaxed: input.relaxed,
    }), input);
  }

  const cheapest = ranked[0];
  const second = ranked[1];
  const outliers = dropCheapOutliers(ranked.map((row) => row.value));
  const real = ranked[outliers.ignored] ?? cheapest;
  const suggested = undercutPrice(real.listing.amount);
  const common = pickMostCommonGroup(input.groups, input.panel);
  const lowestEquivalentText = equivalentInCommon(cheapest.value, cheapest.listing.currency, common, input.groups, input.panel);
  const suggestedValue = real.listing.amount > 0 ? real.value * (suggested / real.listing.amount) : real.value;
  const suggestedEquivalentText = equivalentInCommon(suggestedValue, real.listing.currency, common, input.groups, input.panel);
  const otherLows = input.groups
    .filter((entry) => entry.currency !== cheapest.listing.currency)
    .map((entry) => ({
      currency: entry.currency,
      currencyName: entry.currencyName,
      amount: entry.min,
      text: priceText(entry.min, entry.currencyName),
    }));

  return withJunkVerdict(finishSummary({
    source: "listings",
    searchMode,
    comparableCount,
    fewListings,
    noIdentical: false,
    offerRelax,
    headlineCurrency: cheapest.listing.currency,
    headlineCurrencyName: cheapest.listing.currencyName,
    lowestAmount: cheapest.listing.amount,
    lowestText: priceText(cheapest.listing.amount, cheapest.listing.currencyName),
    lowestEquivalentText,
    secondLowestText: second ? priceText(second.listing.amount, second.listing.currencyName) : "",
    otherLows,
    suggestedAmount: suggested,
    suggestedCurrency: real.listing.currency,
    suggestedCurrencyName: real.listing.currencyName,
    suggestedText: priceText(suggested, real.listing.currencyName),
    suggestedEquivalentText,
    copyText: priceText(suggested, real.listing.currencyName),
    ignoredOutliers: outliers.ignored,
    relaxed: input.relaxed,
  }), input);
}

interface RankedListing {
  listing: PriceListing;
  value: number;
}

function rankListings(
  listings: PriceListing[],
  groups: PriceGroup[],
  panel?: CurrencyPanel | null,
): RankedListing[] {
  const source = listings.length ? listings : groups.flatMap((group) => group.listings);
  const converted = source
    .map((listing) => {
      const value = listingExalted(listing, panel);
      return value == null ? null : { listing, value };
    })
    .filter((row): row is RankedListing => row != null)
    .sort((a, b) => a.value - b.value || a.listing.amount - b.listing.amount);
  if (converted.length) return converted;

  const currencies = new Set(source.map((listing) => listing.currency));
  if (currencies.size !== 1) return [];
  return source
    .filter((listing) => Number.isFinite(listing.amount))
    .map((listing) => ({ listing, value: listing.amount }))
    .sort((a, b) => a.value - b.value || a.listing.amount - b.listing.amount);
}

function listingExalted(listing: PriceListing, panel?: CurrencyPanel | null): number | undefined {
  if (listing.convertedAmount != null && Number.isFinite(listing.convertedAmount)) return listing.convertedAmount;
  if (listing.currency === "exalted") return listing.amount;
  const rate = currencyRate(listing.currency, panel);
  if (rate == null) return undefined;
  return Math.round(listing.amount * rate * 100) / 100;
}

function currencyRate(currency: string, panel?: CurrencyPanel | null, groups: PriceGroup[] = []): number | undefined {
  if (currency === "exalted") return 1;
  const listed = panel?.rates.find((entry) => entry.id === currency)?.exaltedPerUnit;
  if (listed != null && Number.isFinite(listed) && listed > 0) return listed;
  const group = groups.find((entry) => entry.currency === currency);
  const sample = group?.listings.find((listing) => listing.convertedAmount != null && listing.amount > 0);
  if (sample?.convertedAmount != null) return sample.convertedAmount / sample.amount;
  return undefined;
}

function pickMostCommonGroup(groups: PriceGroup[], panel?: CurrencyPanel | null): PriceGroup | null {
  if (!groups.length) return null;
  return [...groups].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    const aValue = groupConvertedMin(a, panel);
    const bValue = groupConvertedMin(b, panel);
    if (aValue != null && bValue != null && aValue !== bValue) return aValue - bValue;
    return a.currency.localeCompare(b.currency);
  })[0];
}

function groupConvertedMin(group: PriceGroup, panel?: CurrencyPanel | null): number | undefined {
  const values = group.listings
    .map((listing) => listingExalted(listing, panel))
    .filter((value): value is number => value != null);
  if (values.length) return Math.min(...values);
  return undefined;
}

function equivalentInCommon(
  exalted: number,
  listingCurrency: string,
  common: PriceGroup | null,
  groups: PriceGroup[],
  panel?: CurrencyPanel | null,
): string {
  if (!common || common.currency === listingCurrency) return "";
  const rate = currencyRate(common.currency, panel, groups);
  if (rate == null || rate <= 0 || !Number.isFinite(exalted)) return "";
  const amount = Math.round((exalted / rate) * 100) / 100;
  return `≈ ${priceText(amount, common.currencyName)}`;
}

function finishSummary(
  partial: Omit<SellSummary, "rule" | "speech" | "lowestEquivalentText" | "suggestedEquivalentText" | "secondLowestText" | "junk" | "junkReason" | "relaxedOnly"> &
    Partial<Pick<SellSummary, "lowestEquivalentText" | "suggestedEquivalentText" | "secondLowestText">>,
): SellSummary {
  const summary = {
    lowestEquivalentText: "",
    suggestedEquivalentText: "",
    secondLowestText: "",
    junk: false,
    junkReason: "",
    relaxedOnly: false,
    ...partial,
    rule: SELL_RULE,
  };
  return {
    ...summary,
    speech: sellSpeech(summary),
  };
}

export function chaosValue(amount: number | null | undefined, currency: string, panel?: CurrencyPanel | null): number | null {
  if (amount == null || !Number.isFinite(amount) || !currency) return null;
  const unit = exaltedPerUnit(panel || undefined, currency);
  const chaos = exaltedPerUnit(panel || undefined, "chaos");
  if (unit == null || chaos == null || chaos <= 0) return null;
  return (amount * unit) / chaos;
}

function withJunkVerdict(
  summary: SellSummary,
  input: {
    itemIsCurrency: boolean;
    itemIsGem?: boolean;
    junkChaosThreshold?: number;
    relaxed: boolean;
    panel?: CurrencyPanel | null;
    searchMode?: SearchMode;
  },
): SellSummary {
  if (input.itemIsCurrency || input.itemIsGem) return summary;
  const threshold = Number(input.junkChaosThreshold);
  const limit = Number.isFinite(threshold) && threshold > 0 ? threshold : 1;
  const baseCraft = summary.searchMode === "base";
  if ((summary.noIdentical || summary.source === "none") && baseCraft) {
    return { ...summary, junk: false, junkReason: "", speech: "沒有同底材掛單" };
  }
  const suggestedChaos = chaosValue(summary.suggestedAmount, summary.suggestedCurrency, input.panel);
  const lowestChaos = chaosValue(summary.lowestAmount, summary.headlineCurrency, input.panel);
  const valuable = suggestedChaos != null && suggestedChaos >= limit;
  if (input.relaxed && summary.source === "listings" && valuable) {
    const next = {
      ...summary,
      junk: false,
      junkReason: "",
      relaxedOnly: true,
    };
    return { ...next, speech: `只找到放寬後的掛單。${sellSpeech(next)}` };
  }
  if (summary.noIdentical || summary.source === "none") {
    return {
      ...summary,
      junk: true,
      junkReason: "同詞掛單 0 筆",
      speech: "不太值錢，賣商店就好。同詞掛單 0 筆",
    };
  }
  if (suggestedChaos != null && suggestedChaos < limit) {
    const shown = lowestChaos != null ? lowestChaos : suggestedChaos;
    const reason = `最低只要 ${formatAmount(Math.round(shown * 100) / 100)} 混沌石`;
    return {
      ...summary,
      junk: true,
      junkReason: reason,
      speech: `不太值錢，賣商店就好。${reason}`,
    };
  }
  return summary;
}

function spokenPrice(text: string, equivalent: string): string {
  if (!text) return text;
  if (!equivalent) return text;
  return `${text}（約 ${equivalent.replace(/^≈\s*/, "")}）`;
}

export function sellSpeech(
  summary: Pick<
    SellSummary,
    | "source"
    | "noIdentical"
    | "fewListings"
    | "comparableCount"
    | "lowestText"
    | "suggestedText"
    | "relaxed"
  > &
    Partial<Pick<SellSummary, "lowestEquivalentText" | "suggestedEquivalentText" | "searchMode">>,
): string {
  const baseCraft = summary.searchMode === "base";
  if (summary.noIdentical || summary.source === "none") {
    if (baseCraft) {
      return summary.relaxed
        ? "放寬之後還是沒找到同底材的魔法裝。"
        : "市場上沒有同底材、同詞綴的魔法裝。";
    }
    return summary.relaxed
      ? "放寬之後還是沒找到可以對照的掛單。"
      : "市場上沒有一模一樣詞綴的掛單。";
  }
  const lowest = spokenPrice(summary.lowestText, summary.lowestEquivalentText || "");
  const suggested = spokenPrice(summary.suggestedText, summary.suggestedEquivalentText || "");
  if (baseCraft) {
    if (summary.fewListings) {
      return `同底材、同詞綴的魔法裝很少，只有 ${summary.comparableCount} 筆～最低賣 ${lowest}，建議掛 ${suggested}。`;
    }
    return `同底材、同詞綴的魔法裝有 ${summary.comparableCount} 筆～最低賣 ${lowest}，建議掛 ${suggested} 就能快賣！`;
  }
  if (summary.fewListings) {
    return `詞綴一模一樣的很少，只有 ${summary.comparableCount} 筆～最低賣 ${lowest}，建議掛 ${suggested}。`;
  }
  return `詞綴一模一樣的有 ${summary.comparableCount} 筆～最低賣 ${lowest}，建議掛 ${suggested} 就能快賣！`;
}
