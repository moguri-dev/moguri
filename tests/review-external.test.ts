import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ExternalApproval, ExternalHooksPreview, ExternalSession, ExternalStatus, ModelInfo, MoguriSdk, ReviewDiffEntry, ReviewNote, ReviewPreview, ReviewPullRequestState, ReviewRun, Snapshot } from "@moguri-dev/sdk";
import { ReviewConfirmation, ReviewNoteCard, ReviewRuns } from "../apps/desktop/src/review-parts.tsx";
import { ExternalApprovalCard, ExternalSessionsGroup } from "../apps/desktop/src/ExternalSessions.tsx";
import { groupReviewNotes, newestReviewRuns, pickedReviewFiles, pullRequestReviewBlock, pullRequestReviewFacts, PULL_REQUEST_REVIEW_SCOPE, reviewedPullRequests, reviewedPullRequestSummary, sendableReviewNotes, reviewModels, reviewNoteAuthor, reviewPreviewFacts, reviewStartLabel, rowAnchor, REVIEW_AGENT_SCOPE } from "../apps/desktop/src/review-notes.ts";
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

const HEAD = "a".repeat(40);
const pullTarget = (number: number, headSha = HEAD) => ({ kind: "pull-request" as const, repository: "generated-owner/fixture", number, headSha });
const run = (id: string, startedAt: string, patch: Partial<ReviewRun> = {}): ReviewRun => ({ id, sessionId: null, projectId: "generated-project", target: pullTarget(11), status: "finished", modelId: "generated-model", providerId: null,
  inputDigest: "0".repeat(64), inputBytes: { diff: 1, files: 1, workItem: 0, rules: 0, total: 2 }, truncation: { omittedFiles: [], workItemBytes: null, rulesBytes: null }, result: null, findings: 0, dropped: 0, noteIds: [], usage: null,
  error: null, startedAt, finishedAt: startedAt, ...patch });
const pullNote = (id: string, state: ReviewNote["state"], number = 11): ReviewNote => ({ ...note(id, state, "2026-01-01"), sessionId: null, projectId: "generated-project", target: pullTarget(number) });
const pullState = (patch: Partial<ReviewPullRequestState> = {}): ReviewPullRequestState => ({ repository: "generated-owner/fixture", number: 11, state: "open", draft: false, headSha: HEAD, headRef: "generated-feature", baseRef: "main", fork: null,
  diagnostic: null, send: { sessionIds: [], reason: "Generated reason." }, ...patch });
const file = (path: string, bytes: number, included = true): ReviewDiffEntry => ({ path, status: "modified", bytes, binary: false, untracked: false, included });

test("a project lists its reviewed pull requests, never those of a chat or another project", () => {
  const reviewRuns = [run("old", "2026-01-01"), run("new", "2026-01-03", { status: "failed" }), run("twelve", "2026-01-02", { target: pullTarget(12), status: "running" }), run("other", "2026-01-04", { projectId: "generated-other", target: pullTarget(13) }),
    run("chat", "2026-01-05", { sessionId: "generated-session", projectId: undefined, target: pullTarget(14) })];
  const listed = reviewedPullRequests({ reviewRuns, reviewNotes: [pullNote("a", "open"), pullNote("b", "outdated"), pullNote("c", "resolved", 15), note("chat", "open", "2026-01-09")] }, "generated-project");
  assert.deepEqual(listed.map((value) => [value.number, reviewedPullRequestSummary(value)]), [[11, "review failed, 1 open note, 1 outdated"], [12, "review running, 0 open notes"], [15, "0 open notes"]]);
  assert.deepEqual(reviewedPullRequests({}, "generated-project"), []);
});

test("the newest ended run is the last review and one made on another head says so", () => {
  const runs = [run("older", "2026-01-01", { target: pullTarget(11, "b".repeat(40)) }), run("newest", "2026-01-03", { status: "running" }), run("middle", "2026-01-02", { status: "stopped" })];
  assert.deepEqual(newestReviewRuns(runs).map((value) => value.id), ["newest", "middle", "older"]);
  const html = renderToStaticMarkup(createElement(ReviewRuns, { runs, headSha: HEAD }));
  assert.match(html, /aria-label="Last review" data-run-status="stopped"/); assert.match(html, /Earlier reviews \(1\)/);
  assert.equal(html.match(/not on the current head/g)?.length, 1); assert.match(html, /Made on bbbbbbbb/);
  assert.equal(renderToStaticMarkup(createElement(ReviewRuns, { runs: [] })), "");
});

test("one message carries at most the notes the service takes, oldest first, and the button says so", () => {
  assert.deepEqual(sendableReviewNotes([]), { ids: [], label: "Send open notes" });
  assert.deepEqual(sendableReviewNotes([pullNote("a", "open"), pullNote("b", "sent"), pullNote("c", "outdated")]), { ids: ["a"], label: "Send 1 open note" });
  const many = sendableReviewNotes(Array.from({ length: 62 }, (_, index) => pullNote(String(index).padStart(3, "0"), "open")));
  assert.deepEqual([many.ids.length, many.ids[0], many.label], [50, "000", "Send the first 50 of 62 open notes"]);
});

test("a pull request's state, head and fork are named, and only an open one can be reviewed", () => {
  assert.deepEqual(pullRequestReviewFacts(pullState({ draft: true, fork: "generated-stranger/fixture" })).map((fact) => `${fact.label}: ${fact.value}`),
    ["State: Draft", "Head: generated-feature at aaaaaaaa", "Base: main", "Fork: generated-stranger/fixture"]);
  assert.equal(pullRequestReviewFacts(pullState({ fork: "deleted" })).at(-1)!.value, "The fork it came from no longer exists");
  assert.equal(pullRequestReviewBlock(pullState()), null);
  assert.match(pullRequestReviewBlock(pullState({ state: "merged", draft: true }))!, /is merged, so it is not reviewed/);
  assert.match(pullRequestReviewBlock(pullState({ state: "unknown" }))!, /could not be read/); assert.match(pullRequestReviewBlock(null)!, /not read yet/);
});

test("the pull request confirmation names its files, work items, what is skipped and what is not reviewed", () => {
  const value = preview({ target: pullTarget(11), pullRequest: pullState(), workItems: [{ kind: "issue", title: "Generated totals", url: null }, { kind: "card", title: "Generated card", url: null }], skippedWorkItems: ["generated-stranger/private#3: it belongs to another owner, so it is not read."],
    truncation: { omittedFiles: [], workItemBytes: null, rulesBytes: null, unseenFiles: ["generated.png"] } });
  const facts = Object.fromEntries(reviewPreviewFacts(value, null, [file("generated.ts", 10), file("generated-large.ts", 10, false)]).map((fact) => [fact.label, fact.value]));
  assert.equal(facts["Checked against"], "Generated totals (issue); Generated card (Kanban card)"); assert.match(facts["Linked but not read"]!, /another owner/);
  assert.equal(facts.Files, "1 of 2 changed: generated.ts"); assert.equal(facts["Not reviewed"], "GitHub shows no text diff for generated.png");
  const html = renderToStaticMarkup(createElement(ReviewConfirmation, { preview: value, modelName: null, scope: PULL_REQUEST_REVIEW_SCOPE, budget: "the profile's and the global budget", busy: false, error: "Generated: the head moved.", start: () => {}, again: () => {}, close: () => {} }));
  assert.match(html, /<h2>Review pull request #11<\/h2>/); assert.match(html, /never sees the pull request&#x27;s title/); assert.match(html, /Generated: the head moved\./); assert.match(html, />Preview again<\/button>/);
  assert.doesNotMatch(html, /this chat/);
  const card = renderToStaticMarkup(createElement(ReviewNoteCard, { note: pullNote("a", "open"), located: true, busy: false, act: { resolve: () => {}, remove: () => {} } }));
  assert.doesNotMatch(card, />Edit</); assert.match(card, />Resolve<\/button>.*>Remove</);
});

test("picked files are measured against the limit before they are read", () => {
  const files = [file("a.ts", 300 * 1024), file("b.ts", 300 * 1024)];
  assert.deepEqual(pickedReviewFiles(files, new Set()), { label: "0 chosen, 0 B of 512 KiB", allowed: false });
  assert.deepEqual(pickedReviewFiles(files, new Set(["a.ts"])), { label: "1 chosen, 300 KiB of 512 KiB", allowed: true });
  assert.equal(pickedReviewFiles(files, new Set(["a.ts", "b.ts"])).allowed, false);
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
  assert.equal(externalStatusText(status({})), "Listing Claude Code sessions. The hook is not installed, so there is no live activity and no way to answer or send a message.");
  assert.equal(externalStatusText(status({ hooks })), "Listing Claude Code sessions. The hook is installed and Moguri listens on port 47843.");
  assert.equal(externalStatusText(status({ executable: null, hooks, listener: { state: "port-taken", port: 47843, diagnostic: "Generated port clash" } })),
    "Claude Code was not found on this computer. The hook is installed but the listener is port-taken: Generated port clash");
  const change = (patch: Partial<ExternalHooksPreview>): ExternalHooksPreview => ({ action: "install", settingsPath: "/generated/home/.claude/settings.json", port: 47843, digest: "generated-digest", diff: "", changes: true,
    events: ["SessionStart", "PermissionRequest", "Stop"], warnings: [], ...patch });
  assert.equal(hookChangeSummary(change({})), "Moguri adds one http hook for 3 Claude Code events to /generated/home/.claude/settings.json. It calls Moguri on this computer only (port 47843).");
  assert.match(hookChangeSummary(change({ diff: '+  "asyncRewake": true' })), /After each stop a small command also waits there, so a message from Moguri can wake the session\.$/);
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
  const snapshot = (enabled: boolean, sessions: ExternalSession[], approvals: ExternalApproval[] = []) => ({ projects: [], settings: { values: { externalSessions: { enabled } } },
    external: { sessions, approvals, actions: [], hooks: null, watch: null } }) as unknown as Snapshot;
  const render = (value: Snapshot) => renderToStaticMarkup(createElement(ExternalSessionsGroup, { sdk: {} as MoguriSdk, snapshot: value, selectedId: "idle", open: () => {} }));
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
