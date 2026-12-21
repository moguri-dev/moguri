export type HostedPlan = { action: "none" | "release" | "resume" | "bump"; version: string };
export function planHosted(input: { version: string; previousVersion: string; tagCommit: string | null; published: boolean }): HostedPlan;
export function waitForRelease<T>(tag: string, options?: { read?: (tag: string) => Promise<T | null>; attempts?: number; delayMs?: number }): Promise<T | null>;
