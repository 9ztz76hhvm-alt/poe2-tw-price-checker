import { app, BrowserWindow, clipboard, globalShortcut } from "electron";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { looksLikeItemText } from "../shared/parser";
import type { PriceCheckResult } from "../shared/types";
import { logLine } from "./log";
import { getForegroundWindowInfo, isCurrentProcessElevated, sendCopyChord } from "./windows-input";
import { wasSandboxDisabledForElevation } from "./windows-sandbox";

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
  getLastResult: () => PriceCheckResult | null;
  getLastError: () => string;
  getLastOverlayPayload: () => unknown;
  runPriceCheck: (explicitText?: string) => Promise<PriceCheckResult | null>;
  checkClipboardText: () => Promise<void>;
  ensureData: () => Promise<void>;
}

interface SmokeReport {
  ok: boolean;
  started: boolean;
  hotkeyRegistered: boolean;
  hotkey: string;
  overlayCreated: boolean;
  clipboardCheckOk: boolean;
  copyPathOk: boolean;
  copySkipped: boolean;
  tradeOk: boolean;
  tradeTotal: number;
  tradeUrl: string;
  itemName: string;
  foregroundTitle: string;
  elevated: boolean | null;
  sandboxDisabledForElevation: boolean;
  errors: string[];
}

function smokeOutPath(): string {
  const arg = process.argv.find((item) => item.startsWith("--smoke-out="));
  if (arg) return arg.slice("--smoke-out=".length);
  return process.env.POE2_SMOKE_OUT || "";
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function overlayShowingResult(ctx: SmokeContext): boolean {
  const overlay = ctx.getOverlay();
  const payload = ctx.getLastOverlayPayload() as { status?: string } | null;
  return Boolean(overlay && !overlay.isDestroyed() && overlay.isVisible() && payload?.status === "result");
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
  await win.loadFile(file);
  win.setTitle("流亡黯道 2");
  win.show();
  win.focus();
  await win.webContents.executeJavaScript(
    `document.getElementById("item").focus(); document.getElementById("item").select(); true;`,
  );
  return win;
}

async function copyFromDummyWindow(): Promise<boolean> {
  const dummy = await createDummyGameWindow();
  try {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      dummy.show();
      dummy.focus();
      await dummy.webContents.executeJavaScript(
        `document.getElementById("item").focus(); document.getElementById("item").select(); true;`,
      );
      clipboard.writeText("");
      await delay(150);
      await sendCopyChord(false);
      const started = Date.now();
      while (Date.now() - started < 2000) {
        const text = clipboard.readText();
        if (looksLikeItemText(text) && text.includes("幽暗之語")) {
          logLine("煙霧測試已從模擬遊戲視窗複製物品文字", { attempt });
          return true;
        }
        await delay(50);
      }
      logLine("煙霧測試複製尚未成功", { attempt, clipboard: clipboard.readText().slice(0, 80) });
    }
    return false;
  } finally {
    if (!dummy.isDestroyed()) dummy.close();
  }
}

export async function runSmokeTest(ctx: SmokeContext): Promise<number> {
  const report: SmokeReport = {
    ok: false,
    started: true,
    hotkeyRegistered: ctx.hotkeyOk && globalShortcut.isRegistered(ctx.hotkey),
    hotkey: ctx.hotkey,
    overlayCreated: Boolean(ctx.getOverlay() && !ctx.getOverlay()?.isDestroyed()),
    clipboardCheckOk: false,
    copyPathOk: false,
    copySkipped: process.platform !== "win32",
    tradeOk: false,
    tradeTotal: 0,
    tradeUrl: "",
    itemName: "",
    foregroundTitle: "",
    elevated: isCurrentProcessElevated(),
    sandboxDisabledForElevation: wasSandboxDisabledForElevation(),
    errors: [],
  };

  try {
    if (!report.hotkeyRegistered) {
      report.errors.push("熱鍵沒有註冊成功");
    }
    try {
      await ctx.ensureData();
    } catch (error) {
      report.errors.push(error instanceof Error ? error.message : String(error));
    }

    clipboard.writeText(SAMPLE_ITEM);
    await ctx.checkClipboardText();
    const clipboardResult = ctx.getLastResult();
    report.clipboardCheckOk = Boolean(clipboardResult?.ok && overlayShowingResult(ctx));
    if (!report.clipboardCheckOk) {
      report.errors.push(ctx.getLastError() || "剪貼簿查價沒有顯示結果浮窗");
    }

    if (process.platform === "win32") {
      const copied = await copyFromDummyWindow();
      if (!copied) {
        report.errors.push("無法從模擬遊戲視窗複製物品文字");
      } else {
        const dummy = await createDummyGameWindow();
        try {
          dummy.show();
          dummy.focus();
          await dummy.webContents.executeJavaScript(
            `document.getElementById("item").focus(); document.getElementById("item").select(); true;`,
          );
          await delay(250);
          const foreground = await getForegroundWindowInfo();
          report.foregroundTitle = foreground.title;
          const result = await ctx.runPriceCheck();
          report.copyPathOk = Boolean(copied && result?.ok && overlayShowingResult(ctx));
          if (!report.copyPathOk) {
            report.errors.push(ctx.getLastError() || "熱鍵同一條查價路徑沒有完成");
          }
        } finally {
          if (!dummy.isDestroyed()) dummy.close();
        }
      }
    }

    const result = ctx.getLastResult();
    report.tradeOk = Boolean(result?.ok && (result.total > 0 || result.listings.length > 0 || result.exchange.length > 0));
    report.tradeTotal = result?.total || 0;
    report.tradeUrl = result?.tradeUrl || "";
    report.itemName = result?.item.displayName || result?.item.name || "";
    report.overlayCreated = Boolean(ctx.getOverlay() && !ctx.getOverlay()?.isDestroyed());
    if (!report.tradeOk) {
      report.errors.push(ctx.getLastError() || "台服交易查詢沒有回傳結果");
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
    report.clipboardCheckOk &&
    report.tradeOk &&
    (report.copySkipped || report.copyPathOk) &&
    report.errors.length === 0;

  const out = smokeOutPath();
  const json = `${JSON.stringify(report, null, 2)}\n`;
  if (out) writeFileSync(out, json, "utf8");
  logLine("煙霧測試結束", report);
  process.stdout.write(json);
  return report.ok ? 0 : 1;
}
