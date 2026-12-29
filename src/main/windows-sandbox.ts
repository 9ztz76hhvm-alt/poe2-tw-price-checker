import { app } from "electron";
import { shouldDisableWindowsSandbox } from "../shared/windows-sandbox";

let sandboxDisabledForElevation = false;

export function wasSandboxDisabledForElevation(): boolean {
  return sandboxDisabledForElevation;
}

function currentProcessElevated(): boolean | null {
  if (process.platform !== "win32") return null;
  try {
    // Loaded only on Windows so Linux tests and builds do not need the Win32 binary path.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require("koffi") as typeof import("koffi");
    const kernel32 = koffi.load("kernel32.dll");
    const advapi32 = koffi.load("advapi32.dll");
    const getCurrentProcess = kernel32.func("void * __stdcall GetCurrentProcess()");
    const closeHandle = kernel32.func("bool __stdcall CloseHandle(void *hObject)");
    const openProcessToken = advapi32.func(
      "bool __stdcall OpenProcessToken(void *ProcessHandle, uint32_t DesiredAccess, _Out_ void **TokenHandle)",
    );
    const getTokenInformation = advapi32.func(
      "bool __stdcall GetTokenInformation(void *TokenHandle, int TokenInformationClass, _Out_ uint8_t *TokenInformation, uint32_t TokenInformationLength, _Out_ uint32_t *ReturnLength)",
    );
    const tokenOut: unknown[] = [null];
    if (!openProcessToken(getCurrentProcess(), 0x0008, tokenOut) || !tokenOut[0]) {
      return null;
    }
    try {
      const info = Buffer.alloc(4);
      const returned = [0];
      if (!getTokenInformation(tokenOut[0], 20, info, info.length, returned)) {
        return null;
      }
      return info.readUInt32LE(0) !== 0;
    } finally {
      closeHandle(tokenOut[0]);
    }
  } catch {
    return null;
  }
}

export function prepareWindowsSandbox(): void {
  if (
    !shouldDisableWindowsSandbox({
      platform: process.platform,
      elevated: currentProcessElevated(),
      packaged: app.isPackaged,
    })
  ) {
    return;
  }
  // Chromium cannot always spawn sandboxed GPU/renderer processes from an elevated
  // Windows token. The failure is SBOX_ERROR_CREATE_PROCESS (error_code=18) and
  // ends with "GPU process isn't usable. Goodbye." --disable-gpu-sandbox alone
  // still leaves the renderer unable to start, so the whole sandbox must be off.
  app.commandLine.appendSwitch("no-sandbox");
  app.commandLine.appendSwitch("disable-gpu-sandbox");
  sandboxDisabledForElevation = true;
}

prepareWindowsSandbox();
