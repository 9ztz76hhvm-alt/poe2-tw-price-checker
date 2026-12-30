import type { SearchFilters } from "./types";

export interface ValuableBaseline {
  total: number;
  lowestExalted: number | null;
  lowestText: string;
}

export interface ValuableModRow {
  key: string;
  text: string;
  total: number;
  lowestText: string;
  lowestExalted: number | null;
  countGain: number;
  priceDrop: number;
  explanation: string;
  valuable: boolean;
}

export interface ValuableReport {
  cacheKey: string;
  baseline: ValuableBaseline;
  rows: ValuableModRow[];
  winners: string[];
  summary: string;
  cancelled: boolean;
}

export function checkedMods(filters: SearchFilters): Array<{ key: string; text: string }> {
  return (filters.mods || [])
    .filter((mod) => mod.enabled && mod.statId && !mod.unmatched)
    .map((mod) => ({ key: mod.key, text: mod.text }));
}

export function filtersWithoutMod(filters: SearchFilters, key: string): SearchFilters {
  return {
    ...filters,
    mods: filters.mods.map((mod) => (mod.key === key ? { ...mod, enabled: false } : { ...mod })),
    pseudos: filters.pseudos.map((row) => ({ ...row })),
  };
}

export function valuableCacheKey(itemText: string, league: string, filters: SearchFilters): string {
  const mods = (filters.mods || []).map((mod) => [mod.key, mod.enabled, mod.min ?? null, mod.max ?? null]);
  return JSON.stringify({
    itemText,
    league,
    status: filters.status,
    searchMode: filters.searchMode,
    corrupted: filters.corrupted,
    sockets: filters.runeSockets?.min ?? null,
    mods,
  });
}

export function explainRemoval(total: number, lowestText: string): string {
  const price = lowestText ? `最低 ${lowestText}` : "沒有掛單";
  return `拿掉這條→ ${total} 筆、${price}`;
}

export function rankValuableMods(baseline: ValuableBaseline, rows: Array<Omit<ValuableModRow, "valuable" | "countGain" | "priceDrop" | "explanation">>): ValuableModRow[] {
  const scored = rows.map((row) => {
    const countGain = row.total - baseline.total;
    const priceDrop =
      baseline.lowestExalted != null && row.lowestExalted != null
        ? Math.max(0, baseline.lowestExalted - row.lowestExalted)
        : baseline.lowestExalted == null && row.lowestExalted != null
          ? row.lowestExalted
          : 0;
    return {
      ...row,
      countGain,
      priceDrop,
      explanation: explainRemoval(row.total, row.lowestText),
      valuable: false,
    };
  });
  const bestCount = Math.max(0, ...scored.map((row) => row.countGain));
  const bestDrop = Math.max(0, ...scored.map((row) => row.priceDrop));
  if (bestCount <= 0 && bestDrop <= 0) return scored;
  return scored.map((row) => ({
    ...row,
    valuable: (bestCount > 0 && row.countGain === bestCount) || (bestCount <= 0 && row.priceDrop === bestDrop && bestDrop > 0),
  }));
}

export function valuableSummary(rows: ValuableModRow[]): string {
  const winners = rows.filter((row) => row.valuable);
  if (!winners.length) return "拿掉任何一條，筆數和最低價都沒有明顯變化。";
  if (winners.length === 1) return `最值錢的是「${winners[0].text}」。${winners[0].explanation}`;
  return `最值錢的是 ${winners.map((row) => `「${row.text}」`).join("、")}。`;
}
