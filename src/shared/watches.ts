import { exaltedPerUnit } from "./currency";
import type { CurrencyPanel, PriceListing, SearchFilters } from "./types";

export const WATCH_LIMIT = 10;
export const WATCH_INTERVAL_DEFAULT_MIN = 5;
export const WATCH_INTERVAL_MIN = 3;
export const WATCH_STAGGER_MS = 20_000;
export const WATCH_TTL_MS = 24 * 60 * 60 * 1000;

export type WatchKind = "sell" | "buy";

export interface PriceWatch {
  id: string;
  kind: WatchKind;
  createdAt: string;
  expiresAt: string;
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

export function watchExpired(watch: Pick<PriceWatch, "createdAt" | "expiresAt">, now = Date.now()): boolean {
  const expires = Date.parse(watch.expiresAt || "");
  if (Number.isFinite(expires)) return now >= expires;
  const created = Date.parse(watch.createdAt || "");
  return !Number.isFinite(created) || now - created >= WATCH_TTL_MS;
}

export function watchExpiryIso(createdAt: string): string {
  const created = Date.parse(createdAt);
  const start = Number.isFinite(created) ? created : Date.now();
  return new Date(start + WATCH_TTL_MS).toISOString();
}

export function listingCheaperThanListed(
  listing: PriceListing,
  listedAmount: number,
  listedCurrency: string,
  panel?: CurrencyPanel | null,
): boolean {
  const listingExalted = listing.convertedAmount != null && listing.convertedCurrency === "exalted"
    ? listing.convertedAmount
    : amountInExalted(listing.amount, listing.currency, panel);
  const listedExalted = amountInExalted(listedAmount, listedCurrency, panel);
  if (listingExalted == null || listedExalted == null) return false;
  return listingExalted < listedExalted - 1e-6;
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

export function listingMatchesWatch(
  listing: PriceListing,
  watch: Pick<PriceWatch, "kind" | "targetAmount" | "targetCurrency">,
  panel?: CurrencyPanel | null,
): boolean {
  if (watch.kind === "sell") return listingCheaperThanListed(listing, watch.targetAmount, watch.targetCurrency, panel);
  return listingAtOrBelowTarget(listing, watch.targetAmount, watch.targetCurrency, panel);
}

export function unseenWatchHits(
  listings: PriceListing[],
  watch: Pick<PriceWatch, "kind" | "targetAmount" | "targetCurrency" | "seenIds">,
  panel?: CurrencyPanel | null,
): WatchHit[] {
  const seen = new Set(watch.seenIds || []);
  const hits: WatchHit[] = [];
  for (const listing of listings) {
    if (!listingMatchesWatch(listing, watch, panel)) continue;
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
  watch: Pick<PriceWatch, "kind" | "targetAmount" | "targetCurrency">,
  panel?: CurrencyPanel | null,
): string[] {
  return listings
    .filter((listing) => listingMatchesWatch(listing, watch, panel))
    .map((listing) => listingKey(listing));
}

export function sellWatchAlertText(
  hit: Pick<WatchHit, "amount" | "currencyName">,
  undercut: number | string,
): string {
  return `有人掛 ${hit.amount} ${hit.currencyName}了，建議改成 ${undercut}`;
}

export function sellWatchSuggestionText(
  hit: Pick<WatchHit, "currency" | "currencyName">,
  suggestion: { amount: number; currency: string; currencyName: string; text: string } | null,
  fallbackUndercut: number,
): string {
  if (!suggestion) return String(fallbackUndercut);
  if (suggestion.currency === hit.currency) return String(suggestion.amount);
  return suggestion.text;
}

export function staggerDelayMs(index: number, staggerMs = WATCH_STAGGER_MS): number {
  return Math.max(0, index) * staggerMs;
}
