import { describe, expect, it } from "vitest";
import {
  SMOKE_EXCHANGE_BUDGET,
  SMOKE_SEARCH_BUDGET,
  longWindowBudgetWaitMs,
  remainingHits,
} from "../scripts/smoke-rate-limit.mjs";

describe("煙霧測試流量預算", () => {
  it("300 秒搜尋窗還剩不到一次完整煙霧測試的次數時要先等", () => {
    const rules = "5:10:60,15:60:300,30:300:1800,600:21600:3600";
    expect(remainingHits(rules, "1:10:0,7:60:0,26:300:0,26:21600:0", 300)).toBe(4);
    expect(4).toBeLessThan(SMOKE_SEARCH_BUDGET);
    expect(
      longWindowBudgetWaitMs({
        rulesHeader: rules,
        stateHeader: "1:10:0,7:60:0,26:300:0,26:21600:0",
        budget: SMOKE_SEARCH_BUDGET,
      }),
    ).toBe(300000);
  });

  it("300 秒窗還夠一次煙霧測試時不用為預算等待", () => {
    const rules = "5:10:60,15:60:300,30:300:1800,600:21600:3600";
    expect(remainingHits(rules, "1:10:0,1:60:0,8:300:0,8:21600:0", 300)).toBe(22);
    expect(
      longWindowBudgetWaitMs({
        rulesHeader: rules,
        stateHeader: "1:10:0,1:60:0,8:300:0,8:21600:0",
        budget: SMOKE_SEARCH_BUDGET,
      }),
    ).toBe(0);
  });

  it("交易所 300 秒窗也保留一次煙霧測試的次數", () => {
    const rules = "5:15:60,10:90:300,30:300:1800";
    expect(remainingHits(rules, "1:15:0,2:90:0,24:300:0", 300)).toBe(6);
    expect(6).toBeLessThan(SMOKE_EXCHANGE_BUDGET);
    expect(
      longWindowBudgetWaitMs({
        rulesHeader: rules,
        stateHeader: "1:15:0,2:90:0,24:300:0",
        budget: SMOKE_EXCHANGE_BUDGET,
      }),
    ).toBe(300000);
  });
});
