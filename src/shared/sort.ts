import type { CurrencyPanel, ListingView, PriceGroup, PriceListing, SortDir, SortKey, SortPreference } from "./types";

export const DEFAULT_SORT: SortPreference = { view: "grouped", key: "price", dir: "asc" };

export function normalizeSort(input?: Partial<SortPreference> | null): SortPreference {
  const view: ListingView = input?.view === "unified" ? "unified" : "grouped";
  const allowed: SortKey[] = view === "unified" ? ["value", "price", "itemLevel", "seller", "age"] : ["price", "itemLevel", "seller", "age"];
  const key = allowed.includes(input?.key as SortKey) ? (input?.key as SortKey) : view === "unified" ? "value" : "price";
  const dir: SortDir = input?.dir === "desc" ? "desc" : "asc";
  return { view, key, dir };
}

export function applyConversion(listings: PriceListing[], panel?: CurrencyPanel | null): PriceListing[] {
  const rates = new Map((panel?.rates || []).map((rate) => [rate.id, rate.exaltedPerUnit]));
  rates.set("exalted", 1);
  const unitName = panel?.unitName || "崇高石";
  return listings.map((listing) => {
    const rate = rates.get(listing.currency);
    if (rate == null || !Number.isFinite(rate)) return { ...listing };
    return {
      ...listing,
      convertedAmount: roundMoney(listing.amount * rate),
      convertedCurrency: "exalted",
      convertedCurrencyName: unitName,
    };
  });
}

export function sellerDeduped(listings: PriceListing[]): PriceListing[] {
  const best = new Map<string, PriceListing>();
  listings.forEach((listing, index) => {
    const key = `${listing.currency}::${listing.account || `anon-${index}`}`;
    const current = best.get(key);
    if (!current || listing.amount < current.amount) best.set(key, listing);
  });
  return [...best.values()];
}

export function sortListings(listings: PriceListing[], sort: SortPreference): PriceListing[] {
  const copy = [...listings];
  copy.sort((a, b) => compareListings(a, b, sort) || a.amount - b.amount);
  return copy;
}

export function groupAndSortListings(
  listings: PriceListing[],
  sort: SortPreference,
  panel?: CurrencyPanel | null,
): { listings: PriceListing[]; groups: PriceGroup[] } {
  const converted = applyConversion(sellerDeduped(listings), panel);
  const preference = normalizeSort(sort);
  if (preference.view === "unified") {
    const unifiedSort = preference.key === "price" && preference.view === "unified" ? { ...preference, key: "value" as const } : preference;
    return {
      listings: sortListings(converted, unifiedSort.key === "value" ? unifiedSort : preference),
      groups: buildGroups(converted, { view: "grouped", key: "price", dir: "asc" }, panel),
    };
  }
  const groups = buildGroups(converted, preference, panel);
  return {
    listings: groups.flatMap((group) => group.listings),
    groups,
  };
}

function buildGroups(listings: PriceListing[], sort: SortPreference, panel?: CurrencyPanel | null): PriceGroup[] {
  const buckets = new Map<string, PriceListing[]>();
  for (const listing of listings) {
    const list = buckets.get(listing.currency) || [];
    list.push(listing);
    buckets.set(listing.currency, list);
  }
  const groups: PriceGroup[] = [];
  for (const [currency, list] of buckets) {
    const sorted = sortListings(list, { ...sort, view: "grouped", key: sort.key === "value" ? "price" : sort.key });
    const amounts = sorted.map((listing) => listing.amount).sort((a, b) => a - b);
    groups.push({
      currency,
      currencyName: list[0].currencyName,
      count: sorted.length,
      min: amounts[0] ?? 0,
      median: median(amounts),
      samples: amounts.slice(0, 5),
      listings: sorted,
    });
  }
  groups.sort((a, b) => groupOrder(a, b, panel));
  return groups;
}

function groupOrder(a: PriceGroup, b: PriceGroup, panel?: CurrencyPanel | null): number {
  const aValue = convertedMin(a, panel);
  const bValue = convertedMin(b, panel);
  if (aValue != null && bValue != null && aValue !== bValue) return aValue - bValue;
  if (aValue != null && bValue == null) return -1;
  if (aValue == null && bValue != null) return 1;
  return b.count - a.count || a.min - b.min;
}

function convertedMin(group: PriceGroup, panel?: CurrencyPanel | null): number | undefined {
  const converted = group.listings
    .map((listing) => listing.convertedAmount)
    .filter((value): value is number => value != null && Number.isFinite(value));
  if (converted.length) return Math.min(...converted);
  if (group.currency === "exalted") return group.min;
  const rate = panel?.rates.find((entry) => entry.id === group.currency)?.exaltedPerUnit;
  return rate != null ? group.min * rate : undefined;
}

function compareListings(a: PriceListing, b: PriceListing, sort: SortPreference): number {
  const dir = sort.dir === "desc" ? -1 : 1;
  if (sort.key === "seller") {
    return dir * (a.account || "").localeCompare(b.account || "", "zh-Hant");
  }
  if (sort.key === "itemLevel") {
    return dir * compareNullable(a.itemLevel, b.itemLevel);
  }
  if (sort.key === "age") {
    return dir * compareNullable(ageValue(a.indexed), ageValue(b.indexed));
  }
  if (sort.key === "value") {
    return dir * compareNullable(a.convertedAmount, b.convertedAmount);
  }
  return dir * (a.amount - b.amount);
}

function compareNullable(a?: number, b?: number): number {
  const aMissing = a == null || !Number.isFinite(a);
  const bMissing = b == null || !Number.isFinite(b);
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  return (a as number) - (b as number);
}

function ageValue(indexed?: string): number | undefined {
  if (!indexed) return undefined;
  const stamp = Date.parse(indexed);
  return Number.isFinite(stamp) ? stamp : undefined;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const mid = Math.floor(values.length / 2);
  if (values.length % 2 === 1) return values[mid];
  return Math.round(((values[mid - 1] + values[mid]) / 2) * 100) / 100;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}
