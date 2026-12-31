import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { COMMON_CURRENCY_IDS, TRADE_HOST, USER_AGENT } from "../shared/defaults";
import { buildCatalog } from "../shared/catalog";
import { buildCurrencyPanel, emptyCurrencyPanel } from "../shared/currency";
import { defaultSearchFilters, isGem } from "../shared/filters";
import { parseItemText } from "../shared/parser";
import { buildTradeQuery, currencyIdForItem, tradeSearchUrl } from "../shared/query";
import { buildSellSummary, shouldOfferRelax } from "../shared/sell";
import { buildCheapList } from "../shared/cheap-list";
import { applyConversion, groupAndSortListings } from "../shared/sort";
import { listingsFromFetch, quotesFromExchange } from "../shared/prices";
import { DEFAULT_RATE_WAIT_MS, parseRetryAfterSeconds, RateLimiter } from "../shared/rate-limit";
import type {
  AppSettings,
  Catalog,
  CurrencyPanel,
  ExchangeQuote,
  PriceCheckResult,
  PriceListing,
  SearchFilters,
  SortPreference,
  TradeLeague,
} from "../shared/types";

interface CacheBundle {
  fetchedAt: number;
  items: unknown;
  stats: unknown;
  static: unknown;
  filters: unknown;
  leagues: unknown;
}

export class TradeClient {
  private catalog: Catalog | null = null;
  private leagues: TradeLeague[] = [];
  private currencyCache: { league: string; fetchedAt: number; panel: CurrencyPanel; fetchedIds: Set<string> } | null = null;
  private currencyQueue: Promise<unknown> = Promise.resolve();
  private readonly searchLimit = new RateLimiter();
  private readonly fetchLimit = new RateLimiter();
  private readonly exchangeLimit = new RateLimiter();
  private readonly dataLimit = new RateLimiter();
  private waitListener: ((remainingMs: number) => void) | null = null;
  private smokeReuse = false;
  private maxRateWaitMs = DEFAULT_RATE_WAIT_MS;
  private readonly searchCache = new Map<string, { id: string; total: number; result: string[] }>();
  private readonly fetchCache = new Map<string, PriceListing[]>();
  private readonly exchangeCache = new Map<string, ExchangeQuote[]>();

  constructor(
    private readonly cacheDir: string,
    private getSettings: () => AppSettings,
  ) {}

  setWaitListener(listener: ((remainingMs: number) => void) | null): void {
    this.waitListener = listener;
  }

  enableSmokeReuse(): void {
    this.smokeReuse = true;
  }

  setMaxRateWaitMs(maxWaitMs: number): void {
    this.maxRateWaitMs = Math.max(1000, maxWaitMs);
  }

  getCatalog(): Catalog {
    if (!this.catalog) throw new Error("交易資料尚未載入");
    return this.catalog;
  }

  getLeagues(): TradeLeague[] {
    return this.leagues;
  }

  async ensureData(force = false): Promise<void> {
    mkdirSync(this.cacheDir, { recursive: true });
    const cacheFile = join(this.cacheDir, "trade2-cache.json");
    const maxAgeMs = 12 * 60 * 60 * 1000;
    if (!force && existsSync(cacheFile)) {
      try {
        const cached = JSON.parse(readFileSync(cacheFile, "utf8")) as CacheBundle;
        if (Date.now() - cached.fetchedAt < maxAgeMs) {
          this.applyBundle(cached);
          return;
        }
      } catch {
        // refresh below
      }
    }

    const [items, stats, staticData, filters, leagues] = await Promise.all([
      this.getJson("/api/trade2/data/items"),
      this.getJson("/api/trade2/data/stats"),
      this.getJson("/api/trade2/data/static"),
      this.getJson("/api/trade2/data/filters"),
      this.getJson("/api/trade2/data/leagues?realm=poe2"),
    ]);
    const bundle: CacheBundle = {
      fetchedAt: Date.now(),
      items,
      stats,
      static: staticData,
      filters,
      leagues,
    };
    writeFileSync(cacheFile, JSON.stringify(bundle), "utf8");
    this.applyBundle(bundle);
  }

  async checkClipboardText(
    text: string,
    filters?: SearchFilters,
    options?: { relaxed?: boolean; relaxChanges?: string[] },
  ): Promise<PriceCheckResult> {
    await this.ensureData();
    const catalog = this.getCatalog();
    const settings = this.getSettings();
    const item = parseItemText(text, catalog);
    const notes: string[] = [...item.warnings];
    const league = settings.league || this.leagues[0]?.id || "標準模式";
    const sort = currentSort(settings);
    let activeFilters = filters || defaultSearchFilters(item, settings);
    const relaxed = Boolean(options?.relaxed);
    const relaxChanges = options?.relaxChanges ? [...options.relaxChanges] : [];
    const unmatchedMods = item.mods.filter((mod) => mod.unmatched || !mod.statId).map((mod) => mod.text);

    const currencyId = currencyIdForItem(item, catalog);
    const exchange = currencyId ? await this.lookupExchange(league, currencyId) : [];

    let built = buildTradeQuery(item, catalog, settings, activeFilters);
    let search = await this.search(league, built.body);
    if ((search.total || 0) === 0 && currencyId && activeFilters.status === "securable") {
      activeFilters = { ...activeFilters, status: "available" };
      const fallback = buildTradeQuery(item, catalog, settings, activeFilters);
      search = await this.search(league, fallback.body);
      built = fallback;
      if ((search.total || 0) > 0) {
        notes.push("即刻購買沒有這項通貨的掛單，已改查即刻購買以及面對面交易。");
      }
    }

    const ids = (search.result || []).slice(0, settings.fetchCount);
    const rawListings = ids.length ? await this.fetchListings(search.id, ids, catalog) : [];
    const needed = [...new Set(rawListings.map((listing) => listing.currency).concat(["divine", "chaos", "exalted"]))];
    const currencyPanel = await this.getCurrencyPanel(league, false, needed).catch((error) => {
      notes.push(error instanceof Error ? error.message : "通貨比值暫時讀不到。");
      return this.currencyCache?.panel;
    });
    const arranged = groupAndSortListings(rawListings, sort, currencyPanel);
    if (search.total === 10000) {
      notes.push("交易站回傳的筆數上限為 10000，實際掛單可能更多。");
    }
    if (item.rarity === "currency" && exchange.length) {
      notes.push("通貨以交易所報價為準。物品掛單可能是整組標價，不能直接當成單顆價格。");
    }
    if (unmatchedMods.length) {
      notes.push(`有 ${unmatchedMods.length} 條詞綴還沒對上交易站，這次沒辦法要求它們完全相同。`);
    }
    if (relaxed && relaxChanges.length) {
      notes.push(`已放寬：${relaxChanges.join("；")}`);
    } else if (shouldOfferRelax(search.total || 0, built.usedStats.length, relaxed)) {
      notes.push(
        (search.total || 0) === 0
          ? "市場上沒有一模一樣詞綴的掛單。沒有自動放寬條件。"
          : `一模一樣詞綴的掛單很少，只有 ${search.total} 筆。沒有自動放寬條件。`,
      );
    } else if (activeFilters.searchMode === "base") {
      notes.push("這次只查同底材、同詞綴的魔法裝，物品等級預設不低於這件。");
    } else {
      notes.push("這次只計算同基底、詞綴數值也符合這件物品的掛單。");
    }
    notes.push("掛單預設依通貨分組，各組內由低到高。換算崇高石僅供對照。");

    const sell = buildSellSummary({
      total: search.total || 0,
      listings: arranged.listings,
      groups: arranged.groups,
      exchange,
      itemIsCurrency: item.rarity === "currency",
      itemIsGem: isGem(item),
      junkChaosThreshold: settings.junkChaosThreshold,
      relaxed,
      usedStatCount: built.usedStats.length,
      panel: currencyPanel,
      searchMode: activeFilters.searchMode,
    });

    return {
      ok: true,
      item,
      league,
      total: search.total || 0,
      queryId: search.id,
      tradeUrl: search.id ? tradeSearchUrl(league, search.id) : undefined,
      listings: arranged.listings,
      groups: arranged.groups,
      exchange,
      querySummary: built.summary,
      relaxed,
      relaxChanges,
      unmatchedMods,
      notes,
      filters: activeFilters,
      sort,
      currencyPanel,
      usedStatCount: built.usedStats.length,
      sell,
      cheapList: buildCheapList(arranged.listings, currencyPanel, sell.ignoredOutliers),
    };
  }

  async searchSaved(
    text: string,
    filters: SearchFilters,
    league?: string,
  ): Promise<{
    league: string;
    total: number;
    queryId: string;
    tradeUrl: string;
    listings: PriceListing[];
    lowestText: string;
    lowestExalted: number | null;
    currencyPanel?: CurrencyPanel;
  }> {
    await this.ensureData();
    const catalog = this.getCatalog();
    const settings = this.getSettings();
    const item = parseItemText(text, catalog);
    const resolvedLeague = league || settings.league || this.leagues[0]?.id || "標準模式";
    const built = buildTradeQuery(item, catalog, settings, filters);
    const search = await this.search(resolvedLeague, built.body);
    const ids = (search.result || []).slice(0, settings.fetchCount);
    const rawListings = ids.length ? await this.fetchListings(search.id, ids, catalog) : [];
    const needed = [...new Set(rawListings.map((listing) => listing.currency).concat(["divine", "chaos", "exalted"]))];
    const currencyPanel = await this.getCurrencyPanel(resolvedLeague, false, needed).catch(() => this.currencyCache?.panel);
    const listings = applyConversion(rawListings, currencyPanel);
    const priced = listings
      .filter((listing) => listing.convertedAmount != null && Number.isFinite(listing.convertedAmount))
      .sort((left, right) => (left.convertedAmount || 0) - (right.convertedAmount || 0));
    const lowest = priced[0];
    return {
      league: resolvedLeague,
      total: search.total || 0,
      queryId: search.id,
      tradeUrl: search.id ? tradeSearchUrl(resolvedLeague, search.id) : tradeSearchHome(resolvedLeague),
      listings,
      lowestText: lowest ? `${lowest.amount} ${lowest.currencyName}` : "",
      lowestExalted: lowest?.convertedAmount ?? null,
      currencyPanel,
    };
  }

  async searchForTradeUrl(text: string): Promise<{ url: string; league: string; queryId?: string }> {
    await this.ensureData();
    const catalog = this.getCatalog();
    const settings = this.getSettings();
    const item = parseItemText(text, catalog);
    const league = settings.league || this.leagues[0]?.id || "標準模式";
    const filters = defaultSearchFilters(item, settings);
    const built = buildTradeQuery(item, catalog, settings, filters);
    const search = await this.search(league, built.body);
    if (search.id) return { url: tradeSearchUrl(league, search.id), league, queryId: search.id };
    return { url: tradeSearchHome(league), league };
  }

  async getCurrencyPanel(
    league?: string,
    force = false,
    onlyIds?: string[],
    onProgress?: (panel: CurrencyPanel) => void,
  ): Promise<CurrencyPanel> {
    const run = this.currencyQueue.then(() => this.loadCurrencyPanel(league, force, onlyIds, onProgress));
    this.currencyQueue = run.catch(() => undefined);
    return run;
  }

  private async loadCurrencyPanel(
    league: string | undefined,
    force: boolean,
    onlyIds: string[] | undefined,
    onProgress?: (panel: CurrencyPanel) => void,
  ): Promise<CurrencyPanel> {
    await this.ensureData();
    const catalog = this.getCatalog();
    const settings = this.getSettings();
    const resolved = league || settings.league || this.leagues[0]?.id || "標準模式";
    const maxAgeMs = 5 * 60 * 1000;
    const wanted = (onlyIds && onlyIds.length ? onlyIds : [...COMMON_CURRENCY_IDS]).filter((id) => id !== "exalted");
    if (
      !force &&
      this.currencyCache &&
      this.currencyCache.league === resolved &&
      Date.now() - this.currencyCache.fetchedAt < maxAgeMs &&
      wanted.every((id) => this.currencyCache?.fetchedIds.has(id))
    ) {
      return this.currencyCache.panel;
    }
    const quotesByWant: Record<string, ExchangeQuote[]> = {};
    const previous = this.currencyCache?.league === resolved ? this.currencyCache.panel : undefined;
    const fetchIds = [...new Set(["divine", "chaos", ...wanted])];
    const fetchedIds = new Set(!force && previous ? this.currencyCache?.fetchedIds : []);
    if (previous) {
      for (const rate of previous.rates) {
        if (rate.id === "exalted") continue;
        quotesByWant[rate.id] = rate.sampleRatio
          ? [{
              want: rate.id,
              wantName: rate.name,
              have: rate.sampleHave || "exalted",
              haveName: rate.sampleHaveName || "崇高石",
              ratio: rate.sampleRatio,
              stock: rate.stock,
              account: "",
            }]
          : [];
      }
    }
    for (const id of fetchIds) {
      quotesByWant[id] =
        id === "divine" || id === "chaos"
          ? await this.lookupExchange(resolved, id)
          : await this.lookupExchangeAny(resolved, id);
      fetchedIds.add(id);
      const partial = buildCurrencyPanel(resolved, catalog, quotesByWant);
      this.currencyCache = { league: resolved, fetchedAt: Date.now(), panel: partial, fetchedIds: new Set(fetchedIds) };
      onProgress?.(partial);
    }
    const panel = buildCurrencyPanel(resolved, catalog, quotesByWant);
    this.currencyCache = { league: resolved, fetchedAt: Date.now(), panel, fetchedIds };
    return panel;
  }

  peekCurrencyPanel(): CurrencyPanel | undefined {
    return this.currencyCache?.panel;
  }

  private applyBundle(bundle: CacheBundle): void {
    this.catalog = buildCatalog(
      bundle.items as Parameters<typeof buildCatalog>[0],
      bundle.stats as Parameters<typeof buildCatalog>[1],
      bundle.static as Parameters<typeof buildCatalog>[2],
    );
    const leaguePayload = bundle.leagues as { result?: TradeLeague[] };
    this.leagues = (leaguePayload.result || []).filter((league) => league.realm === "poe2" || !league.realm);
  }

  private async lookupExchange(league: string, wantId: string): Promise<ExchangeQuote[]> {
    const have = wantId === "exalted" ? ["divine"] : ["exalted"];
    const primary = await this.lookupExchangeHave(league, wantId, have);
    if (primary.length) return primary.slice(0, 5);
    return this.lookupExchangeAny(league, wantId);
  }

  private async lookupExchangeAny(league: string, wantId: string): Promise<ExchangeQuote[]> {
    return this.lookupExchangeHave(league, wantId, []);
  }

  private async lookupExchangeHave(league: string, wantId: string, have: string[]): Promise<ExchangeQuote[]> {
    const catalog = this.getCatalog();
    const body = {
      query: {
        status: { option: "any" },
        have,
        want: [wantId],
      },
      sort: { have: "asc" },
      engine: "new",
    };
    const cacheKey = `${league}:${JSON.stringify(body)}`;
    if (this.smokeReuse && this.exchangeCache.has(cacheKey)) {
      return this.exchangeCache.get(cacheKey) || [];
    }
    const json = await this.postJson(
      `/api/trade2/exchange/poe2/${encodeURIComponent(league)}`,
      body,
      this.exchangeLimit,
    );
    const quotes = quotesFromExchange(json.result, catalog, wantId).filter((quote) => quote.have !== wantId);
    if (this.smokeReuse) this.exchangeCache.set(cacheKey, quotes);
    return quotes;
  }

  private async search(league: string, body: Record<string, unknown>) {
    const cacheKey = `${league}:${JSON.stringify(body)}`;
    if (this.smokeReuse && this.searchCache.has(cacheKey)) {
      return this.searchCache.get(cacheKey) as { id: string; total: number; result: string[] };
    }
    const json = (await this.postJson(
      `/api/trade2/search/poe2/${encodeURIComponent(league)}`,
      body,
      this.searchLimit,
    )) as { id: string; total: number; result: string[] };
    if (this.smokeReuse) this.searchCache.set(cacheKey, json);
    return json;
  }

  private async fetchListings(queryId: string, ids: string[], catalog: Catalog) {
    const path = `/api/trade2/fetch/${ids.join(",")}?query=${encodeURIComponent(queryId)}&realm=poe2`;
    if (this.smokeReuse && this.fetchCache.has(path)) {
      return this.fetchCache.get(path) || [];
    }
    const json = await this.getJson(path, this.fetchLimit);
    const listings = listingsFromFetch(json.result || [], catalog);
    if (this.smokeReuse) this.fetchCache.set(path, listings);
    return listings;
  }

  private async getJson(path: string, limiter: RateLimiter = this.dataLimit): Promise<any> {
    return this.request(path, { method: "GET" }, limiter);
  }

  private async postJson(path: string, body: unknown, limiter: RateLimiter): Promise<any> {
    return this.request(
      path,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
      limiter,
    );
  }

  private async request(path: string, init: RequestInit, limiter: RateLimiter): Promise<any> {
    const settings = this.getSettings();
    const started = Date.now();
    for (;;) {
      await limiter.waitTurn(this.maxRateWaitMs, (remainingMs) => this.waitListener?.(remainingMs));
      const headers = new Headers(init.headers);
      headers.set("Accept", "application/json");
      headers.set("User-Agent", USER_AGENT);
      headers.set("Origin", TRADE_HOST);
      headers.set("Referer", `${TRADE_HOST}/trade2`);
      headers.set("X-Requested-With", "XMLHttpRequest");
      if (settings.poesessid) {
        headers.set("Cookie", `POESESSID=${settings.poesessid}`);
      }
      const response = await fetch(`${TRADE_HOST}${path}`, { ...init, headers, signal: AbortSignal.timeout(25000) });
      limiter.updateFromHeaders(response.headers);
      if (response.status === 429) {
        const retry = parseRetryAfterSeconds(response.headers.get("retry-after"));
        limiter.noteRetryAfter(retry > 0 ? retry : 5);
        this.waitListener?.(limiter.remainingMs());
        if (Date.now() - started > this.maxRateWaitMs) {
          throw new Error("交易站流量限制中，請稍後再查。");
        }
        continue;
      }
      const text = await response.text();
      let json: any = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        throw new Error(`交易站回應不是 JSON（HTTP ${response.status}）`);
      }
      if (response.status === 401 || response.status === 403) {
        throw new Error("台服交易站拒絕這次查詢。若之後改為必須登入，請在設定填入 POESESSID。");
      }
      if (!response.ok || json.error) {
        const message = json.error?.message || `交易站錯誤 HTTP ${response.status}`;
        throw new Error(message);
      }
      return json;
    }
  }
}

function currentSort(settings: AppSettings): SortPreference {
  return { view: settings.sortView, key: settings.sortKey, dir: settings.sortDir };
}

function tradeSearchHome(league: string): string {
  return `https://pathofexile.tw/trade2/search/poe2/${encodeURIComponent(league)}`;
}

export { emptyCurrencyPanel };
