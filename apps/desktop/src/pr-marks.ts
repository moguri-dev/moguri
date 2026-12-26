import type { GithubItem, PullRequestChecks, PullRequestLink } from "@moguri-dev/sdk";

export type PrMarkState = "open" | "draft" | "merged" | "closed" | "unknown";
export type PrCiState = "passing" | "failing" | "pending";
export interface PrMark {
  /** The last state GitHub reported, also while a later read failed. */
  state: PrMarkState; icon: string; label: string;
  /** False while the state is not confirmed by the newest read; `reason` then says why. */
  verified: boolean; reason: string | null;
  ci: PrCiState | null; ciLabel: string | null;
}

/** The SDK's session PR observer does not read a PR again within this window, so the PR view does not either. */
export const PR_FRESH_MS = 120_000;
const ICONS: Record<PrMarkState, string> = { open: "PR", draft: "PRDraft", merged: "PRMerged", closed: "PRClosed", unknown: "PR" };
const LABELS: Record<PrMarkState, string> = {
  open: "Open pull request", draft: "Draft pull request", merged: "Merged pull request", closed: "Closed pull request", unknown: "Pull request",
};
const CI_ICONS: Record<PrCiState, string> = { passing: "CheckPassed", failing: "CheckFailed", pending: "Progress" };
export const prCiIcon = (state: PrCiState) => CI_ICONS[state];
const NOT_OBSERVED = "Not observed yet.";

/** The state a link last reported. An open PR whose draft flag was never read is not known to be ready. */
export function lastKnownState(link: Pick<PullRequestLink, "state" | "draft">): PrMarkState {
  if (link.state === "merged" || link.state === "closed") return link.state;
  if (link.state !== "open" || link.draft == null) return "unknown";
  return link.draft ? "draft" : "open";
}

/** CI on the observed head. No reported checks is no CI state, never passing. */
export function ciState(checks: PullRequestChecks | undefined): { state: PrCiState; label: string } | null {
  if (!checks || checks.total < 1) return null;
  const of = `${checks.total}${checks.truncated ? "+" : ""} check${checks.total === 1 ? "" : "s"}`;
  if (checks.failed > 0) return { state: "failing", label: `CI failing: ${checks.failed} of ${of} failed` };
  if (checks.running > 0) return { state: "pending", label: `CI pending: ${checks.running} of ${of} still running` };
  return { state: "passing", label: `CI passing: ${of}` };
}

function mark(state: PrMarkState, reason: string | null, checks: PullRequestChecks | undefined, label = LABELS[state]): PrMark {
  const ci = state === "open" || state === "draft" ? ciState(checks) : null;
  return { state, icon: ICONS[state], label: reason ? `${label}, not verified: ${reason}` : label, verified: !reason, reason, ci: ci?.state ?? null, ciLabel: ci?.label ?? null };
}

/** One PR's mark. A failed read keeps the last known state and adds the reason; a PR that was never read is unknown. */
export function pullRequestMark(link: PullRequestLink | null | undefined): PrMark {
  if (!link) return mark("unknown", NOT_OBSERVED, undefined);
  const state = lastKnownState(link);
  return mark(state, link.diagnostic ?? (state === "unknown" ? NOT_OBSERVED : null), link.checks);
}

const CI_ORDER: readonly PrCiState[] = ["failing", "pending", "passing"];
/**
 * One mark for all of a session's PRs (`total` counts the linked ones, read or not): open when any is open and ready, draft when the
 * open ones are drafts, merged only when every PR is merged, closed when all are finished and at least one was closed unmerged.
 * `label` is the session's own wording for the group.
 */
export function sessionPullRequestMark(links: readonly PullRequestLink[], total: number, label: string): PrMark {
  const marks = links.map(pullRequestMark), states = marks.map((value) => value.state);
  const missing = Math.max(0, total - links.length);
  const state: PrMarkState = states.includes("open") ? "open" : states.includes("draft") ? "draft" : missing || !states.length || states.includes("unknown") ? "unknown" :
    states.includes("closed") ? "closed" : "merged";
  const reason = marks.find((value) => value.reason)?.reason ?? (missing ? NOT_OBSERVED : null);
  const worst = CI_ORDER.find((ci) => marks.some((value) => value.ci === ci)) ?? null;
  const ciLabel = worst && (marks.filter((value) => value.ci).length > 1 ? `CI ${worst} on the open pull requests` : marks.find((value) => value.ci === worst)!.ciLabel);
  // The session's wording already names an unverified state and, for one PR, its reason.
  const named = !reason || label.includes(reason) ? label : `${label}: ${reason}`;
  return { state, icon: ICONS[state], label: named, verified: !reason, reason, ci: worst, ciLabel };
}

const at = (link: Pick<PullRequestLink, "checkedAt"> | null | undefined) => { const value = Date.parse(link?.checkedAt ?? ""); return Number.isFinite(value) ? value : -Infinity; };
/** The newer of two reads of one PR by `checkedAt`; the first wins a tie. */
export function newestPullRequest(first: PullRequestLink | null | undefined, second: PullRequestLink | null | undefined): PullRequestLink | null {
  if (!first || !second) return first ?? second ?? null;
  return at(second) > at(first) ? second : first;
}

/** Each linked URL's newest read from the polled observations and the PR view's own reads. */
export function newestPullRequests(polled: readonly PullRequestLink[], viewed: readonly PullRequestLink[]): PullRequestLink[] {
  const urls = [...new Set([...polled, ...viewed].map((link) => link.url))];
  return urls.map((url) => newestPullRequest(polled.find((link) => link.url === url), viewed.find((link) => link.url === url))!);
}

/** The PR view's own read as a link, so it compares with polled observations. Null when GitHub's answer has no usable state. */
export function viewedPullRequest(url: string, item: Pick<GithubItem, "number" | "url" | "state" | "draft" | "headSha">, checkedAt: string): PullRequestLink | null {
  const state = item.state;
  if (!item.number || !item.url || (state !== "open" && state !== "closed" && state !== "merged")) return null;
  return { url, repo: item.url.split("/").slice(3, 5).join("/"), number: item.number, state, draft: item.draft ?? false, checkedAt, diagnostic: null,
    ...(item.headSha ? { headSha: item.headSha } : {}) };
}

/** Whether a polled observation is verified and newer than the view's read at `readAt`. */
export function observedLater(observation: PullRequestLink | null | undefined, readAt: string): observation is PullRequestLink {
  return Boolean(observation && !observation.diagnostic && lastKnownState(observation) !== "unknown" && at(observation) > at({ checkedAt: readAt }));
}
