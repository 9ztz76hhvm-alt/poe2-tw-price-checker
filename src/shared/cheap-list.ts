import { exaltedPerUnit } from "./currency";
import { formatAmount } from "./sell";
import type { CheapListRow, CheapListView, CurrencyPanel, PriceListing } from "./types";

export const CHEAP_LIST_LIMIT = 10;

export function buildCheapList(
  listings: PriceListing[],
  panel?: CurrencyPanel | null,
  ignoredOutliers = 0,
): CheapListView {
  const ranked = [...listings]
    .filter((listing) => Number.isFinite(listing.amount))
    .sort((a, b) => compareConverted(a, b));
  const rows: CheapListRow[] = ranked.slice(0, CHEAP_LIST_LIMIT).map((listing, index) => {
    const convertedExalted = listingConvertedExalted(listing, panel);
    return {
      rank: index + 1,
      id: listing.id,
      amount: listing.amount,
      currency: listing.currency,
      currencyName: listing.currencyName,
      priceText: `${formatAmount(listing.amount)} ${listing.currencyName}`.trim(),
      equivalentText: glanceEquivalent(convertedExalted, panel),
      itemLevel: listing.itemLevel,
      skippedOutlier: ignoredOutliers > 0 && index === 0,
      convertedExalted,
      account: listing.account || "",
    };
  });
  return {
    rows,
    rateText: rateInspectText(panel),
    fetchedAt: panel?.fetchedAt || "",
  };
}

export function glanceEquivalent(exalted: number | null, panel?: CurrencyPanel | null): string {
  if (exalted == null || !Number.isFinite(exalted)) return "";
  const divineRate = exaltedPerUnit(panel || undefined, "divine");
  if (divineRate != null && divineRate > 0) {
    const divine = Math.round((exalted / divineRate) * 100) / 100;
    if (divine >= 1) return `≈ ${formatAmount(divine)} 神聖石`;
  }
  return `≈ ${formatAmount(exalted)} ${panel?.unitName || "崇高石"}`;
}

export function rateInspectText(panel?: CurrencyPanel | null): string {
  const divineRate = exaltedPerUnit(panel || undefined, "divine");
  const unit = panel?.unitName || "崇高石";
  const when = panel?.fetchedAt ? formatRateTime(panel.fetchedAt) : "";
  if (divineRate == null || !Number.isFinite(divineRate) || divineRate <= 0) {
    return when ? `神聖石比值未讀到 · ${when}` : "神聖石比值未讀到";
  }
  const rate = `1 神聖石 = ${formatAmount(divineRate)} ${unit}`;
  return when ? `${rate} · ${when}` : rate;
}

function listingConvertedExalted(listing: PriceListing, panel?: CurrencyPanel | null): number | null {
  if (listing.convertedAmount != null && Number.isFinite(listing.convertedAmount)) return listing.convertedAmount;
  if (listing.currency === "exalted") return listing.amount;
  const rate = exaltedPerUnit(panel || undefined, listing.currency);
  if (rate == null || !Number.isFinite(rate)) return null;
  return Math.round(listing.amount * rate * 100) / 100;
}

function compareConverted(a: PriceListing, b: PriceListing): number {
  const aValue = a.convertedAmount;
  const bValue = b.convertedAmount;
  const aMissing = aValue == null || !Number.isFinite(aValue);
  const bMissing = bValue == null || !Number.isFinite(bValue);
  if (aMissing && bMissing) return a.amount - b.amount;
  if (aMissing) return 1;
  if (bMissing) return -1;
  return (aValue as number) - (bValue as number) || a.amount - b.amount;
}

function formatRateTime(value: string): string {
  const stamp = Date.parse(value);
  if (!Number.isFinite(stamp)) return value;
  return new Date(stamp).toLocaleString("zh-TW");
}
