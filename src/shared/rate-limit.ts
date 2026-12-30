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

export class RateLimiter {
  private rules: RateRule[] = [];
  private timestamps: number[] = [];
  private blockedUntil = 0;

  updateFromHeaders(headers: Headers): void {
    const rules = parseRateLimitHeader(headers.get("x-rate-limit-ip") || headers.get("x-rate-limit-account"));
    if (rules.length) this.rules = rules;
    const states = parseRateStateHeader(
      headers.get("x-rate-limit-ip-state") || headers.get("x-rate-limit-account-state"),
    );
    const retry = states.reduce((max, state) => Math.max(max, state.activeTimeoutSec || 0), 0);
    if (retry > 0) {
      this.blockedUntil = Math.max(this.blockedUntil, Date.now() + retry * 1000);
    }
  }

  noteRetryAfter(seconds: number): void {
    this.blockedUntil = Math.max(this.blockedUntil, Date.now() + Math.max(seconds, 1) * 1000);
  }

  async waitTurn(maxWaitMs = 120000): Promise<void> {
    const started = Date.now();
    for (;;) {
      const now = Date.now();
      const blockedWait = now < this.blockedUntil ? this.blockedUntil - now : 0;
      const waitMs = blockedWait > 0 ? blockedWait : this.msUntilAllowed(now);
      if (waitMs <= 0) {
        this.timestamps.push(Date.now());
        this.prune(Date.now());
        return;
      }
      if (now - started + waitMs > maxWaitMs) {
        throw new Error("交易站流量限制中，請稍後再查。");
      }
      await sleep(waitMs);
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
