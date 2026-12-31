export const SMOKE_SEARCH_BUDGET = 16;
export const SMOKE_EXCHANGE_BUDGET = 8;
export const LONG_RATE_WINDOW_SEC = 300;

export function parseRateRules(header) {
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

export function parseRateStates(header) {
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

export function remainingHits(rulesHeader, stateHeader, periodSec) {
  const rule = parseRateRules(rulesHeader).find((entry) => entry.periodSec === periodSec);
  const state = parseRateStates(stateHeader).find((entry) => entry.periodSec === periodSec);
  if (!rule) return Number.POSITIVE_INFINITY;
  return rule.maxHits - (state?.hits || 0);
}

export function longWindowBudgetWaitMs({
  rulesHeader,
  stateHeader,
  budget,
  periodSec = LONG_RATE_WINDOW_SEC,
}) {
  const remaining = remainingHits(rulesHeader, stateHeader, periodSec);
  if (!Number.isFinite(remaining) || remaining >= budget) return 0;
  // A 300s search window that is already near 30/30 makes the next smoke wait
  // the 1800s penalty. Wait out the window once instead of probing again and
  // spending the last remaining hits.
  return (parseRateRules(rulesHeader).find((entry) => entry.periodSec === periodSec)?.periodSec || periodSec) * 1000;
}
