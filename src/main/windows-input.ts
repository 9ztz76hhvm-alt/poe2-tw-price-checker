import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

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

function runPowerShell(script: string): Promise<string> {
  return execFileAsync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
    { windowsHide: true, timeout: 4000 },
  ).then((result) => result.stdout.trim());
}

export async function getForegroundWindowTitle(): Promise<string> {
  if (process.platform !== "win32") return "";
  const script = `
${PS_PRELUDE}
$sb = New-Object System.Text.StringBuilder 512
[void][Poe2Native]::GetWindowText([Poe2Native]::GetForegroundWindow(), $sb, $sb.Capacity)
$sb.ToString()
`;
  try {
    return await runPowerShell(script);
  } catch {
    return "";
  }
}

export async function sendCopyChord(): Promise<void> {
  if (process.platform !== "win32") return;
  const script = `
${PS_PRELUDE}
function Release([byte]$vk) { [Poe2Native]::keybd_event($vk, 0, 2, [UIntPtr]::Zero) }
function Down([byte]$vk) { [Poe2Native]::keybd_event($vk, 0, 0, [UIntPtr]::Zero) }
function Up([byte]$vk) { [Poe2Native]::keybd_event($vk, 0, 2, [UIntPtr]::Zero) }
# Release modifiers the user may still be holding from the price-check hotkey.
Release 0x11
Release 0x12
Release 0x10
Release 0x44
Start-Sleep -Milliseconds 30
Down 0x11
Down 0x43
Start-Sleep -Milliseconds 20
Up 0x43
Up 0x11
`;
  await runPowerShell(script);
}

export function titleLooksLikeGame(title: string, hints: string[]): boolean {
  if (!title) return false;
  return hints.some((hint) => title.toLowerCase().includes(hint.toLowerCase()));
}
