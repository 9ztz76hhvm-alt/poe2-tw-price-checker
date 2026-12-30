import { app } from "electron";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SETTINGS } from "../shared/defaults";
import { migrateFontSize } from "../shared/font";
import { sanitizeSettings } from "../shared/settings-sanitize";
import type { AppSettings } from "../shared/types";

function settingsPath(): string {
  return join(app.getPath("userData"), "settings.json");
}

export function loadSettings(): AppSettings {
  try {
    const raw = JSON.parse(readFileSync(settingsPath(), "utf8")) as Partial<AppSettings>;
    const migrated = migrateFontSize(raw.fontSize ?? DEFAULT_SETTINGS.fontSize, Boolean(raw.fontSizeMigrated));
    const next = sanitize({ ...DEFAULT_SETTINGS, ...raw, ...migrated });
    if (!raw.fontSizeMigrated || raw.fontSize !== next.fontSize) {
      return saveSettings(next);
    }
    return next;
  } catch {
    return { ...DEFAULT_SETTINGS, gameTitleHints: [...DEFAULT_SETTINGS.gameTitleHints] };
  }
}

export function saveSettings(next: AppSettings): AppSettings {
  const clean = sanitize(next);
  mkdirSync(app.getPath("userData"), { recursive: true });
  writeFileSync(settingsPath(), JSON.stringify(clean, null, 2), "utf8");
  return clean;
}

export function sanitize(input: AppSettings): AppSettings {
  return sanitizeSettings(input);
}
