import assert from "node:assert/strict";
import test from "node:test";
import { sessionIndicator, type PullRequestLink, type Session, type Snapshot } from "@moguri-dev/sdk";
import { recordPullRequestRead, pullRequestReads, withPullRequestReads } from "../apps/desktop/src/pull-request-reads.ts";

const url = (number: number) => `https://github.com/generated/project/pull/${number}`;
const link = (number: number, values: Partial<PullRequestLink> = {}): PullRequestLink =>
  ({ url: url(number), repo: "generated/project", number, state: "open", draft: false, checkedAt: "2026-01-01T00:00:00.000Z", diagnostic: null, ...values });
const merged = (number: number) => link(number, { state: "merged", checkedAt: "2026-01-01T00:05:00.000Z" });
const scope = (number: number) => ({ url: url(number), projectId: null, workspaceId: null, root: null, workspaceRevision: null, access: "public", configurationRevision: null });
const observed = (value: PullRequestLink) => ({ version: 1, profileId: "generated-profile", sessionId: "generated-session", scope: scope(value.number), pullRequest: value });
const snapshot = { profileId: "generated-profile", issues: [], managedWorkspaces: [], changeSets: [], projects: [], projectConfigurations: [], attention: [],
  settings: { values: { notifications: { inApp: true } } } } as unknown as Snapshot;
const session = (values: object) => ({ id: "generated-session", projectId: null, workspaceId: null, workItemId: null, status: "completed", turnId: null, queue: [],
  pendingQuestionId: null, pendingApproval: null, prUrl: url(1), ...values }) as unknown as Session;
const kind = (value: Session, reads: PullRequestLink[]) => {
  const next = withPullRequestReads(value, snapshot, new Map(reads.map((read) => [read.url, read])));
  return sessionIndicator(next.session, next.snapshot).kind;
};

test("a newer read of the pull request view gives the session its state, an older one does not", () => {
  const open = session({ prObservation: observed(link(1)) });
  assert.equal(kind(open, []), "completed");
  assert.equal(kind(open, [merged(1)]), "merged");
  assert.equal(kind(session({ prObservation: observed(merged(1)) }), [link(1)]), "merged");
  assert.equal(kind(session({ prObservation: observed(merged(1)) }), [link(1, { checkedAt: "2026-01-01T00:06:00.000Z" })]), "completed");
  assert.equal(kind(session({}), [merged(1)]), "merged", "a pull request that was never polled");
});

test("every linked pull request takes its own read, and unrelated reads change nothing", () => {
  const two = session({ prObservation: observed(link(1)), prAssociations: [observed(link(1)), observed(link(2))] });
  assert.equal(kind(two, [merged(2)]), "completed");
  assert.equal(kind(two, [merged(1), merged(2)]), "merged");
  assert.equal(withPullRequestReads(two, snapshot, new Map([[url(9), merged(9)]])).session, two);
});

test("a work item's pull request state follows the newer read too", () => {
  const card = { id: "generated-issue", projectId: null, pullRequest: link(1) }, own = { ...snapshot, issues: [card] } as unknown as Snapshot;
  const next = withPullRequestReads(session({ workItemId: card.id }), own, new Map([[url(1), merged(1)]]));
  assert.equal(sessionIndicator(next.session, next.snapshot).kind, "merged");
  assert.equal(card.pullRequest.state, "open");
});

test("reads are kept per profile and never replaced by an older one", () => {
  recordPullRequestRead("generated-a", merged(1)); const first = pullRequestReads("generated-a");
  recordPullRequestRead("generated-a", link(1));
  assert.equal(pullRequestReads("generated-a"), first);
  assert.equal(first.get(url(1))?.state, "merged");
  assert.equal(pullRequestReads("generated-b").size, 0);
});
