import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  SMOKE_EXCHANGE_BUDGET,
  SMOKE_SEARCH_BUDGET,
  longWindowBudgetWaitMs,
  remainingHits,
} from "./smoke-rate-limit.mjs";

const root = process.cwd();
const unpackedDir = join(root, "release", "win-unpacked");
const timeoutMs = Number(process.env.SMOKE_TIMEOUT_MS || 900000);
const TRADE_HOST = "https://pathofexile.tw";
const USER_AGENT = "Poe2TwPriceCheck/1.2.1 (+https://pathofexile.tw/trade2; unofficial price checker)";
const LEAGUE = "瓦爾克拉斯征服者";

function findAppExe(dir) {
  const names = readdirSync(dir).filter((name) => name.toLowerCase().endsWith(".exe"));
  const appExe = names.find((name) => !/elevate|uninstall/i.test(name));
  if (!appExe) throw new Error(`在 ${dir} 找不到應用程式 exe`);
  return join(dir, appExe);
}

function assertAdminManifest(exePath) {
  const data = readFileSync(exePath);
  const text = data.toString("latin1");
  if (!text.includes('requestedExecutionLevel level="requireAdministrator"')) {
    throw new Error(`${exePath} 的資訊清單不是 requireAdministrator`);
  }
}

function findKoffiNode(dir) {
  if (!existsSync(dir)) return "";
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, name.name);
    if (name.isDirectory()) {
      const found = findKoffiNode(path);
      if (found) return found;
    } else if (name.name === "koffi.node") {
      return path;
    }
  }
  return "";
}

function assertKoffiPresent(unpacked) {
  const found = findKoffiNode(join(unpacked, "resources"));
  if (!found || !/koffi-win32-x64/i.test(found)) {
    throw new Error(`打包結果缺少 Windows x64 版 koffi 原生模組${found ? `（找到 ${found}）` : ""}`);
  }
  console.log(`found koffi native module: ${found}`);
}

function killProcessTree(child) {
  if (!child?.pid) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
    return;
  }
  child.kill("SIGKILL");
}

function readStuckStep(outFile) {
  const progressFile = `${outFile}.progress.json`;
  if (!existsSync(progressFile)) return "";
  try {
    const progress = JSON.parse(readFileSync(progressFile, "utf8"));
    return typeof progress?.step === "string" ? progress.step : "";
  } catch {
    return "";
  }
}

function run(command, args, options = {}) {
  const { outFile, ...spawnOptions } = options;
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: "inherit",
      windowsHide: false,
      ...spawnOptions,
    });
    const timer = setTimeout(() => {
      killProcessTree(child);
      const stuck = outFile ? readStuckStep(outFile) : "";
      reject(new Error(`${command} 超過 ${timeoutMs}ms 仍未結束${stuck ? `，停在：${stuck}` : ""}`));
    }, timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve(code ?? 1);
    });
  });
}

function parseRules(header) {
  if (!header) return [];
  return header
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [maxHits, periodSec, timeoutSec] = part.split(":").map(Number);
      return { maxHits, periodSec, timeoutSec };
    })
    .filter((rule) => rule.maxHits > 0 && rule.periodSec > 0);
}

function parseStates(header) {
  if (!header) return [];
  return header
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [hits, periodSec, activeTimeoutSec] = part.split(":").map(Number);
      return { hits, periodSec, activeTimeoutSec };
    });
}

function waitMsFromHeaders(headers) {
  const retry = Number(headers.get("retry-after") || "0");
  const rules = [...parseRules(headers.get("x-rate-limit-ip")), ...parseRules(headers.get("x-rate-limit-account"))];
  const states = [...parseStates(headers.get("x-rate-limit-ip-state")), ...parseStates(headers.get("x-rate-limit-account-state"))];
  let waitSec = Number.isFinite(retry) && retry > 0 ? retry : 0;
  for (const state of states) waitSec = Math.max(waitSec, state.activeTimeoutSec || 0);
  for (const rule of rules) {
    const state = states.find((entry) => entry.periodSec === rule.periodSec);
    if (!state) continue;
    if (state.hits >= rule.maxHits) {
      waitSec = Math.max(waitSec, state.activeTimeoutSec || rule.timeoutSec || rule.periodSec);
    } else if (state.hits >= Math.max(1, rule.maxHits - 1)) {
      waitSec = Math.max(waitSec, Math.min(rule.periodSec, 15));
    }
  }
  return Math.max(0, Math.ceil(waitSec * 1000));
}

async function probeTrade(path, init = {}) {
  const response = await fetch(`${TRADE_HOST}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": USER_AGENT,
      Origin: TRADE_HOST,
      Referer: `${TRADE_HOST}/trade2`,
      "X-Requested-With": "XMLHttpRequest",
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(25000),
  });
  return response;
}

async function waitForTradeWindow(label) {
  const started = Date.now();
  const deadline = started + 40 * 60 * 1000;
  console.log(`wait for trade rate-limit window before ${label}`);
  while (Date.now() < deadline) {
    const probes = [
      await probeTrade("/api/trade2/data/leagues?realm=poe2"),
      await probeTrade(`/api/trade2/search/poe2/${encodeURIComponent(LEAGUE)}`, {
        method: "POST",
        body: JSON.stringify({
          query: { status: { option: "securable" }, stats: [{ type: "and", filters: [] }] },
          sort: { price: "asc" },
        }),
      }),
      await probeTrade(`/api/trade2/exchange/poe2/${encodeURIComponent(LEAGUE)}`, {
        method: "POST",
        body: JSON.stringify({
          query: { status: { option: "any" }, have: ["exalted"], want: ["divine"] },
          sort: { have: "asc" },
          engine: "new",
        }),
      }),
    ];
    let waitMs = 0;
    for (const response of probes) {
      const headerWait = waitMsFromHeaders(response.headers);
      if (response.status === 429) waitMs = Math.max(waitMs, headerWait || 60000);
      else waitMs = Math.max(waitMs, headerWait);
      console.log(
        `${label} probe ${response.status} waitMs=${headerWait} rules=${response.headers.get("x-rate-limit-ip") || ""} ip=${response.headers.get("x-rate-limit-ip-state") || ""}`,
      );
    }
    const searchBudgetWait = longWindowBudgetWaitMs({
      rulesHeader: probes[1].headers.get("x-rate-limit-ip"),
      stateHeader: probes[1].headers.get("x-rate-limit-ip-state"),
      budget: SMOKE_SEARCH_BUDGET,
    });
    const exchangeBudgetWait = longWindowBudgetWaitMs({
      rulesHeader: probes[2].headers.get("x-rate-limit-ip"),
      stateHeader: probes[2].headers.get("x-rate-limit-ip-state"),
      budget: SMOKE_EXCHANGE_BUDGET,
    });
    const searchRemaining = remainingHits(
      probes[1].headers.get("x-rate-limit-ip"),
      probes[1].headers.get("x-rate-limit-ip-state"),
      300,
    );
    const exchangeRemaining = remainingHits(
      probes[2].headers.get("x-rate-limit-ip"),
      probes[2].headers.get("x-rate-limit-ip-state"),
      300,
    );
    waitMs = Math.max(waitMs, searchBudgetWait, exchangeBudgetWait);
    console.log(
      `${label} remaining search300=${searchRemaining} exchange300=${exchangeRemaining} budgetWaitMs=${Math.max(searchBudgetWait, exchangeBudgetWait)}`,
    );
    if (waitMs <= 0 && probes.every((response) => response.ok)) {
      console.log(`trade rate-limit window is clear for ${label}`);
      return;
    }
    const sleepMs = Math.max(waitMs, 5000);
    console.log(`waiting ${sleepMs}ms for trade rate-limit window (${label})`);
    await new Promise((resolve) => setTimeout(resolve, sleepMs));
  }
  throw new Error(`等待台服流量限制結束逾時：${label}`);
}

async function smokeLaunch(exePath, label, extraArgs = []) {
  const work = mkdtempSync(join(tmpdir(), "poe2-smoke-"));
  const outFile = join(work, "smoke-result.json");
  const userData = join(work, "user-data");
  console.log(`launch ${label}: ${exePath}`);
  const code = await run(
    exePath,
    ["--smoke-test", `--smoke-out=${outFile}`, `--user-data-dir=${userData}`, ...extraArgs],
    {
      outFile,
      env: {
        ...process.env,
        POE2_SMOKE_TEST: "1",
        POE2_SMOKE_OUT: outFile,
        POE2_SMOKE_TIMEOUT_MS: process.env.POE2_SMOKE_TIMEOUT_MS || "720000",
      },
    },
  );
  if (!existsSync(outFile)) {
    const stuck = readStuckStep(outFile);
    throw new Error(`${label} 沒有寫出煙霧測試結果，結束碼 ${code}${stuck ? `，停在：${stuck}` : ""}`);
  }
  const report = JSON.parse(readFileSync(outFile, "utf8"));
  writeFileSync(join(root, "release", `${label}-smoke-result.json`), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  if (code !== 0 || !report.ok) {
    throw new Error(`${label} 煙霧測試失敗`);
  }
  if (!report.started || !report.hotkeyRegistered || !report.overlayCreated || !report.tradeOk) {
    throw new Error(`${label} 煙霧測試缺少必要成功條件`);
  }
  if (!report.filterToggleOk || !report.tradeHotkeyRegistered || !report.tradeOpenOk || !report.tradeHomeOk || !report.tradeOverlaySkipped || !report.groupedSortOk) {
    throw new Error(`${label} 煙霧測試沒有完成詞綴切換、分組排序或開啟交易站熱鍵`);
  }
  if (!report.layoutStableOk || !report.windowStableOk || !report.twoColumnOk || !report.mascotShowingResult || !report.strictModsOk || !report.noSilentRelaxOk) {
    throw new Error(`${label} 煙霧測試沒有通過小價顯示、相同詞綴、兩欄版面或版面穩定檢查`);
  }
  if (!report.realPricesOk || !report.headlineConvertedOk || !report.baseModeOk) {
    throw new Error(`${label} 煙霧測試沒有通過真實掛單價、跨通貨最低價或底材模式檢查`);
  }
  if (!report.valuableOk || !report.watchOk || !report.toastOk) {
    throw new Error(`${label} 煙霧測試沒有通過最值錢的詞、被削價提醒或系統通知`);
  }
  if (process.platform === "win32" && report.elevated === true && !report.sandboxDisabledForElevation) {
    throw new Error(`${label} 以系統管理員執行時沒有關閉 Chromium 沙箱`);
  }
  if (process.platform === "win32" && !report.copyPathOk) {
    throw new Error(`${label} 沒有完成模擬遊戲複製與查價`);
  }
}

async function main() {
  if (process.platform !== "win32") {
    throw new Error("windows-smoke.mjs 只能在 Windows 上執行");
  }
  if (!existsSync(unpackedDir)) {
    throw new Error("找不到 release/win-unpacked，請先執行 electron-builder --dir");
  }
  const exePath = findAppExe(unpackedDir);
  assertAdminManifest(exePath);
  assertKoffiPresent(unpackedDir);
  await waitForTradeWindow("unpacked");
  await smokeLaunch(exePath, "unpacked");
  await new Promise((resolve) => setTimeout(resolve, 3000));

  const portable = readdirSync(join(root, "release")).find((name) => name.endsWith("-portable.exe"));
  if (portable) {
    const portablePath = join(root, "release", portable);
    const portableBytes = readFileSync(portablePath).toString("latin1");
    if (!portableBytes.includes('requestedExecutionLevel level="requireAdministrator"')) {
      throw new Error(`${portable} 的資訊清單不是 requireAdministrator`);
    }
    await waitForTradeWindow("portable");
    await smokeLaunch(portablePath, "portable");
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }

  await waitForTradeWindow("dpi");
  await smokeLaunch(exePath, "dpi", ["--force-device-scale-factor=1.5"]);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : error);
  process.exit(1);
});
