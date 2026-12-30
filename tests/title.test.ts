import { describe, expect, it } from "vitest";
import { shouldDeferUpdateInstall } from "../src/shared/update-guard";
import { titleLooksLikeGame } from "../src/shared/window-title";

const hints = ["流亡黯道", "Path of Exile 2", "Path of Exile"];

describe("titleLooksLikeGame", () => {
  it("matches the Taiwan client title", () => {
    expect(titleLooksLikeGame("流亡黯道 2", hints)).toBe(true);
    expect(titleLooksLikeGame("流亡黯道2", hints)).toBe(true);
  });

  it("matches English client titles", () => {
    expect(titleLooksLikeGame("Path of Exile 2", hints)).toBe(true);
  });

  it("rejects empty or unrelated titles", () => {
    expect(titleLooksLikeGame("", hints)).toBe(false);
    expect(titleLooksLikeGame("記事本", hints)).toBe(false);
  });
});

describe("shouldDeferUpdateInstall", () => {
  it("遊戲還在前景時先不要安裝", () => {
    expect(shouldDeferUpdateInstall(true, 0, 10_000)).toBe(true);
  });

  it("點更新按鈕後前景剛離開遊戲，仍先不要安裝", () => {
    expect(shouldDeferUpdateInstall(false, 9_000, 10_000)).toBe(true);
  });

  it("離開遊戲超過寬限時間後可以安裝", () => {
    expect(shouldDeferUpdateInstall(false, 1_000, 10_000)).toBe(false);
    expect(shouldDeferUpdateInstall(false, 0, 10_000)).toBe(false);
  });
});
