export interface RateRule {
  maxHits: number;
  periodSec: number;
  timeoutSec: number;
}

export interface RateState {
  hits: number;
  periodSec: number;
  activeTimeoutSec: number;
}

export const DEFAULT_RATE_WAIT_MS = 60 * 60 * 1000;

export function parseRateLimitHeader(header: string | null | undefined): RateRule[] {
  if (!header) return [];
  return header
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [maxHits, periodSec, timeoutSec] = part.split(":").map(Number);
      return { maxHits, periodSec, timeoutSec };
    })
    .filter((rule) => rule.maxHits > 0 && rule.periodSec > 0);
}

export function parseRateStateHeader(header: string | null | undefined): RateState[] {
  if (!header) return [];
  return header
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [hits, periodSec, activeTimeoutSec] = part.split(":").map(Number);
      return { hits, periodSec, activeTimeoutSec };
    });
}

export function parseRetryAfterSeconds(header: string | null | undefined, now = Date.now()): number {
  if (!header) return 0;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) return seconds;
  const stamp = Date.parse(header);
  if (!Number.isFinite(stamp)) return 0;
  return Math.max(0, (stamp - now) / 1000);
}

export function rateLimitWaitMessage(remainingMs: number): string {
  const seconds = Math.max(1, Math.ceil(remainingMs / 1000));
  return `市集流量限制中，${seconds} 秒後自動重查…`;
}

export function waitMsFromRateHeaders(headers: Headers, now = Date.now()): number {
  const retry = parseRetryAfterSeconds(headers.get("retry-after"), now);
  const states = [
    ...parseRateStateHeader(headers.get("x-rate-limit-ip-state")),
    ...parseRateStateHeader(headers.get("x-rate-limit-account-state")),
  ];
  const rules = [
    ...parseRateLimitHeader(headers.get("x-rate-limit-ip")),
    ...parseRateLimitHeader(headers.get("x-rate-limit-account")),
  ];
  let waitSec = retry;
  for (const state of states) {
    waitSec = Math.max(waitSec, state.activeTimeoutSec || 0);
  }
  for (const rule of rules) {
    const state = states.find((entry) => entry.periodSec === rule.periodSec);
    if (state && state.hits >= rule.maxHits) {
      waitSec = Math.max(waitSec, state.activeTimeoutSec || rule.timeoutSec || rule.periodSec);
    }
  }
  return Math.max(0, Math.ceil(waitSec * 1000));
}

export class RateLimiter {
  private rules: RateRule[] = [];
  private timestamps: number[] = [];
  private blockedUntil = 0;

  updateFromHeaders(headers: Headers): void {
    const rules = [
      ...parseRateLimitHeader(headers.get("x-rate-limit-ip")),
      ...parseRateLimitHeader(headers.get("x-rate-limit-account")),
    ];
    if (rules.length) this.rules = rules;
    const states = [
      ...parseRateStateHeader(headers.get("x-rate-limit-ip-state")),
      ...parseRateStateHeader(headers.get("x-rate-limit-account-state")),
    ];
    const retry = states.reduce((max, state) => Math.max(max, state.activeTimeoutSec || 0), 0);
    if (retry > 0) {
      this.blockedUntil = Math.max(this.blockedUntil, Date.now() + retry * 1000);
    }
    for (const rule of this.rules) {
      const state = states.find((entry) => entry.periodSec === rule.periodSec);
      if (state && state.hits >= rule.maxHits) {
        const timeoutSec = state.activeTimeoutSec || rule.timeoutSec || rule.periodSec;
        this.blockedUntil = Math.max(this.blockedUntil, Date.now() + timeoutSec * 1000);
      }
    }
  }

  noteRetryAfter(seconds: number): void {
    this.blockedUntil = Math.max(this.blockedUntil, Date.now() + Math.max(seconds, 1) * 1000);
  }

  remainingMs(now = Date.now()): number {
    const blockedWait = now < this.blockedUntil ? this.blockedUntil - now : 0;
    return Math.max(blockedWait, this.msUntilAllowed(now));
  }

  async waitTurn(maxWaitMs = DEFAULT_RATE_WAIT_MS, onWait?: (remainingMs: number) => void): Promise<void> {
    const started = Date.now();
    for (;;) {
      const now = Date.now();
      const waitMs = this.remainingMs(now);
      if (waitMs <= 0) {
        this.timestamps.push(Date.now());
        this.prune(Date.now());
        return;
      }
      if (now - started + waitMs > maxWaitMs) {
        throw new Error("交易站流量限制中，請稍後再查。");
      }
      onWait?.(waitMs);
      await sleep(Math.min(waitMs, 1000));
    }
  }

  private msUntilAllowed(now: number): number {
    this.prune(now);
    let wait = 0;
    for (const rule of this.rules) {
      const windowStart = now - rule.periodSec * 1000;
      const hits = this.timestamps.filter((stamp) => stamp >= windowStart);
      if (hits.length >= rule.maxHits) {
        const oldest = hits[0];
        wait = Math.max(wait, oldest + rule.periodSec * 1000 - now + 25);
      }
    }
    return wait;
  }

  private prune(now: number): void {
    const longest = this.rules.reduce((max, rule) => Math.max(max, rule.periodSec), 60);
    const cutoff = now - longest * 1000;
    this.timestamps = this.timestamps.filter((stamp) => stamp >= cutoff);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
