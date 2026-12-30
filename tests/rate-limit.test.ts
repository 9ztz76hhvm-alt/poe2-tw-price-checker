import { describe, expect, it } from "vitest";
import { parseRateLimitHeader, parseRateStateHeader, RateLimiter } from "../src/shared/rate-limit";

describe("台服流量限制標頭", () => {
  it("解析 search 規則", () => {
    const rules = parseRateLimitHeader("5:10:60,15:60:300,30:300:1800,600:21600:3600");
    expect(rules[0]).toEqual({ maxHits: 5, periodSec: 10, timeoutSec: 60 });
    expect(rules).toHaveLength(4);
  });

  it("解析目前用量", () => {
    const state = parseRateStateHeader("1:10:0,1:60:0,1:300:0,1:21600:0");
    expect(state[0].hits).toBe(1);
    expect(state[0].activeTimeoutSec).toBe(0);
  });

  it("流量限制等待過久就停止，不讓畫面一直卡住", async () => {
    const limiter = new RateLimiter();
    limiter.noteRetryAfter(60);
    await expect(limiter.waitTurn(20)).rejects.toThrow("交易站流量限制中");
  });
});
