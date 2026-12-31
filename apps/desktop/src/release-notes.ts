import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MOGURI_RELEASE_REPOSITORIES } from "@moguri-dev/sdk";
import { compareVersions } from "./whats-new.ts";

export interface ReleaseNotes { version: string; body: string }
/** `complete` is false when older releases in the range did not fit in one page of GitHub's list. */
export interface ReleaseRange { releases: ReleaseNotes[]; complete: boolean }
type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
const TIMEOUT_MS = 10_000, MAX_BYTES = 512 * 1024, MAX_LIST_BYTES = 8 * 1024 * 1024, PAGE = 100;

/**
 * The GitHub release body of one Moguri version. Read from the public release repository the updater already uses, without an
 * account, then kept in `cacheDirectory` so it is read once. `fetcher: null` is a hidden test window: it reads `testFile` or fails,
 * and never uses the network. Every failure is one plain sentence; the cause goes to the log.
 */
export async function readReleaseNotes(version: string, { cacheDirectory, fetcher, testFile }: { cacheDirectory: string; fetcher: Fetcher | null; testFile?: string }): Promise<ReleaseNotes> {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Choose an exact released version.");
  const cached = join(cacheDirectory, `${version}.md`);
  try { return { version, body: await readFile(cached, "utf8") }; }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error("Moguri release notes cache:", error instanceof Error ? error.message : error); }
  if (!fetcher) {
    if (!testFile) throw new Error("Release notes are not downloaded in a hidden test window.");
    return { version, body: await readFile(testFile, "utf8") };
  }
  let response: Response;
  try {
    response = await fetcher(`https://api.github.com/repos/${MOGURI_RELEASE_REPOSITORIES[0]}/releases/tags/v${version}`,
      { headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "Moguri" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    console.error("Moguri release notes download:", error instanceof Error ? error.message : error);
    throw new Error("The release notes could not be downloaded. Check the connection and try again.");
  }
  if (response.status === 404) throw new Error(`Moguri ${version} has no published release notes.`);
  if (!response.ok) throw new Error(`GitHub did not return the release notes (HTTP ${response.status}). Try again later.`);
  let release: unknown;
  try {
    const text = await response.text();
    if (text.length > MAX_BYTES) throw new Error("too large");
    release = JSON.parse(text);
  } catch (error) {
    console.error("Moguri release notes response:", error instanceof Error ? error.message : error);
    throw new Error("GitHub returned release notes Moguri could not read.");
  }
  if (!release || typeof release !== "object" || !("body" in release) || typeof release.body !== "string") throw new Error("GitHub returned release notes Moguri could not read.");
  if (!("tag_name" in release) || release.tag_name !== `v${version}`) throw new Error("GitHub returned notes for another release. Nothing was shown.");
  try { await mkdir(cacheDirectory, { recursive: true, mode: 0o700 }); await writeFile(cached, release.body, { mode: 0o600 }); }
  catch (error) { console.error("Moguri release notes cache:", error instanceof Error ? error.message : error); }
  return { version, body: release.body };
}

const isRelease = (value: unknown): value is { tag_name: string; body: string; draft?: boolean } => typeof value === "object" && value !== null &&
  "tag_name" in value && typeof value.tag_name === "string" && "body" in value && typeof value.body === "string";
/** The published releases in a GitHub list that are newer than `after` and not newer than `upTo`, newest first. */
export function releasesBetween(list: readonly unknown[], after: string, upTo: string): ReleaseNotes[] {
  return list.filter(isRelease).filter((release) => !release.draft).map((release) => ({ version: release.tag_name.replace(/^v/, ""), body: release.body }))
    .filter(({ version }) => (compareVersions(version, after) ?? -1) > 0 && (compareVersions(version, upTo) ?? 1) <= 0)
    .sort((a, b) => compareVersions(b.version, a.version) ?? 0);
}
/** Every release between two installed versions, from one read of GitHub's list. The same source and limits as {@link readReleaseNotes}. */
export async function readReleaseRange(after: string, upTo: string, { fetcher, testFile }: { fetcher: Fetcher | null; testFile?: string }): Promise<ReleaseRange> {
  if ((compareVersions(upTo, after) ?? 0) <= 0) throw new Error("Choose two exact released versions, the older one first.");
  if (!fetcher) {
    if (!testFile) throw new Error("Release notes are not downloaded in a hidden test window.");
    const text = await readFile(testFile, "utf8");
    return { releases: text.startsWith("[") ? releasesBetween(JSON.parse(text) as unknown[], after, upTo) : [{ version: upTo, body: text }], complete: true };
  }
  let list: unknown;
  try {
    const response = await fetcher(`https://api.github.com/repos/${MOGURI_RELEASE_REPOSITORIES[0]}/releases?per_page=${PAGE}`,
      { headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "Moguri" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (text.length > MAX_LIST_BYTES) throw new Error("too large");
    list = JSON.parse(text);
    if (!Array.isArray(list)) throw new Error("not a list");
  } catch (error) {
    console.error("Moguri release list:", error instanceof Error ? error.message : error);
    throw new Error("The list of releases could not be read from GitHub. Check the connection and try again.");
  }
  const all = list as unknown[], oldest = all.filter(isRelease).at(-1)?.tag_name.replace(/^v/, "");
  return { releases: releasesBetween(all, after, upTo), complete: all.length < PAGE || oldest !== undefined && (compareVersions(oldest, after) ?? 1) <= 0 };
}
