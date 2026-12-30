import { describe, expect, it } from "vitest";
import {
  parseRateLimitHeader,
  parseRateStateHeader,
  parseRetryAfterSeconds,
  RateLimiter,
  rateLimitWaitMessage,
  waitMsFromRateHeaders,
} from "../src/shared/rate-limit";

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

  it("解析 Retry-After 秒數", () => {
    expect(parseRetryAfterSeconds("60")).toBe(60);
    expect(parseRetryAfterSeconds(null)).toBe(0);
  });

  it("流量限制等待過久就停止，不讓畫面一直卡住", async () => {
    const limiter = new RateLimiter();
    limiter.noteRetryAfter(60);
    await expect(limiter.waitTurn(20)).rejects.toThrow("交易站流量限制中");
  });

  it("冷卻期間會等到可以再查，並回報剩餘秒數", async () => {
    const limiter = new RateLimiter();
    limiter.noteRetryAfter(1);
    const waits: number[] = [];
    const started = Date.now();
    await limiter.waitTurn(5000, (remainingMs) => waits.push(remainingMs));
    expect(Date.now() - started).toBeGreaterThanOrEqual(900);
    expect(waits.length).toBeGreaterThan(0);
    expect(rateLimitWaitMessage(waits[0])).toMatch(/秒後自動重查/);
  });

  it("達到標頭上限時要等該規則的限制時間", () => {
    const headers = new Headers({
      "x-rate-limit-ip": "5:10:60,15:60:300",
      "x-rate-limit-ip-state": "5:10:0,12:60:0",
      "retry-after": "60",
    });
    expect(waitMsFromRateHeaders(headers)).toBe(60000);
  });

  it("本機計數不會超過標頭允許的次數", async () => {
    const limiter = new RateLimiter();
    limiter.updateFromHeaders(
      new Headers({
        "x-rate-limit-ip": "2:10:60",
        "x-rate-limit-ip-state": "0:10:0",
      }),
    );
    await limiter.waitTurn(1000);
    await limiter.waitTurn(1000);
    const started = Date.now();
    await limiter.waitTurn(15000);
    expect(Date.now() - started).toBeGreaterThanOrEqual(8000);
  }, 20000);
});
