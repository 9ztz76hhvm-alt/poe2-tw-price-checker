import { COMMON_CURRENCY_IDS } from "./defaults";
import type { Catalog, CurrencyPanel, CurrencyRate, ExchangeQuote } from "./types";

export const CURRENCY_PANEL_NOTE =
  "比值來自台服交易站通貨交易所（pathofexile.tw/trade2/exchange）當下最低賣價，不是遊戲內通貨交易所的成交行情。台服遊戲內通貨交易所沒有公開、免登入的資料來源。";

export function emptyCurrencyPanel(league: string, catalog?: Catalog): CurrencyPanel {
  return {
    league,
    fetchedAt: new Date().toISOString(),
    unit: "exalted",
    unitName: catalog?.currencyNameById.get("exalted") || "崇高石",
    rates: [],
    source: "trade2-exchange",
    sourceNote: CURRENCY_PANEL_NOTE,
  };
}

export function quoteExaltedValue(quote: ExchangeQuote, rates: Map<string, number>): number | undefined {
  if (!quote || quote.have === quote.want) return undefined;
  if (!Number.isFinite(quote.ratio) || quote.ratio <= 0) return undefined;
  if (quote.have === "exalted") return quote.ratio;
  const haveRate = rates.get(quote.have);
  if (haveRate == null || !Number.isFinite(haveRate) || haveRate <= 0) return undefined;
  return quote.ratio * haveRate;
}

export function bestConvertedQuote(
  wantId: string,
  quotes: ExchangeQuote[],
  rates: Map<string, number>,
): { quote: ExchangeQuote; exaltedPerUnit: number } | undefined {
  let best: { quote: ExchangeQuote; exaltedPerUnit: number } | undefined;
  for (const quote of quotes) {
    if (quote.want !== wantId) continue;
    const exaltedPerUnit = quoteExaltedValue(quote, rates);
    if (exaltedPerUnit == null || !Number.isFinite(exaltedPerUnit) || exaltedPerUnit <= 0) continue;
    if (!best || exaltedPerUnit < best.exaltedPerUnit) best = { quote, exaltedPerUnit };
  }
  return best;
}

export function rateFromQuotes(wantId: string, quotes: ExchangeQuote[]): number | undefined {
  return bestConvertedQuote(wantId, quotes, new Map([["exalted", 1]]))?.exaltedPerUnit;
}

function resolveRates(quotesByWant: Record<string, ExchangeQuote[]>): Map<string, { quote?: ExchangeQuote; exaltedPerUnit: number }> {
  const known = new Map<string, number>([["exalted", 1]]);
  const resolved = new Map<string, { quote?: ExchangeQuote; exaltedPerUnit: number }>([
    ["exalted", { exaltedPerUnit: 1 }],
  ]);

  const absorb = (id: string) => {
    if (resolved.has(id)) return false;
    const best = bestConvertedQuote(id, quotesByWant[id] || [], known);
    if (!best) return false;
    known.set(id, best.exaltedPerUnit);
    resolved.set(id, best);
    return true;
  };

  absorb("divine");
  absorb("chaos");
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of COMMON_CURRENCY_IDS) {
      if (absorb(id)) changed = true;
    }
  }
  return resolved;
}

export function buildCurrencyPanel(
  league: string,
  catalog: Catalog,
  quotesByWant: Record<string, ExchangeQuote[]>,
  fetchedAt = new Date().toISOString(),
): CurrencyPanel {
  const exaltedName = catalog.currencyNameById.get("exalted") || "崇高石";
  const resolved = resolveRates(quotesByWant);
  const divineInExalted = resolved.get("divine")?.exaltedPerUnit;
  const chaosInExalted = resolved.get("chaos")?.exaltedPerUnit;

  const rates: CurrencyRate[] = COMMON_CURRENCY_IDS.map((id) => {
    const name = catalog.currencyNameById.get(id) || id;
    if (id === "exalted") {
      return {
        id,
        name,
        exaltedPerUnit: 1,
        divinePerUnit: divineInExalted ? 1 / divineInExalted : undefined,
        chaosPerUnit: chaosInExalted ? 1 / chaosInExalted : undefined,
      };
    }
    const best = resolved.get(id);
    const exaltedPerUnit = best?.exaltedPerUnit;
    return {
      id,
      name,
      exaltedPerUnit,
      divinePerUnit: exaltedPerUnit != null && divineInExalted ? exaltedPerUnit / divineInExalted : undefined,
      chaosPerUnit: exaltedPerUnit != null && chaosInExalted ? exaltedPerUnit / chaosInExalted : undefined,
      sampleHave: best?.quote?.have,
      sampleHaveName: best?.quote?.haveName,
      sampleRatio: best?.quote?.ratio,
      stock: best?.quote?.stock,
      missing: exaltedPerUnit == null,
    };
  });

  return {
    league,
    fetchedAt,
    unit: "exalted",
    unitName: exaltedName,
    rates,
    source: "trade2-exchange",
    sourceNote: CURRENCY_PANEL_NOTE,
  };
}

export function exaltedPerUnit(panel: CurrencyPanel | undefined, currency: string): number | undefined {
  if (currency === "exalted") return 1;
  return panel?.rates.find((rate) => rate.id === currency)?.exaltedPerUnit;
}
