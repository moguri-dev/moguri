export type GithubApi = (path: string) => Promise<any>;
export type VersionFiles = { manifest: string; lock: string };
export function githubApi(path: string): Promise<any>;
export function passedRun(commit: string, workflow: string, options?: { api?: GithubApi; now?: number }): Promise<string | null>;
export function onlyVersionDiffers(before: VersionFiles, after: VersionFiles): boolean;
export function releaseTestedBy(commit: string, options?: { api?: GithubApi; git?: (args: string[]) => string; now?: number }): Promise<string | null>;
