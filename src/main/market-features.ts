import { randomUUID } from "node:crypto";
import {
  checkedMods,
  filtersWithoutMod,
  rankValuableMods,
  valuableCacheKey,
  valuableSummary,
  type ValuableReport,
} from "../shared/valuable";
import {
  WATCH_LIMIT,
  clampWatchIntervalMin,
  defaultWatchTarget,
  matchingListingIds,
  sellWatchAlertText,
  sellWatchSuggestionText,
  staggerDelayMs,
  unseenWatchHits,
  watchExpired,
  watchExpiryIso,
  type PriceWatch,
  type WatchHit,
  type WatchKind,
} from "../shared/watches";
import { suggestSellFromListings, undercutPrice } from "../shared/sell";
import type { PriceCheckResult, SearchFilters } from "../shared/types";
import { logLine } from "./log";
import type { TradeClient } from "./trade-client";
import { loadValuableCache, saveValuableCache } from "./valuable-cache";
import { loadWatches, saveWatches, type WatchFile } from "./watch-store";

export interface ValuableProgress {
  running: boolean;
  cancelled: boolean;
  done: number;
  total: number;
  message: string;
  report?: ValuableReport | null;
}

export interface WatchAlert {
  watchId: string;
  itemName: string;
  priceText: string;
  seller: string;
  tradeUrl: string;
  text: string;
}

interface FeatureDeps {
  userData: () => string;
  trade: () => TradeClient;
  lastResult: () => PriceCheckResult | null;
  lastItemText: () => string;
  onValuableProgress: (progress: ValuableProgress) => void;
  onWatchAlert: (alert: WatchAlert) => void;
  onWatchesChanged: (file: WatchFile) => void;
  smokeMode: boolean;
  captureMode: boolean;
}

export class MarketFeatures {
  private valuableCancel = false;
  private valuableRunning = false;
  private valuableCache: Record<string, ValuableReport> = {};
  private watches: WatchFile = { intervalMin: 5, pausedReason: "", watches: [] };
  private pollTimer: NodeJS.Timeout | null = null;
  private polling = false;

  constructor(private readonly deps: FeatureDeps) {}

  start(): void {
    this.valuableCache = loadValuableCache(this.deps.userData());
    this.watches = loadWatches(this.deps.userData());
    this.watches.intervalMin = clampWatchIntervalMin(this.watches.intervalMin);
    this.dropExpired();
    if (!this.deps.smokeMode && !this.deps.captureMode) this.schedulePoll(8_000);
  }

  stop(): void {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  watchState(): WatchFile {
    return this.watches;
  }

  cachedValuable(): ValuableReport | null {
    const result = this.deps.lastResult();
    const text = this.deps.lastItemText();
    if (!result || !text) return null;
    return this.valuableCache[valuableCacheKey(text, result.league, result.filters)] || null;
  }

  cancelValuable(): void {
    this.valuableCancel = true;
  }

  async runValuable(): Promise<ValuableReport> {
    const result = this.deps.lastResult();
    const text = this.deps.lastItemText();
    if (!result || !text) throw new Error("請先查一件物品，再看最值錢的詞。");
    const cacheKey = valuableCacheKey(text, result.league, result.filters);
    const cached = this.valuableCache[cacheKey];
    if (cached && !cached.cancelled) {
      this.deps.onValuableProgress({
        running: false,
        cancelled: false,
        done: cached.rows.length,
        total: cached.rows.length,
        message: "已用這件物品上次的結果。",
        report: cached,
      });
      return cached;
    }
    if (this.valuableRunning) throw new Error("最值錢的詞還在查，請稍候或取消。");
    const mods = checkedMods(result.filters);
    if (!mods.length) throw new Error("目前沒有勾選的詞綴可比。");
    this.valuableRunning = true;
    this.valuableCancel = false;
    const baselineListing = [...(result.listings || [])]
      .filter((listing) => listing.convertedAmount != null)
      .sort((left, right) => (left.convertedAmount || 0) - (right.convertedAmount || 0))[0];
    const baseline = {
      total: result.total || 0,
      lowestExalted: baselineListing?.convertedAmount ?? null,
      lowestText: result.sell?.lowestText || "",
    };
    const rows: Array<{ key: string; text: string; total: number; lowestText: string; lowestExalted: number | null }> = [];
    try {
      for (let index = 0; index < mods.length; index += 1) {
        if (this.valuableCancel) break;
        const mod = mods[index];
        this.deps.onValuableProgress({
          running: true,
          cancelled: false,
          done: index,
          total: mods.length,
          message: `正在查第 ${index + 1} / ${mods.length} 條：拿掉「${mod.text}」`,
        });
        const found = await this.deps.trade().searchSaved(text, filtersWithoutMod(result.filters, mod.key), result.league);
        rows.push({
          key: mod.key,
          text: mod.text,
          total: found.total,
          lowestText: found.lowestText,
          lowestExalted: found.lowestExalted,
        });
      }
      const ranked = rankValuableMods(baseline, rows);
      const report: ValuableReport = {
        cacheKey,
        baseline,
        rows: ranked,
        winners: ranked.filter((row) => row.valuable).map((row) => row.text),
        summary: this.valuableCancel ? "已取消。下面是已經查完的詞綴。" : valuableSummary(ranked),
        cancelled: this.valuableCancel,
      };
      if (!report.cancelled) {
        this.valuableCache[cacheKey] = report;
        saveValuableCache(this.deps.userData(), this.valuableCache);
      }
      this.deps.onValuableProgress({
        running: false,
        cancelled: report.cancelled,
        done: rows.length,
        total: mods.length,
        message: report.summary,
        report,
      });
      return report;
    } finally {
      this.valuableRunning = false;
    }
  }

  async addSellWatch(): Promise<PriceWatch> {
    const result = this.deps.lastResult();
    const amount = Number(result?.sell?.suggestedAmount);
    const currency = result?.sell?.suggestedCurrency || "";
    const currencyName = result?.sell?.suggestedCurrencyName || currency;
    if (!Number.isFinite(amount) || amount <= 0 || !currency) throw new Error("還沒有可複製的建議價。");
    return this.addWatch({ kind: "sell", amount, currency, currencyName });
  }

  async addWatch(input?: { kind?: WatchKind; amount?: number; currency?: string; currencyName?: string }): Promise<PriceWatch> {
    const result = this.deps.lastResult();
    const text = this.deps.lastItemText();
    if (!result || !text) throw new Error("請先查一件物品，再加入提醒。");
    this.dropExpired();
    if (this.watches.watches.length >= WATCH_LIMIT) throw new Error(`最多只能同時提醒 ${WATCH_LIMIT} 件物品。`);
    const kind: WatchKind = input?.kind === "sell" ? "sell" : "buy";
    const cheapest = [...(result.listings || [])]
      .filter((listing) => listing.convertedAmount != null)
      .sort((left, right) => (left.convertedAmount || 0) - (right.convertedAmount || 0))[0];
    const fallback = kind === "sell"
      ? {
          amount: Number(result.sell?.suggestedAmount) || 1,
          currency: result.sell?.suggestedCurrency || "exalted",
          currencyName: result.sell?.suggestedCurrencyName || "崇高石",
        }
      : defaultWatchTarget(
          result.sell?.lowestAmount ?? cheapest?.amount,
          result.sell?.headlineCurrency || cheapest?.currency || "exalted",
          result.sell?.headlineCurrencyName || cheapest?.currencyName || "崇高石",
        );
    const targetAmount = Number(input?.amount);
    const amount = Number.isFinite(targetAmount) && targetAmount > 0 ? targetAmount : fallback.amount;
    const currency = input?.currency || fallback.currency;
    const currencyName = input?.currencyName || fallback.currencyName;
    const found = await this.deps.trade().searchSaved(text, result.filters, result.league);
    const createdAt = new Date().toISOString();
    const watch: PriceWatch = {
      id: randomUUID(),
      kind,
      createdAt,
      expiresAt: watchExpiryIso(createdAt),
      itemText: text,
      itemName: result.item.displayName || result.item.name || "物品",
      league: result.league,
      filters: cloneFilters(result.filters),
      targetAmount: amount,
      targetCurrency: currency,
      targetCurrencyName: currencyName,
      paused: false,
      seenIds: matchingListingIds(found.listings, { kind, targetAmount: amount, targetCurrency: currency }, found.currencyPanel),
      lastCheckedAt: new Date().toISOString(),
      lastError: "",
      lastHitText: "",
    };
    this.watches.watches.push(watch);
    this.persistWatches();
    return watch;
  }

  updateWatch(id: string, patch: Partial<Pick<PriceWatch, "targetAmount" | "targetCurrency" | "targetCurrencyName" | "paused">>): PriceWatch {
    const watch = this.watches.watches.find((row) => row.id === id);
    if (!watch) throw new Error("找不到這筆提醒。");
    if (patch.targetAmount != null) {
      const amount = Number(patch.targetAmount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("目標價要大於 0。");
      watch.targetAmount = amount;
    }
    if (patch.targetCurrency) watch.targetCurrency = patch.targetCurrency;
    if (patch.targetCurrencyName) watch.targetCurrencyName = patch.targetCurrencyName;
    if (patch.paused != null) watch.paused = Boolean(patch.paused);
    this.persistWatches();
    return watch;
  }

  deleteWatch(id: string): void {
    this.watches.watches = this.watches.watches.filter((row) => row.id !== id);
    this.persistWatches();
  }

  setIntervalMin(value: number): WatchFile {
    this.watches.intervalMin = clampWatchIntervalMin(value);
    this.persistWatches();
    return this.watches;
  }

  resumePolling(): WatchFile {
    this.watches.pausedReason = "";
    this.persistWatches();
    this.schedulePoll(1_000);
    return this.watches;
  }

  async checkWatchNow(id: string): Promise<WatchHit[]> {
    const watch = this.watches.watches.find((row) => row.id === id);
    if (!watch) throw new Error("找不到這筆提醒。");
    return this.pollOne(watch, true);
  }

  private dropExpired(): void {
    const kept = this.watches.watches.filter((watch) => !watchExpired(watch));
    if (kept.length === this.watches.watches.length) return;
    this.watches.watches = kept;
    this.persistWatches();
  }

  private persistWatches(): void {
    this.watches = saveWatches(this.deps.userData(), this.watches);
    this.deps.onWatchesChanged(this.watches);
  }

  private schedulePoll(delayMs: number): void {
    if (this.deps.smokeMode || this.deps.captureMode) return;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = setTimeout(() => {
      void this.pollAll();
    }, delayMs);
  }

  private async pollAll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      this.dropExpired();
      if (this.watches.pausedReason) return;
      const active = this.watches.watches.filter((watch) => !watch.paused);
      for (let index = 0; index < active.length; index += 1) {
        if (index) await delay(staggerDelayMs(1));
        if (this.watches.pausedReason) break;
        await this.pollOne(active[index], false);
      }
    } finally {
      this.polling = false;
      this.schedulePoll(clampWatchIntervalMin(this.watches.intervalMin) * 60_000);
    }
  }

  private async pollOne(watch: PriceWatch, manual: boolean): Promise<WatchHit[]> {
    try {
      const found = await this.deps.trade().searchSaved(watch.itemText, watch.filters, watch.league);
      const hits = unseenWatchHits(found.listings, watch, found.currencyPanel);
      watch.lastCheckedAt = new Date().toISOString();
      watch.lastError = "";
      for (const listing of found.listings) {
        const id = listing.id || "";
        if (id && !watch.seenIds.includes(id)) {
          // Keep previously alerted and currently matching ids so the same listing does not toast twice.
        }
      }
      const matched = matchingListingIds(found.listings, watch, found.currencyPanel);
      for (const id of matched) {
        if (!watch.seenIds.includes(id)) watch.seenIds.push(id);
      }
      if (hits.length) {
        const hit = hits[0];
        const suggestion = watch.kind === "sell" ? suggestSellFromListings(found.listings, found.currencyPanel) : null;
        const text = watch.kind === "sell"
          ? sellWatchAlertText(hit, sellWatchSuggestionText(hit, suggestion, undercutPrice(hit.amount)))
          : `${watch.itemName} 降到 ${hit.text}，賣家 ${hit.seller || "未顯示"}`;
        watch.lastHitText = text;
        this.deps.onWatchAlert({
          watchId: watch.id,
          itemName: watch.itemName,
          priceText: hit.text,
          seller: hit.seller,
          tradeUrl: found.tradeUrl,
          text,
        });
      }
      this.persistWatches();
      return hits;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      watch.lastError = message;
      watch.lastCheckedAt = new Date().toISOString();
      this.watches.pausedReason = `交易站暫時出錯，已暫停提醒檢查：${message}`;
      this.persistWatches();
      logLine("降價提醒暫停", message);
      if (manual) throw error;
      return [];
    }
  }
}

function cloneFilters(filters: SearchFilters): SearchFilters {
  return JSON.parse(JSON.stringify(filters)) as SearchFilters;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
