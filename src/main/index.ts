import { wasSandboxDisabledForElevation } from "./windows-sandbox";
import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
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
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeFontSize, overlaySizeForWorkArea } from "../shared/font";
import { defaultSearchFilters, enabledModTexts, relaxFilters } from "../shared/filters";
import { looksLikeItemText, parseItemText } from "../shared/parser";
import { prettyHotkey, tradeOpenTarget, tradeSearchHomeUrl, validateHotkeyPair } from "../shared/hotkeys";
import { friendlyMascotError, mascotWindowSize } from "../shared/mascot";
import { escapeHtml, sellSpeechHtml } from "../shared/price-display";
import { rateLimitWaitMessage } from "../shared/rate-limit";
import { relaxChangeList } from "../shared/sell";
import { groupAndSortListings, normalizeSort } from "../shared/sort";
import type { AppSettings, PriceCheckResult, SearchFilters, SearchMode, SortPreference } from "../shared/types";
import { shouldDeferUpdateInstall } from "../shared/update-guard";
import { titleLooksLikeGame } from "../shared/window-title";
import { logDirectory, logFilePath, logLine } from "./log";
import { loadSettings, saveSettings } from "./settings";
import { runSmokeTest } from "./smoke";
import { finishSmokeWatchdog, setSmokeStep, startSmokeWatchdog } from "./smoke-watchdog";
import { MarketFeatures } from "./market-features";
import { TradeClient } from "./trade-client";
import {
  checkForUpdates,
  currentUpdateState,
  installUpdateNow,
  openUpdateDownload,
  startAutoUpdate,
  type UpdateState,
} from "./updater";
import {
  getForegroundWindowInfo,
  isCurrentProcessElevated,
  sendCopyChord,
} from "./windows-input";

let tray: Tray | null = null;
let overlay: BrowserWindow | null = null;
let mascot: BrowserWindow | null = null;
let settingsWindow: BrowserWindow | null = null;
let currencyWindow: BrowserWindow | null = null;
let watchWindow: BrowserWindow | null = null;
let features: MarketFeatures;
let settings: AppSettings;
let trade: TradeClient;
let checking = false;
let researching = false;
let registeredHotkey = "";
let registeredTradeHotkey = "";
let lastHotkeyError = "";
let lastHotkeyWarning = "";
let overlayPinned = false;
let lastOverlayPayload: unknown = null;
let lastMascotPayload: unknown = null;
let lastPriceResult: PriceCheckResult | null = null;
let lastPriceError = "";
let lastItemText = "";
let lastTradeOpenUrl = "";
let lastTradeOpenError = "";
let lastRelaxed = false;
let lastRelaxChanges: string[] = [];
let mascotHovering = false;
let lastGameForegroundAt = 0;
let gameForegroundProbe: Promise<boolean> | null = null;

const isDevLinux = process.platform !== "win32";
const smokeMode = process.argv.includes("--smoke-test") || process.env.POE2_SMOKE_TEST === "1";
const captureDir = process.argv.find((item) => item.startsWith("--capture-dir="))?.slice("--capture-dir=".length) || "";
const captureWorkAreaArg = process.argv.find((item) => item.startsWith("--capture-workarea="))?.slice("--capture-workarea=".length) || "";
const captureWorkArea = parseWorkArea(captureWorkAreaArg);
const userDataDirArg = process.argv.find((item) => item.startsWith("--user-data-dir="))?.slice("--user-data-dir=".length) || "";
if (userDataDirArg) app.setPath("userData", userDataDirArg);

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

function parseWorkArea(value: string): { width: number; height: number } | null {
  const match = /^(\d+)x(\d+)$/.exec(value.trim());
  if (!match) return null;
  return { width: Number(match[1]), height: Number(match[2]) };
}

function workAreaFor(win?: BrowserWindow | null) {
  if (captureWorkArea) {
    return { x: 0, y: 0, width: captureWorkArea.width, height: captureWorkArea.height };
  }
  const point = win ? win.getBounds() : screen.getCursorScreenPoint();
  return screen.getDisplayNearestPoint({ x: point.x, y: point.y }).workArea;
}

function cappedOverlaySize() {
  return overlaySizeForWorkArea(settings.fontSize, workAreaFor(overlay));
}

function applyOverlaySize(): void {
  if (!overlay || overlay.isDestroyed()) return;
  const size = cappedOverlaySize();
  overlay.setMinimumSize(size.minWidth, size.minHeight);
  overlay.setSize(size.width, size.height);
}

function createOverlay(): BrowserWindow {
  const size = cappedOverlaySize();
  const win = new BrowserWindow({
    width: size.width,
    height: size.height,
    minWidth: size.minWidth,
    minHeight: size.minHeight,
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
  win.webContents.on("did-finish-load", () => broadcastUiSettings());
  win.on("blur", () => {
    if (!overlayPinned && win.isVisible()) hideOverlay();
  });
  return win;
}

function createMascot(): BrowserWindow {
  const size = mascotWindowSize(settings.mascotSize, settings.fontSize, false);
  const win = new BrowserWindow({
    width: size.width,
    height: size.height,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    fullscreenable: false,
    hasShadow: false,
    focusable: true,
    webPreferences: {
      preload: join(__dirname, "..", "preload", "index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(rendererPath("mascot.html"));
  win.webContents.on("did-finish-load", () => {
    broadcastUiSettings();
    if (lastMascotPayload) win.webContents.send("mascot:state", lastMascotPayload);
  });
  return win;
}

function createCurrencyWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 720,
    height: 760,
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
  win.webContents.on("did-finish-load", () => broadcastUiSettings());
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
    width: 640,
    height: 760,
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
  win.webContents.on("did-finish-load", () => broadcastUiSettings());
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

function createWatchWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 680,
    height: 760,
    show: false,
    autoHideMenuBar: true,
    title: "流亡黯道2台服查價 — 提醒清單",
    webPreferences: {
      preload: join(__dirname, "..", "preload", "index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(rendererPath("watches.html"));
  win.webContents.on("did-finish-load", () => {
    broadcastUiSettings();
    win.webContents.send("watch:state", features.watchState());
  });
  win.on("close", (event) => {
    if (!(app as typeof app & { quitting?: boolean }).quitting) {
      event.preventDefault();
      win.hide();
    }
  });
  return win;
}

function showWatchList(): void {
  if (!watchWindow) watchWindow = createWatchWindow();
  watchWindow.show();
  watchWindow.focus();
  watchWindow.webContents.send("watch:state", features.watchState());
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

function hideMascot(): void {
  if (mascot?.isVisible()) mascot.hide();
}

function hidePriceUi(): void {
  hideOverlay();
  hideMascot();
}

function unregisterEscape(): void {
  globalShortcut.unregister("Escape");
}

function registerEscape(): void {
  globalShortcut.register("Escape", () => {
    hideOverlay();
    if (settings.priceView === "mascot") hideMascot();
  });
}

function placeOverlayNearCursor(): void {
  if (!overlay) return;
  const area = workAreaFor(overlay);
  const bounds = overlay.getBounds();
  const x = area.x + Math.max(0, Math.floor((area.width - bounds.width) / 2));
  const y = area.y + Math.max(0, Math.floor((area.height - bounds.height) / 2));
  overlay.setPosition(x, y, false);
}

function placeMascot(withBubble: boolean): void {
  if (!mascot) return;
  const size = mascotWindowSize(settings.mascotSize, settings.fontSize, withBubble);
  mascot.setSize(size.width, size.height);
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const area = display.workArea;
  const margin = 12;
  const right = settings.mascotPosition.endsWith("right");
  const bottom = settings.mascotPosition.startsWith("bottom");
  const x = right ? area.x + area.width - size.width - margin : area.x + margin;
  const y = bottom ? area.y + area.height - size.height - margin : area.y + margin;
  mascot.setPosition(x, y, false);
}

function sendOverlay(payload: unknown, options?: { reposition?: boolean }): void {
  lastOverlayPayload = payload;
  if (!overlay) overlay = createOverlay();
  const deliver = () => overlay?.webContents.send("overlay:state", payload);
  if (overlay.webContents.isLoading()) {
    overlay.webContents.once("did-finish-load", deliver);
  } else {
    deliver();
  }
  const shouldPlace = options?.reposition ?? !overlay.isVisible();
  if (shouldPlace) {
    applyOverlaySize();
    placeOverlayNearCursor();
  }
  if (smokeMode) overlay.show();
  else overlay.showInactive();
  if (payload && typeof payload === "object" && (payload as { status?: string }).status === "result") {
    overlayPinned = true;
  }
  registerEscape();
  logLine("已顯示查價浮窗", payload && typeof payload === "object" ? (payload as { status?: string }).status : "");
}

function sendMascot(payload: Record<string, unknown>): void {
  lastMascotPayload = { ...payload, settings };
  if (!mascot) mascot = createMascot();
  const withBubble = payload.mood !== "idle" || Boolean(payload.updateMessage);
  const deliver = () => mascot?.webContents.send("mascot:state", lastMascotPayload);
  if (mascot.webContents.isLoading()) {
    mascot.webContents.once("did-finish-load", deliver);
  } else {
    deliver();
  }
  placeMascot(Boolean(withBubble));
  mascot.setIgnoreMouseEvents(true, { forward: true });
  if (smokeMode) mascot.show();
  else mascot.showInactive();
  registerEscape();
}

function presentCheck(payload: { status: string; message?: string; result?: PriceCheckResult }): void {
  lastOverlayPayload = payload;
  if (settings.priceView === "overlay" || overlay?.isVisible()) {
    sendOverlay(payload, { reposition: payload.status !== "result" || !overlay?.isVisible() });
  }
  if (settings.priceView === "mascot") {
    sendMascot(mascotFromCheck(payload));
    if (payload.status === "result" && overlay?.isVisible()) {
      sendOverlay(payload, { reposition: false });
    }
  } else if (payload.status !== "result" || !overlay?.isVisible()) {
    hideMascot();
  }
}

function mascotFromCheck(payload: { status: string; message?: string; result?: PriceCheckResult }): Record<string, unknown> {
  const update = currentUpdateState();
  if (payload.status === "loading") {
    const text = payload.message && /流量限制|秒後自動重查/.test(payload.message)
      ? payload.message
      : "等我一下，我去市集找一模一樣的掛單…";
    return { mood: "thinking", text, html: escapeHtml(text) };
  }
  if (payload.status === "error") {
    const text = friendlyMascotError(payload.message || "");
    return { mood: "sorry", text, html: escapeHtml(text) };
  }
  const result = payload.result;
  const sell = result?.sell;
  if (!result || !sell) {
    return { mood: "sorry", text: "這次沒查到，等一下再試一次好嗎？" };
  }
  const html = sellSpeechHtml(sell);
  return {
    mood: sell.junk || sell.source === "none" || sell.noIdentical ? "sorry" : "happy",
    text: sell.speech,
    html,
    copyText: sell.copyText,
    offerRelax: sell.offerRelax,
    searchMode: sell.searchMode || result.filters?.searchMode || "normal",
    updateReady: update.status === "ready",
    updateDownload: update.status === "portable-available",
    updateMessage: update.status === "ready" ? "新版本好了，重新啟動就更新" : "",
  };
}


function notify(title: string, body: string, onClick?: () => void): boolean {
  try {
    if (Notification.isSupported()) {
      const note = new Notification({ title, body });
      if (onClick) note.on("click", onClick);
      note.show();
      tray?.setToolTip(`${title} — ${body}`);
      return true;
    }
  } catch (error) {
    logLine("系統通知失敗", error instanceof Error ? error.message : String(error));
  }
  tray?.setToolTip(`${title} — ${body}`);
  return false;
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
    presentCheck({ status: "error", message: "上一次查價還在進行，請稍候再試。" });
    return null;
  }
  checking = true;
  lastPriceResult = null;
  lastPriceError = "";
  lastRelaxed = false;
  lastRelaxChanges = [];
  const started = Date.now();
  try {
    logLine(explicitText ? "開始用指定文字查價" : "開始查價");
    if (!explicitText) await ensureGameFocus();
    presentCheck({ status: "loading", message: "正在讀取物品並查詢台服市集…" });
    const text = explicitText ?? (await readItemFromGame());
    if (!looksLikeItemText(text)) {
      throw new Error("剪貼簿內容不是物品資料。請在遊戲中把滑鼠移到物品上再查價，或先複製物品文字。");
    }
    lastItemText = text;
    const result = await trade.checkClipboardText(text);
    rememberSearchMode(result);
    lastPriceResult = result;
    const wait = Math.max(0, 700 - (Date.now() - started));
    if (wait) await delay(wait);
    presentCheck({ status: "result", result });
    logLine("查價完成", { total: result.total, league: result.league, name: result.item.displayName || result.item.name });
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    lastPriceError = message;
    logLine("查價失敗", message);
    presentCheck({ status: "error", message });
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
    presentCheck({ status: "error", message });
    return;
  }
  await runPriceCheck(text);
}

function rememberSearchMode(result: PriceCheckResult): void {
  const mode = result.filters?.searchMode === "base" ? "base" : "normal";
  if (settings.searchMode === mode) return;
  settings = saveSettings({ ...settings, searchMode: mode });
  broadcastUiSettings();
}

async function setSearchMode(mode: SearchMode): Promise<PriceCheckResult | null> {
  settings = saveSettings({ ...settings, searchMode: mode });
  broadcastUiSettings();
  if (!lastItemText) return null;
  await trade.ensureData();
  const item = parseItemText(lastItemText, trade.getCatalog());
  const filters = defaultSearchFilters(item, settings, mode);
  lastRelaxed = false;
  lastRelaxChanges = [];
  return researchWithFilters(filters, false, []);
}

async function researchWithFilters(filters: SearchFilters, relaxed = lastRelaxed, relaxChanges = lastRelaxChanges) {
  if (!lastItemText) throw new Error("還沒有可重查的物品。");
  researching = true;
  presentCheck({ status: "loading", message: "正在讀取物品並查詢台服市集…" });
  try {
    const result = await trade.checkClipboardText(lastItemText, filters, { relaxed, relaxChanges });
    rememberSearchMode(result);
    lastPriceResult = result;
    lastRelaxed = relaxed;
    lastRelaxChanges = relaxChanges;
    presentCheck({ status: "result", result });
    if (overlay?.isVisible()) sendOverlay({ status: "result", result }, { reposition: false });
    return result;
  } finally {
    researching = false;
  }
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
  hidePriceUi();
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
    { label: "提醒清單", click: () => showWatchList() },
    { label: "用剪貼簿文字查價", click: () => void checkClipboardText() },
    { label: "檢查更新", click: () => void checkForUpdates() },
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

function broadcastUiSettings(): void {
  for (const win of [overlay, mascot, settingsWindow, currencyWindow, watchWindow]) {
    if (win && !win.isDestroyed()) win.webContents.send("ui:settings", settings);
  }
}

function applySettingsSideEffects(previous?: AppSettings): void {
  broadcastUiSettings();
  if (!previous || previous.fontSize !== settings.fontSize) applyOverlaySize();
  if (mascot?.isVisible()) {
    const payload = (lastMascotPayload || { mood: "idle" }) as Record<string, unknown>;
    sendMascot(payload);
  }
  if (settings.priceView === "overlay") hideMascot();
}

function onUpdateState(state: UpdateState): void {
  for (const win of [overlay, mascot, settingsWindow]) {
    if (win && !win.isDestroyed()) win.webContents.send("update:state", state);
  }
  if (state.status === "ready") {
    sendMascot({
      mood: "happy",
      text: "新版本好了，重新啟動就更新",
      html: "新版本好了，重新啟動就更新",
      updateReady: true,
      updateMessage: "新版本好了，重新啟動就更新",
    });
    notify("新版本好了", "重新啟動就更新。遊戲進行中不會自動關掉。");
  } else if (state.status === "portable-available") {
    sendMascot({
      mood: "happy",
      text: state.message,
      html: escapeHtml(state.message),
      updateDownload: true,
      updateMessage: state.message,
    });
  }
}

async function gameIsForeground(): Promise<boolean> {
  if (process.platform !== "win32") return false;
  const foreground = await getForegroundWindowInfo();
  const game = Boolean(foreground.readable && titleLooksLikeGame(foreground.title, settings.gameTitleHints));
  if (game) lastGameForegroundAt = Date.now();
  return game;
}

function probeGameForeground(): Promise<boolean> {
  gameForegroundProbe = gameIsForeground();
  return gameForegroundProbe;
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
  ipcMain.handle("overlay:research", async (_event, filters: SearchFilters) => researchWithFilters(filters, false, []));
  ipcMain.handle("overlay:set-search-mode", async (_event, mode: string) => setSearchMode(mode === "base" ? "base" : "normal"));
  ipcMain.handle("overlay:relax", async () => {
    if (!lastPriceResult) throw new Error("還沒有可放寬的查詢。");
    const changes = relaxChangeList(enabledModTexts(lastPriceResult.filters), lastPriceResult.filters.searchMode);
    return researchWithFilters(relaxFilters(lastPriceResult.filters), true, changes);
  });
  ipcMain.handle("overlay:set-sort", async (_event, sort: SortPreference) => {
    const next = normalizeSort(sort);
    settings = saveSettings({ ...settings, sortView: next.view, sortKey: next.key, sortDir: next.dir });
    if (!lastPriceResult) return null;
    const arranged = groupAndSortListings(lastPriceResult.listings, next, lastPriceResult.currencyPanel);
    lastPriceResult = { ...lastPriceResult, listings: arranged.listings, groups: arranged.groups, sort: next };
    presentCheck({ status: "result", result: lastPriceResult });
    if (overlay?.isVisible()) sendOverlay({ status: "result", result: lastPriceResult }, { reposition: false });
    return lastPriceResult;
  });
  ipcMain.handle("ui:get", async () => settings);
  ipcMain.handle("ui:set-font", async (_event, fontSize: string) => {
    const previous = settings;
    settings = saveSettings({ ...settings, fontSize: normalizeFontSize(fontSize) });
    applySettingsSideEffects(previous);
    return settings;
  });
  ipcMain.handle("ui:set-details", async (_event, show: boolean) => {
    settings = saveSettings({ ...settings, showListingDetails: Boolean(show) });
    broadcastUiSettings();
    return settings;
  });
  ipcMain.handle("price:copy", async (_event, text: string) => {
    clipboard.writeText(String(text || ""));
    return true;
  });
  ipcMain.on("mascot:interactive", (_event, interactive: boolean) => {
    if (!mascot || mascot.isDestroyed()) return;
    mascot.setIgnoreMouseEvents(!interactive, { forward: true });
    if (interactive) void probeGameForeground();
  });
  ipcMain.on("mascot:open-overlay", () => {
    if (lastOverlayPayload) sendOverlay(lastOverlayPayload, { reposition: true });
    else if (lastPriceResult) sendOverlay({ status: "result", result: lastPriceResult }, { reposition: true });
  });
  ipcMain.on("mascot:hide", () => {
    if (!mascotHovering) hideMascot();
  });
  ipcMain.on("mascot:hover", (_event, hovering: boolean) => {
    mascotHovering = Boolean(hovering);
    if (hovering) void probeGameForeground();
  });
  ipcMain.handle("update:install", async () => {
    if (gameForegroundProbe) await gameForegroundProbe;
    const gameNow = await gameIsForeground();
    if (shouldDeferUpdateInstall(gameNow, lastGameForegroundAt, Date.now())) {
      logLine("遊戲進行中，延後安裝更新");
      notify("先不要更新", "遊戲還在前景。關掉遊戲或等你離開後，再重新啟動就會更新。");
      return false;
    }
    return installUpdateNow();
  });
  ipcMain.on("update:open-download", () => openUpdateDownload());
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
    const previous = settings;
    settings = saveSettings({ ...settings, ...next, fontSizeMigrated: true });
    applySettingsSideEffects(previous);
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
  ipcMain.handle("valuable:run", async () => {
    const report = await features.runValuable();
    if (report.summary) {
      sendMascot({
        mood: "happy",
        text: report.summary,
        html: escapeHtml(report.summary),
      });
    }
    return report;
  });
  ipcMain.on("valuable:cancel", () => features.cancelValuable());
  ipcMain.handle("valuable:cache", async () => features.cachedValuable());
  ipcMain.handle("watch:add", async (_event, input: { kind?: "sell" | "buy"; amount?: number; currency?: string; currencyName?: string }) => features.addWatch(input));
  ipcMain.handle("watch:add-sell", async () => features.addSellWatch());
  ipcMain.handle("watch:list", async () => features.watchState());
  ipcMain.handle("watch:update", async (_event, id: string, patch: { targetAmount?: number; targetCurrency?: string; targetCurrencyName?: string; paused?: boolean }) => {
    features.updateWatch(id, patch);
    return features.watchState();
  });
  ipcMain.handle("watch:delete", async (_event, id: string) => {
    features.deleteWatch(id);
    return features.watchState();
  });
  ipcMain.handle("watch:interval", async (_event, minutes: number) => features.setIntervalMin(minutes));
  ipcMain.handle("watch:resume", async () => features.resumePolling());
  ipcMain.on("watch:open", () => showWatchList());
  ipcMain.handle("settings:open-log", async () => {
    openLogFile();
    return logFilePath();
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function captureWindow(win: BrowserWindow | null, file: string): Promise<void> {
  if (!win || win.isDestroyed()) throw new Error(`無法截圖：${file}`);
  await delay(250);
  const image = await win.webContents.capturePage();
  writeFileSync(file, image.toPNG());
}

const CAPTURE_RING = `物品種類: 戒指
稀有度: 稀有
龍災 螺旋
金光戒指
--------
需求:
等級: 40
--------
物品等級: 72
--------
增加 12% 找到的物品稀有度 (implicit)
--------
+48 最大生命
+28% 火焰抗性
+25% 冰冷抗性
增加 14% 找到的物品稀有度
`;

const CAPTURE_BOW = `物品種類: 弓
稀有度: 稀有
精魂 寶記
狂熱者之弓
--------
物理傷害: 31-47
閃電傷害: 4-89 (augmented)
暴擊率: 5.00%
每秒攻擊次數: 1.20
--------
需求:
等級: 39
敏捷: 90
--------
插槽: S S
--------
物品等級: 43
--------
附加 2 至 40 閃電傷害 (rune)
--------
附加 2 至 49 閃電傷害
+14% 的暴擊傷害加成
每擊中一個敵人，獲得 3 生命
每個被擊殺的敵人，獲得 11 魔力
+45 最大生命
+32% 火焰抗性
`;

async function readOverlayCaptureState(): Promise<{ layout: any; overlayText: string }> {
  const layout = overlay && !overlay.isDestroyed()
    ? await overlay.webContents.executeJavaScript("window.measureOverlayLayout && window.measureOverlayLayout()")
    : null;
  const overlayText = overlay && !overlay.isDestroyed()
    ? await overlay.webContents.executeJavaScript("document.body.innerText")
    : "";
  return { layout, overlayText: String(overlayText || "") };
}

async function captureWorkAreaScreenshots(dir: string): Promise<number> {
  mkdirSync(dir, { recursive: true });
  try {
    overlayPinned = true;
    const previous = settings;
    settings = saveSettings({ ...settings, fontSize: "xlarge", priceView: "mascot", searchMode: "normal" });
    applySettingsSideEffects(previous);
    const tag = captureWorkArea ? `${captureWorkArea.width}x${captureWorkArea.height}` : "native";

    clipboard.writeText(CAPTURE_RING);
    await checkClipboardText();
    await delay(600);
    if (lastOverlayPayload) sendOverlay(lastOverlayPayload, { reposition: true });
    await delay(400);
    await captureWindow(overlay, join(dir, `overlay-ring-${tag}.png`));
    await captureWindow(overlay, join(dir, `overlay-${tag}.png`));
    await captureWindow(mascot, join(dir, `mascot-${tag}.png`));
    const ringState = await readOverlayCaptureState();
    writeFileSync(
      join(dir, `layout-ring-${tag}.json`),
      `${JSON.stringify({
        workArea: captureWorkArea,
        overlay: overlay?.getBounds() || null,
        layout: ringState.layout,
        searchMode: lastPriceResult?.filters?.searchMode || "",
        suggestedText: lastPriceResult?.sell?.suggestedText || "",
        cheapCount: lastPriceResult?.cheapList?.rows?.length || 0,
        maxBoxOk: ringState.layout?.maxBoxOk || false,
        cheapFitRows: ringState.layout?.cheapFitRows || 0,
        cheapVisibleRows: ringState.layout?.cheapVisibleRows || 0,
      }, null, 2)}\n`,
    );
    writeFileSync(join(dir, `layout-${tag}.json`), `${JSON.stringify({
      workArea: captureWorkArea,
      overlay: overlay?.getBounds() || null,
      layout: ringState.layout,
    }, null, 2)}\n`);
    if (!ringState.layout?.twoColumn) throw new Error(`浮窗在 ${tag} 不是左右兩欄`);
    if ((ringState.layout.fontPx || 0) < 26) throw new Error(`浮窗在 ${tag} 字體只有 ${ringState.layout.fontPx}px`);
    if ((ringState.layout.left?.width || 0) < 380) throw new Error(`浮窗在 ${tag} 左欄只有 ${ringState.layout.left?.width}px`);
    if ((ringState.layout.leftShare || 0) < 0.4) throw new Error(`浮窗在 ${tag} 左欄比例只有 ${ringState.layout.leftShare}`);
    if (lastPriceResult?.filters?.searchMode !== "normal") throw new Error(`戒指截圖進了底材模式`);
    if (!lastPriceResult?.sell?.suggestedText) throw new Error(`戒指截圖沒有建議掛價：${lastPriceResult?.sell?.speech || lastPriceError || "無"}`);
    if (!ringState.overlayText.includes("建議掛") || !ringState.overlayText.includes("前 10 便宜") || !ringState.overlayText.includes("詞綴（勾選 = 必須有）")) {
      throw new Error(`浮窗在 ${tag} 第一眼缺少建議掛、前 10 便宜或詞綴標題`);
    }
    if (ringState.overlayText.includes("最值錢的詞結果") && ringState.overlayText.includes("拿掉這條")) {
      throw new Error(`浮窗在 ${tag} 第一眼就展開了最值錢的詞結果`);
    }
    if (!ringState.layout?.maxBoxOk) throw new Error(`浮窗在 ${tag} 的數值欄被裁切`);
    if (!ringState.layout?.defaultBoundOk) throw new Error(`浮窗在 ${tag} 預設沒有只顯示一個數值欄`);
    if (!ringState.layout?.modOneLineOk) throw new Error(`浮窗在 ${tag} 的詞綴沒有排成一列`);
    if (ringState.layout?.modTextClipped) throw new Error(`戒指在 ${tag} 的詞綴被截成省略號`);
    if (!ringState.overlayText.includes("增加 12% 找到的物品稀有度") || !ringState.overlayText.includes("增加 14% 找到的物品稀有度")) {
      throw new Error(`戒指在 ${tag} 沒有完整顯示稀有度詞綴`);
    }
    if ((ringState.layout.modCount || 0) < 5) throw new Error(`戒指在 ${tag} 只看到 ${ringState.layout.modCount || 0} 條詞綴`);
    if (!ringState.layout?.modsVisibleOk) throw new Error(`戒指在 ${tag} 的詞綴或汙染／插槽沒有完整顯示`);
    if (ringState.layout?.filtersNeedScroll) throw new Error(`戒指在 ${tag} 的左欄需要捲動`);
    if (!ringState.overlayText.includes("顯示上限") || !ringState.overlayText.includes("汙染") || !ringState.overlayText.includes("插槽")) {
      throw new Error(`戒指在 ${tag} 缺少顯示上限、汙染或插槽`);
    }
    if (captureWorkArea && captureWorkArea.height <= 864 && !ringState.layout?.compactHero) {
      throw new Error(`浮窗在 ${tag} 沒有改成精簡建議列`);
    }
    if (ringState.layout?.compactHero && !ringState.layout?.compactHeroOneRow) {
      throw new Error(`浮窗在 ${tag} 的精簡建議列沒有完整排成一列`);
    }
    if (ringState.layout?.compactHero && (!ringState.overlayText.includes("第二低") || !ringState.overlayText.includes("已略過"))) {
      throw new Error(`浮窗在 ${tag} 的精簡建議列缺少第二低或已略過`);
    }
    if (ringState.overlayText.includes("其他通貨最低")) {
      throw new Error(`浮窗在 ${tag} 仍顯示其他通貨最低`);
    }
    const needFit = captureWorkArea && captureWorkArea.height >= 1080 ? 10 : 5;
    if ((ringState.layout?.cheapFitRows || 0) < needFit) {
      throw new Error(`浮窗在 ${tag} 的前 10 便宜只排得下 ${ringState.layout?.cheapFitRows || 0} 列，需要 ${needFit} 列`);
    }
    if (overlay && !overlay.isDestroyed()) {
      await overlay.webContents.executeJavaScript(`document.getElementById("show-max-toggle")?.click()`);
      await delay(200);
      const shown = await readOverlayCaptureState();
      await captureWindow(overlay, join(dir, `overlay-ring-max-${tag}.png`));
      if (!shown.layout?.showMaxBoxes) throw new Error(`浮窗在 ${tag} 點了顯示上限後沒有打開上限欄`);
      const maxCount = await overlay.webContents.executeJavaScript(`document.querySelectorAll("[data-mod-max]").length`);
      if (Number(maxCount) < 5) throw new Error(`浮窗在 ${tag} 顯示上限後只有 ${maxCount} 個上限欄`);
      await overlay.webContents.executeJavaScript(`document.getElementById("show-max-toggle")?.click()`);
      await delay(150);
    }

    clipboard.writeText(CAPTURE_BOW);
    await checkClipboardText();
    await delay(600);
    if (lastOverlayPayload) sendOverlay(lastOverlayPayload, { reposition: true });
    await delay(400);
    await captureWindow(overlay, join(dir, `overlay-bow-${tag}.png`));
    const bowState = await readOverlayCaptureState();
    writeFileSync(
      join(dir, `layout-bow-${tag}.json`),
      `${JSON.stringify({
        workArea: captureWorkArea,
        overlay: overlay?.getBounds() || null,
        layout: bowState.layout,
        searchMode: lastPriceResult?.filters?.searchMode || "",
        total: lastPriceResult?.total || 0,
        speech: lastPriceResult?.sell?.speech || "",
      }, null, 2)}\n`,
    );
    if (!bowState.layout?.twoColumn) throw new Error(`弓在 ${tag} 不是左右兩欄`);
    if ((bowState.layout.fontPx || 0) < 26) throw new Error(`弓在 ${tag} 字體只有 ${bowState.layout.fontPx}px`);
    if (!bowState.layout?.modOneLineOk) throw new Error(`弓在 ${tag} 的詞綴沒有排成一列`);
    if ((bowState.layout.modCount || 0) < 7) throw new Error(`弓在 ${tag} 只看到 ${bowState.layout.modCount || 0} 條詞綴`);
    if (!bowState.overlayText.includes("詞綴（勾選 = 必須有）") || !bowState.overlayText.includes("顯示上限")) {
      throw new Error(`弓在 ${tag} 缺少詞綴標題或顯示上限`);
    }
    if (captureWorkArea && captureWorkArea.width === 1366 && captureWorkArea.height === 768) {
      if (!bowState.layout?.modsVisibleOk && (bowState.layout?.filtersOverflowPx || 0) > 48) {
        throw new Error(`弓在 1366x768 需要捲動 ${bowState.layout?.filtersOverflowPx || 0}px`);
      }
    }
    return 0;
  } catch (error) {
    logLine("截圖失敗", error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function captureScreenshots(dir: string): Promise<number> {
  if (captureWorkArea) return captureWorkAreaScreenshots(dir);
  mkdirSync(dir, { recursive: true });
  const ring = `物品種類: 戒指
稀有度: 稀有
龍災 螺旋
金光戒指
--------
需求:
等級: 40
--------
物品等級: 72
--------
增加 12% 找到的物品稀有度 (implicit)
--------
+48 最大生命
+28% 火焰抗性
+25% 冰冷抗性
增加 14% 找到的物品稀有度
`;
  try {
    const previousFont = settings;
    settings = saveSettings({ ...settings, fontSize: "xlarge", priceView: "mascot", searchMode: "normal" });
    applySettingsSideEffects(previousFont);
    sendMascot({ mood: "idle", text: "" });
    await delay(400);
    await captureWindow(mascot, join(dir, "mascot-idle.png"));

    presentCheck({ status: "loading", message: "正在讀取物品並查詢台服市集…" });
    await delay(400);
    await captureWindow(mascot, join(dir, "mascot-thinking.png"));

    clipboard.writeText(ring);
    await checkClipboardText();
    await delay(500);
    await captureWindow(mascot, join(dir, "mascot-price.png"));

    settingsWindow?.hide();
    if (lastOverlayPayload) sendOverlay(lastOverlayPayload, { reposition: true });
    await delay(500);
    await captureWindow(overlay, join(dir, "overlay-two-column.png"));
    await captureWindow(mascot, join(dir, "mascot-click-through-overlay.png"));
    const screens = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 1920, height: 1200 } });
    if (screens[0]) writeFileSync(join(dir, "desktop-overlay-and-mascot.png"), screens[0].thumbnail.toPNG());
    overlay?.setMinimumSize(640, 520);
    overlay?.setSize(780, 760);
    await delay(300);
    await captureWindow(overlay, join(dir, "overlay-narrow-two-column.png"));
    applyOverlaySize();
    if (lastOverlayPayload) sendOverlay(lastOverlayPayload, { reposition: true });

    presentCheck({ status: "error", message: "剪貼簿內容不是物品資料。請在遊戲中把滑鼠移到物品上再查價，或先複製物品文字。" });
    await delay(400);
    await captureWindow(mascot, join(dir, "mascot-error.png"));

    clipboard.writeText(ring);
    await checkClipboardText();
    if (lastOverlayPayload) sendOverlay(lastOverlayPayload, { reposition: true });
    showSettings();
    await delay(400);
    await captureWindow(settingsWindow, join(dir, "settings-default.png"));
    await settingsWindow?.webContents.executeJavaScript(`
      (() => {
        const details = document.querySelector("details");
        if (details) details.open = true;
        document.getElementById("statTolerance")?.scrollIntoView({ block: "center" });
        return document.getElementById("statTolerance")?.value || "";
      })()
    `);
    await delay(300);
    await captureWindow(settingsWindow, join(dir, "settings-tolerance.png"));
    await captureWindow(overlay, join(dir, "overlay-font-large.png"));

    const previous = settings;
    settings = saveSettings({ ...settings, fontSize: "xlarge" });
    applySettingsSideEffects(previous);
    if (lastOverlayPayload) sendOverlay(lastOverlayPayload, { reposition: false });
    await delay(400);
    await captureWindow(overlay, join(dir, "overlay-font-xlarge.png"));
    await captureWindow(settingsWindow, join(dir, "settings-xlarge.png"));
    await captureWindow(mascot, join(dir, "mascot-font-xlarge.png"));

    const previousMode = settings;
    settings = saveSettings({ ...settings, fontSize: "xlarge", searchMode: "normal" });
    applySettingsSideEffects(previousMode);
    const magic = `物品種類: 項鍊
稀有度: 魔法
圍城的附魔者之赤紅項鍊
赤紅項鍊
--------
物品等級: 80
--------
3.1每秒生命回復 (implicit)
增加43%護甲值
+2全部法術技能等級
`;
    clipboard.writeText(magic);
    await checkClipboardText();
    await delay(500);
    await captureWindow(mascot, join(dir, "mascot-base-mode.png"));
    if (lastOverlayPayload) sendOverlay(lastOverlayPayload, { reposition: true });
    await delay(500);
    await captureWindow(overlay, join(dir, "overlay-base-mode.png"));

    const beforeBow = settings;
    settings = saveSettings({ ...settings, searchMode: "normal" });
    applySettingsSideEffects(beforeBow);
    const bow = `物品種類: 弓
稀有度: 稀有
精魂 寶記
狂熱者之弓
--------
物理傷害: 31-47
閃電傷害: 4-89 (augmented)
暴擊率: 5.00%
每秒攻擊次數: 1.20
--------
需求:
等級: 39
敏捷: 90
--------
插槽: S S
--------
物品等級: 43
--------
附加 2 至 40 閃電傷害 (rune)
--------
附加 2 至 49 閃電傷害
+14% 的暴擊傷害加成
每擊中一個敵人，獲得 3 生命
每個被擊殺的敵人，獲得 11 魔力
+45 最大生命
+32% 火焰抗性
`;
    clipboard.writeText(bow);
    await checkClipboardText();
    if (lastOverlayPayload) sendOverlay(lastOverlayPayload, { reposition: true });
    await delay(500);
    await captureWindow(overlay, join(dir, "overlay-range-mods.png"));
    if (lastPriceResult?.sell?.speech !== "沒有詞綴相同的掛單，可能很稀有" || lastPriceResult.sell.junk) {
      throw new Error(`0 筆相同掛單畫面不正確：${lastPriceResult?.sell?.speech || "無"}`);
    }
    await captureWindow(overlay, join(dir, "overlay-no-identical.png"));
    await captureWindow(mascot, join(dir, "mascot-no-identical.png"));

    const cheapRare = `稀有度: 稀有
苦痛 防身甲
苦行者裝束
--------
物品等級: 53
--------
+43精魂
+20%冰冷抗性
+21%閃電抗性
減少38%你身上的中毒持續時間
`;
    clipboard.writeText(cheapRare);
    await checkClipboardText();
    if (lastOverlayPayload) sendOverlay(lastOverlayPayload, { reposition: true });
    await delay(500);
    if (!lastPriceResult?.sell?.junk || !String(lastPriceResult.sell.speech || "").includes("不太值錢，賣商店就好")) {
      throw new Error(`低價相同掛單沒有判定為垃圾：${lastPriceResult?.sell?.speech || "無"}`);
    }
    await captureWindow(overlay, join(dir, "overlay-junk.png"));
    await captureWindow(mascot, join(dir, "mascot-junk.png"));

    clipboard.writeText(ring);
    await checkClipboardText();
    if (lastOverlayPayload) sendOverlay(lastOverlayPayload, { reposition: true });
    await delay(400);
    const valuable = await features.runValuable();
    sendMascot({ mood: "happy", text: valuable.summary, html: escapeHtml(valuable.summary) });
    await overlay?.webContents.executeJavaScript(`
      (() => {
        const panel = document.getElementById("valuable-panel");
        if (panel) {
          panel.hidden = false;
          panel.open = true;
        }
      })()
    `);
    await delay(400);
    await captureWindow(overlay, join(dir, "overlay-valuable-mods.png"));
    await captureWindow(mascot, join(dir, "mascot-valuable-mods.png"));
    await overlay?.webContents.executeJavaScript(`document.getElementById("copy-suggest")?.click()`);
    await delay(300);
    await captureWindow(overlay, join(dir, "overlay-undercut-toggle.png"));
    await features.addSellWatch();
    showWatchList();
    await delay(400);
    await captureWindow(watchWindow, join(dir, "watch-list.png"));
    const alertListing = [...(lastPriceResult?.listings || [])]
      .filter((listing) => listing.convertedAmount != null)
      .sort((left, right) => (left.convertedAmount || 0) - (right.convertedAmount || 0))[0];
    if (alertListing) {
      const suggestion = lastPriceResult?.sell?.suggestedText || "";
      const text = suggestion
        ? `有人掛 ${alertListing.amount} ${alertListing.currencyName}了，建議改成 ${suggestion}`
        : `有人掛 ${alertListing.amount} ${alertListing.currencyName}了，建議改成 ${alertListing.amount}`;
      sendMascot({
        mood: "happy",
        text,
        html: escapeHtml(text),
        tradeUrl: lastPriceResult?.tradeUrl || "",
      });
    }
    await delay(400);
    await captureWindow(mascot, join(dir, "mascot-watch-alert.png"));
    return 0;
  } catch (error) {
    logLine("截圖失敗", error instanceof Error ? error.message : String(error));
    return 1;
  }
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
      `遊戲中按 ${hotkey} 查價，按 ${prettyHotkey(settings.tradeHotkey)} 直接開台服交易站。右下角的小價會告訴你物品值多少。`,
    );
  }
  if (process.platform === "win32" && elevated === false) {
    notify(
      "本程式目前不是系統管理員",
      "若遊戲以系統管理員執行，遊戲中的熱鍵會沒有反應。請以系統管理員身分重新開啟本程式。",
    );
  }
}

const gotLock = smokeMode || Boolean(captureDir) || app.requestSingleInstanceLock();
if (smokeMode) startSmokeWatchdog();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    notify("流亡黯道2台服查價已在執行", `遊戲中按 ${prettyHotkey(settings?.hotkey || "CommandOrControl+D")} 查價。`);
    showSettings();
  });
  app.whenReady().then(async () => {
    if (smokeMode) setSmokeStep("when-ready");
    app.setAppUserModelId("tw.poe2.pricecheck");
    settings = loadSettings();
    trade = new TradeClient(join(app.getPath("userData"), "trade-cache"), () => settings);
    if (smokeMode) {
      trade.enableSmokeReuse();
      // A 300s search window penalty is 1800s. Smoke must fail instead of
      // sitting on that wait until the harness kills the process.
      trade.setMaxRateWaitMs(6 * 60 * 1000);
    }
    trade.setWaitListener((remainingMs) => {
      const message = rateLimitWaitMessage(remainingMs);
      logLine("交易站流量限制，等待後重試", { remainingMs });
      if (checking || researching) {
        presentCheck({ status: "loading", message });
        return;
      }
      if (overlay?.isVisible()) {
        void overlay.webContents.executeJavaScript(
          `(() => { const el = document.getElementById("tool-status"); if (el) el.textContent = ${JSON.stringify(message)}; return Boolean(el); })()`,
        );
      } else if (mascot?.isVisible()) {
        sendMascot({ mood: "thinking", text: message, html: escapeHtml(message) });
      }
    });
    features = new MarketFeatures({
      userData: () => app.getPath("userData"),
      trade: () => trade,
      lastResult: () => lastPriceResult,
      lastItemText: () => lastItemText,
      onValuableProgress: (progress) => overlay?.webContents.send("valuable:progress", progress),
      onWatchAlert: (alert) => {
        notify(alert.text.startsWith("有人掛") ? "被削價提醒" : "降價提醒", alert.text, () => {
          if (alert.tradeUrl.startsWith("https://pathofexile.tw/")) void shell.openExternal(alert.tradeUrl);
        });
        sendMascot({
          mood: "happy",
          text: alert.text,
          html: escapeHtml(alert.text),
          tradeUrl: alert.tradeUrl,
        });
      },
      onWatchesChanged: (file) => {
        watchWindow?.webContents.send("watch:state", file);
        overlay?.webContents.send("watch:state", file);
      },
      smokeMode,
      captureMode: Boolean(captureDir),
    });
    features.start();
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
    mascot = createMascot();
    const hotkeyOk = registerHotkeys();
    try {
      if (smokeMode) setSmokeStep("ensure-data");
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
    startAutoUpdate(onUpdateState, { smokeMode });
    await announceStartup(hotkeyOk);
    if (!smokeMode && settings.priceView === "mascot") {
      sendMascot({ mood: "idle", text: "" });
    }
    if (isDevLinux && !smokeMode) {
      showSettings();
    }
    if (captureDir) {
      overlayPinned = true;
      const code = await captureScreenshots(captureDir);
      app.exit(code);
      return;
    }
    if (smokeMode) {
      settings = saveSettings({ ...settings, searchMode: "normal" });
      overlayPinned = true;
      setSmokeStep("run-smoke");
      const code = await runSmokeTest({
        hotkeyOk,
        hotkey: settings.hotkey,
        getOverlay: () => overlay,
        getMascot: () => mascot,
        getLastResult: () => lastPriceResult,
        getLastError: () => lastPriceError,
        getLastOverlayPayload: () => lastOverlayPayload,
        getLastMascotPayload: () => lastMascotPayload,
        runPriceCheck,
        checkClipboardText,
        ensureData: () => trade.ensureData(),
        openFullOverlay: () => {
          if (lastOverlayPayload) sendOverlay(lastOverlayPayload, { reposition: true });
        },
        researchFilters: async (filters: SearchFilters) => researchWithFilters(filters, false, []),
        openTradeSearch: (text?: string) => runOpenTradeSearch(text),
        getLastTradeUrl: () => lastTradeOpenUrl,
        getTradeHotkey: () => settings.tradeHotkey,
        tradeHotkeyRegistered: Boolean(registeredTradeHotkey && globalShortcut.isRegistered(settings.tradeHotkey)),
        getCurrencyPanel: () => trade.getCurrencyPanel(settings.league, false, ["divine", "chaos"]),
        getSettings: () => settings,
        setSearchMode: async (mode) => {
          settings = saveSettings({ ...settings, searchMode: mode });
        },
        runValuable: () => features.runValuable(),
        addWatch: () => features.addWatch(),
        addSellWatch: () => features.addSellWatch(),
        getWatches: () => features.watchState(),
        showWatchList: () => showWatchList(),
        getWatchWindow: () => watchWindow,
        showToast: (title: string, body: string) => notify(title, body),
      });
      finishSmokeWatchdog();
      app.exit(code);
    }
  }).catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    logLine("啟動失敗", message);
    if (smokeMode) {
      setSmokeStep("startup-failed");
      const out = process.argv.find((item) => item.startsWith("--smoke-out="))?.slice("--smoke-out=".length) || process.env.POE2_SMOKE_OUT || "";
      if (out) {
        try {
          writeFileSync(out, `${JSON.stringify({ ok: false, started: false, stuckStep: "startup-failed", errors: [message] }, null, 2)}\n`, "utf8");
        } catch {
          // Harness can still read the progress file.
        }
      }
      finishSmokeWatchdog();
    } else {
      dialog.showErrorBox("流亡黯道2台服查價啟動失敗", message);
    }
    app.exit(1);
  });
}

app.on("will-quit", () => {
  features?.stop();
  globalShortcut.unregisterAll();
});

app.on("window-all-closed", () => {
  // Keep running in the tray.
});

app.on("before-quit", () => {
  (app as typeof app & { quitting?: boolean }).quitting = true;
});

export type { PriceCheckResult };
