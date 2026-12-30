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

export function rateFromQuotes(wantId: string, quotes: ExchangeQuote[]): number | undefined {
  const best = quotes.find((quote) => quote.want === wantId && quote.have === "exalted") || quotes[0];
  if (!best || !Number.isFinite(best.ratio) || best.ratio <= 0) return undefined;
  if (best.have === "exalted") return best.ratio;
  if (best.want === "exalted" && best.have === wantId) return 1 / best.ratio;
  return undefined;
}

export function buildCurrencyPanel(
  league: string,
  catalog: Catalog,
  quotesByWant: Record<string, ExchangeQuote[]>,
  fetchedAt = new Date().toISOString(),
): CurrencyPanel {
  const exaltedName = catalog.currencyNameById.get("exalted") || "崇高石";
  const divineQuotes = quotesByWant.divine || [];
  const chaosQuotes = quotesByWant.chaos || [];
  const divineInExalted = rateFromQuotes("divine", divineQuotes);
  const chaosInExalted = rateFromQuotes("chaos", chaosQuotes);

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
    const quotes = quotesByWant[id] || [];
    const exaltedPerUnit = rateFromQuotes(id, quotes);
    const best = quotes[0];
    return {
      id,
      name,
      exaltedPerUnit,
      divinePerUnit: exaltedPerUnit != null && divineInExalted ? exaltedPerUnit / divineInExalted : undefined,
      chaosPerUnit: exaltedPerUnit != null && chaosInExalted ? exaltedPerUnit / chaosInExalted : undefined,
      sampleHave: best?.have,
      sampleHaveName: best?.haveName,
      sampleRatio: best?.ratio,
      stock: best?.stock,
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
