export type FontSize = "small" | "medium" | "large" | "xlarge" | "huge";

export const FONT_SIZES: FontSize[] = ["small", "medium", "large", "xlarge", "huge"];

export const FONT_LABELS: Record<FontSize, string> = {
  small: "小",
  medium: "中",
  large: "大",
  xlarge: "特大",
  huge: "極大",
};

export const FONT_PX: Record<FontSize, number> = {
  small: 18,
  medium: 20,
  large: 22,
  xlarge: 26,
  huge: 30,
};

export const DEFAULT_FONT_SIZE: FontSize = "xlarge";
export const OVERLAY_WORK_AREA_RATIO = 0.92;
export const OVERLAY_LEFT_MIN_PX = 300;

const FONT_RANK: Record<FontSize, number> = {
  small: 0,
  medium: 1,
  large: 2,
  xlarge: 3,
  huge: 4,
};

export function normalizeFontSize(value: unknown): FontSize {
  return FONT_SIZES.includes(value as FontSize) ? (value as FontSize) : DEFAULT_FONT_SIZE;
}

export function fontPx(size: unknown): number {
  return FONT_PX[normalizeFontSize(size)];
}

export function stepFontSize(size: unknown, delta: number): FontSize {
  const current = FONT_SIZES.indexOf(normalizeFontSize(size));
  const next = Math.min(FONT_SIZES.length - 1, Math.max(0, current + Math.sign(delta)));
  return FONT_SIZES[next];
}

export function migrateFontSize(
  saved: unknown,
  alreadyMigrated: boolean,
): { fontSize: FontSize; fontSizeMigrated: true } {
  const current = FONT_SIZES.includes(saved as FontSize) ? (saved as FontSize) : DEFAULT_FONT_SIZE;
  if (alreadyMigrated) return { fontSize: current, fontSizeMigrated: true };
  if (FONT_RANK[current] < FONT_RANK.xlarge) return { fontSize: "xlarge", fontSizeMigrated: true };
  return { fontSize: current, fontSizeMigrated: true };
}

export function overlaySizeForFont(size: unknown): { width: number; height: number; minWidth: number; minHeight: number } {
  const font = normalizeFontSize(size);
  if (font === "small") return { width: 1120, height: 760, minWidth: 680, minHeight: 560 };
  if (font === "medium") return { width: 1180, height: 800, minWidth: 680, minHeight: 580 };
  if (font === "large") return { width: 1240, height: 840, minWidth: 700, minHeight: 600 };
  if (font === "huge") return { width: 1420, height: 940, minWidth: 740, minHeight: 660 };
  return { width: 1320, height: 900, minWidth: 720, minHeight: 640 };
}

export function overlaySizeForWorkArea(
  size: unknown,
  area: { width: number; height: number },
): { width: number; height: number; minWidth: number; minHeight: number } {
  const preferred = overlaySizeForFont(size);
  const maxW = Math.max(640, Math.floor(area.width * OVERLAY_WORK_AREA_RATIO));
  const maxH = Math.max(480, Math.floor(area.height * OVERLAY_WORK_AREA_RATIO));
  return {
    width: maxW,
    height: maxH,
    minWidth: Math.min(preferred.minWidth, maxW),
    minHeight: Math.min(preferred.minHeight, maxH),
  };
}

export function overlayUsesTwoColumns(width: number): boolean {
  return width >= 640;
}
