import assert from "node:assert/strict";
import test from "node:test";
import type { PullRequestLink } from "@moguri-dev/sdk";
import { ciState, newestPullRequest, newestPullRequests, observedLater, pullRequestMark, sessionPullRequestMark, viewedPullRequest } from "../apps/desktop/src/pr-marks.ts";

const url = (number: number) => `https://github.com/generated/project/pull/${number}`;
const link = (number: number, values: Partial<PullRequestLink> = {}): PullRequestLink =>
  ({ url: url(number), repo: "generated/project", number, state: "open", draft: false, checkedAt: "2026-01-01T00:00:00.000Z", diagnostic: null, ...values });

test("each pull request state has its own labelled icon and a closed PR never shows the merged one", () => {
  const marks = [link(1), link(2, { draft: true }), link(3, { state: "merged" }), link(4, { state: "closed" })].map(pullRequestMark);
  assert.deepEqual(marks.map((mark) => [mark.state, mark.icon, mark.label, mark.verified]), [
    ["open", "PR", "Open pull request", true], ["draft", "PRDraft", "Draft pull request", true],
    ["merged", "PRMerged", "Merged pull request", true], ["closed", "PRClosed", "Closed pull request", true],
  ]);
  assert.equal(new Set(marks.map((mark) => mark.icon)).size, 4);
});

test("a failed read keeps the last known state with a warning and its reason", () => {
  const failed = pullRequestMark(link(1, { state: "merged", diagnostic: "Generated GitHub outage." }));
  assert.deepEqual([failed.state, failed.icon, failed.verified, failed.reason], ["merged", "PRMerged", false, "Generated GitHub outage."]);
  assert.equal(failed.label, "Merged pull request, not verified: Generated GitHub outage.");
  for (const never of [pullRequestMark(null), pullRequestMark(link(1, { state: "unknown", checkedAt: null })), pullRequestMark(link(1, { draft: null }))]) {
    assert.deepEqual([never.state, never.icon, never.verified], ["unknown", "PR", false]);
    assert.match(never.label, /^Pull request, not verified: /);
  }
});

test("CI is failing before pending before passing, only for open pull requests, and no checks is no state", () => {
  assert.equal(ciState(undefined), null);
  assert.equal(ciState({ total: 0, failed: 0, running: 0, truncated: false }), null);
  assert.deepEqual(ciState({ total: 5, failed: 2, running: 1, truncated: false }), { state: "failing", label: "CI failing: 2 of 5 checks failed" });
  assert.deepEqual(ciState({ total: 1, failed: 0, running: 1, truncated: false }), { state: "pending", label: "CI pending: 1 of 1 check still running" });
  assert.deepEqual(ciState({ total: 100, failed: 0, running: 0, truncated: true }), { state: "passing", label: "CI passing: 100+ checks" });
  const checks = { total: 3, failed: 1, running: 0, truncated: false };
  assert.equal(pullRequestMark(link(1, { checks })).ci, "failing");
  assert.equal(pullRequestMark(link(1, { draft: true, checks })).ciLabel, "CI failing: 1 of 3 checks failed");
  assert.equal(pullRequestMark(link(1, { state: "merged", checks })).ci, null);
  assert.equal(pullRequestMark(link(1, { state: "closed", checks })).ci, null);
});

test("a session's mark is its latest pull request's, with all of them named", () => {
  const several = (links: PullRequestLink[], urls = links.map((value) => value.url)) => sessionPullRequestMark(links, urls, "Generated summary");
  const checks = { total: 2, failed: 1, running: 0, truncated: false };
  const merged = several([link(1, { checks }), link(2, { state: "merged" })]);
  assert.deepEqual([merged.state, merged.icon, merged.ci], ["merged", "PRMerged", null]);
  assert.equal(merged.label, "2 pull requests, latest #2: merged pull request. Generated summary");
  assert.deepEqual([several([link(1, { state: "merged" }), link(2)]).state, several([link(1), link(2, { state: "closed" })]).icon], ["open", "PRClosed"]);
  assert.equal(several([link(1, { state: "merged" }), link(2, { draft: true, checks })]).ci, "failing");
  // The order of the links decides, not the order in which their states were read.
  assert.equal(several([link(2, { state: "merged" }), link(1)], [link(1).url, link(2).url]).state, "merged");
  const unread = several([link(1, { state: "merged" })], [link(1).url, link(2).url]);
  assert.deepEqual([unread.state, unread.verified, unread.label], ["unknown", false, "2 pull requests, latest #2: pull request, not verified: Not observed yet. Generated summary"]);
});

test("one pull request keeps the session's own wording and says once why it is not verified", () => {
  const diagnostic = "Generated rate limit.", one = (value: PullRequestLink, label: string) => sessionPullRequestMark([value], [value.url], label);
  assert.deepEqual([one(link(1, { state: "merged" }), "Attached pull request merged").label, one(link(1, { state: "closed" }), "x").icon], ["Attached pull request merged", "PRClosed"]);
  const kept = one(link(1, { draft: true, diagnostic }), `Attached pull request status is not verified: ${diagnostic}`);
  assert.deepEqual([kept.state, kept.icon, kept.verified, kept.reason], ["draft", "PRDraft", false, diagnostic]);
  assert.equal(kept.label, `Attached pull request status is not verified: ${diagnostic}`);
  assert.deepEqual([sessionPullRequestMark([], [], "x").state, sessionPullRequestMark([], [link(1).url], "x").verified], ["unknown", false]);
});

test("a newer read keeps the CI state of the same head only", () => {
  const checks = { total: 2, failed: 0, running: 0, truncated: false }, headSha = "a".repeat(40), checkedAt = "2026-01-01T00:09:00.000Z";
  const polled = link(1, { headSha, checks });
  assert.deepEqual(newestPullRequests([polled], [link(1, { headSha, checkedAt })])[0]!.checks, checks);
  assert.equal(newestPullRequests([polled], [link(1, { headSha: "b".repeat(40), checkedAt })])[0]!.checks, undefined);
});

test("the newest read by checkedAt is the one state, whichever side it came from", () => {
  const polled = link(1, { state: "merged", checkedAt: "2026-01-01T00:05:00.000Z" }), viewed = link(1, { checkedAt: "2026-01-01T00:01:00.000Z" });
  assert.equal(newestPullRequest(polled, viewed), polled);
  assert.equal(newestPullRequest(viewed, polled), polled);
  assert.equal(newestPullRequest(viewed, link(1, { state: "closed", checkedAt: viewed.checkedAt })), viewed);
  assert.equal(newestPullRequest(link(1, { checkedAt: null }), viewed), viewed);
  assert.equal(newestPullRequest(null, viewed), viewed);
  assert.equal(newestPullRequest(null, undefined), null);
  const other = link(2, { draft: true });
  assert.deepEqual(newestPullRequests([polled, other], [viewed]), [polled, other]);
  assert.deepEqual(newestPullRequests([link(1, { checkedAt: "2026-01-01T00:00:30.000Z" })], [viewed, link(3)]).map((value) => [value.number, value.checkedAt]),
    [[1, viewed.checkedAt], [3, "2026-01-01T00:00:00.000Z"]]);
});

test("a view read becomes a comparable link and only a verified, newer observation replaces it", () => {
  const readAt = "2026-01-01T00:02:00.000Z";
  assert.deepEqual(viewedPullRequest(url(7), { number: 7, url: url(7), state: "open", draft: true, headSha: "a".repeat(40) }, readAt),
    { url: url(7), repo: "generated/project", number: 7, state: "open", draft: true, checkedAt: readAt, diagnostic: null, headSha: "a".repeat(40) });
  assert.equal(viewedPullRequest(url(7), { number: 7, url: url(7), state: "locked", headSha: null }, readAt), null);
  assert.equal(viewedPullRequest(url(7), { url: null, state: "open", headSha: null }, readAt), null);
  assert.equal(observedLater(link(7, { state: "merged", checkedAt: "2026-01-01T00:03:00.000Z" }), readAt), true);
  assert.equal(observedLater(link(7, { state: "merged", checkedAt: "2026-01-01T00:01:00.000Z" }), readAt), false);
  assert.equal(observedLater(link(7, { checkedAt: "2026-01-01T00:03:00.000Z", diagnostic: "Generated outage." }), readAt), false);
  assert.equal(observedLater(link(7, { state: "unknown", checkedAt: "2026-01-01T00:03:00.000Z" }), readAt), false);
  assert.equal(observedLater(null, readAt), false);
});
