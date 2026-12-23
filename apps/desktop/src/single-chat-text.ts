import type { PullRequestLink } from "@moguri-dev/sdk";

/** CI on the pull request's observed head, in words. */
export function checksLabel(link: Pick<PullRequestLink, "checks">): string {
  const { checks } = link;
  if (!checks) return "CI";
  if (!checks.total) return "No CI checks";
  if (checks.failed) return `CI: ${checks.failed} failed`;
  return checks.running ? `CI: ${checks.running} running` : checks.truncated ? "CI: partly read" : "CI passed";
}
/** What the composer holds after "Wrong project": the user completes the sentence, and a draft that was already there stays. */
export const wrongProjectDraft = (title: string, draft: string): string => `${draft.trim() ? `${draft.trimEnd()}\n\n` : ""}"${title}" is in the wrong project. It belongs in `;
