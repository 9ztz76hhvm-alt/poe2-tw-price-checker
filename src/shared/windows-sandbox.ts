export interface SandboxDecisionInput {
  platform: NodeJS.Platform;
  elevated: boolean | null;
  packaged: boolean;
}

export function shouldDisableWindowsSandbox(input: SandboxDecisionInput): boolean {
  if (input.platform !== "win32") return false;
  if (input.elevated === true) return true;
  // Packaged builds request administrator. If the token cannot be read, still
  // disable the sandbox so an elevated launch can create Chromium child processes.
  return input.elevated === null && input.packaged;
}
