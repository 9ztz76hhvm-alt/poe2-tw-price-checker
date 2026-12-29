import { describe, expect, it } from "vitest";
import { shouldDisableWindowsSandbox } from "../src/shared/windows-sandbox";

describe("shouldDisableWindowsSandbox", () => {
  it("leaves the sandbox alone off Windows", () => {
    expect(
      shouldDisableWindowsSandbox({ platform: "linux", elevated: true, packaged: true }),
    ).toBe(false);
  });

  it("disables the sandbox when the Windows process is elevated", () => {
    expect(
      shouldDisableWindowsSandbox({ platform: "win32", elevated: true, packaged: true }),
    ).toBe(true);
    expect(
      shouldDisableWindowsSandbox({ platform: "win32", elevated: true, packaged: false }),
    ).toBe(true);
  });

  it("keeps the sandbox when the Windows process is not elevated", () => {
    expect(
      shouldDisableWindowsSandbox({ platform: "win32", elevated: false, packaged: true }),
    ).toBe(false);
  });

  it("disables the sandbox for a packaged build if elevation cannot be read", () => {
    expect(
      shouldDisableWindowsSandbox({ platform: "win32", elevated: null, packaged: true }),
    ).toBe(true);
    expect(
      shouldDisableWindowsSandbox({ platform: "win32", elevated: null, packaged: false }),
    ).toBe(false);
  });
});
