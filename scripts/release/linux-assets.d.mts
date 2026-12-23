export interface PublishedAsset { name: string; state: string; digest: string }
export function verifyLinuxAssets(options: { dir: string; version: string }): Promise<Record<string, string>>;
export function attachPlan(release: { assets: PublishedAsset[] }, version: string, local: Record<string, string>): { upload: string[]; problems: string[] };
export function linuxNotes(version: string): string;
export function uploadBatch(upload: string[]): string[];
