import type { Catalog, ExchangeQuote, PriceGroup, PriceListing } from "./types";

interface FetchRow {
  id?: string;
  listing?: {
    indexed?: string;
    whisper?: string;
    price?: { amount?: number; currency?: string; type?: string };
    account?: { name?: string };
  };
  item?: {
    name?: string;
    typeLine?: string;
    baseType?: string;
    ilvl?: number;
  };
}

export function listingsFromFetch(rows: Array<FetchRow | null>, catalog: Catalog): PriceListing[] {
  const listings: PriceListing[] = [];
  for (const row of rows) {
    if (!row?.listing?.price || row.listing.price.amount == null || !row.listing.price.currency) {
      continue;
    }
    const currency = row.listing.price.currency;
    listings.push({
      amount: row.listing.price.amount,
      currency,
      currencyName: catalog.currencyNameById.get(currency) || currency,
      account: row.listing.account?.name || "",
      indexed: row.listing.indexed,
      itemName: [row.item?.name, row.item?.typeLine || row.item?.baseType].filter(Boolean).join(" "),
      itemLevel: row.item?.ilvl,
      whisper: row.listing.whisper,
    });
  }
  return listings;
}

export function groupPrices(listings: PriceListing[]): PriceGroup[] {
  const buckets = new Map<string, PriceListing[]>();
  for (const listing of listings) {
    const list = buckets.get(listing.currency) || [];
    list.push(listing);
    buckets.set(listing.currency, list);
  }
  const groups: PriceGroup[] = [];
  for (const [currency, list] of buckets) {
    const samples = sellerBestAmounts(list);
    groups.push({
      currency,
      currencyName: list[0].currencyName,
      count: samples.length,
      min: samples[0],
      median: median(samples),
      samples: samples.slice(0, 5),
    });
  }
  groups.sort((a, b) => b.count - a.count || a.min - b.min);
  return groups;
}

function sellerBestAmounts(listings: PriceListing[]): number[] {
  const best = new Map<string, number>();
  listings.forEach((listing, index) => {
    const key = listing.account || `anon-${index}`;
    const current = best.get(key);
    if (current == null || listing.amount < current) best.set(key, listing.amount);
  });
  return [...best.values()].sort((a, b) => a - b);
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const mid = Math.floor(values.length / 2);
  if (values.length % 2 === 1) return values[mid];
  return Math.round(((values[mid - 1] + values[mid]) / 2) * 100) / 100;
}

interface ExchangeOffer {
  listing?: {
    account?: { name?: string };
    offers?: Array<{
      exchange?: { currency?: string; amount?: number };
      item?: { currency?: string; amount?: number; stock?: number };
    }>;
  };
}

export function quotesFromExchange(
  result: Record<string, ExchangeOffer> | ExchangeOffer[] | undefined,
  catalog: Catalog,
  wantId: string,
): ExchangeQuote[] {
  const rows = !result ? [] : Array.isArray(result) ? result : Object.values(result);
  const quotes: ExchangeQuote[] = [];
  for (const row of rows) {
    const offer = row.listing?.offers?.[0];
    if (!offer?.exchange?.currency || offer.exchange.amount == null || !offer.item?.amount) continue;
    const ratio = offer.exchange.amount / offer.item.amount;
    quotes.push({
      want: wantId,
      wantName: catalog.currencyNameById.get(wantId) || wantId,
      have: offer.exchange.currency,
      haveName: catalog.currencyNameById.get(offer.exchange.currency) || offer.exchange.currency,
      ratio: Math.round(ratio * 1000) / 1000,
      stock: offer.item.stock,
      account: row.listing?.account?.name || "",
    });
  }
  quotes.sort((a, b) => a.ratio - b.ratio);
  return quotes;
}
