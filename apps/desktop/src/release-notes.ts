import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MOGURI_RELEASE_REPOSITORIES } from "@moguri-dev/sdk";

export interface ReleaseNotes { version: string; body: string }
type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
const TIMEOUT_MS = 10_000, MAX_BYTES = 512 * 1024;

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
