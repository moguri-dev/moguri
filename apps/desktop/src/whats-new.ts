/** One line of a release's change list. `url` is its pull request on GitHub, when the notes link one. */
export interface ReleaseChange { text: string; url: string | null }
export interface ReleaseChanges { added: ReleaseChange[]; fixed: ReleaseChange[] }

const SEEN_KEY = "moguri.whatsNew.seenVersion", PREVIOUS_KEY = "moguri.whatsNew.previousVersion";
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * What is new and what is fixed, from a GitHub release body: the bullets under its "What's Changed" heading. Authors, the release
 * commit and every other section (downloads, install steps, new contributors) are left out. A change is a fix when its title says so.
 */
export function parseReleaseNotes(body: string): ReleaseChanges {
  const changes: ReleaseChanges = { added: [], fixed: [] };
  let inside = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^#{1,6}\s/.test(line)) { inside = /^#{1,6}\s+what(?:'|’)?s changed\s*$/i.test(line); continue; }
    const bullet = inside ? /^\s*[*-]\s+(.+)$/.exec(line)?.[1] : undefined;
    if (!bullet) continue;
    const url = /\sin\s+(https:\/\/github\.com\/\S+)\s*$/.exec(bullet)?.[1] ?? null;
    const title = bullet.replace(/\sin\s+https?:\/\/\S+\s*$/, "").replace(/\sby\s+@\S+\s*$/, "").trim();
    const conventional = /^(\w+)(?:\([^)]*\))?!?:\s*(.+)$/.exec(title), kind = conventional?.[1]?.toLowerCase(), text = sentence(conventional?.[2] ?? title);
    if (!text || kind === "release") continue;
    (kind === "fix" || !conventional && /^fix(?:es|ed)?\b/i.test(title) ? changes.fixed : changes.added).push({ text, url });
  }
  return changes;
}

/** Positive when `a` is newer than `b`, zero when equal, null when either is not an exact version. */
export function compareVersions(a: string, b: string): number | null {
  const left = VERSION.exec(a), right = VERSION.exec(b);
  if (!left || !right) return null;
  for (let part = 1; part <= 3; part++) if (left[part] !== right[part]) return Number(left[part]) - Number(right[part]);
  return 0;
}
/** Whether to show what is new: only after an update to a newer version than the one last seen. A first run has nothing to compare. */
export const whatsNewDue = (seen: string | null, current: string): boolean => seen !== null && (compareVersions(current, seen) ?? 0) > 0;

/** "3 new and 2 fixed", or null when the notes list no changes. */
export function changeSummary(changes: readonly ReleaseChanges[]): string | null {
  const added = changes.reduce((sum, value) => sum + value.added.length, 0), fixed = changes.reduce((sum, value) => sum + value.fixed.length, 0);
  return [added && `${added} new`, fixed && `${fixed} fixed`].filter(Boolean).join(" and ") || null;
}

/** The app version this install last showed or recorded. Storage can be missing or throw; that never blocks the app. */
export function readSeenVersion(storage: Pick<Storage, "getItem"> | undefined): string | null {
  try { return storage?.getItem(SEEN_KEY) ?? null; } catch { return null; }
}
/** The version that was installed before the last update, or null when none was recorded. */
export function readPreviousVersion(storage: Pick<Storage, "getItem"> | undefined): string | null {
  try { return storage?.getItem(PREVIOUS_KEY) ?? null; } catch { return null; }
}
export function savePreviousVersion(storage: Pick<Storage, "setItem"> | undefined, version: string): void {
  try { storage?.setItem(PREVIOUS_KEY, version); }
  catch (error) { console.warn("The previous app version could not be remembered:", error instanceof Error ? error.message : error); }
}
export function saveSeenVersion(storage: Pick<Storage, "setItem"> | undefined, version: string): void {
  try { storage?.setItem(SEEN_KEY, version); }
  catch (error) { console.warn("The seen app version could not be remembered:", error instanceof Error ? error.message : error); }
}
