export interface PlatformNotes { platform: string; downloads: string; install: string; upgrade: string; limitations: string; files: string }
export function downloadLink(version: string, name: string, label?: string): string;
export function guideLink(version: string, anchor?: string): string;
export function addPlatformNotes(body: string, notes: PlatformNotes): string;
export function releaseNotes(options: { version: string; previous: string | null; commit: string; changes: string; hosted?: boolean }): string;
