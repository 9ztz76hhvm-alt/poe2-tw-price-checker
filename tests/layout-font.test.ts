import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/shared/defaults";
import {
  DEFAULT_FONT_SIZE,
  FONT_PX,
  migrateFontSize,
  overlaySizeForWorkArea,
  overlayUsesTwoColumns,
  stepFontSize,
} from "../src/shared/font";
import { sanitizeSettings } from "../src/shared/settings-sanitize";

const overlayCss = readFileSync(join(__dirname, "..", "src", "renderer", "overlay.css"), "utf8");

describe("浮窗兩欄與字體", () => {
  it("預設字體是特大，級距加大並有極大", () => {
    expect(DEFAULT_FONT_SIZE).toBe("xlarge");
    expect(DEFAULT_SETTINGS.fontSize).toBe("xlarge");
    expect(FONT_PX.large).toBe(22);
    expect(FONT_PX.xlarge).toBe(26);
    expect(FONT_PX.huge).toBe(30);
    expect(stepFontSize("xlarge", 1)).toBe("huge");
    expect(stepFontSize("small", -1)).toBe("small");
  });

  it("舊設定小於特大會一次升到特大，之後可再改小", () => {
    expect(migrateFontSize("large", false)).toEqual({ fontSize: "xlarge", fontSizeMigrated: true });
    expect(migrateFontSize("small", false)).toEqual({ fontSize: "xlarge", fontSizeMigrated: true });
    expect(migrateFontSize("xlarge", false)).toEqual({ fontSize: "xlarge", fontSizeMigrated: true });
    expect(migrateFontSize("huge", false)).toEqual({ fontSize: "huge", fontSizeMigrated: true });
    expect(migrateFontSize("large", true)).toEqual({ fontSize: "large", fontSizeMigrated: true });
    const clean = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      fontSize: "large",
      fontSizeMigrated: true,
    });
    expect(clean.fontSize).toBe("large");
    expect(clean.fontSizeMigrated).toBe(true);
  });

  it("寬度至少 1024 DIP 時維持左右兩欄，不改成上下堆疊", () => {
    expect(overlayCss).not.toMatch(/@media\s*\(\s*max-width:\s*920px\s*\)/);
    expect(overlayCss).not.toMatch(/grid-template-columns:\s*1fr\s*;/);
    expect(overlayCss).toMatch(/grid-template-columns:\s*minmax\(min\(380px,\s*calc\(100%\s*-\s*280px\)\),\s*44%\)\s*minmax\(280px,\s*1fr\)/);
    expect(overlayCss).toMatch(/\.left\s*\{[^}]*min-width:\s*min\(380px,\s*calc\(100%\s*-\s*280px\)\)/s);
    expect(overlayCss).toMatch(/\.mod-row\s*\{[^}]*28px\s+minmax\(0,\s*1fr\)\s+70px/s);
    expect(overlayCss).toMatch(/\.mod-row\s*\{[^}]*width:\s*100%/s);
    expect(overlayCss).toMatch(/\.mod-row \.mod-text\s*\{[^}]*white-space:\s*nowrap/s);
    expect(overlayCss).toMatch(/\.filters\.show-max \.mod-row/);
    expect(overlayCss).toMatch(/\.max-toggle/);
    expect(overlayCss).not.toMatch(/grid-template-columns:\s*356px/);
    expect(overlayCss).toMatch(/\.sell-card\.compact/);
    expect(overlayCss).toMatch(/\.sell-card\.compact \.sell-hero-row\s*\{[^}]*flex-wrap:\s*nowrap/s);
    expect(overlayCss).toMatch(/\.sell-card\.compact \.big \.skip-note\s*\{[^}]*white-space:\s*nowrap/s);
    expect(overlayCss).toMatch(/\.cheap-row\s*\{[^}]*flex-wrap:\s*nowrap/s);
    for (const area of [
      { width: 1024, height: 768 },
      { width: 1280, height: 720 },
      { width: 1366, height: 768 },
      { width: 1536, height: 864 },
      { width: 1920, height: 1080 },
    ]) {
      const size = overlaySizeForWorkArea("xlarge", area);
      expect(size.width).toBe(Math.max(640, Math.floor(area.width * 0.92)));
      expect(size.height).toBe(Math.max(480, Math.floor(area.height * 0.92)));
      expect(size.width).toBeGreaterThanOrEqual(Math.min(1024, Math.floor(area.width * 0.92)));
      expect(overlayUsesTwoColumns(size.width)).toBe(true);
      expect(size.width).toBeGreaterThanOrEqual(640);
    }
    expect(overlayUsesTwoColumns(1024)).toBe(true);
  });
});
