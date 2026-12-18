export type HostedPlan = { action: "none" | "release" | "resume" | "bump"; version: string };
export function planHosted(input: { version: string; previousVersion: string; tagCommit: string | null; published: boolean }): HostedPlan;
