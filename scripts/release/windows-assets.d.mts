import type { PlatformNotes } from "./notes.mjs";
export function verifyWindowsAssets(options: { dir: string; version: string }): Promise<Record<string, string>>;
export function windowsNotes(version: string): PlatformNotes;
