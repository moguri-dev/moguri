import { _electron as electron, expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { MoguriSdk, sessionPrScope, type EventInput, type PullRequestLink } from "@moguri-dev/sdk";
import { setupFixture, waitFor } from "../fixture.ts";
import { GeneratedIntakeClock } from "../fixtures/intake-clock.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";
import { waitForWorkspace } from "./navigation.ts";

const require = createRequire(import.meta.url), HOUR = 3_600_000;
const launch = (directory: string) => electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"),
  args: process.env.MOGURI_TEST_APP ? [] : ["."], env: { ...process.env, MOGURI_STATE_DIR: join(directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
test.skip(!desktopHost, DESKTOP_HOST_REASON);
type Fixture = Awaited<ReturnType<typeof setupFixture>>;

async function ask(f: Fixture, sdk: MoguriSdk, title: string, text: string): Promise<string> {
  const modelId = f.session().controls.modelId!, id = (await sdk.sessions.create(null, title, { modelId })).id!;
  const saved = await sdk.command({ type: "draft.save", sessionId: id, expectedRevision: 0, text, attachments: [] });
  await sdk.command({ type: "message.send", sessionId: id, expectedRevision: saved.revision!, delivery: "queue" });
  await waitFor(() => f.service.controller.snapshot().attention.some((entry) => entry.sessionId === id && entry.active));
  return id;
}
const entryOf = (f: Fixture, sessionId: string) => f.service.controller.snapshot().attention.findLast((entry) => entry.sessionId === sessionId && entry.active);
async function openInbox(page: Page) {
  await waitForWorkspace(page);
  await page.getByRole("navigation", { name: "Profile resources", exact: true }).getByRole("button", { name: "Inbox", exact: true }).click();
  const inbox = page.getByRole("region", { name: "Inbox notifications", exact: true });
  await expect(inbox).toBeVisible();
  return { inbox, unread: inbox.getByRole("region", { name: "Unread", exact: true }), read: inbox.getByRole("region", { name: "Read", exact: true }),
    detail: inbox.getByRole("group", { name: "Selected notification", exact: true }) };
}

test("Inbox puts what needs the user first, and a reply or an answer opens the next one", async () => {
  const f = await setupFixture(), sdk = await new MoguriSdk(f.service.connection).ready();
  await f.configure();
  const done = await ask(f, sdk, "Generated finished chat", "Generated plain work.");
  const maybe = await ask(f, sdk, "Generated possible question", "generated question");
  const failed = await ask(f, sdk, "Generated failure", "generated provider failure");
  const asked = await ask(f, sdk, "Generated explicit question", "generated structured question choices only");
  const app = await launch(f.directory);
  try {
    const page = await app.firstWindow(), { unread, read, detail } = await openInbox(page);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1280, 860));
    await expect(unread.locator(".attention-title")).toHaveText(["Generated explicit question", "Generated possible question", "Generated failure", "Generated finished chat"]);
    await expect(unread.locator(".attention-triage")).toHaveText(["Question", "Possible question", "Failure", "Update"]);
    await expect(read).toHaveCount(0);
    expect(entryOf(f, asked)?.acknowledged, "opening Inbox reads nothing").toBe(false);
    await detail.getByRole("button", { name: "Start with the first", exact: true }).click();
    await expect(detail.getByRole("heading", { name: "Generated explicit question", exact: true })).toBeVisible();
    await expect(read.locator(".attention-title")).toHaveText(["Generated explicit question"]);
    await mkdir(".moguri/artifacts", { recursive: true });
    await page.screenshot({ path: ".moguri/artifacts/inbox-triage-question.png", animations: "disabled" });
    const question = f.service.controller.snapshot().questions.find((entry) => entry.sessionId === asked)!;
    await detail.getByRole("region", { name: "User question", exact: true }).getByRole("button", { name: question.choices[0]!, exact: true }).click();
    await expect(detail.getByRole("heading", { name: "Generated possible question", exact: true })).toBeVisible();
    expect(f.service.controller.snapshot().questions.find((entry) => entry.id === question.id)?.answer?.actor).toBe("user");
    await expect(detail).toBeFocused(); await page.keyboard.press("r");
    const reply = detail.getByRole("textbox", { name: "Reply to Generated possible question", exact: true });
    await expect(reply).toBeFocused(); await reply.fill("Generated reply from Inbox.");
    await page.screenshot({ path: ".moguri/artifacts/inbox-triage-reply.png", animations: "disabled" });
    await reply.press("Enter");
    const next = detail.getByRole("textbox", { name: /^Reply to / });
    await expect(detail.getByRole("heading", { name: "Generated possible question", exact: true })).toHaveCount(0);
    await expect(next).toBeFocused();
    await expect.poll(() => f.service.controller.snapshot().sessions.find((session) => session.id === maybe)?.messages.some((message) => message.role === "user" && message.text === "Generated reply from Inbox.")).toBe(true);
    await expect(detail.getByRole("heading", { name: "Generated failure", exact: true })).toBeVisible();
    await expect(detail).toContainText(f.service.controller.snapshot().sessions.find((session) => session.id === failed)!.lastError!);
    // An unsent reply is the chat's own draft, so moving on loses nothing.
    await next.fill("Generated unsent reply"); await next.press("Escape"); await page.keyboard.press("j");
    await expect(detail.getByRole("heading", { name: "Generated failure", exact: true })).toHaveCount(0);
    await expect.poll(() => f.service.controller.snapshot().sessions.find((session) => session.id === failed)?.draft.text).toBe("Generated unsent reply");
    await unread.or(read).getByRole("button", { name: "Generated finished chat", exact: true }).click();
    await detail.getByRole("button", { name: "Open chat", exact: true }).click();
    await expect(page.locator(".session-header h1")).toHaveText("Generated finished chat");
    expect(entryOf(f, done)?.acknowledged).toBe(true);
  } finally { await app.close(); sdk.disconnect(); await f.close(); }
});

test("an entry can be marked unread, snoozed for a listed or custom time and brought back", async () => {
  const f = await setupFixture(), sdk = await new MoguriSdk(f.service.connection).ready();
  await f.configure();
  const first = await ask(f, sdk, "Generated first chat", "Generated first work."), second = await ask(f, sdk, "Generated second chat", "Generated second work.");
  const app = await launch(f.directory);
  try {
    const page = await app.firstWindow(), { inbox, unread, read, detail } = await openInbox(page);
    const requests = f.requests.length, menu = page.getByRole("dialog", { name: "Snooze until", exact: true });
    await unread.getByRole("button", { name: "Generated first chat", exact: true }).click();
    await expect(read.locator(".attention-item")).toHaveCount(1);
    await detail.getByRole("button", { name: "Mark unread", exact: true }).click();
    await expect(unread.locator(".attention-item")).toHaveCount(2); await expect(read).toHaveCount(0);
    await unread.getByRole("button", { name: "Snooze Generated first chat", exact: true }).click();
    await expect(menu.getByRole("button")).toHaveText([/^In 1 hour/, /^In 6 hours/, /^In 20 hours/, /^Next week/, "Indefinitely", "Custom..."]);
    await expect(menu.getByRole("button").first()).toBeFocused();
    await page.screenshot({ path: ".moguri/artifacts/inbox-triage-snooze.png", animations: "disabled" });
    const before = Date.now(); await page.keyboard.press("Enter");
    await expect.poll(() => entryOf(f, first)?.snooze?.until ?? null).not.toBeNull();
    expect(Math.abs(new Date(entryOf(f, first)!.snooze!.until!).getTime() - before - HOUR)).toBeLessThan(60_000);
    await expect(detail.getByRole("heading", { name: "Generated second chat", exact: true })).toBeVisible();
    const snoozed = inbox.locator(".inbox-snoozed");
    await expect(snoozed.locator("summary")).toHaveText("Snoozed 1"); await snoozed.locator("summary").click();
    await expect(snoozed).toContainText(/Returns (today|tomorrow)/);
    await snoozed.getByRole("button", { name: "Bring back Generated first chat", exact: true }).click();
    await expect(snoozed).toHaveCount(0); await expect(unread.getByRole("button", { name: "Generated first chat", exact: true })).toBeVisible();
    await detail.focus(); await page.keyboard.press("s");
    await menu.getByRole("button", { name: "Custom...", exact: true }).click();
    const time = menu.getByLabel("Snooze until this time", { exact: true });
    await time.fill("2020-01-01T10:00"); await expect(menu.getByRole("button", { name: "Snooze", exact: true })).toBeDisabled();
    await time.fill(await page.evaluate(() => { const at = new Date(Date.now() + 48 * 3_600_000); return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); }));
    await menu.getByRole("button", { name: "Snooze", exact: true }).click();
    await expect.poll(() => Boolean(entryOf(f, second)?.snooze?.until)).toBe(true);
    // A snooze that runs out returns the entry to Unread on its own, with no event from the service.
    await sdk.attention.snooze([entryOf(f, second)!.id], new Date(Date.now() + 2_000).toISOString());
    await expect(unread.getByRole("button", { name: "Generated second chat", exact: true })).toHaveCount(0);
    await expect(unread.getByRole("button", { name: "Generated second chat", exact: true })).toBeVisible();
    expect(f.requests, "triage never starts a model").toHaveLength(requests);
  } finally { await app.close(); sdk.disconnect(); await f.close(); }
});

test("a pull request that became mergeable waits in Inbox until it is merged", async () => {
  const f = await setupFixture(), sdk = await new MoguriSdk(f.service.connection).ready();
  await f.configure();
  const url = "https://github.com/generated/project/pull/7";
  await sdk.sessions.organize(f.sessionId, { title: "Generated ready work", prUrl: url }, f.session().revision);
  const observe = (changes: Partial<PullRequestLink>) => {
    const snapshot = f.service.controller.snapshot(), scope = sessionPrScope(f.session(), snapshot)!;
    const pullRequest: PullRequestLink = { url, repo: "generated/project", number: 7, headSha: "a".repeat(40), state: "open", draft: false, checkedAt: new Date().toISOString(), diagnostic: null, ...changes };
    (f.service.controller as unknown as { commit(events: EventInput[]): void }).commit([{ event_type: "session.pr_observed", profile_id: snapshot.profileId,
      project_id: f.session().projectId, session_id: f.sessionId, payload: { observation: { version: 1, profileId: snapshot.profileId, sessionId: f.sessionId, scope, pullRequest } } }]);
  };
  observe({ readyToMerge: true });
  const app = await launch(f.directory);
  try {
    const page = await app.firstWindow(), { inbox, unread, detail } = await openInbox(page);
    await expect(unread.locator(".attention-triage")).toHaveText(["Ready to merge"]);
    await unread.getByRole("button", { name: "Generated ready work", exact: true }).click();
    await expect(detail).toContainText("generated/project#7");
    await page.screenshot({ path: ".moguri/artifacts/inbox-triage-pr.png", animations: "disabled" });
    await expect(detail.getByRole("button", { name: "Open on GitHub", exact: true })).toBeVisible();
    await detail.getByRole("button", { name: "Review and merge", exact: true }).click();
    await expect(page.locator(".session-header h1")).toHaveText("Generated ready work");
    await expect(page.locator('[data-sidebar-panel="Code change"]')).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("navigation", { name: "Profile resources", exact: true }).getByRole("button", { name: "Inbox", exact: true }).click();
    await expect(inbox.locator(".attention-item")).toHaveCount(1);
    observe({ state: "merged" });
    await expect(inbox.locator(".attention-item")).toHaveCount(0);
  } finally { await app.close(); sdk.disconnect(); await f.close(); }
});

async function draft(sdk: MoguriSdk, title: string, text: string, modelId: string | null): Promise<string> {
  const id = (await sdk.sessions.create(null, title, modelId ? { modelId } : undefined)).id!;
  await sdk.command({ type: "draft.save", sessionId: id, expectedRevision: 0, text, attachments: [] });
  return id;
}
test("Drafts lists unsent text from every chat to check, edit, send or discard with undo", async () => {
  const f = await setupFixture(), sdk = await new MoguriSdk(f.service.connection).ready();
  await f.configure();
  const modelId = f.session().controls.modelId!;
  const first = await draft(sdk, "Generated first draft chat", "Generated first draft.", modelId), second = await draft(sdk, "Generated second draft chat", "Generated second draft.", modelId);
  const saved = (id: string) => f.service.controller.snapshot().sessions.find((session) => session.id === id)!;
  const app = await launch(f.directory);
  try {
    const page = await app.firstWindow(); await openInbox(page);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1280, 860));
    await page.getByRole("tab", { name: "Drafts 2", exact: true }).click();
    const drafts = page.getByRole("region", { name: "Unsent drafts", exact: true }), detail = drafts.getByRole("group", { name: "Selected draft", exact: true });
    await expect(drafts.locator(".attention-title")).toHaveCount(2);
    await drafts.getByRole("button", { name: "Generated first draft chat", exact: true }).click();
    const text = detail.getByRole("textbox", { name: "Draft for Generated first draft chat", exact: true });
    await expect(text).toHaveValue("Generated first draft."); expect(f.requests).toHaveLength(0);
    await page.screenshot({ path: ".moguri/artifacts/inbox-drafts.png", animations: "disabled" });
    await text.fill("Generated first draft, checked."); await detail.getByRole("button", { name: "Send", exact: true }).click();
    await expect.poll(() => saved(first).messages.some((message) => message.role === "user" && message.text === "Generated first draft, checked.")).toBe(true);
    await expect(detail.getByRole("heading", { name: "Generated second draft chat", exact: true })).toBeVisible();
    await expect(drafts.locator(".attention-title")).toHaveCount(1);
    await detail.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(drafts.locator(".attention-title")).toHaveCount(0); expect(saved(second).draft.text).toBe("");
    await drafts.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(detail.getByRole("textbox", { name: "Draft for Generated second draft chat", exact: true })).toHaveValue("Generated second draft.");
    await expect.poll(() => saved(second).draft.text).toBe("Generated second draft.");
    await waitFor(() => saved(first).status === "completed"); expect(f.requests).toHaveLength(1);
  } finally { await app.close(); sdk.disconnect(); await f.close(); }
});

test("a draft or reply can be sent later, moved to another time, taken back and sent now", async () => {
  const clock = new GeneratedIntakeClock(new Date().toISOString()), f = await setupFixture({ platform: { intakeClock: clock } }), sdk = await new MoguriSdk(f.service.connection).ready();
  await f.configure();
  const id = await draft(sdk, "Generated later chat", "Generated later prompt.", f.session().controls.modelId!);
  const waiting = () => f.service.controller.snapshot().scheduledPrompts.filter((prompt) => prompt.status === "scheduled");
  const saved = () => f.service.controller.snapshot().sessions.find((session) => session.id === id)!;
  const app = await launch(f.directory);
  try {
    const page = await app.firstWindow(); await openInbox(page);
    const tab = (name: string | RegExp) => page.getByRole("tab", { name }), menu = page.getByRole("dialog", { name: "Send at", exact: true });
    await tab("Drafts").click();
    await page.getByRole("button", { name: "Generated later chat", exact: true }).last().click();
    await page.getByRole("button", { name: "Send later", exact: true }).click();
    await expect(menu.getByRole("button").first()).toHaveText(/^In 1 hour/);
    await page.screenshot({ path: ".moguri/artifacts/inbox-send-later.png", animations: "disabled" });
    await menu.getByRole("button", { name: /^In 1 hour/ }).click();
    await expect.poll(() => waiting().length).toBe(1);
    expect(saved().draft.text).toBe(""); expect(f.requests).toHaveLength(0); expect(waiting()[0]!.text).toBe("Generated later prompt.");
    const firstDue = waiting()[0]!.dueAt;
    await tab("Scheduled 1").click();
    const scheduled = page.getByRole("region", { name: "Scheduled prompts to send", exact: true });
    const openIt = () => scheduled.getByRole("button", { name: "Generated later chat", exact: true }).click();
    await openIt(); await expect(scheduled.getByRole("group", { name: "Selected scheduled prompt", exact: true })).toContainText("Generated later prompt.");
    await page.screenshot({ path: ".moguri/artifacts/inbox-scheduled.png", animations: "disabled" });
    await scheduled.getByRole("button", { name: "Change time", exact: true }).click(); await menu.getByRole("button", { name: /^In 6 hours/ }).click();
    await expect.poll(() => waiting()[0]?.dueAt ?? firstDue).not.toBe(firstDue); expect(waiting()).toHaveLength(1);
    await openIt(); await scheduled.getByRole("button", { name: "Back to drafts", exact: true }).click();
    await expect(page.getByRole("region", { name: "Unsent drafts", exact: true })).toContainText("Generated later prompt.");
    expect(waiting()).toHaveLength(0); expect(saved().draft.text).toBe("Generated later prompt."); expect(f.requests).toHaveLength(0);
    await page.getByRole("region", { name: "Unsent drafts", exact: true }).getByRole("button", { name: "Generated later chat", exact: true }).click();
    await page.getByRole("button", { name: "Send later", exact: true }).click(); await menu.getByRole("button", { name: /^In 1 hour/ }).click();
    await expect.poll(() => waiting().length).toBe(1);
    // Another draft in the same chat is never overwritten.
    await sdk.command({ type: "draft.save", sessionId: id, expectedRevision: saved().draft.revision, text: "Generated newer draft.", attachments: [] });
    await tab("Scheduled 1").click(); await openIt(); await scheduled.getByRole("button", { name: "Back to drafts", exact: true }).click();
    await expect(scheduled.getByRole("alert")).toContainText("another draft"); expect(waiting()).toHaveLength(1); expect(saved().draft.text).toBe("Generated newer draft.");
    await scheduled.getByRole("button", { name: "Send now", exact: true }).click();
    await waitFor(() => saved().status === "completed");
    expect(saved().messages.filter((message) => message.role === "user").map((message) => message.text)).toEqual(["Generated later prompt."]); expect(f.requests).toHaveLength(1);
    await expect(scheduled).toContainText("Nothing scheduled");
  } finally { await app.close(); sdk.disconnect(); await f.close(); }
});
