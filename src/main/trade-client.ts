import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { TRADE_HOST, USER_AGENT } from "../shared/defaults";
import { buildCatalog } from "../shared/catalog";
import { parseItemText } from "../shared/parser";
import { buildTradeQuery, currencyIdForItem, relaxQuery, tradeSearchUrl } from "../shared/query";
import { groupPrices, listingsFromFetch, quotesFromExchange } from "../shared/prices";
import { RateLimiter } from "../shared/rate-limit";
import type {
  AppSettings,
  Catalog,
  PriceCheckResult,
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
  private readonly searchLimit = new RateLimiter();
  private readonly fetchLimit = new RateLimiter();
  private readonly exchangeLimit = new RateLimiter();
  private readonly dataLimit = new RateLimiter();

  constructor(
    private readonly cacheDir: string,
    private getSettings: () => AppSettings,
  ) {}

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

  async checkClipboardText(text: string): Promise<PriceCheckResult> {
    await this.ensureData();
    const catalog = this.getCatalog();
    const settings = this.getSettings();
    const item = parseItemText(text, catalog);
    const notes: string[] = [...item.warnings];
    const league = settings.league || this.leagues[0]?.id || "標準模式";

    const currencyId = currencyIdForItem(item, catalog);
    const exchange = currencyId ? await this.lookupExchange(league, currencyId) : [];

    let built = buildTradeQuery(item, catalog, settings);
    let search = await this.search(league, built.body);
    let relaxed = false;
    if ((search.total || 0) === 0 && built.usedStats.length > 0) {
      built = relaxQuery(built);
      search = await this.search(league, built.body);
      relaxed = true;
      notes.push("原本的詞綴條件沒有掛單，已改查同基底。");
    }
    if ((search.total || 0) === 0 && currencyId && settings.status === "securable") {
      const fallback = buildTradeQuery(item, catalog, { ...settings, status: "available" });
      search = await this.search(league, fallback.body);
      built = fallback;
      if ((search.total || 0) > 0) {
        notes.push("即刻購買沒有這項通貨的掛單，已改查即刻購買以及面對面交易。");
      }
    }

    const ids = (search.result || []).slice(0, settings.fetchCount);
    const listings = ids.length ? await this.fetchListings(search.id, ids, catalog) : [];
    if (search.total === 10000) {
      notes.push("交易站回傳的筆數上限為 10000，實際掛單可能更多。");
    }
    if (item.rarity === "currency" && exchange.length) {
      notes.push("通貨以交易所報價為準。物品掛單可能是整組標價，不能直接當成單顆價格。");
    }

    return {
      ok: true,
      item,
      league,
      total: search.total || 0,
      queryId: search.id,
      tradeUrl: search.id ? tradeSearchUrl(league, search.id) : undefined,
      listings,
      groups: groupPrices(listings),
      exchange,
      querySummary: built.summary,
      relaxed,
      notes,
    };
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

  private async lookupExchange(league: string, wantId: string) {
    const settings = this.getSettings();
    const catalog = this.getCatalog();
    const have = wantId === "exalted" ? "divine" : "exalted";
    const body = {
      query: {
        status: { option: settings.status === "securable" ? "online" : settings.status },
        have: [have],
        want: [wantId],
      },
      sort: { have: "asc" },
      engine: "new",
    };
    const json = await this.postJson(
      `/api/trade2/exchange/poe2/${encodeURIComponent(league)}`,
      body,
      this.exchangeLimit,
    );
    return quotesFromExchange(json.result, catalog, wantId).slice(0, 5);
  }

  private async search(league: string, body: Record<string, unknown>) {
    return this.postJson(
      `/api/trade2/search/poe2/${encodeURIComponent(league)}`,
      body,
      this.searchLimit,
    ) as Promise<{ id: string; total: number; result: string[] }>;
  }

  private async fetchListings(queryId: string, ids: string[], catalog: Catalog) {
    const path = `/api/trade2/fetch/${ids.join(",")}?query=${encodeURIComponent(queryId)}&realm=poe2`;
    const json = await this.getJson(path, this.fetchLimit);
    return listingsFromFetch(json.result || [], catalog);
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
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await limiter.waitTurn();
      const headers = new Headers(init.headers);
      headers.set("Accept", "application/json");
      headers.set("User-Agent", USER_AGENT);
      headers.set("Origin", TRADE_HOST);
      headers.set("Referer", `${TRADE_HOST}/trade2`);
      headers.set("X-Requested-With", "XMLHttpRequest");
      if (settings.poesessid) {
        headers.set("Cookie", `POESESSID=${settings.poesessid}`);
      }
      const response = await fetch(`${TRADE_HOST}${path}`, { ...init, headers });
      limiter.updateFromHeaders(response.headers);
      if (response.status === 429) {
        const retry = Number(response.headers.get("retry-after") || "5");
        limiter.noteRetryAfter(Number.isFinite(retry) ? retry : 5);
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
    throw new Error("交易站流量限制中，請稍後再查。");
  }
}
