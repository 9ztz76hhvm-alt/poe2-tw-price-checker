import { exaltedPerUnit } from "./currency";
import type { CurrencyPanel, PriceListing, SearchFilters } from "./types";

export const WATCH_LIMIT = 10;
export const WATCH_INTERVAL_DEFAULT_MIN = 5;
export const WATCH_INTERVAL_MIN = 3;
export const WATCH_STAGGER_MS = 20_000;

export interface PriceWatch {
  id: string;
  createdAt: string;
  itemText: string;
  itemName: string;
  league: string;
  filters: SearchFilters;
  targetAmount: number;
  targetCurrency: string;
  targetCurrencyName: string;
  paused: boolean;
  seenIds: string[];
  lastCheckedAt: string;
  lastError: string;
  lastHitText: string;
}

export interface WatchHit {
  id: string;
  amount: number;
  currency: string;
  currencyName: string;
  seller: string;
  text: string;
}

export function clampWatchIntervalMin(value: number): number {
  if (!Number.isFinite(value)) return WATCH_INTERVAL_DEFAULT_MIN;
  return Math.max(WATCH_INTERVAL_MIN, Math.round(value));
}

export function defaultWatchTarget(lowestAmount: number | null | undefined, currency: string, currencyName: string): {
  amount: number;
  currency: string;
  currencyName: string;
} {
  const lowest = Number(lowestAmount);
  const amount = Number.isFinite(lowest) && lowest > 1 ? Math.round((lowest - 1) * 100) / 100 : Number.isFinite(lowest) && lowest > 0 ? lowest : 1;
  return { amount, currency: currency || "exalted", currencyName: currencyName || currency || "崇高石" };
}

export function listingKey(listing: Pick<PriceListing, "id" | "account" | "amount" | "currency" | "indexed" | "itemName">): string {
  if (listing.id) return listing.id;
  return [listing.account, listing.amount, listing.currency, listing.indexed || "", listing.itemName].join("|");
}

export function amountInExalted(amount: number, currency: string, panel?: CurrencyPanel | null): number | null {
  const rate = exaltedPerUnit(panel || undefined, currency);
  if (rate == null || !Number.isFinite(rate) || rate <= 0 || !Number.isFinite(amount)) return null;
  return amount * rate;
}

export function listingAtOrBelowTarget(
  listing: PriceListing,
  targetAmount: number,
  targetCurrency: string,
  panel?: CurrencyPanel | null,
): boolean {
  const listingExalted = listing.convertedAmount != null && listing.convertedCurrency === "exalted"
    ? listing.convertedAmount
    : amountInExalted(listing.amount, listing.currency, panel);
  const targetExalted = amountInExalted(targetAmount, targetCurrency, panel);
  if (listingExalted == null || targetExalted == null) return false;
  return listingExalted <= targetExalted + 1e-6;
}

export function unseenWatchHits(
  listings: PriceListing[],
  watch: Pick<PriceWatch, "targetAmount" | "targetCurrency" | "seenIds">,
  panel?: CurrencyPanel | null,
): WatchHit[] {
  const seen = new Set(watch.seenIds || []);
  const hits: WatchHit[] = [];
  for (const listing of listings) {
    if (!listingAtOrBelowTarget(listing, watch.targetAmount, watch.targetCurrency, panel)) continue;
    const id = listingKey(listing);
    if (seen.has(id)) continue;
    hits.push({
      id,
      amount: listing.amount,
      currency: listing.currency,
      currencyName: listing.currencyName,
      seller: listing.account,
      text: `${listing.amount} ${listing.currencyName}`,
    });
  }
  return hits;
}

export function matchingListingIds(
  listings: PriceListing[],
  targetAmount: number,
  targetCurrency: string,
  panel?: CurrencyPanel | null,
): string[] {
  return listings
    .filter((listing) => listingAtOrBelowTarget(listing, targetAmount, targetCurrency, panel))
    .map((listing) => listingKey(listing));
}

export function staggerDelayMs(index: number, staggerMs = WATCH_STAGGER_MS): number {
  return Math.max(0, index) * staggerMs;
}
