import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { titleLooksLikeGame } from "../shared/window-title";
import { logLine } from "./log";

const execFileAsync = promisify(execFile);

export interface ForegroundWindowInfo {
  title: string;
  pid: number;
  elevated: boolean | null;
  readable: boolean;
  error?: string;
}

interface NativeApi {
  getForegroundWindow: () => unknown;
  getWindowText: (hwnd: unknown, buf: Buffer, maxCount: number) => number;
  getWindowThreadProcessId: (hwnd: unknown, pidOut: number[]) => number;
  keybdEvent: (vk: number, scan: number, flags: number, extra: number) => void;
  isUserAnAdmin: () => boolean;
  getCurrentProcess: () => unknown;
  openProcess: (access: number, inherit: boolean, pid: number) => unknown;
  closeHandle: (handle: unknown) => boolean;
  openProcessToken: (process: unknown, access: number, tokenOut: unknown[]) => boolean;
  getTokenInformation: (
    token: unknown,
    infoClass: number,
    info: Buffer,
    length: number,
    returned: number[],
  ) => boolean;
}

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const TOKEN_QUERY = 0x0008;
const TOKEN_ELEVATION = 20;
const KEYEVENTF_KEYUP = 2;

let nativeApi: NativeApi | null | undefined;

function loadNativeApi(): NativeApi | null {
  if (nativeApi !== undefined) return nativeApi;
  if (process.platform !== "win32") {
    nativeApi = null;
    return nativeApi;
  }
  try {
    // Loaded only on Windows so Linux tests and builds do not need the Win32 binary path.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require("koffi") as typeof import("koffi");
    const user32 = koffi.load("user32.dll");
    const shell32 = koffi.load("shell32.dll");
    const kernel32 = koffi.load("kernel32.dll");
    const advapi32 = koffi.load("advapi32.dll");
    nativeApi = {
      getForegroundWindow: user32.func("void * __stdcall GetForegroundWindow()"),
      getWindowText: user32.func(
        "int __stdcall GetWindowTextW(void *hWnd, _Out_ uint16_t *lpString, int nMaxCount)",
      ),
      getWindowThreadProcessId: user32.func(
        "uint32_t __stdcall GetWindowThreadProcessId(void *hWnd, _Out_ uint32_t *lpdwProcessId)",
      ),
      keybdEvent: user32.func(
        "void __stdcall keybd_event(uint8_t bVk, uint8_t bScan, uint32_t dwFlags, uintptr_t dwExtraInfo)",
      ),
      isUserAnAdmin: shell32.func("bool __stdcall IsUserAnAdmin()"),
      getCurrentProcess: kernel32.func("void * __stdcall GetCurrentProcess()"),
      openProcess: kernel32.func(
        "void * __stdcall OpenProcess(uint32_t dwDesiredAccess, bool bInheritHandle, uint32_t dwProcessId)",
      ),
      closeHandle: kernel32.func("bool __stdcall CloseHandle(void *hObject)"),
      openProcessToken: advapi32.func(
        "bool __stdcall OpenProcessToken(void *ProcessHandle, uint32_t DesiredAccess, _Out_ void **TokenHandle)",
      ),
      getTokenInformation: advapi32.func(
        "bool __stdcall GetTokenInformation(void *TokenHandle, int TokenInformationClass, _Out_ uint8_t *TokenInformation, uint32_t TokenInformationLength, _Out_ uint32_t *ReturnLength)",
      ),
    };
    logLine("已載入 Windows 原生輸入模組");
    return nativeApi;
  } catch (error) {
    nativeApi = null;
    logLine("無法載入 Windows 原生輸入模組，改用備援方式", error instanceof Error ? error.message : String(error));
    return nativeApi;
  }
}

function currentProcessTokenElevated(api: NativeApi): boolean | null {
  let tokenHandle: unknown = null;
  try {
    const tokenOut: unknown[] = [null];
    if (!api.openProcessToken(api.getCurrentProcess(), TOKEN_QUERY, tokenOut) || !tokenOut[0]) {
      return null;
    }
    tokenHandle = tokenOut[0];
    const info = Buffer.alloc(4);
    const returned = [0];
    if (!api.getTokenInformation(tokenHandle, TOKEN_ELEVATION, info, info.length, returned)) {
      return null;
    }
    return info.readUInt32LE(0) !== 0;
  } catch {
    return null;
  } finally {
    try {
      if (tokenHandle) api.closeHandle(tokenHandle);
    } catch {
      // ignore
    }
  }
}

export function isCurrentProcessElevated(): boolean | null {
  if (process.platform !== "win32") return null;
  const api = loadNativeApi();
  if (api) {
    try {
      const elevated = currentProcessTokenElevated(api);
      if (elevated !== null) return elevated;
      return Boolean(api.isUserAnAdmin());
    } catch (error) {
      logLine("檢查本程式權限失敗", error instanceof Error ? error.message : String(error));
    }
  }
  return null;
}

function processElevated(api: NativeApi, pid: number): boolean | null {
  if (!pid) return null;
  let processHandle: unknown = null;
  let tokenHandle: unknown = null;
  try {
    processHandle = api.openProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
    if (!processHandle) return null;
    const tokenOut: unknown[] = [null];
    if (!api.openProcessToken(processHandle, TOKEN_QUERY, tokenOut) || !tokenOut[0]) {
      return null;
    }
    tokenHandle = tokenOut[0];
    const info = Buffer.alloc(4);
    const returned = [0];
    if (!api.getTokenInformation(tokenHandle, TOKEN_ELEVATION, info, info.length, returned)) {
      return null;
    }
    return info.readUInt32LE(0) !== 0;
  } catch {
    return null;
  } finally {
    try {
      if (tokenHandle) api.closeHandle(tokenHandle);
    } catch {
      // ignore
    }
    try {
      if (processHandle) api.closeHandle(processHandle);
    } catch {
      // ignore
    }
  }
}

function readForegroundWithNative(): ForegroundWindowInfo | null {
  const api = loadNativeApi();
  if (!api) return null;
  try {
    const hwnd = api.getForegroundWindow();
    if (!hwnd) {
      return { title: "", pid: 0, elevated: null, readable: false, error: "沒有前景視窗" };
    }
    const buf = Buffer.alloc(1024);
    const length = api.getWindowText(hwnd, buf, 512);
    const title = length > 0 ? buf.toString("utf16le", 0, length * 2).replace(/\0+$/g, "") : "";
    const pidOut = [0];
    api.getWindowThreadProcessId(hwnd, pidOut);
    const pid = pidOut[0] || 0;
    return {
      title,
      pid,
      elevated: processElevated(api, pid),
      readable: true,
    };
  } catch (error) {
    return {
      title: "",
      pid: 0,
      elevated: null,
      readable: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

const PS_PRELUDE = `
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class Poe2Native {
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
}
"@
`;

async function runPowerShell(script: string): Promise<string> {
  const result = await execFileAsync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
    { windowsHide: true, timeout: 8000 },
  );
  return result.stdout.trim();
}

async function readForegroundWithPowerShell(): Promise<ForegroundWindowInfo> {
  const script = `
${PS_PRELUDE}
$sb = New-Object System.Text.StringBuilder 512
[void][Poe2Native]::GetWindowText([Poe2Native]::GetForegroundWindow(), $sb, $sb.Capacity)
$sb.ToString()
`;
  try {
    const title = await runPowerShell(script);
    return { title, pid: 0, elevated: null, readable: true };
  } catch (error) {
    return {
      title: "",
      pid: 0,
      elevated: null,
      readable: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function getForegroundWindowInfo(): Promise<ForegroundWindowInfo> {
  if (process.platform !== "win32") {
    return { title: "", pid: 0, elevated: null, readable: false, error: "非 Windows" };
  }
  const native = readForegroundWithNative();
  if (native?.readable) return native;
  if (native?.error) logLine("原生讀取前景視窗失敗", native.error);
  const fallback = await readForegroundWithPowerShell();
  if (!fallback.readable) {
    logLine("備援讀取前景視窗失敗", fallback.error || "");
  }
  return fallback;
}

function tapNative(api: NativeApi, vk: number, up: boolean): void {
  api.keybdEvent(vk, 0, up ? KEYEVENTF_KEYUP : 0, 0);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendChordNative(keys: number[]): Promise<void> {
  const api = loadNativeApi();
  if (!api) throw new Error("原生按鍵模組不可用");
  for (const vk of [0x11, 0x12, 0x10, 0x44]) tapNative(api, vk, true);
  await delay(40);
  for (const vk of keys) tapNative(api, vk, false);
  await delay(30);
  for (const vk of [...keys].reverse()) tapNative(api, vk, true);
}

async function sendChordPowerShell(keys: number[]): Promise<void> {
  const downs = keys.map((vk) => `Down ${vk}`).join("\n");
  const ups = [...keys].reverse().map((vk) => `Up ${vk}`).join("\n");
  const script = `
${PS_PRELUDE}
function Release([byte]$vk) { [Poe2Native]::keybd_event($vk, 0, 2, [UIntPtr]::Zero) }
function Down([byte]$vk) { [Poe2Native]::keybd_event($vk, 0, 0, [UIntPtr]::Zero) }
function Up([byte]$vk) { [Poe2Native]::keybd_event($vk, 0, 2, [UIntPtr]::Zero) }
Release 0x11
Release 0x12
Release 0x10
Release 0x44
Start-Sleep -Milliseconds 40
${downs}
Start-Sleep -Milliseconds 30
${ups}
`;
  await runPowerShell(script);
}

export async function sendCopyChord(advanced = false): Promise<void> {
  if (process.platform !== "win32") return;
  const keys = advanced ? [0x11, 0x12, 0x43] : [0x11, 0x43];
  try {
    await sendChordNative(keys);
    logLine(advanced ? "已送出 Ctrl+Alt+C" : "已送出 Ctrl+C");
    return;
  } catch (error) {
    logLine("原生模擬複製失敗，改用備援", error instanceof Error ? error.message : String(error));
  }
  await sendChordPowerShell(keys);
  logLine(advanced ? "已用備援送出 Ctrl+Alt+C" : "已用備援送出 Ctrl+C");
}

export { titleLooksLikeGame };
