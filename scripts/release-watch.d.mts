export const LABEL: string;
export function compare(a: string, b: string): number;
export function plan(input: { mainVersion: string; latestTag: string | null; tipTagged: boolean; commitsSinceTag: number }):
  { action: "none"; version?: undefined; resume?: undefined } | { action: "release"; version: string; resume: boolean };
