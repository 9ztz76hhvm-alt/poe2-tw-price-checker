import { app, BrowserWindow, clipboard, globalShortcut } from "electron";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { looksLikeItemText } from "../shared/parser";
import type { AppSettings, CurrencyPanel, PriceCheckResult, SearchFilters } from "../shared/types";
import { logLine } from "./log";
import { setSmokeStep, smokeOutPath, withTimeout } from "./smoke-watchdog";
import { getForegroundWindowInfo, isCurrentProcessElevated, sendCopyChord } from "./windows-input";
import { wasSandboxDisabledForElevation } from "./windows-sandbox";

const RARE_RING = `物品種類: 戒指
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

const SAMPLE_ITEM = `物品種類: 戒指
稀有度: 傳奇
幽暗之語
鍛鐵戒指
--------
需求:
等級: 16
--------
物品等級: 81
--------
攻擊附加 1 至 4 物理傷害 (implicit)
--------
5.7 每秒生命回復
攻擊附加 6 至 8 混沌傷害
+17% 的護甲值也會套用至混沌傷害
--------
若邪惡必須永遠存在，那就如此吧。
擁抱它。成為它的主人。
`;

export interface SmokeContext {
  hotkeyOk: boolean;
  hotkey: string;
  getOverlay: () => BrowserWindow | null;
  getMascot: () => BrowserWindow | null;
  getLastResult: () => PriceCheckResult | null;
  getLastError: () => string;
  getLastOverlayPayload: () => unknown;
  getLastMascotPayload: () => unknown;
  runPriceCheck: (explicitText?: string) => Promise<PriceCheckResult | null>;
  checkClipboardText: () => Promise<void>;
  ensureData: () => Promise<void>;
  openFullOverlay: () => void;
  researchFilters: (filters: SearchFilters) => Promise<PriceCheckResult | null>;
  openTradeSearch: (text?: string) => Promise<string>;
  getLastTradeUrl: () => string;
  getTradeHotkey: () => string;
  tradeHotkeyRegistered: boolean;
  getCurrencyPanel: () => Promise<{ rates?: unknown[]; source?: string; league?: string }>;
  getSettings: () => AppSettings;
  setSearchMode: (mode: "normal" | "base") => Promise<void>;
  runValuable: () => Promise<{ rows?: Array<{ explanation?: string }>; summary?: string }>;
  addWatch: () => Promise<{ id?: string; targetAmount?: number }>;
  addSellWatch: () => Promise<{ id?: string; kind?: string; targetAmount?: number }>;
  getWatches: () => { watches?: unknown[] };
  showWatchList: () => void;
  getWatchWindow: () => BrowserWindow | null;
  showToast: (title: string, body: string) => boolean;
}

interface SmokeReport {
  ok: boolean;
  started: boolean;
  hotkeyRegistered: boolean;
  hotkey: string;
  overlayCreated: boolean;
  mascotCreated: boolean;
  mascotShowingResult: boolean;
  clipboardCheckOk: boolean;
  layoutStableOk: boolean;
  windowStableOk: boolean;
  twoColumnOk: boolean;
  strictModsOk: boolean;
  noSilentRelaxOk: boolean;
  copyPathOk: boolean;
  copySkipped: boolean;
  tradeOk: boolean;
  tradeTotal: number;
  tradeUrl: string;
  itemName: string;
  filterToggleOk: boolean;
  groupedSortOk: boolean;
  headlineConvertedOk: boolean;
  realPricesOk: boolean;
  baseModeOk: boolean;
  tradeHotkeyRegistered: boolean;
  tradeHotkey: string;
  tradeOpenOk: boolean;
  tradeHomeOk: boolean;
  tradeOverlaySkipped: boolean;
  currencyPanelOk: boolean;
  taiwanOnlyOk: boolean;
  valuableOk: boolean;
  watchOk: boolean;
  junkRuleOk: boolean;
  outlierRuleOk: boolean;
  cheapListOk: boolean;
  toastOk: boolean;
  foregroundTitle: string;
  elevated: boolean | null;
  sandboxDisabledForElevation: boolean;
  errors: string[];
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readPageScript(win: BrowserWindow | null | undefined, script: string, label: string): Promise<unknown> {
  if (!win || win.isDestroyed()) return null;
  return withTimeout(win.webContents.executeJavaScript(script), 15000, label);
}

function overlayShowingResult(ctx: SmokeContext): boolean {
  const overlay = ctx.getOverlay();
  const payload = ctx.getLastOverlayPayload() as { status?: string } | null;
  return Boolean(overlay && !overlay.isDestroyed() && overlay.isVisible() && payload?.status === "result");
}

function mascotShowingResult(ctx: SmokeContext): boolean {
  const mascot = ctx.getMascot();
  const payload = ctx.getLastMascotPayload() as { mood?: string } | null;
  return Boolean(mascot && !mascot.isDestroyed() && mascot.isVisible() && (payload?.mood === "happy" || payload?.mood === "sorry"));
}

async function measureLayout(ctx: SmokeContext) {
  const overlay = ctx.getOverlay();
  if (!overlay || overlay.isDestroyed()) return null;
  const bounds = overlay.getBounds();
  const anchor = await readPageScript(overlay, "window.measureFilterAnchor && window.measureFilterAnchor()", "量測詞綴位置");
  return { bounds, anchor };
}

async function createDummyGameWindow(): Promise<BrowserWindow> {
  const win = new BrowserWindow({
    width: 720,
    height: 520,
    show: true,
    title: "流亡黯道 2",
    autoHideMenuBar: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
    },
  });
  const html = `<!DOCTYPE html>
<html lang="zh-Hant">
  <body>
    <textarea id="item" style="width:100%;height:100%">${SAMPLE_ITEM.replace(/</g, "&lt;")}</textarea>
    <script>
      const area = document.getElementById("item");
      area.focus();
      area.select();
    </script>
  </body>
</html>`;
  const dir = join(app.getPath("userData"), "smoke");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "dummy-game.html");
  writeFileSync(file, html, "utf8");
  await withTimeout(win.loadFile(file), 15000, "載入模擬遊戲視窗");
  win.setTitle("流亡黯道 2");
  win.show();
  win.focus();
  await readPageScript(
    win,
    `document.getElementById("item").focus(); document.getElementById("item").select(); true;`,
    "選取模擬遊戲文字",
  );
  return win;
}

async function copyFromDummyWindow(): Promise<boolean> {
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    const dummy = await createDummyGameWindow();
    try {
      dummy.setAlwaysOnTop(true);
      dummy.show();
      dummy.moveTop();
      dummy.focus();
      await readPageScript(
        dummy,
        `document.getElementById("item").focus(); document.getElementById("item").select(); true;`,
        "選取模擬遊戲文字",
      );
      clipboard.writeText("");
      await delay(250);
      await sendCopyChord(false);
      const started = Date.now();
      while (Date.now() - started < 2500) {
        const text = clipboard.readText();
        if (looksLikeItemText(text) && text.includes("幽暗之語")) {
          logLine("煙霧測試已從模擬遊戲視窗複製物品文字", { attempt });
          return true;
        }
        await delay(50);
      }
      logLine("煙霧測試複製尚未成功", { attempt, clipboard: clipboard.readText().slice(0, 80) });
    } finally {
      if (!dummy.isDestroyed()) dummy.close();
    }
    await delay(300);
  }
  return false;
}

export async function runSmokeTest(ctx: SmokeContext): Promise<number> {
  const report: SmokeReport = {
    ok: false,
    started: true,
    hotkeyRegistered: ctx.hotkeyOk && globalShortcut.isRegistered(ctx.hotkey),
    hotkey: ctx.hotkey,
    overlayCreated: Boolean(ctx.getOverlay() && !ctx.getOverlay()?.isDestroyed()),
    mascotCreated: Boolean(ctx.getMascot() && !ctx.getMascot()?.isDestroyed()),
    mascotShowingResult: false,
    clipboardCheckOk: false,
    layoutStableOk: false,
    windowStableOk: false,
    twoColumnOk: false,
    strictModsOk: false,
    noSilentRelaxOk: false,
    copyPathOk: false,
    copySkipped: process.platform !== "win32",
    tradeOk: false,
    tradeTotal: 0,
    tradeUrl: "",
    itemName: "",
    filterToggleOk: false,
    groupedSortOk: false,
    headlineConvertedOk: false,
    realPricesOk: false,
    baseModeOk: false,
    tradeHotkeyRegistered: ctx.tradeHotkeyRegistered,
    tradeHotkey: ctx.getTradeHotkey(),
    tradeOpenOk: false,
    tradeHomeOk: false,
    tradeOverlaySkipped: false,
    currencyPanelOk: false,
    taiwanOnlyOk: false,
    valuableOk: false,
    watchOk: false,
    junkRuleOk: false,
    outlierRuleOk: false,
    cheapListOk: false,
    toastOk: false,
    foregroundTitle: "",
    elevated: isCurrentProcessElevated(),
    sandboxDisabledForElevation: wasSandboxDisabledForElevation(),
    errors: [],
  };

  try {
    if (!report.hotkeyRegistered) {
      report.errors.push("熱鍵沒有註冊成功");
    }
    if (!report.tradeHotkeyRegistered) {
      report.errors.push("開啟交易站熱鍵沒有註冊成功");
    }
    try {
      setSmokeStep("ensure-data");
      await ctx.ensureData();
    } catch (error) {
      report.errors.push(error instanceof Error ? error.message : String(error));
    }

    clipboard.writeText(SAMPLE_ITEM);
    setSmokeStep("clipboard-check");
    await ctx.checkClipboardText();
    const clipboardResult = ctx.getLastResult();
    report.mascotShowingResult = mascotShowingResult(ctx);
    ctx.openFullOverlay();
    await delay(300);
    report.clipboardCheckOk = Boolean(clipboardResult?.ok && (report.mascotShowingResult || overlayShowingResult(ctx)) && overlayShowingResult(ctx));
    const overlayForColumns = ctx.getOverlay();
    const columnLayout = overlayForColumns && !overlayForColumns.isDestroyed()
      ? ((await readPageScript(overlayForColumns, "window.measureOverlayLayout && window.measureOverlayLayout()", "量測兩欄版面")) as {
          twoColumn?: boolean;
          titleButtons?: boolean;
          maxBoxOk?: boolean;
          modOneLineOk?: boolean;
          defaultBoundOk?: boolean;
        } | null)
      : null;
    report.twoColumnOk = Boolean(
      columnLayout?.twoColumn &&
        columnLayout?.titleButtons &&
        columnLayout?.maxBoxOk &&
        columnLayout?.modOneLineOk &&
        columnLayout?.defaultBoundOk,
    );
    if (!report.twoColumnOk) {
      report.errors.push("完整浮窗沒有左右兩欄、標題列沒有字體按鈕、詞綴沒有排成一列，或數值欄被裁切");
    }
    if (!report.mascotShowingResult) {
      report.errors.push(ctx.getLastError() || "剪貼簿查價沒有讓小價顯示結果");
    }
    if (!report.clipboardCheckOk) {
      report.errors.push(ctx.getLastError() || "點開完整浮窗後沒有顯示結果");
    }
    report.noSilentRelaxOk = clipboardResult?.relaxed === false;
    if (!report.noSilentRelaxOk) {
      report.errors.push("查價結果被自動放寬了");
    }

    if (process.platform === "win32") {
      setSmokeStep("copy-from-dummy");
      const copied = await copyFromDummyWindow();
      if (!copied) {
        report.errors.push("無法從模擬遊戲視窗複製物品文字");
      } else {
        const dummy = await createDummyGameWindow();
        try {
          dummy.setAlwaysOnTop(true);
          dummy.show();
          dummy.moveTop();
          dummy.focus();
          await readPageScript(
            dummy,
            `document.getElementById("item").focus(); document.getElementById("item").select(); true;`,
            "選取模擬遊戲文字",
          );
          await delay(400);
          const foreground = await getForegroundWindowInfo();
          report.foregroundTitle = foreground.title;
          const result = await ctx.runPriceCheck();
          ctx.openFullOverlay();
          await delay(300);
          report.copyPathOk = Boolean(copied && result?.ok && overlayShowingResult(ctx));
          if (!report.copyPathOk) {
            report.errors.push(ctx.getLastError() || "熱鍵同一條查價路徑沒有完成");
          }
        } finally {
          if (!dummy.isDestroyed()) dummy.close();
        }
      }
    }

    clipboard.writeText(RARE_RING);
    setSmokeStep("rare-ring");
    await ctx.checkClipboardText();
    ctx.openFullOverlay();
    await delay(400);
    const rareResult = ctx.getLastResult();
    const enabled = rareResult?.filters.mods.find((mod) => mod.enabled);
    const priced = (rareResult?.listings || []).filter((listing) => listing.convertedAmount != null);
    const cheapest = [...priced].sort((a, b) => (a.convertedAmount || 0) - (b.convertedAmount || 0))[0];
    report.headlineConvertedOk = Boolean(
      rareResult?.sell &&
        ((rareResult.listings || []).length === 0 ||
          (cheapest &&
            rareResult.sell.headlineCurrency === cheapest.currency &&
            rareResult.sell.lowestAmount === cheapest.amount)),
    );
    if (!report.headlineConvertedOk) {
      report.errors.push(
        `標題最低價沒有用換算後最便宜的掛單：${rareResult?.sell?.lowestText || "無"}，實際最便宜是 ${cheapest ? `${cheapest.amount} ${cheapest.currencyName}` : "無"}`,
      );
    }
    const overlay = ctx.getOverlay();
    const mascot = ctx.getMascot();
    const overlayText = overlay && !overlay.isDestroyed()
      ? String(await readPageScript(overlay, "document.body && (document.body.innerText || document.body.textContent) || ''", "讀取浮窗文字") || "")
      : "";
    const mascotText = mascot && !mascot.isDestroyed()
      ? String(await readPageScript(mascot, "document.getElementById('speech') && (document.getElementById('speech').innerText || document.getElementById('speech').textContent) || ''", "讀取小價文字") || "")
      : "";
    const priceText = `${mascotText}\n${rareResult?.sell?.speech || ""}\n${rareResult?.sell?.rule || ""}`;
    report.realPricesOk = Boolean(
      overlayText &&
        !overlayText.includes("中位") &&
        !priceText.includes("中位") &&
        !priceText.includes("平均") &&
        (!(rareResult?.groups || []).some((group) => group.count > 1) || overlayText.includes("第二低")),
    );
    if (!report.realPricesOk) {
      report.errors.push("浮窗或小價仍顯示中位／平均，或沒有列出真實的第二低掛單價");
    }
    const ranked = [...priced].sort((a, b) => (a.convertedAmount || 0) - (b.convertedAmount || 0));
    const ignored = rareResult?.sell?.ignoredOutliers || 0;
    const shouldDrop = ranked.length >= 3
      && (ranked[1].convertedAmount || 0) > 0
      && (ranked[0].convertedAmount || 0) < (ranked[1].convertedAmount || 0) * 0.5;
    const suggestedConverted = convertedSellAmount(
      rareResult?.sell?.suggestedAmount,
      rareResult?.sell?.suggestedCurrency,
      rareResult?.currencyPanel,
    );
    const secondConverted = ranked[1]?.convertedAmount;
    report.outlierRuleOk = Boolean(
      ignored <= 1 &&
        ignored === (shouldDrop ? 1 : 0) &&
        (!shouldDrop || overlayText.includes("疑似誤標，已略過")) &&
        (!shouldDrop || !mascotText || mascotText.includes("疑似誤標，已略過")) &&
        (shouldDrop || !overlayText.includes("疑似誤標")) &&
        (secondConverted == null || (suggestedConverted != null && suggestedConverted <= secondConverted + 0.01)),
    );
    if (!report.outlierRuleOk) {
      report.errors.push(
        `建議價略過規則不對：略過 ${ignored} 筆，建議 ${rareResult?.sell?.suggestedText || "無"}，第二低換算 ${secondConverted ?? "無"}`,
      );
    }
    const cheapRows = rareResult?.cheapList?.rows || [];
    const expectedCheap = [...priced]
      .sort((a, b) => (a.convertedAmount || 0) - (b.convertedAmount || 0))
      .slice(0, 10);
    const cheapOrderOk = cheapRows.length === Math.min(10, expectedCheap.length)
      && cheapRows.every((row, index) => row.amount === expectedCheap[index].amount && row.currency === expectedCheap[index].currency);
    const groupsHidden = !overlayText.includes("位賣家");
    report.cheapListOk = Boolean(
      overlayText.includes("前 10 便宜") &&
        overlayText.includes("1 神聖石 =") &&
        overlayText.includes("依通貨分組") &&
        cheapOrderOk &&
        groupsHidden &&
        (!shouldDrop || cheapRows[0]?.skippedOutlier),
    );
    if (!report.cheapListOk) {
      report.errors.push(
        `前 10 便宜清單不對：${cheapRows.map((row) => row.priceText).join("、") || "無"}`,
      );
    }
    const ringMins = Object.fromEntries((rareResult?.filters.mods || []).map((mod) => [mod.text, mod.min]));
    report.strictModsOk = Boolean(
      rareResult?.filters.mods.some((mod) => mod.kind === "implicit" && mod.enabled) &&
        rareResult.filters.corrupted === "false" &&
        rareResult.filters.quality.enabled === false &&
        rareResult.filters.runeSockets.enabled === true &&
        rareResult.relaxed === false &&
        ringMins["增加 12% 找到的物品稀有度"] === 12 &&
        ringMins["+48 最大生命"] === 48 &&
        ringMins["+28% 火焰抗性"] === 28 &&
        ringMins["+25% 冰冷抗性"] === 25 &&
        ringMins["增加 14% 找到的物品稀有度"] === 14,
    );
    if (!report.strictModsOk) {
      report.errors.push("稀有戒指沒有用相同詞綴、汙染與插槽的預設條件，或下限不是這件的實際數值");
    }
    if (!rareResult?.ok || !enabled) {
      report.errors.push(ctx.getLastError() || "稀有戒指查價沒有可切換的詞綴");
    } else {
      const before = rareResult.usedStatCount;
      const beforeLayout = await measureLayout(ctx);
      const overlay = ctx.getOverlay();
      setSmokeStep("filter-toggle");
      await readPageScript(overlay, `
        (() => {
          const box = document.querySelector('[data-mod-enabled-input="${rareResult.filters.mods.findIndex((mod) => mod.key === enabled.key)}"]');
          if (box) box.click();
          return Boolean(box);
        })()
      `, "切換詞綴");
      await delay(900);
      const started = Date.now();
      while (Date.now() - started < 180000) {
        const latest = ctx.getLastResult();
        if (latest && latest.usedStatCount < before) break;
        await delay(200);
      }
      const afterLayout = await measureLayout(ctx);
      const toggled = ctx.getLastResult();
      report.filterToggleOk = Boolean(toggled?.ok && toggled.usedStatCount < before);
      const beforeAnchor = beforeLayout?.anchor as { top?: number; left?: number } | null;
      const afterAnchor = afterLayout?.anchor as { top?: number; left?: number } | null;
      report.layoutStableOk = Boolean(
        beforeAnchor &&
          afterAnchor &&
          Math.abs((beforeAnchor.top || 0) - (afterAnchor.top || 0)) <= 2 &&
          Math.abs((beforeAnchor.left || 0) - (afterAnchor.left || 0)) <= 2,
      );
      report.windowStableOk = Boolean(
        beforeLayout &&
          afterLayout &&
          beforeLayout.bounds.x === afterLayout.bounds.x &&
          beforeLayout.bounds.y === afterLayout.bounds.y &&
          beforeLayout.bounds.width === afterLayout.bounds.width &&
          beforeLayout.bounds.height === afterLayout.bounds.height,
      );
      if (!report.layoutStableOk) {
        report.errors.push("切換詞綴後勾選框位置跑掉了");
      }
      if (!report.windowStableOk) {
        report.errors.push("切換詞綴後浮窗位置或大小改變了");
      }
      if (!report.filterToggleOk) {
        report.errors.push("切換詞綴後沒有重新查詢");
      }
      report.groupedSortOk = Boolean(
        toggled?.sort.view === "grouped" &&
          (toggled.groups.length === 0 || toggled.groups.every((group) => group.listings.every((listing) => listing.currency === group.currency))),
      );
      if (!report.groupedSortOk) {
        report.errors.push("掛單沒有依通貨分組");
      }
    }

    clipboard.writeText(`物品種類: 長矛
稀有度: 魔法
狠毒的成熟之分支長矛
--------
物品等級: 54
--------
增加99%物理傷害
增加11%攻擊速度
`);
    setSmokeStep("magic-base");
    await ctx.checkClipboardText();
    ctx.openFullOverlay();
    await delay(400);
    const magicResult = ctx.getLastResult();
    const magicQuery = magicResult?.querySummary || [];
    report.baseModeOk = Boolean(
      magicResult?.item.rarity === "magic" &&
        magicResult.filters.searchMode === "base" &&
        magicResult.filters.itemLevel.enabled &&
        magicResult.filters.itemLevel.min === 54 &&
        magicResult.filters.corrupted === "false" &&
        magicResult.filters.quality.enabled === false &&
        magicResult.relaxed === false &&
        magicQuery.some((line) => line.includes("魔法")) &&
        magicResult.sell?.speech.includes("同底材"),
    );
    if (!report.baseModeOk) {
      report.errors.push("魔法裝沒有自動進入底材模式，或沒有帶物品等級與未汙染條件");
    }
    const magicCheapest = [...(magicResult?.listings || [])]
      .filter((listing) => listing.convertedAmount != null)
      .sort((a, b) => (a.convertedAmount || 0) - (b.convertedAmount || 0))[0];
    if (magicCheapest && magicResult?.sell) {
      if (magicResult.sell.headlineCurrency !== magicCheapest.currency || magicResult.sell.lowestAmount !== magicCheapest.amount) {
        report.baseModeOk = false;
        report.errors.push("底材模式標題沒有用換算後最便宜的掛單");
      }
    }

    setSmokeStep("open-trade");
    const opened = await ctx.openTradeSearch(SAMPLE_ITEM);
    report.tradeOpenOk = Boolean(opened.startsWith("https://pathofexile.tw/trade2/search/poe2/") && opened.split("/").length >= 8);
    if (!report.tradeOpenOk) {
      report.errors.push(`開啟交易站熱鍵沒有產生台服搜尋網址：${opened}`);
    }
    const league = ctx.getLastResult()?.league || "瓦爾克拉斯征服者";
    const expectedHome = `https://pathofexile.tw/trade2/search/poe2/${encodeURIComponent(league)}`;
    const home = await ctx.openTradeSearch("");
    const junk = await ctx.openTradeSearch("這不是物品文字");
    report.tradeHomeOk = home === expectedHome && junk === expectedHome;
    if (!report.tradeHomeOk) {
      report.errors.push(`沒有物品時沒有打開台服搜尋頁：${home} / ${junk}`);
    }
    report.tradeOverlaySkipped = !ctx.getOverlay()?.isVisible() && !ctx.getMascot()?.isVisible();
    if (!report.tradeOverlaySkipped) {
      report.errors.push("開啟交易站熱鍵後浮窗或小價仍顯示");
    }

    try {
      setSmokeStep("currency-panel");
      const panel = await Promise.race([
        ctx.getCurrencyPanel(),
        delay(300000).then(() => {
          throw new Error("通貨比值讀取逾時");
        }),
      ]);
      report.currencyPanelOk = Boolean(
        panel?.source === "trade2-exchange" &&
          Array.isArray(panel.rates) &&
          panel.rates.some((rate) => {
            const row = rate as { id?: string; missing?: boolean };
            return (row.id === "divine" || row.id === "chaos") && !row.missing;
          }),
      );
      if (!report.currencyPanelOk) report.errors.push("通貨比值面板沒有讀到台服交易所資料");
    } catch (error) {
      report.errors.push(error instanceof Error ? error.message : String(error));
    }

    await ctx.setSearchMode("normal");
    clipboard.writeText(RARE_RING);
    setSmokeStep("tools-ring");
    await ctx.checkClipboardText();
    ctx.openFullOverlay();
    await delay(400);
    const overlayForTools = ctx.getOverlay();
    const toolText = overlayForTools && !overlayForTools.isDestroyed()
      ? String(await readPageScript(overlayForTools, "document.body && (document.body.innerText || document.body.textContent) || ''", "讀取工具列文字") || "")
      : "";
    if (!toolText.includes("最值錢的詞") || !toolText.includes("最低賣") || !toolText.includes("建議掛") || !toolText.includes("複製") || !toolText.includes("前 10 便宜")) {
      report.errors.push("浮窗第一眼沒有最低賣、建議掛、複製、前 10 便宜或最值錢的詞");
    } else if (toolText.includes("加入提醒") || toolText.includes("提醒清單")) {
      report.errors.push("主畫面出現了加入提醒或提醒清單");
    } else {
      try {
        setSmokeStep("valuable");
        const valuable = await Promise.race([
          ctx.runValuable(),
          delay(600000).then(() => {
            throw new Error("最值錢的詞查詢逾時");
          }),
        ]);
        report.valuableOk = Boolean(valuable?.rows?.length && valuable.rows.every((row) => String(row.explanation || "").includes("拿掉這條")));
        if (!report.valuableOk) report.errors.push("最值錢的詞沒有列出拿掉後的筆數與最低價");
      } catch (error) {
        report.errors.push(error instanceof Error ? error.message : String(error));
      }
      try {
        await readPageScript(overlayForTools, `document.getElementById("copy-suggest")?.click()`, "複製建議價");
        await delay(200);
        const afterCopy = overlayForTools && !overlayForTools.isDestroyed()
          ? String(await readPageScript(overlayForTools, "document.body && (document.body.innerText || document.body.textContent) || ''", "讀取複製後文字") || "")
          : "";
        if (!afterCopy.includes("被削價提醒我")) report.errors.push("複製建議價後沒有出現被削價提醒我");
        const watch = await ctx.addSellWatch();
        ctx.showWatchList();
        await delay(400);
        const watchWin = ctx.getWatchWindow();
        const watchText = watchWin && !watchWin.isDestroyed()
          ? String(await readPageScript(watchWin, "document.body && (document.body.innerText || document.body.textContent) || ''", "讀取提醒清單") || "")
          : "";
        report.watchOk = Boolean(watch?.id && watch.kind === "sell" && (ctx.getWatches().watches || []).length > 0 && watchText.includes("提醒清單") && watchText.includes("被削價"));
        if (!report.watchOk) report.errors.push("被削價提醒沒有出現在提醒清單");
      } catch (error) {
        report.errors.push(error instanceof Error ? error.message : String(error));
      }
    }
    try {
      clipboard.writeText(`物品種類: 弓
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
`);
      setSmokeStep("bow-zero");
      await ctx.checkClipboardText();
      ctx.openFullOverlay();
      await delay(400);
      const bowResult = ctx.getLastResult();
      const bowOverlay = ctx.getOverlay();
      const bowText = bowOverlay && !bowOverlay.isDestroyed()
        ? String(await readPageScript(bowOverlay, "document.body && (document.body.innerText || document.body.textContent) || ''", "讀取弓浮窗文字") || "")
        : "";
      const zeroOk = Boolean(
        bowResult?.total === 0 &&
          bowResult.sell?.junk === false &&
          bowResult.sell?.speech === "沒有詞綴相同的掛單，可能很稀有" &&
          !String(bowResult.sell?.speech || "").includes("賣商店") &&
          bowText.includes("沒有詞綴相同的掛單，可能很稀有") &&
          bowText.includes("放寬條件") &&
          !bowText.includes("賣商店"),
      );
      clipboard.writeText(`稀有度: 稀有
苦痛 防身甲
苦行者裝束
--------
物品等級: 53
--------
+43精魂
+20%冰冷抗性
+21%閃電抗性
減少38%你身上的中毒持續時間
`);
      setSmokeStep("cheap-junk");
      await ctx.checkClipboardText();
      ctx.openFullOverlay();
      await delay(400);
      const cheapResult = ctx.getLastResult();
      const cheapOverlay = ctx.getOverlay();
      const cheapText = cheapOverlay && !cheapOverlay.isDestroyed()
        ? String(await readPageScript(cheapOverlay, "document.body && (document.body.innerText || document.body.textContent) || ''", "讀取便宜裝浮窗文字") || "")
        : "";
      const cheapOk = Boolean(
        (cheapResult?.total || 0) > 0 &&
          cheapResult?.sell?.junk === true &&
          String(cheapResult.sell?.speech || "").includes("不太值錢，賣商店就好") &&
          cheapText.includes("不太值錢，賣商店就好") &&
          cheapText.includes("混沌石"),
      );
      report.junkRuleOk = zeroOk && cheapOk;
      if (!zeroOk) report.errors.push("0 筆相同掛單被當成垃圾，或沒有顯示可能很稀有與放寬條件");
      if (!cheapOk) report.errors.push("有相同掛單且最低價低於 1 混沌石時沒有判定為垃圾");
    } catch (error) {
      report.errors.push(error instanceof Error ? error.message : String(error));
    }
    setSmokeStep("toast");
    report.toastOk = ctx.showToast("被削價提醒", "有人掛 12 混沌石了，建議改成 11");
    if (!report.toastOk) report.errors.push("系統通知沒有顯示");

    const result = ctx.getLastResult();
    report.tradeOk = Boolean(result?.ok && (result.total > 0 || result.listings.length > 0 || result.exchange.length > 0 || report.clipboardCheckOk));
    report.tradeTotal = result?.total || 0;
    report.tradeUrl = result?.tradeUrl || ctx.getLastTradeUrl();
    report.itemName = result?.item.displayName || result?.item.name || "";
    report.overlayCreated = Boolean(ctx.getOverlay() && !ctx.getOverlay()?.isDestroyed());
    report.mascotCreated = Boolean(ctx.getMascot() && !ctx.getMascot()?.isDestroyed());
    report.taiwanOnlyOk = [report.tradeUrl, opened, home, junk].every((url) => !url || url.startsWith("https://pathofexile.tw/"));
    if (!report.tradeOk) {
      report.errors.push(ctx.getLastError() || "台服交易查詢沒有回傳結果");
    }
    if (!report.taiwanOnlyOk) {
      report.errors.push("出現非台服交易站網址");
    }
    if (!report.overlayCreated) {
      report.errors.push("浮窗沒有建立");
    }
  } catch (error) {
    report.errors.push(error instanceof Error ? error.message : String(error));
  }

  report.ok =
    report.started &&
    report.hotkeyRegistered &&
    report.overlayCreated &&
    report.mascotCreated &&
    report.mascotShowingResult &&
    report.clipboardCheckOk &&
    report.tradeOk &&
    report.filterToggleOk &&
    report.layoutStableOk &&
    report.windowStableOk &&
    report.twoColumnOk &&
    report.strictModsOk &&
    report.noSilentRelaxOk &&
    report.groupedSortOk &&
    report.headlineConvertedOk &&
    report.realPricesOk &&
    report.baseModeOk &&
    report.tradeHotkeyRegistered &&
    report.tradeOpenOk &&
    report.tradeHomeOk &&
    report.tradeOverlaySkipped &&
    report.currencyPanelOk &&
    report.taiwanOnlyOk &&
    report.valuableOk &&
    report.watchOk &&
    report.junkRuleOk &&
    report.outlierRuleOk &&
    report.cheapListOk &&
    report.toastOk &&
    (report.copySkipped || report.copyPathOk) &&
    report.errors.length === 0;

  setSmokeStep(report.ok ? "done" : "failed");
  const out = smokeOutPath();
  const json = `${JSON.stringify(report, null, 2)}\n`;
  if (out) writeFileSync(out, json, "utf8");
  logLine("煙霧測試結束", report);
  process.stdout.write(json);
  return report.ok ? 0 : 1;
}

function convertedSellAmount(
  amount: number | null | undefined,
  currency: string | undefined,
  panel: CurrencyPanel | undefined,
): number | null {
  if (amount == null || !Number.isFinite(amount) || !currency) return null;
  if (currency === "exalted") return amount;
  const rate = panel?.rates?.find((entry) => entry.id === currency)?.exaltedPerUnit;
  if (rate == null || !Number.isFinite(rate) || rate <= 0) return null;
  return Math.round(amount * rate * 100) / 100;
}
