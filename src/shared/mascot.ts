import { fontPx } from "./font";

export type PriceView = "mascot" | "overlay";
export type MascotSkin = "girl" | "robot";
export type MascotSize = "small" | "medium" | "large";
export type MascotPosition = "bottom-right" | "bottom-left" | "top-right" | "top-left";
export type MascotMood = "idle" | "thinking" | "happy" | "sorry";

export const PRICE_VIEWS: PriceView[] = ["mascot", "overlay"];
export const MASCOT_SKINS: MascotSkin[] = ["girl", "robot"];
export const MASCOT_SIZES: MascotSize[] = ["small", "medium", "large"];
export const MASCOT_POSITIONS: MascotPosition[] = ["bottom-right", "bottom-left", "top-right", "top-left"];

export function normalizePriceView(value: unknown): PriceView {
  return value === "overlay" ? "overlay" : "mascot";
}

export function normalizeMascotSkin(value: unknown): MascotSkin {
  return value === "robot" ? "robot" : "girl";
}

export function normalizeMascotSize(value: unknown): MascotSize {
  return MASCOT_SIZES.includes(value as MascotSize) ? (value as MascotSize) : "medium";
}

export function normalizeMascotPosition(value: unknown): MascotPosition {
  return MASCOT_POSITIONS.includes(value as MascotPosition) ? (value as MascotPosition) : "bottom-right";
}

export function normalizeAutoHideSec(value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return 12;
  return Math.min(60, Math.max(0, Math.round(number)));
}

export function mascotScale(size: unknown): number {
  const resolved = normalizeMascotSize(size);
  if (resolved === "small") return 0.86;
  if (resolved === "large") return 1.18;
  return 1;
}

export function mascotWindowSize(
  size: unknown,
  fontSize: unknown,
  withBubble: boolean,
): { width: number; height: number } {
  const scale = mascotScale(size) * (fontPx(fontSize) / 20);
  if (!withBubble) {
    return {
      width: Math.round(190 * scale),
      height: Math.round(260 * scale),
    };
  }
  return {
    width: Math.round(720 * scale),
    height: Math.round(420 * scale),
  };
}

export function friendlyMascotError(message: string): string {
  const text = String(message || "");
  if (/沒有讀到物品|不是物品|剪貼簿/.test(text)) {
    return "我沒讀到物品耶。滑鼠先移到物品上，再按一次好嗎？";
  }
  if (/前景不是遊戲/.test(text)) {
    return "要先點一下遊戲視窗，我才聽得到熱鍵喔。";
  }
  if (/系統管理員/.test(text)) {
    return "遊戲好像用系統管理員在跑。我也要用系統管理員打開，熱鍵才會有反應。";
  }
  if (/流量限制|429/.test(text)) {
    return "市集現在有點忙，等一下再問我一次。";
  }
  if (/還在進行/.test(text)) {
    return "上一筆還在查，稍等我一下下。";
  }
  if (/拒絕這次查詢|POESESSID/.test(text)) {
    return "交易站這次不讓我查。若之後要登入，再到設定貼上 POESESSID。";
  }
  return text ? `這次沒查到：${text}` : "這次沒查到，等一下再試一次好嗎？";
}
