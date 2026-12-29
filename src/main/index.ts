import {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  shell,
  Tray,
} from "electron";
import { join } from "node:path";
import { looksLikeItemText } from "../shared/parser";
import type { AppSettings, PriceCheckResult } from "../shared/types";
import { loadSettings, saveSettings } from "./settings";
import { TradeClient } from "./trade-client";
import { getForegroundWindowTitle, sendCopyChord, titleLooksLikeGame } from "./windows-input";

let tray: Tray | null = null;
let overlay: BrowserWindow | null = null;
let settingsWindow: BrowserWindow | null = null;
let settings: AppSettings;
let trade: TradeClient;
let checking = false;
let registeredHotkey = "";

const isDevLinux = process.platform !== "win32";

function assetPath(...parts: string[]): string {
  return join(app.getAppPath(), "assets", ...parts);
}

function rendererPath(file: string): string {
  return join(__dirname, "..", "renderer", file);
}

function createOverlay(): BrowserWindow {
  const win = new BrowserWindow({
    width: 440,
    height: 560,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    fullscreenable: false,
    hasShadow: true,
    webPreferences: {
      preload: join(__dirname, "..", "preload", "index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(rendererPath("overlay.html"));
  win.on("blur", () => {
    if (win.isVisible()) hideOverlay();
  });
  return win;
}

function createSettingsWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 580,
    height: 860,
    show: false,
    autoHideMenuBar: true,
    title: "流亡黯道2台服查價 — 設定",
    webPreferences: {
      preload: join(__dirname, "..", "preload", "index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(rendererPath("settings.html"));
  win.on("close", (event) => {
    if (!(app as typeof app & { quitting?: boolean }).quitting) {
      event.preventDefault();
      win.hide();
    }
  });
  return win;
}

function showSettings(): void {
  if (!settingsWindow) settingsWindow = createSettingsWindow();
  settingsWindow.show();
  settingsWindow.focus();
}

function hideOverlay(): void {
  if (overlay?.isVisible()) overlay.hide();
  unregisterEscape();
}

function unregisterEscape(): void {
  globalShortcut.unregister("Escape");
}

function registerEscape(): void {
  globalShortcut.register("Escape", () => hideOverlay());
}

function placeOverlayNearCursor(): void {
  if (!overlay) return;
  const point = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(point);
  const bounds = overlay.getBounds();
  let x = point.x + 18;
  let y = point.y + 18;
  if (x + bounds.width > display.workArea.x + display.workArea.width) {
    x = point.x - bounds.width - 12;
  }
  if (y + bounds.height > display.workArea.y + display.workArea.height) {
    y = display.workArea.y + display.workArea.height - bounds.height - 8;
  }
  const maxX = display.workArea.x + display.workArea.width - bounds.width;
  const maxY = display.workArea.y + display.workArea.height - bounds.height;
  overlay.setPosition(
    Math.min(Math.max(display.workArea.x, x), Math.max(display.workArea.x, maxX)),
    Math.min(Math.max(display.workArea.y, y), Math.max(display.workArea.y, maxY)),
    false,
  );
}

function sendOverlay(payload: unknown): void {
  if (!overlay) overlay = createOverlay();
  const deliver = () => overlay?.webContents.send("overlay:state", payload);
  if (overlay.webContents.isLoading()) {
    overlay.webContents.once("did-finish-load", deliver);
  } else {
    deliver();
  }
  placeOverlayNearCursor();
  overlay.showInactive();
  registerEscape();
}

async function readItemFromGame(): Promise<string> {
  const previous = clipboard.readText();
  clipboard.writeText("");
  await sendCopyChord();
  const started = Date.now();
  while (Date.now() - started < 900) {
    const current = clipboard.readText();
    if (current && looksLikeItemText(current)) {
      if (previous && previous !== current) {
        setTimeout(() => {
          if (clipboard.readText() === current) clipboard.writeText(previous);
        }, 1500);
      }
      return current;
    }
    await delay(40);
  }
  if (previous) clipboard.writeText(previous);
  const fallback = clipboard.readText();
  if (fallback && looksLikeItemText(fallback)) return fallback;
  throw new Error("沒有讀到物品文字。請把滑鼠移到物品上，並確認遊戲不是獨佔全螢幕。");
}

async function runPriceCheck(explicitText?: string): Promise<void> {
  if (checking) return;
  checking = true;
  try {
    if (!explicitText && settings.requireGameFocus && process.platform === "win32") {
      const title = await getForegroundWindowTitle();
      if (!titleLooksLikeGame(title, settings.gameTitleHints)) {
        return;
      }
    }

    sendOverlay({ status: "loading", message: "正在讀取物品並查詢台服市集…" });
    const text = explicitText ?? (await readItemFromGame());
    const result = await trade.checkClipboardText(text);
    sendOverlay({ status: "result", result });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    sendOverlay({ status: "error", message });
  } finally {
    checking = false;
  }
}

function registerHotkey(accelerator: string): void {
  if (registeredHotkey) globalShortcut.unregister(registeredHotkey);
  const ok = globalShortcut.register(accelerator, () => {
    void runPriceCheck();
  });
  registeredHotkey = ok ? accelerator : "";
  if (!ok) {
    tray?.displayBalloon?.({
      title: "熱鍵註冊失敗",
      content: `無法註冊 ${accelerator}，請到設定改成其他組合鍵。`,
    });
  }
}

function createTray(): void {
  const image = nativeImage.createFromPath(assetPath("tray.png"));
  tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image);
  tray.setToolTip("流亡黯道2台服查價");
  const menu = Menu.buildFromTemplate([
    { label: "開啟設定", click: () => showSettings() },
    {
      label: "重新載入交易資料",
      click: () => {
        void trade.ensureData(true).then(() => {
          tray?.setToolTip("流亡黯道2台服查價 — 資料已更新");
        });
      },
    },
    { type: "separator" },
    {
      label: "結束",
      click: () => {
        (app as typeof app & { quitting?: boolean }).quitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.on("double-click", () => showSettings());
}

function setupIpc(): void {
  ipcMain.on("overlay:close", () => hideOverlay());
  ipcMain.on("overlay:open-trade", (_event, url: string) => {
    if (typeof url === "string" && url.startsWith("https://pathofexile.tw/")) {
      void shell.openExternal(url);
    }
  });
  ipcMain.handle("settings:get", async () => {
    await trade.ensureData();
    return {
      settings,
      leagues: trade.getLeagues(),
      version: app.getVersion(),
    };
  });
  ipcMain.handle("settings:save", async (_event, next: AppSettings) => {
    settings = saveSettings(next);
    registerHotkey(settings.hotkey);
    return { settings, leagues: trade.getLeagues() };
  });
  ipcMain.handle("settings:refresh-data", async () => {
    await trade.ensureData(true);
    return { leagues: trade.getLeagues() };
  });
  ipcMain.handle("settings:check-text", async (_event, text: string) => {
    await runPriceCheck(String(text || ""));
    return true;
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => showSettings());
  app.whenReady().then(async () => {
    settings = loadSettings();
    trade = new TradeClient(join(app.getPath("userData"), "trade-cache"), () => settings);
    setupIpc();
    createTray();
    overlay = createOverlay();
    registerHotkey(settings.hotkey);
    try {
      await trade.ensureData();
      if (!trade.getLeagues().some((league) => league.id === settings.league)) {
        const preferred =
          trade.getLeagues().find((league) => !/標準|專家模式$/.test(league.id)) ||
          trade.getLeagues()[0];
        if (preferred) {
          settings = saveSettings({ ...settings, league: preferred.id });
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      tray?.setToolTip(`流亡黯道2台服查價 — 資料載入失敗：${message}`);
    }
    if (isDevLinux) {
      showSettings();
    }
  });
}

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
});

app.on("window-all-closed", () => {
  // Keep running in the tray.
});

export type { PriceCheckResult };
