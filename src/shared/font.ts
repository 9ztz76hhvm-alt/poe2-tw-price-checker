export type FontSize = "small" | "medium" | "large" | "xlarge";

export const FONT_SIZES: FontSize[] = ["small", "medium", "large", "xlarge"];

export const FONT_LABELS: Record<FontSize, string> = {
  small: "小",
  medium: "中",
  large: "大",
  xlarge: "特大",
};

export const FONT_PX: Record<FontSize, number> = {
  small: 16,
  medium: 18,
  large: 20,
  xlarge: 24,
};

export function normalizeFontSize(value: unknown): FontSize {
  return FONT_SIZES.includes(value as FontSize) ? (value as FontSize) : "large";
}

export function fontPx(size: unknown): number {
  return FONT_PX[normalizeFontSize(size)];
}

export function stepFontSize(size: unknown, delta: number): FontSize {
  const current = FONT_SIZES.indexOf(normalizeFontSize(size));
  const next = Math.min(FONT_SIZES.length - 1, Math.max(0, current + Math.sign(delta)));
  return FONT_SIZES[next];
}

export function overlaySizeForFont(size: unknown): { width: number; height: number; minWidth: number; minHeight: number } {
  const font = normalizeFontSize(size);
  if (font === "small") return { width: 1040, height: 740, minWidth: 640, minHeight: 560 };
  if (font === "medium") return { width: 1100, height: 780, minWidth: 640, minHeight: 580 };
  if (font === "xlarge") return { width: 1240, height: 880, minWidth: 680, minHeight: 640 };
  return { width: 1180, height: 820, minWidth: 640, minHeight: 600 };
}
