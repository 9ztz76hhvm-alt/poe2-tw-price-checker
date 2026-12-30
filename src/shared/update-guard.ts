/** 點小價的更新按鈕時，前景可能已經從小價切走。遊戲剛在前景時，仍先不要安裝。 */
export const UPDATE_GAME_GRACE_MS = 2500;

export function shouldDeferUpdateInstall(
  gameForegroundNow: boolean,
  lastGameForegroundAt: number,
  now: number,
  graceMs = UPDATE_GAME_GRACE_MS,
): boolean {
  if (gameForegroundNow) return true;
  return lastGameForegroundAt > 0 && now - lastGameForegroundAt <= graceMs;
}
