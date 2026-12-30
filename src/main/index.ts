import { wasSandboxDisabledForElevation } from "./windows-sandbox";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  screen,
  shell,
  Tray,
} from "electron";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { groupAndSortListings, normalizeSort } from "../shared/sort";
import { prettyHotkey, tradeOpenTarget, tradeSearchHomeUrl, validateHotkeyPair } from "../shared/hotkeys";
import { looksLikeItemText } from "../shared/parser";
import type { AppSettings, PriceCheckResult, SearchFilters, SortPreference } from "../shared/types";
import { titleLooksLikeGame } from "../shared/window-title";
import { logDirectory, logFilePath, logLine } from "./log";
import { loadSettings, saveSettings } from "./settings";
import { runSmokeTest } from "./smoke";
import { TradeClient } from "./trade-client";
import {
  getForegroundWindowInfo,
  isCurrentProcessElevated,
  sendCopyChord,
} from "./windows-input";

let tray: Tray | null = null;
let overlay: BrowserWindow | null = null;
let settingsWindow: BrowserWindow | null = null;
let currencyWindow: BrowserWindow | null = null;
let settings: AppSettings;
let trade: TradeClient;
let checking = false;
let registeredHotkey = "";
let registeredTradeHotkey = "";
let lastHotkeyError = "";
let lastHotkeyWarning = "";
let overlayPinned = false;
let lastOverlayPayload: unknown = null;
let lastPriceResult: PriceCheckResult | null = null;
let lastPriceError = "";
let lastItemText = "";
let lastTradeOpenUrl = "";
let lastTradeOpenError = "";

const isDevLinux = process.platform !== "win32";
const smokeMode = process.argv.includes("--smoke-test") || process.env.POE2_SMOKE_TEST === "1";

function assetPath(...parts: string[]): string {
  return join(app.getAppPath(), "assets", ...parts);
}

function rendererPath(file: string): string {
  return join(__dirname, "..", "renderer", file);
}

function loadTrayImage(): Electron.NativeImage {
  try {
    const image = nativeImage.createFromBuffer(readFileSync(assetPath("tray.png")));
    if (!image.isEmpty()) return image;
    logLine("系統匣圖示讀到空白影像");
  } catch (error) {
    logLine("系統匣圖示讀取失敗", error instanceof Error ? error.message : String(error));
  }
  return nativeImage.createEmpty();
}

function createOverlay(): BrowserWindow {
  const win = new BrowserWindow({
    width: 620,
    height: 780,
    minWidth: 480,
    minHeight: 560,
    show: false,
    frame: false,
    transparent: true,
    resizable: true,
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
    if (!overlayPinned && win.isVisible()) hideOverlay();
  });
  return win;
}

function createCurrencyWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 640,
    height: 720,
    show: false,
    autoHideMenuBar: true,
    title: "流亡黯道2台服查價 — 通貨比值",
    webPreferences: {
      preload: join(__dirname, "..", "preload", "index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(rendererPath("currency.html"));
  win.on("close", (event) => {
    if (!(app as typeof app & { quitting?: boolean }).quitting) {
      event.preventDefault();
      win.hide();
    }
  });
  return win;
}

function createSettingsWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 520,
    height: 520,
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

function showCurrencyPanel(): void {
  if (!currencyWindow) currencyWindow = createCurrencyWindow();
  currencyWindow.show();
  currencyWindow.focus();
  void refreshCurrencyPanel(false);
}

async function refreshCurrencyPanel(force: boolean) {
  try {
    const panel = await trade.getCurrencyPanel(settings.league, force, undefined, (partial) => {
      currencyWindow?.webContents.send("currency:state", partial);
    });
    currencyWindow?.webContents.send("currency:state", panel);
    logLine("通貨比值已更新", { league: panel.league, rates: panel.rates.length });
    return panel;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logLine("通貨比值讀取失敗", message);
    const cached = trade.peekCurrencyPanel();
    if (cached) {
      currencyWindow?.webContents.send("currency:state", cached);
      return cached;
    }
    throw error;
  }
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
  lastOverlayPayload = payload;
  if (!overlay) overlay = createOverlay();
  const deliver = () => overlay?.webContents.send("overlay:state", payload);
  if (overlay.webContents.isLoading()) {
    overlay.webContents.once("did-finish-load", deliver);
  } else {
    deliver();
  }
  placeOverlayNearCursor();
  if (smokeMode) overlay.show();
  else overlay.showInactive();
  if (payload && typeof payload === "object" && (payload as { status?: string }).status === "result") {
    overlayPinned = true;
  }
  registerEscape();
  logLine("已顯示查價浮窗", payload && typeof payload === "object" ? (payload as { status?: string }).status : "");
}

function notify(title: string, body: string): void {
  try {
    if (Notification.isSupported()) {
      new Notification({ title, body }).show();
    }
  } catch (error) {
    logLine("系統通知失敗", error instanceof Error ? error.message : String(error));
  }
  tray?.setToolTip(`${title} — ${body}`);
}

async function waitForItemText(previous: string, timeoutMs: number): Promise<string | null> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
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
  return null;
}

async function readItemFromGame(allowClipboardFallback = true): Promise<string> {
  const previous = clipboard.readText();
  clipboard.writeText("");
  await sendCopyChord(false);
  let text = await waitForItemText(previous, 1600);
  if (!text) {
    logLine("Ctrl+C 沒有讀到物品文字，改試 Ctrl+Alt+C");
    clipboard.writeText("");
    await sendCopyChord(true);
    text = await waitForItemText(previous, 1600);
  }
  if (text) {
    logLine("已讀到物品文字", `${text.split(/\r?\n/, 1)[0] || ""}`);
    return text;
  }
  if (previous) clipboard.writeText(previous);
  if (allowClipboardFallback) {
    const fallback = clipboard.readText();
    if (fallback && looksLikeItemText(fallback)) return fallback;
  }

  const elevated = isCurrentProcessElevated();
  const foreground = await getForegroundWindowInfo();
  if (elevated === false && foreground.elevated === true) {
    throw new Error(
      "遊戲正在以系統管理員身分執行，本程式目前不是。Windows 會擋住熱鍵與複製。請關閉本程式後，對執行檔按右鍵，選「以系統管理員身分執行」。",
    );
  }
  throw new Error(
    "沒有讀到物品文字。請把滑鼠移到物品上，確認遊戲是視窗化或無邊框，並查看文件\\流亡黯道2台服查價\\查價記錄.log。",
  );
}

async function ensureGameFocus(): Promise<void> {
  if (!settings.requireGameFocus || process.platform !== "win32") return;
  const foreground = await getForegroundWindowInfo();
  logLine("前景視窗", {
    title: foreground.title,
    pid: foreground.pid,
    elevated: foreground.elevated,
    readable: foreground.readable,
    error: foreground.error || "",
  });
  if (!foreground.readable) {
    logLine("無法確認前景視窗，仍繼續查價");
    return;
  }
  if (!titleLooksLikeGame(foreground.title, settings.gameTitleHints)) {
    throw new Error(
      `目前前景不是遊戲視窗（${foreground.title || "沒有標題"}）。請先點一下《流亡黯道 2》，再按查價熱鍵。`,
    );
  }
  const selfElevated = isCurrentProcessElevated();
  if (selfElevated === false && foreground.elevated === true) {
    throw new Error(
      "遊戲正在以系統管理員身分執行，本程式目前不是。請以系統管理員身分重新開啟本程式，否則遊戲中的熱鍵不會有反應。",
    );
  }
}

async function runPriceCheck(explicitText?: string): Promise<PriceCheckResult | null> {
  if (checking) {
    sendOverlay({ status: "error", message: "上一次查價還在進行，請稍候再試。" });
    return null;
  }
  checking = true;
  lastPriceResult = null;
  lastPriceError = "";
  try {
    logLine(explicitText ? "開始用指定文字查價" : "開始查價");
    if (!explicitText) await ensureGameFocus();
    sendOverlay({ status: "loading", message: "正在讀取物品並查詢台服市集…" });
    const text = explicitText ?? (await readItemFromGame());
    if (!looksLikeItemText(text)) {
      throw new Error("剪貼簿內容不是物品資料。請在遊戲中把滑鼠移到物品上再查價，或先複製物品文字。");
    }
    lastItemText = text;
    const result = await trade.checkClipboardText(text);
    lastPriceResult = result;
    sendOverlay({ status: "result", result });
    logLine("查價完成", { total: result.total, league: result.league, name: result.item.displayName || result.item.name });
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    lastPriceError = message;
    logLine("查價失敗", message);
    sendOverlay({ status: "error", message });
    return null;
  } finally {
    checking = false;
  }
}

async function checkClipboardText(): Promise<void> {
  const text = clipboard.readText();
  if (!looksLikeItemText(text)) {
    const message = "剪貼簿裡沒有物品文字。請先在遊戲中對物品按 Ctrl+C，或把物品文字複製起來。";
    logLine(message);
    sendOverlay({ status: "error", message });
    return;
  }
  await runPriceCheck(text);
}

function openLogFile(): void {
  const file = logFilePath();
  logLine("開啟記錄檔", file);
  void shell.openPath(file).then((error) => {
    if (error) {
      logLine("無法直接開啟記錄檔，改開資料夾", error);
      void shell.openPath(logDirectory());
    }
  });
}

function registerHotkeys(): boolean {
  if (registeredHotkey) globalShortcut.unregister(registeredHotkey);
  if (registeredTradeHotkey) globalShortcut.unregister(registeredTradeHotkey);
  registeredHotkey = "";
  registeredTradeHotkey = "";
  lastHotkeyError = "";
  lastHotkeyWarning = "";
  const pair = validateHotkeyPair(settings.hotkey, settings.tradeHotkey);
  if (!pair.ok) {
    lastHotkeyError = pair.message || "熱鍵設定衝突";
    logLine("熱鍵衝突", lastHotkeyError);
    if (!smokeMode) {
      notify("熱鍵衝突", lastHotkeyError);
      dialog.showErrorBox("熱鍵衝突", `${lastHotkeyError}\n請打開設定改成其他組合鍵。`);
      showSettings();
    }
    return false;
  }
  lastHotkeyWarning = pair.warning || "";
  const priceOk = registerOneHotkey(settings.hotkey, () => {
    logLine("收到查價熱鍵", settings.hotkey);
    void runPriceCheck();
  });
  const tradeOk = registerOneHotkey(settings.tradeHotkey, () => {
    logLine("收到開啟交易站熱鍵", settings.tradeHotkey);
    void runOpenTradeSearch();
  });
  registeredHotkey = priceOk ? settings.hotkey : "";
  registeredTradeHotkey = tradeOk ? settings.tradeHotkey : "";
  if (!priceOk || !tradeOk) {
    lastHotkeyError = lastHotkeyError || "有熱鍵無法註冊，可能已被其他程式占用。";
    logLine("熱鍵註冊失敗", lastHotkeyError);
    if (!smokeMode) {
      notify("熱鍵註冊失敗", lastHotkeyError);
      dialog.showErrorBox("熱鍵註冊失敗", `${lastHotkeyError}\n請打開設定改成其他組合鍵。`);
      showSettings();
    }
    return false;
  }
  logLine("熱鍵已註冊", { price: settings.hotkey, trade: settings.tradeHotkey, warning: lastHotkeyWarning });
  return true;
}

function registerOneHotkey(accelerator: string, handler: () => void): boolean {
  try {
    return globalShortcut.register(accelerator, handler);
  } catch (error) {
    lastHotkeyError = error instanceof Error ? error.message : String(error);
    return false;
  }
}

async function runOpenTradeSearch(explicitText?: string): Promise<string> {
  lastTradeOpenUrl = "";
  lastTradeOpenError = "";
  const league = settings.league || "標準模式";
  const home = tradeSearchHomeUrl(league);
  hideOverlay();
  try {
    if (explicitText === undefined) await ensureGameFocus();
    let text = explicitText ?? "";
    if (explicitText === undefined) {
      try {
        text = await readItemFromGame(false);
      } catch {
        text = "";
      }
    }
    const target = tradeOpenTarget(text, league);
    if (target.home) {
      lastTradeOpenUrl = home;
      if (!smokeMode) void shell.openExternal(home);
      logLine("沒有物品文字，改開台服交易站搜尋頁", home);
      return home;
    }
    const found = await trade.searchForTradeUrl(text);
    lastTradeOpenUrl = found.url;
    if (!smokeMode) void shell.openExternal(found.url);
    logLine("已開啟台服交易站搜尋", found.url);
    return found.url;
  } catch (error) {
    lastTradeOpenError = error instanceof Error ? error.message : String(error);
    lastTradeOpenUrl = home;
    if (!smokeMode) void shell.openExternal(home);
    logLine("開啟交易站失敗，改開搜尋頁", lastTradeOpenError);
    return home;
  }
}

function createTray(): void {
  const image = loadTrayImage();
  tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image);
  tray.setToolTip("流亡黯道2台服查價");
  const menu = Menu.buildFromTemplate([
    { label: "開啟設定", click: () => showSettings() },
    { label: "通貨比值", click: () => showCurrencyPanel() },
    { label: "用剪貼簿文字查價", click: () => void checkClipboardText() },
    { label: "開啟記錄檔", click: () => openLogFile() },
    {
      label: "重新載入交易資料",
      click: () => {
        void trade.ensureData(true).then(() => {
          tray?.setToolTip("流亡黯道2台服查價 — 資料已更新");
          logLine("交易資料已重新載入");
        }).catch((error) => {
          const message = error instanceof Error ? error.message : String(error);
          logLine("重新載入交易資料失敗", message);
          notify("交易資料載入失敗", message);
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
      lastTradeOpenUrl = url;
      if (!smokeMode) void shell.openExternal(url);
    }
  });
  ipcMain.on("currency:open", () => showCurrencyPanel());
  ipcMain.handle("currency:get", async (_event, force: boolean) => refreshCurrencyPanel(Boolean(force)));
  ipcMain.handle("overlay:research", async (_event, filters: SearchFilters) => {
    if (!lastItemText) throw new Error("還沒有可重查的物品。");
    const result = await trade.checkClipboardText(lastItemText, filters, { relax: false });
    lastPriceResult = result;
    sendOverlay({ status: "result", result });
    return result;
  });
  ipcMain.handle("overlay:set-sort", async (_event, sort: SortPreference) => {
    const next = normalizeSort(sort);
    settings = saveSettings({ ...settings, sortView: next.view, sortKey: next.key, sortDir: next.dir });
    if (!lastPriceResult) return null;
    const arranged = groupAndSortListings(lastPriceResult.listings, next, lastPriceResult.currencyPanel);
    lastPriceResult = { ...lastPriceResult, listings: arranged.listings, groups: arranged.groups, sort: next };
    sendOverlay({ status: "result", result: lastPriceResult });
    return lastPriceResult;
  });
  ipcMain.handle("settings:get", async () => {
    try {
      await trade.ensureData();
    } catch (error) {
      logLine("設定頁載入交易資料失敗", error instanceof Error ? error.message : String(error));
    }
    return {
      settings,
      leagues: trade.getLeagues(),
      version: app.getVersion(),
      logPath: logFilePath(),
      hotkeyError: lastHotkeyError,
      hotkeyWarning: lastHotkeyWarning,
      elevated: isCurrentProcessElevated(),
    };
  });
  ipcMain.handle("settings:save", async (_event, next: AppSettings) => {
    const pair = validateHotkeyPair(next.hotkey, next.tradeHotkey);
    if (!pair.ok) {
      lastHotkeyError = pair.message || "熱鍵設定衝突";
      return {
        settings,
        leagues: trade.getLeagues(),
        hotkeyOk: false,
        hotkeyError: lastHotkeyError,
        hotkeyWarning: "",
        rejected: true,
      };
    }
    settings = saveSettings(next);
    const hotkeyOk = registerHotkeys();
    return { settings, leagues: trade.getLeagues(), hotkeyOk, hotkeyError: lastHotkeyError, hotkeyWarning: lastHotkeyWarning };
  });
  ipcMain.handle("settings:refresh-data", async () => {
    await trade.ensureData(true);
    return { leagues: trade.getLeagues() };
  });
  ipcMain.handle("settings:check-text", async (_event, text: string) => {
    await runPriceCheck(String(text || ""));
    return true;
  });
  ipcMain.handle("settings:check-clipboard", async () => {
    await checkClipboardText();
    return true;
  });
  ipcMain.handle("settings:open-log", async () => {
    openLogFile();
    return logFilePath();
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function announceStartup(hotkeyOk: boolean): Promise<void> {
  const hotkey = prettyHotkey(settings.hotkey);
  const elevated = isCurrentProcessElevated();
  logLine("啟動完成", {
    version: app.getVersion(),
    hotkey: settings.hotkey,
    hotkeyOk,
    elevated,
    logPath: logFilePath(),
  });
  if (smokeMode) return;
  if (hotkeyOk) {
    notify(
      "流亡黯道2台服查價已在執行",
      `遊戲中按 ${hotkey} 查價，按 ${prettyHotkey(settings.tradeHotkey)} 直接開台服交易站。系統匣圖示可開啟設定、通貨比值與記錄檔。`,
    );
  }
  if (process.platform === "win32" && elevated === false) {
    notify(
      "本程式目前不是系統管理員",
      "若遊戲以系統管理員執行，遊戲中的熱鍵會沒有反應。請以系統管理員身分重新開啟本程式。",
    );
  }
}

const gotLock = smokeMode || app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    notify("流亡黯道2台服查價已在執行", `遊戲中按 ${prettyHotkey(settings?.hotkey || "CommandOrControl+D")} 查價。`);
    showSettings();
  });
  app.whenReady().then(async () => {
    app.setAppUserModelId("tw.poe2.pricecheck");
    settings = loadSettings();
    trade = new TradeClient(join(app.getPath("userData"), "trade-cache"), () => settings);
    logLine("程式啟動", {
      version: app.getVersion(),
      smokeMode,
      argv: process.argv.slice(1),
      sandboxDisabledForElevation: wasSandboxDisabledForElevation(),
    });
    setupIpc();
    try {
      createTray();
    } catch (error) {
      logLine("系統匣建立失敗", error instanceof Error ? error.message : String(error));
      showSettings();
    }
    overlay = createOverlay();
    const hotkeyOk = registerHotkeys();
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
      logLine("啟動時載入交易資料失敗", message);
      tray?.setToolTip(`流亡黯道2台服查價 — 資料載入失敗：${message}`);
      if (!smokeMode) notify("交易資料載入失敗", message);
    }
    await announceStartup(hotkeyOk);
    if (isDevLinux && !smokeMode) {
      showSettings();
    }
    if (smokeMode) {
      overlayPinned = true;
      const code = await runSmokeTest({
        hotkeyOk,
        hotkey: settings.hotkey,
        getOverlay: () => overlay,
        getLastResult: () => lastPriceResult,
        getLastError: () => lastPriceError,
        getLastOverlayPayload: () => lastOverlayPayload,
        runPriceCheck,
        checkClipboardText,
        ensureData: () => trade.ensureData(),
        researchFilters: async (filters: SearchFilters) => {
          if (!lastItemText) return null;
          const result = await trade.checkClipboardText(lastItemText, filters, { relax: false });
          lastPriceResult = result;
          sendOverlay({ status: "result", result });
          return result;
        },
        openTradeSearch: (text?: string) => runOpenTradeSearch(text),
        getLastTradeUrl: () => lastTradeOpenUrl,
        getTradeHotkey: () => settings.tradeHotkey,
        tradeHotkeyRegistered: Boolean(registeredTradeHotkey && globalShortcut.isRegistered(settings.tradeHotkey)),
        getCurrencyPanel: () => trade.getCurrencyPanel(settings.league, false, ["divine", "chaos"]),
      });
      app.exit(code);
    }
  }).catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    logLine("啟動失敗", message);
    dialog.showErrorBox("流亡黯道2台服查價啟動失敗", message);
    app.exit(1);
  });
}

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
});

app.on("window-all-closed", () => {
  // Keep running in the tray.
});

export type { PriceCheckResult };
