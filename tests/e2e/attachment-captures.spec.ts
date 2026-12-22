import { _electron as electron, expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { rm, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { MoguriError, MoguriSdk } from "@moguri-dev/sdk";
import { setupFixture, waitFor } from "../fixture.ts";
import { assertOperationLatency, LATENCY_SAMPLES } from "../fixtures/latency-budgets.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);
const launch = (directory: string) => electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
  env: { ...process.env, MOGURI_STATE_DIR: join(directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });

/** Double-clicks the first suggested session inside the page and times the first sign of it and the finished chip. */
const doubleClickSession = (page: Page, name: string) => page.evaluate(async (name) => {
  const option = [...document.querySelectorAll<HTMLButtonElement>('[aria-label="Active context sessions"] [role="option"]')].find((entry) => entry.textContent?.includes(name));
  if (!option) throw new Error("The generated session is not suggested.");
  const until = (selector: string) => new Promise<number>((resolve) => {
    const check = () => { if ([...document.querySelectorAll(selector)].some((entry) => entry.textContent?.includes(name))) { observer.disconnect(); resolve(performance.now()); } };
    const observer = new MutationObserver(check); observer.observe(document.body, { subtree: true, childList: true, characterData: true }); check();
  });
  const began = performance.now(), visible = until(".composer .attachment-chip"), finished = until(".composer .attachment-chip:not(.attachment-chip-pending)");
  option.click(); option.click();
  return { visibleMs: await visible - began, finishedMs: await finished - began };
}, name);

test("a double-clicked session is visible at once, attached once and never reported as a draft conflict", async () => {
  const fixture = await setupFixture(), sdk = await new MoguriSdk(fixture.service.connection).ready();
  for (let index = 0; index < LATENCY_SAMPLES; index++) await sdk.sessions.create(null, `generated-source-${index}`);
  const settings = sdk.settings.get()!;
  await sdk.settings.update({ ...settings.values, interactions: { ...settings.values.interactions, confirmSessionAttachments: false } }, settings.revision);
  const app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow(), prompt = page.getByLabel("Prompt", { exact: true });
    for (let index = 0; index < LATENCY_SAMPLES; index++) {
      await prompt.fill(`Generated note ${index} :generated-source-${index}`);
      await expect(page.getByRole("listbox", { name: "Active context sessions" })).toBeVisible();
      const timing = await doubleClickSession(page, `generated-source-${index}`);
      console.log(JSON.stringify({ attachment: "session", ...timing }));
      assertOperationLatency("attachment.visible", timing.visibleMs);
      assertOperationLatency("attachment.finished", timing.finishedMs);
      await expect(prompt).toHaveValue(`Generated note ${index}`);
      await expect.poll(() => fixture.session().draft.attachments.length).toBe(index + 1);
    }
    await expect(page.locator(".draft-error")).toHaveCount(0);
    await expect(page.getByRole("alert").filter({ hasText: /changed/ })).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toHaveText("Draft saved");
  } finally { await app.close(); sdk.disconnect(); await fixture.close(); }
});

test("a slow GitHub reference leaves the composer usable, joins a repeated request and can be cancelled", async () => {
  let release = Promise.withResolvers<void>(), reads = 0;
  const issue = { number: 7, html_url: "https://github.com/generated/example/issues/7", title: "Generated slow issue", body: "Generated body.", state: "open", updated_at: "2026-01-01T00:00:00Z" };
  const fixture = await setupFixture({ platform: { integrations: { githubCliRead: async () => { reads++; await release.promise; return issue; } } } });
  const app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow(), prompt = page.getByLabel("Prompt", { exact: true }), cancel = page.getByRole("button", { name: /^Cancel attaching generated\/example/ });
    const request = async () => {
      await page.getByRole("button", { name: "Attach", exact: true }).click();
      const menu = page.getByRole("dialog", { name: "Attach", exact: true });
      await menu.getByRole("button", { name: /^Issue or pull request/ }).click();
      await menu.getByLabel("GitHub attachment reference").fill(issue.html_url);
      await menu.getByRole("button", { name: "Preview reference", exact: true }).click();
    };
    await request(); await expect(cancel).toBeVisible();
    await request(); await expect(cancel).toHaveCount(1);
    await prompt.fill("Generated text typed while the reference loads.");
    await expect.poll(() => fixture.session().draft.text).toBe("Generated text typed while the reference loads.");
    expect(reads).toBe(1);
    await cancel.click(); await expect(cancel).toHaveCount(0);
    release.resolve(); release = Promise.withResolvers<void>(); release.resolve();
    await request();
    const review = page.getByRole("dialog", { name: "Review attachment", exact: true });
    await expect(review).toContainText("Generated slow issue");
    await review.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(cancel).toHaveCount(0);
    expect(fixture.session().draft.attachments).toHaveLength(0);
    await request(); await review.getByLabel("I reviewed this source snapshot and destination.").check();
    await review.getByRole("button", { name: "Attach", exact: true }).click();
    await expect.poll(() => fixture.session().draft.attachments.map((attachment) => attachment.kind)).toEqual(["github_issue"]);
    await expect(prompt).toHaveValue("Generated text typed while the reference loads.");
  } finally { release.resolve(); await app.close(); await fixture.close(); }
});

test("a queued prompt's editor attaches in the background and saves the result with the edit", async () => {
  const fixture = await setupFixture(), sdk = await new MoguriSdk(fixture.service.connection).ready();
  await fixture.configure(); await sdk.refresh();
  await sdk.prompts.add(fixture.sessionId, "Generated held prompt.", { held: true });
  const path = join(fixture.directory, "queued-notes.txt"); await writeFile(path, "Generated queued notes.");
  const app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, path);
    await page.getByRole("button", { name: "Edit queued message 1", exact: true }).click();
    for (let attempt = 0; attempt < 2; attempt++) {
      await page.getByRole("button", { name: "Attach to queued message 1", exact: true }).click();
      await page.getByRole("button", { name: /^Local file/ }).click();
      await expect(page.locator(".queued-prompt-editor").getByRole("button", { name: "Preview attachment queued-notes.txt", exact: true })).toHaveCount(1);
    }
    expect(fixture.session().queue[0]!.attachments).toHaveLength(0);
    await page.getByRole("button", { name: "Save queued message 1", exact: true }).click();
    await waitFor(() => fixture.session().queue[0]!.attachments.length === 1);
    // Closing saves an open edit first, so an editor that has not seen its own save yet would conflict with it and keep the window open.
    await expect(page.locator(".queued-prompt-editor")).toHaveCount(0);
  } finally { await app.close(); sdk.disconnect(); await fixture.close(); }
});

test("a queued prompt's slow attachment never reaches a later edit, and closing the window saves it", async () => {
  const fixture = await setupFixture(), sdk = await new MoguriSdk(fixture.service.connection).ready();
  await fixture.configure(); await sdk.refresh();
  await sdk.prompts.add(fixture.sessionId, "Generated held prompt.", { held: true });
  const path = join(fixture.directory, "slow-notes.txt"); await writeFile(path, "Generated slow notes.");
  const app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow(), editor = page.locator(".queued-prompt-editor");
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, path);
    // Holds back every file capture until the page is told to let them go.
    await page.evaluate(() => {
      const original = window.fetch, held = document.documentElement.dataset; held.generatedCaptures = "0";
      window.fetch = async (input, init) => {
        if (String(init?.body ?? "").includes('"attachment.file.add"')) {
          held.generatedCaptures = String(Number(held.generatedCaptures) + 1);
          await new Promise<void>((resolve) => document.addEventListener("generated-release", () => resolve(), { once: true }));
        }
        return original(input, init);
      };
    });
    const release = () => page.evaluate(() => { document.dispatchEvent(new Event("generated-release")); });
    const attach = async (count: string) => {
      await page.getByRole("button", { name: "Edit queued message 1", exact: true }).click();
      await page.getByRole("button", { name: "Attach to queued message 1", exact: true }).click();
      await page.getByRole("button", { name: /^Local file/ }).click();
      await expect(page.locator("html")).toHaveAttribute("data-generated-captures", count);
    };
    await attach("1");
    await page.getByRole("button", { name: "Cancel editing queued message 1", exact: true }).click();
    await page.getByRole("button", { name: "Edit queued message 1", exact: true }).click();
    const finished = page.waitForResponse((response) => response.request().postData()?.includes('"attachment.file.add"') ?? false).catch(() => null);
    await release(); await Promise.race([finished, page.waitForTimeout(1000)]);
    await expect(editor.locator(".attachment-chip")).toHaveCount(0);
    await page.getByRole("button", { name: "Cancel editing queued message 1", exact: true }).click();

    // Cancelling a slow attachment lets the edit be saved at once.
    await attach("2");
    await editor.getByRole("textbox", { name: "Edit queued message", exact: true }).fill("Generated edited prompt.");
    await editor.getByRole("button", { name: "Cancel attaching slow-notes.txt", exact: true }).click();
    await page.getByRole("button", { name: "Save queued message 1", exact: true }).click();
    await expect(editor).toHaveCount(0); await waitFor(() => fixture.session().queue[0]!.text === "Generated edited prompt.");
    expect(fixture.session().queue[0]!.attachments).toHaveLength(0);

    await attach("3");
    const closed = app.waitForEvent("close");
    await app.evaluate(({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows()[0]!.close(), 0); });
    await page.waitForTimeout(500); expect(fixture.session().queue[0]!.attachments).toHaveLength(0);
    await release(); await closed;
    expect(fixture.session().queue[0]!.attachments.map((attachment) => attachment.path.split("/").at(-1))).toEqual(["slow-notes.txt"]);
  } finally { await app.close().catch(() => undefined); sdk.disconnect(); await fixture.close(); }
});

test("a file still being looked up for a queued prompt is saved with the edit, and dropped when the edit closes", async () => {
  const fixture = await setupFixture(), sdk = await new MoguriSdk(fixture.service.connection).ready();
  await fixture.configure(); await sdk.refresh();
  await sdk.prompts.add(fixture.sessionId, "Generated held prompt.", { held: true });
  const path = join(fixture.directory, "looked-up-notes.txt"); await writeFile(path, "Generated looked up notes.");
  const app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow(), editor = page.locator(".queued-prompt-editor"), html = page.locator("html");
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, path);
    // Holds back the lookup that tells a file from a folder.
    await page.evaluate(() => {
      const original = window.fetch, held = document.documentElement.dataset; held.generatedLookups = "0";
      window.fetch = async (input, init) => {
        if (!String(init?.body ?? "").includes('"attachment.local.path"')) return original(input, init);
        await new Promise<void>((resolve) => {
          document.addEventListener("generated-release", () => resolve(), { once: true }); held.generatedLookups = String(Number(held.generatedLookups) + 1);
        });
        const response = await original(input, init); held.generatedFinished = held.generatedLookups; return response;
      };
    });
    const release = () => page.evaluate(() => { document.dispatchEvent(new Event("generated-release")); });
    const edit = page.getByRole("button", { name: "Edit queued message 1", exact: true });
    const attach = async (count: string) => {
      await edit.click(); await page.getByRole("button", { name: "Attach to queued message 1", exact: true }).click();
      await page.getByRole("button", { name: /^Local file/ }).click(); await expect(html).toHaveAttribute("data-generated-lookups", count);
    };
    await attach("1");
    await page.getByRole("button", { name: "Cancel editing queued message 1", exact: true }).click(); await edit.click();
    await release(); await expect(html).toHaveAttribute("data-generated-finished", "1"); await page.waitForTimeout(500);
    await expect(editor.locator(".attachment-chip")).toHaveCount(0);
    await page.getByRole("button", { name: "Cancel editing queued message 1", exact: true }).click();

    await attach("2");
    await page.getByRole("button", { name: "Save queued message 1", exact: true }).click();
    await page.waitForTimeout(300); await expect(editor).toHaveCount(1);
    await release(); await expect(editor).toHaveCount(0);
    expect(fixture.session().queue[0]!.attachments.map((attachment) => attachment.path.split("/").at(-1))).toEqual(["looked-up-notes.txt"]);
  } finally { await app.close(); sdk.disconnect(); await fixture.close(); }
});

test("closing the window flattens a drawing on a queued prompt's image before it saves the edit", async () => {
  const fixture = await setupFixture({ imageInput: true }), sdk = await new MoguriSdk(fixture.service.connection).ready();
  await fixture.configure(); await sdk.refresh();
  await sdk.prompts.add(fixture.sessionId, "Generated held prompt.", { held: true });
  const path = join(fixture.directory, "queued-image.png");
  await sharp({ create: { width: 1200, height: 800, channels: 3, background: { r: 40, g: 90, b: 60 } } }).png().toFile(path);
  const app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow(), attachments = () => fixture.session().queue[0]!.attachments;
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, path);
    const edit = page.getByRole("button", { name: "Edit queued message 1", exact: true });
    await edit.click();
    await page.getByRole("button", { name: "Attach to queued message 1", exact: true }).click();
    await page.getByRole("button", { name: /^Local file/ }).click();
    const preview = page.locator(".queued-prompt-editor").getByRole("button", { name: "Preview attachment queued-image.png", exact: true });
    await expect(preview).toBeVisible(); await page.getByRole("button", { name: "Save queued message 1", exact: true }).click();
    await waitFor(() => attachments().length === 1); const original = attachments()[0]!.digest;
    await edit.click(); await page.getByRole("textbox", { name: "Edit queued message", exact: true }).fill("Generated edited prompt."); await preview.click();
    const dialog = page.getByRole("dialog", { name: "Attachment preview queued-image.png", exact: true });
    await dialog.getByRole("button", { name: "Mark up", exact: true }).click();
    const canvas = dialog.getByRole("application", { name: "Draw on queued-image.png" }); await expect(canvas).toBeFocused();
    await expect.poll(() => dialog.locator(".image-markup img").evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth)).toBe(1200);
    // A loaded <img> is not yet a canvas that draws: keys pressed before React has the image's size are ignored.
    await expect(canvas).not.toHaveAttribute("aria-busy", "true");
    await page.keyboard.press("Space"); for (let step = 0; step < 4; step++) await page.keyboard.press("Shift+ArrowRight"); await page.keyboard.press("Space");
    await expect(dialog.getByRole("status").filter({ hasText: "1 mark" })).toHaveCount(1);
    const closed = app.waitForEvent("close");
    await app.evaluate(({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows()[0]!.close(), 0); });
    await closed;
    expect(attachments()).toHaveLength(1); expect(attachments()[0]!.digest).not.toBe(original); expect(fixture.session().queue[0]!.text).toBe("Generated edited prompt.");
  } finally { await app.close().catch(() => undefined); sdk.disconnect(); await fixture.close(); }
});

test("a typed path comes back when its attachment fails, and a review ready only after leaving the chat is dropped", async () => {
  const release = Promise.withResolvers<void>(); let reads = 0;
  const fixture = await setupFixture({ platform: { integrations: {
    githubCliRead: async () => { throw new MoguriError("github_cli_unavailable", "Generated unavailable account.", 403); },
    fetch: async () => { reads++; await release.promise; return Response.json({ number: 7, html_url: "https://github.com/generated/example/issues/7", title: "Generated late issue", body: "Generated body.", state: "open", updated_at: "2026-01-01T00:00:00Z" }); },
  } } });
  const sdk = await new MoguriSdk(fixture.service.connection).ready();
  await sdk.sessions.create(null, "Generated other chat");
  const path = join(fixture.directory, "typed-notes.txt"); await writeFile(path, "Generated typed notes.");
  const app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow(), prompt = page.getByLabel("Prompt", { exact: true });
    const chat = (name: string) => page.getByRole("button", { name, exact: true });
    await page.evaluate(() => {
      const original = window.fetch;
      window.fetch = async (input, init) => {
        if (!String(init?.body ?? "").includes('"attachment.file.add"')) return original(input, init);
        await new Promise<void>((resolve) => document.addEventListener("generated-release", () => resolve(), { once: true }));
        return original(input, init);
      };
    });
    await prompt.fill(`Read ^${path}`); await prompt.press("Tab");
    await expect(page.getByRole("button", { name: "Cancel attaching typed-notes.txt", exact: true })).toBeVisible(); await expect(prompt).toHaveValue("Read");
    await prompt.fill("Read and compare");
    await rm(path); await page.evaluate(() => { document.dispatchEvent(new Event("generated-release")); });
    await expect(prompt).toHaveValue(`Read ^${path} and compare`);

    await prompt.fill("#https://github.com/generated/example/issues/7"); await prompt.press("Tab");
    await page.getByRole("dialog", { name: "Attach", exact: true }).getByRole("button", { name: "Preview reference", exact: true }).click();
    const pending = page.getByRole("button", { name: /^Cancel attaching / }); await expect(pending).toHaveCount(1); await waitFor(() => reads === 1);
    await chat("Generated other chat").click(); await expect(pending).toHaveCount(0);
    release.resolve(); await page.waitForTimeout(500);
    await chat("New session").click(); await expect(prompt).toHaveValue("#https://github.com/generated/example/issues/7");
    await expect(pending).toHaveCount(0); await expect(page.getByRole("dialog", { name: "Review attachment", exact: true })).toHaveCount(0);
  } finally { release.resolve(); await app.close(); sdk.disconnect(); await fixture.close(); }
});
