import { createdPullRequests, sessionPullRequestUrls, type GithubItem, type PullRequestChecks, type PullRequestLink, type Session, type Snapshot } from "@moguri-dev/sdk";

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

/**
 * One mark for all of a session's PRs: the state and CI of the latest one, the last of `urls` (the linked PRs in the order they were linked).
 * `summary` is the session's own wording for the group; with several PRs the label names the latest first.
 */
export function sessionPullRequestMark(links: readonly PullRequestLink[], urls: readonly string[], summary: string): PrMark {
  const latest = urls.at(-1), value = pullRequestMark(links.find((link) => link.url === latest));
  // The session's wording already names an unverified state and, for one PR, its reason.
  if (urls.length < 2) return { ...value, label: !value.reason || summary.includes(value.reason) ? summary : `${summary}: ${value.reason}` };
  const number = /\/pull\/(\d+)/.exec(latest!)?.[1] ?? "?", label = value.label.charAt(0).toLowerCase() + value.label.slice(1);
  return { ...value, label: `${urls.length} pull requests, latest #${number}: ${label.replace(/\.$/, "")}. ${summary}` };
}

const at = (link: Pick<PullRequestLink, "checkedAt"> | null | undefined) => { const value = Date.parse(link?.checkedAt ?? ""); return Number.isFinite(value) ? value : -Infinity; };
/** The newer of two reads of one PR by `checkedAt`; the first wins a tie. */
export function newestPullRequest(first: PullRequestLink | null | undefined, second: PullRequestLink | null | undefined): PullRequestLink | null {
  if (!first || !second) return first ?? second ?? null;
  return at(second) > at(first) ? second : first;
}

/** The newer of a polled observation and the PR view's own read. That read has no checks, so it keeps the observed ones of the same head. */
export function newerRead(polled: PullRequestLink | null | undefined, viewed: PullRequestLink | null | undefined): PullRequestLink | null {
  const newest = newestPullRequest(polled, viewed);
  return newest && newest !== polled && !newest.checks && polled?.checks && polled.headSha && polled.headSha === newest.headSha ? { ...newest, checks: polled.checks } : newest;
}

/** Each linked URL's newest read from the polled observations and the PR view's own reads. */
export function newestPullRequests(polled: readonly PullRequestLink[], viewed: readonly PullRequestLink[]): PullRequestLink[] {
  const urls = [...new Set([...polled, ...viewed].map((link) => link.url))];
  return urls.map((url) => newerRead(polled.find((link) => link.url === url), viewed.find((link) => link.url === url))!);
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

/** The pull requests of a chat: the linked ones, then the ones its own commands opened, also without a project. A detached one stays out. */
export function chatPullRequests(session: Session, snapshot: Snapshot): string[] {
  const linked = sessionPullRequestUrls(session, snapshot), known = new Set([...linked, ...(session.prDetached ?? []).map((entry) => typeof entry === "string" ? entry : entry.url)].map((url) => url.toLowerCase()));
  return [...linked, ...createdPullRequests(session).filter((url) => !known.has(url.toLowerCase()))];
}
