import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadWatches, saveWatches } from "../src/main/watch-store";
import type { PriceWatch } from "../src/shared/watches";

describe("提醒清單保存", () => {
  it("重開後仍讀得到提醒", () => {
    const dir = mkdtempSync(join(tmpdir(), "poe2-watches-"));
    const watch = {
      id: "w1",
      kind: "sell",
      createdAt: new Date().toISOString(),
      itemText: "戒指",
      itemName: "金光戒指",
      league: "瓦爾克拉斯征服者",
      filters: { mods: [], pseudos: [] },
      targetAmount: 4,
      targetCurrency: "chaos",
      targetCurrencyName: "混沌石",
      paused: false,
      seenIds: ["abc"],
      lastCheckedAt: "",
      lastError: "",
      lastHitText: "",
    } as unknown as PriceWatch;
    saveWatches(dir, { intervalMin: 5, pausedReason: "", watches: [watch] });
    const loaded = loadWatches(dir);
    expect(loaded.watches).toHaveLength(1);
    expect(loaded.watches[0].itemName).toBe("金光戒指");
    expect(loaded.watches[0].seenIds).toEqual(["abc"]);
  });
});
