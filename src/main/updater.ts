import { app, shell } from "electron";
import { autoUpdater } from "electron-updater";
import { logLine } from "./log";

export const UPDATE_REPO = "https://github.com/9ztz76hhvm-alt/poe2-tw-price-checker";
export const UPDATE_RELEASES_API = "https://api.github.com/repos/9ztz76hhvm-alt/poe2-tw-price-checker/releases/latest";
export const UPDATE_DOWNLOAD_URL = `${UPDATE_REPO}/releases/latest`;
const CHECK_EVERY_MS = 3 * 60 * 60 * 1000;

export type UpdateKind = "installed" | "portable" | "dev";

export interface UpdateState {
  kind: UpdateKind;
  status: "idle" | "checking" | "available" | "downloading" | "ready" | "portable-available" | "error";
  version: string;
  message: string;
  downloadUrl: string;
  progress: number;
}

type Listener = (state: UpdateState) => void;

let state: UpdateState = {
  kind: "dev",
  status: "idle",
  version: "",
  message: "",
  downloadUrl: UPDATE_DOWNLOAD_URL,
  progress: 0,
};
let listener: Listener | null = null;
let timer: NodeJS.Timeout | null = null;
let started = false;

export function currentUpdateState(): UpdateState {
  return { ...state };
}

export function isPortableBuild(): boolean {
  return Boolean(process.env.PORTABLE_EXECUTABLE_DIR || process.env.PORTABLE_EXECUTABLE_FILE);
}

export function updateKind(): UpdateKind {
  if (!app.isPackaged) return "dev";
  if (isPortableBuild()) return "portable";
  return "installed";
}

export function startAutoUpdate(onChange: Listener, options?: { smokeMode?: boolean }): void {
  listener = onChange;
  state.kind = updateKind();
  if (options?.smokeMode && !process.env.POE2_UPDATE_FEED) {
    logLine("煙霧測試略過自動更新檢查");
    return;
  }
  if (started) return;
  started = true;
  if (state.kind === "installed" || process.env.POE2_UPDATE_FEED) {
    setupInstalledUpdater();
  }
  void checkForUpdates();
  timer = setInterval(() => {
    void checkForUpdates();
  }, CHECK_EVERY_MS);
  timer.unref?.();
}

export async function checkForUpdates(): Promise<UpdateState> {
  state.kind = updateKind();
  if (state.kind === "portable") {
    return checkPortableRelease();
  }
  if (state.kind === "dev" && !process.env.POE2_UPDATE_FEED) {
    setState({ status: "idle", message: "" });
    return currentUpdateState();
  }
  try {
    setState({ status: "checking", message: "正在查看有沒有新版本…" });
    await autoUpdater.checkForUpdates();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logLine("自動更新檢查失敗", message);
    setState({ status: "error", message: "這次沒查到新版本，稍後再試。" });
  }
  return currentUpdateState();
}

export function installUpdateNow(): boolean {
  if (state.status !== "ready") return false;
  logLine("使用者要求立刻安裝更新", state.version);
  setImmediate(() => {
    autoUpdater.quitAndInstall(false, true);
  });
  return true;
}

export function openUpdateDownload(): void {
  const url = state.downloadUrl || UPDATE_DOWNLOAD_URL;
  if (url.startsWith("https://github.com/9ztz76hhvm-alt/poe2-tw-price-checker")) {
    void shell.openExternal(url);
  }
}

function setupInstalledUpdater(): void {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = {
    info: (message) => logLine("更新", String(message)),
    warn: (message) => logLine("更新警告", String(message)),
    error: (message) => logLine("更新錯誤", String(message)),
    debug: (message) => logLine("更新除錯", String(message)),
  };
  const feed = process.env.POE2_UPDATE_FEED;
  if (feed) {
    autoUpdater.setFeedURL({ provider: "generic", url: feed });
    logLine("使用測試更新來源", feed);
  }
  autoUpdater.on("update-available", (info) => {
    setState({
      status: "available",
      version: info.version,
      message: "找到新版本，正在背景下載…",
      progress: 0,
    });
  });
  autoUpdater.on("download-progress", (progress) => {
    setState({
      status: "downloading",
      progress: Math.round(progress.percent || 0),
      message: "正在背景下載新版本…",
    });
  });
  autoUpdater.on("update-downloaded", (info) => {
    setState({
      status: "ready",
      version: info.version,
      progress: 100,
      message: "新版本好了，重新啟動就更新",
    });
  });
  autoUpdater.on("update-not-available", () => {
    setState({ status: "idle", message: "", version: "", progress: 0 });
  });
  autoUpdater.on("error", (error) => {
    logLine("自動更新失敗", error instanceof Error ? error.message : String(error));
    setState({ status: "error", message: "更新沒完成，稍後再試。" });
  });
}

async function checkPortableRelease(): Promise<UpdateState> {
  try {
    setState({ status: "checking", message: "正在查看有沒有新版本…" });
    const response = await fetch(portableReleasesApi(), {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "Poe2TwPriceCheck" },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const json = (await response.json()) as { tag_name?: string; html_url?: string };
    const latest = String(json.tag_name || "").replace(/^v/i, "");
    const current = app.getVersion();
    if (latest && compareVersions(latest, current) > 0) {
      setState({
        status: "portable-available",
        version: latest,
        downloadUrl: json.html_url || UPDATE_DOWNLOAD_URL,
        message: `新版本 ${latest} 好了。免安裝版請自行下載。`,
      });
    } else {
      setState({ status: "idle", message: "", version: "", progress: 0 });
    }
  } catch (error) {
    logLine("免安裝版更新檢查失敗", error instanceof Error ? error.message : String(error));
    setState({ status: "error", message: "這次沒查到新版本，稍後再試。" });
  }
  return currentUpdateState();
}

function portableReleasesApi(): string {
  const override = process.env.POE2_UPDATE_RELEASES_API || "";
  if (/^http:\/\/127\.0\.0\.1(?::\d+)?\//.test(override)) return override;
  return UPDATE_RELEASES_API;
}

function compareVersions(left: string, right: string): number {
  const a = left.split(".").map((part) => Number(part) || 0);
  const b = right.split(".").map((part) => Number(part) || 0);
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) - (b[i] || 0);
  }
  return 0;
}

function setState(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch, kind: updateKind() };
  listener?.(currentUpdateState());
}
