import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ExternalApproval, ExternalHooksPreview, ExternalSession, ExternalStatus, ModelInfo, MoguriSdk, ReviewNote, ReviewPreview, Snapshot } from "@moguri-dev/sdk";
import { ReviewConfirmation, ReviewNoteCard } from "../apps/desktop/src/ReviewPanel.tsx";
import { ExternalApprovalCard, ExternalSessionsGroup } from "../apps/desktop/src/ExternalSessions.tsx";
import { groupReviewNotes, reviewModels, reviewNoteAuthor, reviewPreviewFacts, reviewStartLabel, rowAnchor, REVIEW_AGENT_SCOPE } from "../apps/desktop/src/review-notes.ts";
import { approvalCountdown, approvalSecondsLeft, externalStatusText, hookChangeSummary, waitingExternal } from "../apps/desktop/src/external-sessions.ts";

const note = (id: string, state: ReviewNote["state"], createdAt: string, author: ReviewNote["author"] = { kind: "user" }): ReviewNote => ({
  id, sessionId: "generated-session", target: { kind: "local", base: "generated-base", head: null }, path: "src/generated.ts", side: "new", line: 3, endLine: 3,
  anchor: { before: [], text: ["generated line"], after: [] }, body: `Generated note ${id}`, author, requirement: null, severity: null, state, sentMessageId: null, githubCommentId: null, createdAt, updatedAt: createdAt,
});
const preview = (patch: Partial<ReviewPreview> = {}): ReviewPreview => ({
  type: "review.run.preview", target: { kind: "local", base: "generated-base", head: null }, modelId: "generated-model", inputDigest: "generated-digest",
  inputBytes: { diff: 2048, files: 20480, workItem: 512, rules: 0, total: 23040 }, truncation: { omittedFiles: [], workItemBytes: null, rulesBytes: null }, missing: [], requests: 1,
  estimatedTokens: 6400, estimatedUsd: 0.0312, ...patch,
});

test("review notes group by state, oldest first, and name who wrote them", () => {
  const groups = groupReviewNotes([note("c", "resolved", "2026-01-03"), note("b", "open", "2026-01-02"), note("a", "open", "2026-01-01"), note("d", "outdated", "2026-01-04")]);
  assert.deepEqual(groups.map((group) => [group.label, group.notes.map((entry) => entry.id)]), [["Open", ["a", "b"]], ["Outdated", ["d"]], ["Resolved", ["c"]]]);
  assert.equal(reviewNoteAuthor({ kind: "user" }), "You");
  assert.equal(reviewNoteAuthor({ kind: "review-agent", runId: "generated-run" }), "Review agent");
  assert.equal(reviewNoteAuthor({ kind: "pull-request-check", checkId: 1 }), "Failed check on GitHub");
  assert.equal(reviewNoteAuthor({ kind: "pull-request-thread", threadId: "generated-thread" }), "Review thread on GitHub");
});

test("a note on a removed line is on the old side, every other line on the new side", () => {
  assert.deepEqual(rowAnchor({ kind: "add", old: null, new: 12, text: "generated" }), { side: "new", line: 12 });
  assert.deepEqual(rowAnchor({ kind: "context", old: 4, new: 5, text: "generated" }), { side: "new", line: 5 });
  assert.deepEqual(rowAnchor({ kind: "delete", old: 7, new: null, text: "generated" }), { side: "old", line: 7 });
});

test("only hosted and local models can review; agent harnesses and Kupo are left out", () => {
  const models = [{ id: "kupo", synthetic: true }, { id: "generated-hosted", providerId: "generated" }, { id: "claude-agent.generated", providerId: "claude-agent", source: "harness" }] as unknown as ModelInfo[];
  assert.deepEqual(reviewModels(models).map((model) => model.id), ["generated-hosted"]);
});

test("the review confirmation states what is sent, the cost, and what the reviewer never sees", () => {
  const facts = Object.fromEntries(reviewPreviewFacts(preview(), "Generated model").map((fact) => [fact.label, fact.value]));
  assert.equal(facts.Model, "Generated model");
  assert.equal(facts.Sent, "23 KiB: diff 2.0 KiB, changed files 20 KiB, work item 512 B, repository rules 0 B");
  assert.equal(facts["Estimated tokens"], "6,400");
  assert.equal(facts["Estimated cost"], "about $0.03");
  assert.equal(reviewStartLabel(preview()), "Start review (about $0.03)");
  assert.equal(reviewStartLabel(preview({ estimatedUsd: 0.004 })), "Start review (under $0.01)");
  assert.equal(reviewStartLabel(preview({ estimatedUsd: null })), "Start review (cost unknown)");
  const narrowed = reviewPreviewFacts(preview({ missing: ["work-item", "files"], requests: 2, estimatedUsd: null, truncation: { omittedFiles: ["src/generated-large.ts"], workItemBytes: null, rulesBytes: 32768 } }), null);
  assert.deepEqual(narrowed.filter((fact) => ["Model", "Requests", "Estimated cost", "Work item", "Files left out", "Repository rules"].includes(fact.label)).map((fact) => `${fact.label}: ${fact.value}`), [
    "Model: generated-model", "Requests: 2 (the first lets the reviewer pick the files it needs in full)", "Estimated cost: Unknown: this model has no known price",
    "Work item: None linked, so no requirement is checked", "Files left out: src/generated-large.ts", "Repository rules: Cut at 32 KiB"]);
  assert.match(REVIEW_AGENT_SCOPE, /sees only the change.*never sees this chat/);
});

const approval = (id: string, status: ExternalApproval["status"], expiresAt: string): ExternalApproval => ({ id, externalSessionId: "generated-external", tool: "Bash", preview: "generated command",
  requestedAt: "2026-01-01T00:00:00.000Z", expiresAt, status, expiry: null, closedAt: null });

test("waiting external requests are listed soonest first with a countdown to the terminal prompt", () => {
  const session = { id: "generated-external", name: "Generated session", cwd: "/generated/project" } as ExternalSession;
  const snapshot = { external: { sessions: [session], approvals: [approval("late", "waiting", "2026-01-01T00:00:25.000Z"), approval("done", "allowed", "2026-01-01T00:00:01.000Z"),
    approval("soon", "waiting", "2026-01-01T00:00:10.000Z")], actions: [], hooks: null, watch: null } } as Pick<Snapshot, "external">;
  assert.deepEqual(waitingExternal(snapshot).map((entry) => [entry.approval.id, entry.session?.id]), [["soon", "generated-external"], ["late", "generated-external"]]);
  assert.deepEqual(waitingExternal({ external: undefined } as Pick<Snapshot, "external">), []);
  const now = Date.parse("2026-01-01T00:00:03.200Z");
  assert.equal(approvalSecondsLeft(approval("soon", "waiting", "2026-01-01T00:00:10.000Z"), now), 7);
  assert.equal(approvalSecondsLeft(approval("gone", "waiting", "2026-01-01T00:00:01.000Z"), now), 0);
  assert.equal(approvalCountdown(7), "Claude Code asks in its own terminal in 7 s.");
  assert.equal(approvalCountdown(0), "Claude Code is asking in its own terminal now.");
});

test("the external status sentence and the hook consent say exactly what runs and what is written", () => {
  const status = (patch: Partial<ExternalStatus>): ExternalStatus => ({ enabled: true, executable: "/generated/bin/claude", watch: { status: "ok", diagnostic: null, at: "2026-01-01T00:00:00.000Z" }, pollMs: 5000,
    listener: { state: "listening", port: 47843, diagnostic: null }, hooks: null, approvalWaitSeconds: 25, dropped: { own: 0, unknownEvent: 0, rateLimited: 0, refused: 0 }, ...patch });
  const hooks = { installed: true } as ExternalStatus["hooks"];
  assert.equal(externalStatusText(status({ enabled: false })), "Off. No process is started and nothing listens.");
  assert.equal(externalStatusText(status({})), "Listing Claude Code sessions. The hook is not installed, so there is no live activity, approval or note.");
  assert.equal(externalStatusText(status({ hooks })), "Listing Claude Code sessions. The hook is installed and Moguri listens on port 47843.");
  assert.equal(externalStatusText(status({ executable: null, hooks, listener: { state: "port-taken", port: 47843, diagnostic: "Generated port clash" } })),
    "Claude Code was not found on this computer. The hook is installed but the listener is port-taken: Generated port clash");
  const change = (patch: Partial<ExternalHooksPreview>): ExternalHooksPreview => ({ action: "install", settingsPath: "/generated/home/.claude/settings.json", port: 47843, digest: "generated-digest", diff: "", changes: true,
    events: ["SessionStart", "PermissionRequest", "Stop"], warnings: [], ...patch });
  assert.equal(hookChangeSummary(change({})), "Moguri adds one http hook for 3 Claude Code events to /generated/home/.claude/settings.json. It calls Moguri on this computer only (port 47843).");
  assert.equal(hookChangeSummary(change({ action: "remove" })), "Moguri removes only the hook it wrote from /generated/home/.claude/settings.json. Everything else in the file stays.");
  assert.equal(hookChangeSummary(change({ changes: false })), "Your Claude Code settings already hold this hook. Nothing would be written.");
});

test("the review confirmation offers no start without a model, and a note card names its author and state", () => {
  const html = (missing: ReviewPreview["missing"]) => renderToStaticMarkup(createElement(ReviewConfirmation, { preview: preview({ missing, modelId: missing.includes("model") ? null : "generated-model" }),
    modelName: null, busy: false, error: "", start: () => {}, close: () => {}, openSettings: () => {} }));
  assert.match(html([]), /The review agent sees only the change/);
  assert.match(html([]), /<button type="button" class="primary">Start review \(about \$0\.03\)<\/button>/);
  assert.match(html([]), /one billed model request, counted against this chat&#x27;s budget/);
  assert.doesNotMatch(html(["model"]), /Start review/);
  assert.match(html(["model"]), /Choose a review model first\. Moguri never picks one for you\./);
  const act = { edit: async () => true, resolve: () => {}, remove: () => {} };
  const card = renderToStaticMarkup(createElement(ReviewNoteCard, { note: { ...note("a", "outdated", "2026-01-01", { kind: "pull-request-thread", threadId: "generated-thread" }), severity: "blocker" }, located: true, busy: false, act }));
  assert.match(card, /aria-label="Review note on src\/generated\.ts:3"/);
  assert.match(card, /<code>src\/generated\.ts:3<\/code><span>Review thread on GitHub<\/span><span class="review-severity" data-severity="blocker">Blocker<\/span><span class="review-note-state">Outdated<\/span>/);
  assert.match(card, />Edit<\/button>.*>Resolve<\/button>.*>Remove<\/button>/);
});

test("the external sessions group is hidden while off and empty, and lists sessions that need an answer first", () => {
  const session = (id: string, state: ExternalSession["state"], patch: Partial<ExternalSession> = {}): ExternalSession => ({ id, agent: "claude-code", nativeId: `generated-native-${id}`, shortId: null, cwd: `/generated/${id}`, name: null, state,
    waitingFor: null, background: false, source: { listed: true, hooked: false }, projectId: null, startedAt: null, firstSeenAt: "2026-01-01T00:00:00.000Z", lastSeenAt: "2026-01-01T00:00:00.000Z", lastActivityAt: null, summary: null,
    transcriptPath: null, notes: [], adoptedSessionId: null, revision: 1, ...patch });
  const snapshot = (enabled: boolean, sessions: ExternalSession[], approvals: ExternalApproval[] = []) => ({ settings: { values: { externalSessions: { enabled } } },
    external: { sessions, approvals, actions: [], hooks: null, watch: null } }) as unknown as Snapshot;
  const render = (value: Snapshot) => renderToStaticMarkup(createElement(ExternalSessionsGroup, { snapshot: value, selectedId: "idle", open: () => {} }));
  assert.equal(render(snapshot(false, [])), "");
  assert.match(render(snapshot(true, [])), /aria-label="External sessions".*No Claude Code session is running outside Moguri\./);
  const html = render(snapshot(true, [session("idle", "idle"), session("gone", "gone"), session("adopted", "idle", { adoptedSessionId: "generated-chat" }), session("asking", "working", { background: true, name: "Generated asking" })],
    [approval("request", "waiting", "2026-01-01T00:00:25.000Z")].map((entry) => ({ ...entry, externalSessionId: "asking" }))));
  assert.deepEqual([...html.matchAll(/data-external-session-id="([^"]+)"/g)].map((match) => match[1]), ["asking", "idle"], "gone and taken-over sessions are not listed");
  assert.match(html, /Generated asking<\/span><small class="session-location">[^<]*working<\/small><small[^>]*>Needs your answer<\/small>/);
  assert.match(html, /class="session-link selected" data-external-session-id="idle" aria-current="page"/);
  const closed = renderToStaticMarkup(createElement(ExternalApprovalCard, { sdk: {} as MoguriSdk, approval: { ...approval("old", "expired", "2026-01-01T00:00:25.000Z"), expiry: "timeout" }, session: null }));
  assert.match(closed, /Only you answer this\./); assert.doesNotMatch(closed, /Allow this call/);
});
