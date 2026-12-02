import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { BudgetTotals, SessionGroupOverview } from "@moguri-dev/sdk";
import { GroupOverviewDetails } from "../apps/desktop/src/SessionGroupOverview.tsx";

const totals = (calls: number, tokens: number | null, usd: number | null): BudgetTotals => ({
  calls, reportedTokens: tokens, knownReportedTokens: tokens ?? 120, unknownTokenCalls: tokens === null ? 1 : 0,
  estimatedUsd: usd, knownEstimatedUsd: usd ?? 0.25, unpricedCalls: usd === null ? 1 : 0,
}) as BudgetTotals;
const overview = (changes: Partial<SessionGroupOverview> = {}): SessionGroupOverview => ({
  groupId: "generated-group", projectId: "generated-project", name: "Generated group", revision: 0, membershipRevision: 3, sequence: 40, observedAt: "2030-01-01T10:00:00.000Z",
  members: [
    { sessionId: "generated-a", title: "Generated running chat", status: "running", sessionStatus: "running", env: "Local", joinedAt: "2030-01-01T09:00:00.000Z", elapsedMs: 125_000, queued: 2, totals: totals(2, 300, 0.5), pendingApproval: null },
    { sessionId: "generated-b", title: "Generated sandbox chat", status: "waiting_approval", sessionStatus: "running", env: "Sandbox", joinedAt: "2030-01-01T09:00:00.000Z", elapsedMs: 60_000, queued: 0, totals: totals(1, null, null),
      pendingApproval: { approvalId: "generated-approval", toolName: "write_file" } },
  ],
  former: [{ sessionId: "generated-c", title: null, leftAt: "2030-01-01T09:30:00.000Z", elapsedMs: 5_000, totals: totals(1, 50, 0.1) }],
  wallMs: 125_000, elapsedMs: 190_000, totals: totals(4, null, null),
  pendingApprovals: [{ sessionId: "generated-b", title: "Generated sandbox chat", approvalId: "generated-approval", toolName: "write_file" }],
  stop: { digest: "a".repeat(64), sessionIds: ["generated-a", "generated-b"], active: ["generated-a", "generated-b"] },
  lastStop: { id: "generated-stop", requestedAt: "2030-01-01T09:45:00.000Z", settled: false, members: [
    { sessionId: "generated-a", title: "Generated running chat", outcome: "stopping", diagnostic: null },
    { sessionId: "generated-b", title: "Generated sandbox chat", outcome: "failed", diagnostic: "Cancellation ended partial." }] },
  ...changes,
});
const render = (value: SessionGroupOverview, review: SessionGroupOverview | null = null, stale = false) =>
  renderToStaticMarkup(createElement(GroupOverviewDetails, { overview: value, review, stale, open: () => {} }));

test("the group overview labels every status, total and per-chat action for screen readers", () => {
  const html = render(overview());
  assert.match(html, /<caption>Chats in this group<\/caption>/);
  assert.match(html, /<th scope="col">Status<\/th>/);
  assert.match(html, /<th scope="row"><button type="button" class="link-button" aria-label="Open Generated running chat">/);
  assert.match(html, /status-badge-dot" aria-hidden="true"><\/span>Running/);
  assert.match(html, /Waiting for approval/);
  assert.match(html, /2 queued/); assert.match(html, /Sandbox/);
  assert.match(html, /2m 5s/);
  assert.match(html, /<th scope="row">Total<\/th><td>2 active<\/td>/);
  assert.match(html, /120 tokens \+ 1 unreported call/, "unknown telemetry is shown as missing, never zero");
  assert.match(html, /\$0\.25 est\. \+ 1 unpriced call/);
  assert.match(html, /aria-label="Open Generated sandbox chat to review write_file"/);
  assert.match(html, /1 chat left this group[\s\S]*Deleted chat/);
  assert.match(html, /Last Stop group \(settling\)[\s\S]*Stopping[\s\S]*Failed to stop[\s\S]*Cancellation ended partial\./);
});

test("the Stop group review lists exactly what will stop and flags a changed set", () => {
  const reviewed = overview({ lastStop: null });
  assert.match(render(reviewed, reviewed), /Review Stop group[\s\S]*will stop running and queued work in 2 chats[\s\S]*Queued prompts are held, not deleted/);
  assert.doesNotMatch(render(reviewed, reviewed), /role="alert"/);
  assert.match(render(reviewed, reviewed, true), /role="alert"[^>]*>[\s\S]*The chats in this group changed/);
});
