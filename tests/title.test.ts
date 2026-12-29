import { describe, expect, it } from "vitest";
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
