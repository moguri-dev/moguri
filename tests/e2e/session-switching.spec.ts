import { _electron as electron, expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { loadavg } from "node:os";
import sharp from "sharp";
import { envelope, EventStore, startService } from "@moguri-dev/sdk/testing";
import { MoguriSdk, type Attachment } from "@moguri-dev/sdk";
import { reviewNativeTools, setupFixture } from "../fixture.ts";
import { generatedLargeChats, type LargeChat } from "../fixtures/large-chats.ts";
import { assertOperationLatency } from "../fixtures/latency-budgets.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { desktopHost, DESKTOP_HOST_REASON, localRuntime, LOCAL_RUNTIME_REASON } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);

async function largeChats() {
  const f = await setupFixture({ toolCall: { name: "read_file", args: { path: "fixture.txt" } } }), projectId = f.session().projectId, stateDir = join(f.directory, "state");
  const staged = await new MoguriSdk(f.service.connection).ready(), images: Attachment[] = [];
  for (const [index, fill] of ["#192a38", "#a8d7bc", "#804050"].entries()) {
    const path = join(f.directory, `generated-image-${index}.png`);
    await sharp({ create: { width: 1600, height: 1000, channels: 3, background: fill } }).png().toFile(path);
    await staged.attachments.file(f.sessionId, path, "image");
  }
  images.push(...staged.getState().snapshot!.sessions.find((session) => session.id === f.sessionId)!.draft.attachments);
  staged.disconnect();
  await f.service.close();
  const store = new EventStore(join(stateDir, "state.sqlite"), f.retentionKey);
  let chats: LargeChat[];
  try {
    const generated = generatedLargeChats(projectId, images, store.putBlob("[]"));
    chats = generated.chats; store.commit(generated.events);
  } finally { store.close(); }
  const provider = { state: f.provider.state, onChange: () => {}, refresh: () => f.provider.refresh(),
    login: () => { throw new Error("Personal authorization is forbidden in generated chat switching checks."); },
    cancel: () => f.provider.cancel(), logout: () => f.provider.logout(),
    prepare: (...input: Parameters<typeof f.provider.prepare>) => f.provider.prepare(...input) };
  const runtime = await startService({ stateDir, provider, retentionKey: f.retentionKey });
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: stateDir, MOGURI_TEST_WINDOW: "hidden" } });
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1280, 900));
  return { f, runtime, app, page, chats, close: async () => { await app.close(); await runtime.close(); await f.close(); } };
}

interface Switch { visibleMs: number; usableMs: number; blockedMs: number; foreign: string[] }
/**
 * Milliseconds from the click event to a painted frame that shows the chat's newest answer, its own draft in an enabled prompt and nothing
 * of another chat, and until the page handles input again after that frame. `blockedMs` is the longest time the page was busy until half a
 * second later.
 */
const switchChat = (page: Page, chat: LargeChat) => page.evaluate(({ id, title, draft, lastText }) => new Promise<Switch>((resolve, reject) => {
  const row = document.querySelector<HTMLButtonElement>(`.session-link[data-session-id="${id}"]`);
  if (!row) { reject(new Error(`No sidebar row for ${title}.`)); return; }
  const shell = document.querySelector<HTMLElement>(".app-shell")!, foreign = new Set<string>();
  let started = 0, beat = 0, blockedMs = 0, watching = true;
  const heart = new MessageChannel();
  heart.port1.onmessage = () => {
    const now = performance.now();
    if (beat) blockedMs = Math.max(blockedMs, now - beat);
    beat = now; if (watching) heart.port2.postMessage(null);
  };
  const shown = () => {
    const log = document.querySelector<HTMLElement>('.timeline[role="log"]'), prompt = document.querySelector<HTMLTextAreaElement>(`[id="prompt-${id}"]`);
    if (shell.dataset.sessionId === id) {
      for (const text of log?.textContent?.match(/Generated large chat \d+/g) ?? []) if (text !== title) foreign.add(text);
      const other = document.querySelector<HTMLTextAreaElement>("textarea[id^='prompt-']");
      if (other && other.value !== draft) foreign.add(`draft: ${other.value}`);
    }
    if (shell.dataset.sessionId !== id || !log || !prompt || prompt.disabled || prompt.value !== draft) return false;
    const view = log.getBoundingClientRect();
    const last = [...log.querySelectorAll<HTMLElement>(".message.assistant p")].findLast((element) => element.textContent?.includes(lastText) && element.closest(".markdown")?.querySelector("table"))?.getBoundingClientRect();
    return Boolean(last && last.height > 0 && last.bottom > view.top && last.top < view.bottom);
  };
  row.addEventListener("click", (event) => {
    started = event.timeStamp; heart.port2.postMessage(null);
    const frame = () => {
      if (performance.now() - started > 20_000) { watching = false; reject(new Error(`${title} did not become visible.`)); return; }
      if (!shown()) { requestAnimationFrame(frame); return; }
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        const visibleMs = performance.now() - started;
        setTimeout(() => {
          const usableMs = performance.now() - started;
          setTimeout(() => { watching = false; resolve({ visibleMs, usableMs, blockedMs, foreign: [...foreign] }); }, 500);
        }, 0);
      };
      channel.port2.postMessage(null);
    };
    requestAnimationFrame(frame);
  }, { once: true, capture: true });
  row.click();
}), chat);

const summary = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b), at = (part: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(part * sorted.length) - 1)]!);
  return { median: at(0.5), p95: at(0.95), max: at(1), samples: values.length };
};

test("switching between large chats shows the newest messages and the chat's own draft within the budget, first time and again", async () => {
  test.setTimeout(ciTime(240_000));
  const owned = await largeChats();
  try {
    const { page, chats, runtime } = owned, dispatch = runtime.controller.dispatch.bind(runtime.controller);
    const draftOf = (id: string) => runtime.controller.snapshot().sessions.find((session) => session.id === id)!.draft.text;
    const runs: Record<"uncached" | "cached" | "unsaved draft, service takes 400 ms", Switch[]> = { uncached: [], cached: [], "unsaved draft, service takes 400 ms": [] };
    for (let round = 0; round < Number(process.env.MOGURI_SWITCH_ROUNDS ?? 2); round++) {
      if (round) await page.reload();
      await page.getByRole("button", { name: "Show more sessions in project", exact: true }).click({ timeout: ciTime(30_000) });
      for (const pass of ["uncached", "cached", "cached"] as const) for (const chat of chats) runs[pass].push(await switchChat(page, chat));
    }
    // The rest of the newest history page arrives after the switch without moving the reader away from the newest message.
    const transcript = page.getByRole("log", { name: "Session transcript", exact: true }), prose = chats.find((chat) => chat.kind === "prose")!;
    await switchChat(page, prose);
    await expect(transcript.getByRole("button", { name: "Show earlier messages (730)", exact: true })).toBeAttached();
    await expect(transcript.getByText(prose.lastText)).toBeInViewport();

    runtime.controller.dispatch = async (...args: Parameters<typeof dispatch>) => { await new Promise((resolve) => setTimeout(resolve, 400)); return dispatch(...args); };
    for (const [index, chat] of chats.entries()) {
      const target = chats[(index + 1) % chats.length]!, prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
      await prompt.press("ControlOrMeta+ArrowDown"); await prompt.pressSequentially(" Edited.");
      chat.draft += " Edited.";
      runs["unsaved draft, service takes 400 ms"].push(await switchChat(page, target));
      await expect.poll(() => draftOf(chat.id)).toBe(chat.draft);
      expect(draftOf(target.id)).toBe(target.draft);
    }
    runtime.controller.dispatch = dispatch;

    for (const [pass, samples] of Object.entries(runs)) console.log(JSON.stringify({ primitive: "desktop-chat-switch", pass, visibleMs: summary(samples.map((sample) => sample.visibleMs)),
      usableMs: summary(samples.map((sample) => sample.usableMs)), blockedMs: summary(samples.map((sample) => sample.blockedMs)), loadAverage: Number(loadavg()[0]!.toFixed(1)) }));
    for (const samples of Object.values(runs)) for (const sample of samples) {
      expect(sample.foreign, "no other chat's messages or draft may appear under this chat").toEqual([]);
      assertOperationLatency("session.switch", sample.usableMs);
    }
  } finally { await owned.close(); }
});

test("a chat's tool approval never shows under another chat, however fast the switch", async () => {
  test.skip(!localRuntime, LOCAL_RUNTIME_REASON);
  test.setTimeout(ciTime(90_000));
  const owned = await largeChats();
  try {
    const { f, page, chats, runtime } = owned, session = () => runtime.controller.snapshot().sessions.find((entry) => entry.id === f.sessionId)!;
    const command = (input: Parameters<typeof envelope>[0]) => runtime.controller.dispatch(envelope(input));
    await reviewNativeTools({ service: runtime }, ["read_file"]);
    await command({ type: "session.configure", sessionId: f.sessionId, expectedRevision: session().revision, controls: { ...session().controls, modelId: f.modelId } });
    await command({ type: "draft.save", sessionId: f.sessionId, expectedRevision: session().draft.revision, text: "Generated request that needs approval.", attachments: [] });
    await command({ type: "message.send", sessionId: f.sessionId, expectedRevision: session().draft.revision, delivery: "queue" });
    await expect.poll(() => Boolean(session().pendingApproval)).toBe(true);
    const approval = page.getByRole("region", { name: "Tool approval", exact: true }), row = (id: string) => page.locator(`.session-link[data-session-id="${id}"]`);
    await row(f.sessionId).click(); await expect(approval).toBeVisible();
    const misplaced = await page.evaluate(([owner, other]) => new Promise<number>((resolve) => {
      const shell = document.querySelector<HTMLElement>(".app-shell")!, click = (id: string) => document.querySelector<HTMLElement>(`.session-link[data-session-id="${id}"]`)!.click();
      let misplaced = 0, frames = 0;
      const frame = () => {
        const shown = document.querySelector(".approval") !== null;
        if (shown !== (shell.dataset.sessionId === owner)) misplaced++;
        if (++frames % 4 === 0) click(frames % 8 ? other! : owner!);
        if (frames < 80) requestAnimationFrame(frame); else resolve(misplaced);
      };
      requestAnimationFrame(frame);
    }), [f.sessionId, chats[0]!.id]);
    expect(misplaced).toBe(0);
    await row(chats[0]!.id).click();
    await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toHaveValue(chats[0]!.draft);
    await expect(approval).toHaveCount(0);
    expect(session().pendingApproval).not.toBeNull();
  } finally { await owned.close(); }
});
