export function isTransientGhError(text: unknown): boolean;
export function withGhRetry<T>(label: string, call: () => Promise<T>): Promise<T>;
export function gh(...args: string[]): Promise<string>;
export function compareAssets(release: { assets: { name: string; state: string; digest: string }[] }, version: string, local?: Record<string, string>, optional?: string[]): { problems: string[]; missing: string[] };
