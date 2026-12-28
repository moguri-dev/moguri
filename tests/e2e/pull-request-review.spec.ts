import { _electron as electron, expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { fixtureProvider } from "../fixture.ts";
import { githubApplicationFixture } from "../github-workflows-fixture.ts";
import { myWorkFixture } from "../my-work-fixture.ts";
import { showKanban, waitForWorkspace } from "./navigation.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { DESKTOP_HOST_REASON, desktopHost, localRuntime } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);
test.skip(!localRuntime, "The review reads GitHub through a Local project.");

const PULL = 11, REPO = "repos/generated-owner/fixture", NAME = "generated-owner/fixture#11";
const launch = (stateDir: string) => electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
  env: { ...process.env, MOGURI_STATE_DIR: stateDir, MOGURI_TEST_WINDOW: "hidden" } });
const REPLY = JSON.stringify({ summary: "Generated review: one defect and one missing requirement.",
  requirements: [{ text: "Totals handle an empty list", status: "met", evidence: "generated.ts:1" }, { text: "Counts ignore undefined entries", status: "missing", evidence: "Nothing counts entries." }],
  findings: [{ path: "generated.ts", line: 1, endLine: 1, side: "new", severity: "issue", title: "Generated wrong line", body: "Generated: the new line drops the total.", requirement: null, quote: "new generated line" }] });

/** A project whose GitHub and reviewer are generated. `replies` answers each review in turn; null holds it open. */
async function reviewFixture(replies: (string | null)[], respond?: (path: string) => unknown) {
  const reviews: string[] = [], chats: string[] = [];
  const model = await fixtureProvider({ respond: (request) => {
    const sent = JSON.stringify(request);
    if (!sent.includes("independent code reviewer")) { chats.push(sent); return { text: "Generated chat reply." }; }
    reviews.push(sent);
    const reply = replies[reviews.length - 1];
    return reply === null || reply === undefined ? { hold: true } : { text: reply };
  } });
  const f = await githubApplicationFixture({ provider: model.provider, respond });
  const setModel = async () => { const settings = f.service.controller.snapshot().settings; await f.sdk.settings.update({ ...settings.values, review: { model: model.modelId } }, settings.revision); };
  const notes = () => f.sdk.review.pullRequest.notes(f.projectId, PULL), runs = () => f.sdk.review.pullRequest.runs(f.projectId, PULL);
  return { ...f, reviews, chats, model, setModel, notes, runs, close: async () => { await f.close(); await model.close(); } };
}
async function openFromBoard(page: Page) {
  await page.getByRole("button", { name: "Kanban for checkout", exact: true }).click();
  await page.getByRole("button", { name: "GitHub PRs", exact: true }).click();
  await page.getByRole("region", { name: "Pull request picker", exact: true }).getByRole("option").filter({ hasText: `#${PULL}` }).click();
  await page.getByRole("button", { name: `Review without a chat: ${NAME}`, exact: true }).click();
  const review = page.getByRole("region", { name: `Review of ${NAME}`, exact: true });
  await expect(review.getByRole("heading", { name: `Review of ${NAME}`, exact: true })).toBeFocused();
  return review;
}

test("a pull request without a chat is reviewed from the board after its cost is confirmed, and its notes are handled and sent", async () => {
  test.setTimeout(ciTime(150_000));
  const f = await reviewFixture([REPLY, null, "Generated text that is not a review."], (path) => path === `${REPO}/issues/7` ? { id: 107, number: 7, title: "Generated totals", body: "Acceptance criteria:\n- Counts ignore undefined entries",
    state: "open", html_url: "https://github.com/generated-owner/fixture/issues/7", updated_at: "2026-01-01T00:00:00Z", user: { login: "generated-owner" } } : path.startsWith(`${REPO}/issues/7/comments`) ? [] : undefined);
  f.updatePull(PULL, { body: "Fixes #7, fixes generated-stranger/private#3. GENERATED_PULL_BODY" });
  await showKanban(f.sdk, f.projectId);
  const app = await launch(f.stateDir);
  try {
    const page = await app.firstWindow(), errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
    await waitForWorkspace(page);
    const review = await openFromBoard(page), head = f.workItem(PULL)!.head!.sha;
    await expect(review).toContainText("Draft"); await expect(review).toContainText(`generated-feature at ${head.slice(0, 8)}`);
    await expect(review).toContainText("Nothing is posted to GitHub.");
    await expect(review.getByRole("region", { name: "Change with review notes", exact: true })).toContainText("+new generated line");
    await expect(review.getByRole("note", { name: "Why notes cannot be sent", exact: true })).toContainText("No chat owns the branch generated-feature");
    const send = review.getByRole("button", { name: /^Send .*open notes? to / }), run = review.getByRole("button", { name: "Review this pull request", exact: true });
    await expect(send).toBeDisabled();

    // No model is chosen for the user, and a preview calls none.
    await run.click();
    const confirmation = page.getByRole("dialog", { name: "Review pull request #11", exact: true });
    await expect(confirmation).toContainText("Choose a review model first.");
    await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
    await f.setModel(); await run.click();
    for (const text of ["Generated totals (issue)", "generated-stranger/private#3: it belongs to another owner", "1: generated.ts", "Estimated cost", "It never sees the pull request's title", "the profile's and the global budget"]) await expect(confirmation).toContainText(text);
    expect(f.reviews).toHaveLength(0);
    await confirmation.getByRole("button", { name: /^Start review \(/ }).click();
    await expect(confirmation).toHaveCount(0);

    // The findings are notes with their file and line, and the missed requirement is one too.
    const last = review.getByRole("region", { name: "Last review", exact: true });
    await expect(last).toHaveAttribute("data-run-status", "finished", { timeout: ciTime(30_000) });
    await expect(last).toContainText("Missing: Counts ignore undefined entries");
    expect(f.reviews).toHaveLength(1); expect(f.reviews[0]).not.toContain("GENERATED_PULL_BODY");
    const panel = review.getByRole("region", { name: "Notes panel", exact: true });
    await expect(panel.getByRole("heading", { name: "Notes (2)", exact: true })).toBeVisible();
    const finding = panel.getByRole("article", { name: "Review note on generated.ts:1", exact: true });
    await expect(finding).toContainText("Generated: the new line drops the total."); await expect(finding.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
    await finding.getByRole("button", { name: "Resolve", exact: true }).click();
    await expect.poll(() => f.notes().find((note) => note.path)?.state).toBe("resolved");
    await panel.getByText("Resolved (1)", { exact: true }).click();
    await finding.getByRole("button", { name: "Reopen", exact: true }).click();
    await expect.poll(() => f.notes().find((note) => note.path)?.state).toBe("open");
    const requirement = panel.getByRole("article", { name: "Review note on Work item", exact: true });
    await requirement.getByRole("button", { name: "Remove", exact: true }).click();
    await expect.poll(() => f.notes().length).toBe(1);

    // New commits make the note outdated; the old head brings it back.
    const refresh = review.getByRole("button", { name: "Refresh review", exact: true });
    f.changeHead("b".repeat(40)); await refresh.click();
    await expect(finding).toHaveAttribute("data-note-state", "outdated"); await expect(last).toContainText(`Made on ${head.slice(0, 8)}, not on the current head.`);
    await expect(send).toBeDisabled();
    f.changeHead(head); await refresh.click(); await expect(finding).toHaveAttribute("data-note-state", "open");

    // A running review is stopped, also after its panel was closed; a broken answer is a failure with its reason.
    const start = async () => { await expect(run).toBeEnabled(); await run.click(); await confirmation.getByRole("button", { name: /^Start review \(/ }).click(); await expect(confirmation).toHaveCount(0); };
    await start(); await expect(review.getByText(/^A review is running on /)).toBeVisible();
    await expect.poll(() => f.reviews.length).toBe(2);
    await review.getByRole("button", { name: "Close review", exact: true }).click(); await expect(review).toHaveCount(0);
    const listed = page.getByRole("region", { name: "Reviewed pull requests", exact: true });
    await expect(listed).toContainText("review running, 1 open note");
    await listed.getByRole("button", { name: `Open review: ${NAME}`, exact: true }).click();
    await review.getByRole("button", { name: "Stop review", exact: true }).click();
    await expect(last).toHaveAttribute("data-run-status", "stopped", { timeout: ciTime(30_000) });
    await start(); await expect(last).toHaveAttribute("data-run-status", "failed", { timeout: ciTime(30_000) });
    await expect(last).toContainText("not valid JSON"); await expect(review.getByText("Earlier reviews (2)", { exact: true })).toBeVisible();

    // Linking a chat makes it the receiver without a refresh; one click sends every open note as one prompt.
    const session = f.service.controller.snapshot().sessions.find((value) => value.id === f.sessionId)!;
    await f.sdk.sessions.configure(session.id, { ...session.controls, modelId: f.model.modelId }, session.revision);
    await f.sdk.command({ type: "session.organize", sessionId: session.id, expectedRevision: f.service.controller.snapshot().sessions.find((value) => value.id === session.id)!.revision, changes: { prUrl: `https://github.com/generated-owner/fixture/pull/${PULL}` } });
    await expect(send).toHaveText(`Send 1 open note to "${session.title}"`); await expect(send).toBeEnabled();
    expect(f.chats).toHaveLength(0);
    await send.click();
    await expect(finding).toHaveAttribute("data-note-state", "sent");
    await expect.poll(() => f.chats.some((sent) => sent.includes("Generated: the new line drops the total.")), { timeout: ciTime(30_000) }).toBe(true);
    expect(f.notes()[0]!.sentSessionId).toBe(session.id);

    // A merged pull request keeps its notes and refuses a review.
    f.mergePull(PULL); await refresh.click();
    await expect(review).toContainText("This pull request is merged, so it is not reviewed."); await expect(run).toBeDisabled(); await expect(finding).toBeVisible();
    await review.getByRole("button", { name: "Open chat", exact: true }).click();
    await expect(page.locator('.session-link[aria-current="page"]')).toHaveAttribute("data-session-id", session.id);
    expect(f.reviews).toHaveLength(3); expect(f.writes()).toEqual({ issues: 0, pulls: 0 });
    expect(f.calls.filter((call) => call.method !== "GET" && call.path !== "graphql")).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await app.close(); await f.close(); }
});

test("a pull request over the limit asks for files, a moved head is refused with its reason, and another repository's card is not reviewed", async () => {
  test.setTimeout(ciTime(120_000));
  const large = 30_000, files = [{ filename: "generated.ts", status: "modified", patch: "@@ -1 +1 @@\n-old generated line\n+new generated line" },
    ...["large-a.ts", "large-b.ts"].map((filename) => ({ filename, status: "added", patch: `@@ -0,0 +1,${large} @@\n${"+generated\n".repeat(large).trimEnd()}` }))];
  const f = await reviewFixture([REPLY], (path) => path.startsWith(`${REPO}/pulls/${PULL}/files?`) ? files : undefined);
  await f.setModel(); await showKanban(f.sdk, f.projectId);
  await f.sdk.issues.create(f.projectId, { title: "Generated other card", body: "Generated.", kind: "feature", phaseId: "backlog", pullRequestUrl: "https://github.com/generated-owner/other/pull/11" });
  const app = await launch(f.stateDir);
  try {
    const page = await app.firstWindow(), errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
    await waitForWorkspace(page);
    const review = await openFromBoard(page), run = review.getByRole("button", { name: "Review this pull request", exact: true });
    const picker = review.getByRole("region", { name: "Choose files to review", exact: true }), show = picker.getByRole("button", { name: "Show the chosen files", exact: true });
    await expect(picker).toContainText("too large to show or review at once"); await expect(run).toBeDisabled(); await expect(show).toBeDisabled();
    for (const name of ["large-a.ts", "large-b.ts"]) await picker.getByRole("checkbox", { name: new RegExp(`^${name}`) }).check();
    await expect(picker).toContainText("2 chosen"); await expect(show).toBeDisabled();
    for (const name of ["large-a.ts", "large-b.ts"]) await picker.getByRole("checkbox", { name: new RegExp(`^${name}`) }).uncheck();
    await picker.getByRole("checkbox", { name: /^generated\.ts/ }).check(); await show.click();
    await expect(review).toContainText("2 changed files are left out by your choice."); await expect(run).toBeEnabled();
    await run.click();
    const confirmation = page.getByRole("dialog", { name: "Review pull request #11", exact: true }), start = confirmation.getByRole("button", { name: /^Start review \(/ });
    await expect(confirmation).toContainText("1 of 3 changed: generated.ts"); await expect(confirmation).toContainText("large-a.ts, large-b.ts");

    f.changeHead("b".repeat(40)); await start.click();
    await expect(confirmation.getByRole("alert")).toBeVisible(); expect(f.reviews).toHaveLength(0);
    await confirmation.getByRole("button", { name: "Preview again", exact: true }).click();
    await expect(confirmation).toContainText("generated-feature at bbbbbbbb"); await expect(confirmation.getByRole("alert")).toHaveCount(0);
    await start.click();
    await expect(review.getByRole("region", { name: "Last review", exact: true })).toHaveAttribute("data-run-status", "finished", { timeout: ciTime(30_000) });
    await review.getByRole("button", { name: "Choose other files", exact: true }).click(); await expect(picker).toBeVisible();

    await page.getByRole("button", { name: "Review PR #11: generated-owner/other#11", exact: true }).click();
    const other = page.getByRole("region", { name: "Review of generated-owner/other#11", exact: true });
    await expect(other.getByRole("alert")).toContainText("this project's repository is generated-owner/fixture"); await expect(other.getByRole("button", { name: "Review this pull request", exact: true })).toHaveCount(0);
    expect(f.reviews).toHaveLength(1); expect(f.writes()).toEqual({ issues: 0, pulls: 0 }); expect(errors).toEqual([]);
  } finally { await app.close(); await f.close(); }
});

test("an ended review waits in the Inbox, opens there, and gives way to the next review of the same pull request", async () => {
  test.setTimeout(ciTime(120_000));
  const f = await reviewFixture([REPLY, "Generated text that is not a review."]); await f.setModel();
  const review = async () => {
    const count = f.runs().length, pull = f.sdk.review.pullRequest;
    await pull.start(f.projectId, PULL, await pull.preview(f.projectId, PULL));
    await expect.poll(() => f.runs().filter((run) => run.status !== "running").length, { timeout: ciTime(30_000) }).toBe(count + 1);
  };
  await review();
  const app = await launch(f.stateDir);
  try {
    const page = await app.firstWindow(), errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
    await waitForWorkspace(page);
    await page.getByRole("navigation", { name: "Profile resources", exact: true }).getByRole("button", { name: "Inbox", exact: true }).click();
    const inbox = page.getByRole("region", { name: "Inbox notifications", exact: true }), detail = inbox.getByRole("group", { name: "Selected notification", exact: true });
    const unread = inbox.getByRole("region", { name: "Unread", exact: true });
    await expect(unread.locator(".attention-title")).toHaveText([NAME]);
    await unread.getByRole("button", { name: NAME, exact: true }).click();
    await expect(detail.getByRole("heading", { name: NAME, exact: true })).toBeVisible();
    await expect(detail).toContainText(`The review of ${NAME} finished with 1 note.`); await expect(detail).toContainText("one defect and one missing requirement");
    const open = detail.getByRole("button", { name: "Open the review", exact: true }), panel = detail.getByRole("region", { name: `Review of ${NAME}`, exact: true });
    await open.click();
    await expect(panel.getByRole("heading", { name: `Review of ${NAME}`, exact: true })).toBeFocused();
    await expect(panel.getByRole("heading", { name: "Notes (1)", exact: true })).toBeVisible();

    // The next review replaces the entry; what is being read stays until the user moves on.
    await review();
    await expect(unread.locator(".attention-triage")).toHaveText(["Failure"]);
    await expect(panel).toBeVisible(); await expect(detail).toContainText("A newer review of this change replaced this entry.");
    await panel.getByRole("button", { name: "Close review", exact: true }).click();
    await expect(panel).toHaveCount(0);
    await unread.getByRole("button", { name: NAME, exact: true }).click();
    await expect(detail).toContainText(`The review of ${NAME} failed.`);
    expect(f.writes()).toEqual({ issues: 0, pulls: 0 }); expect(errors).toEqual([]);
  } finally { await app.close(); await f.close(); }
});

test("My Work opens the review of a pull request, and an unread GitHub is shown as its reason", async () => {
  const f = await myWorkFixture(); await f.configure(f.first);
  const refreshed = await f.sdk.myWork.refresh(); await f.sdk.myWork.wait(refreshed.id!);
  const app = await launch(f.stateDir);
  try {
    const page = await app.firstWindow(); await waitForWorkspace(page);
    await page.getByRole("navigation", { name: "Profile resources" }).getByRole("button", { name: "Dashboard", exact: true }).click();
    const inbox = page.getByRole("region", { name: "GitHub My Work inbox", exact: true });
    await inbox.getByRole("button", { name: `Inspect ${f.first.repository}#11`, exact: true }).click();
    await inbox.getByRole("button", { name: "Review without a chat", exact: true }).click();
    const review = inbox.getByRole("region", { name: `Review of ${f.first.repository}#11`, exact: true });
    await expect(review).toContainText("+new generated line"); await expect(review).toContainText("Open");
    f.first.revoked = true;
    await review.getByRole("button", { name: "Refresh review", exact: true }).click();
    await expect(review).toContainText("Not read"); await expect(review.getByRole("alert").first()).toContainText("403");
    await expect(review.getByRole("button", { name: "Review this pull request", exact: true })).toBeDisabled();
    expect(f.calls.every((call) => call.method === "GET" || call.path === "graphql")).toBe(true);
    expect(f.service.controller.events(0).some((event) => event.event_type === "model.started")).toBe(false);
  } finally { await app.close(); await f.close(); }
});
