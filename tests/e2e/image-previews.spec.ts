import { openArtifacts } from "./navigation.ts";
import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { MoguriSdk } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url), artifacts = resolve(".moguri/artifacts");
test.skip(!desktopHost, DESKTOP_HOST_REASON);

async function imageFixture() {
  const fixture = await setupFixture({ imageInput: true, responseMode: "text", replyText: "Generated reply.\n\n![Generated chart](generated-chart.png)" });
  await fixture.configure();
  const sdk = await new MoguriSdk(fixture.service.connection).ready();
  const images = [
    { name: "generated-landscape.png", width: 1440, height: 960 },
    { name: "generated-portrait.png", width: 960, height: 1440 },
  ];
  for (const image of images) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${image.width}" height="${image.height}">
      <rect width="100%" height="100%" fill="#192a38"/><rect x="24" y="24" width="${image.width - 48}" height="${image.height - 48}" rx="24" fill="#a8d7bc"/>
      <rect x="60" y="60" width="${image.width - 120}" height="${image.height - 120}" rx="16" fill="#233c30"/>
      <circle cx="${image.width / 2}" cy="${image.height / 2}" r="160" fill="#a8d7bc"/>
      <text x="70" y="130" fill="#e1e8f0" font-family="sans-serif" font-size="40">Generated image preview</text>
      <text x="70" y="${image.height - 80}" fill="#e1e8f0" font-family="sans-serif" font-size="32">${image.width} x ${image.height}</text></svg>`;
    const path = join(fixture.directory, image.name);
    await sharp(Buffer.from(svg)).png().toFile(path);
    if (image === images[0]) await sharp(path).resize(360).toFile(join(fixture.project, "generated-chart.png"));
    await sdk.attachments.file(fixture.sessionId, path, "image");
  }
  const note = join(fixture.directory, "generated-preview-note.txt");
  await writeFile(note, "Generated text attachment stays compact.");
  await sdk.attachments.file(fixture.sessionId, note, "text");
  const draft = sdk.getState().snapshot!.sessions.find((session) => session.id === fixture.sessionId)!.draft;
  await sdk.command({ type: "draft.save", sessionId: fixture.sessionId, expectedRevision: draft.revision, text: "Generated image preview draft.", attachments: draft.attachments });
  const app = await electron.launch({
    executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(fixture.directory, "state"), MOGURI_TEST_WINDOW: "hidden" },
  });
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1280, 900));
  await mkdir(artifacts, { recursive: true });
  return { fixture, sdk, app, page, close: async () => {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("status").filter({ hasText: "Draft saved" })).toBeVisible();
    await app.close(); sdk.disconnect(); await fixture.close();
  } };
}

test("attached images stay compact and expand only after explicit activation", async () => {
  const owned = await imageFixture();
  try {
    const composer = owned.page.getByRole("form", { name: "Message composer", exact: true });
    await expect(composer.getByRole("img")).toHaveCount(2);
    for (const name of ["generated-landscape.png", "generated-portrait.png"]) {
      const image = composer.getByRole("img", { name, exact: true });
      await expect(image).toBeVisible();
      const bounds = await image.boundingBox();
      expect(bounds?.width).toBeLessThanOrEqual(48);
      expect(bounds?.height).toBeLessThanOrEqual(40);
      expect((await composer.getByRole("button", { name: `Preview attachment ${name}`, exact: true }).boundingBox())?.height).toBeLessThanOrEqual(44);
      await expect(image).toHaveCSS("object-fit", "contain");
    }
    const note = composer.getByRole("button", { name: "Preview attachment generated-preview-note.txt", exact: true });
    expect((await note.boundingBox())?.height).toBeLessThan(48);
    await owned.page.screenshot({ path: join(artifacts, "desktop-compact-image-attachments.png") });
    const open = composer.getByRole("button", { name: "Preview attachment generated-landscape.png", exact: true });
    const dialog = owned.page.getByRole("dialog", { name: "Attachment preview generated-landscape.png", exact: true });
    await expect(dialog).toHaveCount(0);
    await open.hover();
    await expect(dialog).toHaveCount(0);
    await open.focus(); await owned.page.keyboard.press("Enter");
    const large = dialog.getByRole("img", { name: "generated-landscape.png", exact: true });
    await expect(large).toBeVisible();
    expect((await dialog.boundingBox())?.width).toBeGreaterThan(1100);
    const bounds = await large.boundingBox();
    expect(bounds?.width).toBeGreaterThan(1000); expect(bounds?.height).toBeGreaterThan(550);
    await expect(large).toHaveCSS("object-fit", "contain");
    await expect(dialog.getByRole("button", { name: "Remove attachment", exact: true })).toBeInViewport();
    await owned.page.screenshot({ path: join(artifacts, "desktop-large-image-preview.png") });
    await owned.page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(owned.page.getByLabel("Prompt", { exact: true })).toHaveValue("Generated image preview draft.");
    await owned.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(840, 620));
    const portrait = composer.getByRole("button", { name: "Preview attachment generated-portrait.png", exact: true });
    await portrait.scrollIntoViewIfNeeded(); await portrait.click();
    const small = owned.page.getByRole("dialog", { name: "Attachment preview generated-portrait.png", exact: true });
    await expect(small.getByRole("img", { name: "generated-portrait.png", exact: true })).toBeVisible();
    await expect(small.getByRole("button", { name: "Close preview", exact: true })).toBeInViewport();
    await expect(small.getByRole("button", { name: "Remove attachment", exact: true })).toBeInViewport();
    expect(await owned.page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await small.getByRole("button", { name: "Remove attachment", exact: true }).click();
    await expect.poll(() => owned.fixture.session().draft.attachments.length).toBe(2);
    expect((await stat(join(owned.fixture.directory, "generated-portrait.png"))).isFile()).toBe(true);
    await expect(owned.page.getByLabel("Prompt", { exact: true })).toHaveValue("Generated image preview draft.");
    expect(owned.fixture.requests).toHaveLength(0);
  } finally { await owned.close(); }
});

test("sent images stay compact until clicked without gaining draft removal or new model calls", async () => {
  const owned = await imageFixture();
  try {
    const prompt = owned.page.getByLabel("Prompt", { exact: true });
    await expect(prompt).toHaveValue("Generated image preview draft.");
    await expect(owned.page.getByRole("form", { name: "Message composer" }).getByRole("button", { name: "Send", exact: true })).toBeEnabled();
    await prompt.press("Enter");
    await expect.poll(() => owned.fixture.session().status).toBe("completed");
    const sent = owned.page.getByRole("log", { name: "Session transcript", exact: true }).getByRole("article").filter({ hasText: "Generated image preview draft." });
    await expect(sent.getByRole("img")).toHaveCount(2);
    for (const name of ["generated-landscape.png", "generated-portrait.png"]) {
      const image = sent.getByRole("img", { name, exact: true });
      const bounds = await image.boundingBox();
      expect(bounds?.width).toBeLessThanOrEqual(48);
      expect(bounds?.height).toBeLessThanOrEqual(40);
    }
    await sent.getByRole("button", { name: "Preview attachment generated-landscape.png", exact: true }).click();
    const dialog = owned.page.getByRole("dialog", { name: "Attachment preview generated-landscape.png", exact: true });
    const expanded = dialog.getByRole("img", { name: "generated-landscape.png", exact: true });
    await expect(expanded).toBeVisible();
    expect((await expanded.boundingBox())?.width).toBeGreaterThan(1000);
    expect((await expanded.boundingBox())?.height).toBeGreaterThan(550);
    await expect(dialog.getByRole("button", { name: "Remove attachment", exact: true })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Mark up", exact: true })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Copy image", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Copied", exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Close preview", exact: true }).click();
    await expect(sent.getByRole("button", { name: "Preview attachment generated-landscape.png", exact: true })).toBeFocused();
    await owned.page.screenshot({ path: join(artifacts, "desktop-compact-sent-images.png") });
    expect(owned.fixture.requests).toHaveLength(1);
    expect(owned.fixture.session().messages.find((message) => message.role === "user")?.attachments).toHaveLength(3);
    // Images in a reply and in Artifacts open in the same viewer and can only be copied.
    // Artifacts is a dialog itself, and Escape on an image inside it closes the image only.
    const { page } = owned, viewer = page.locator('dialog:not([aria-label="Artifacts"])').filter({ visible: true });
    const viewAndClose = async (name: string) => {
      const open = page.getByRole("button", { name: `Open image ${name}`, exact: true });
      await open.click();
      await viewer.getByRole("button", { name: "Copy image", exact: true }).click();
      await expect(viewer.getByRole("button", { name: "Copied", exact: true })).toBeVisible();
      await expect(viewer.getByRole("button", { name: "Mark up", exact: true })).toHaveCount(0);
      await page.keyboard.press("Escape"); await expect(viewer).toHaveCount(0); await expect(open).toBeFocused();
    };
    await page.getByRole("button", { name: "Open image Generated chart", exact: true }).click(); await expect(viewer).toHaveCount(1);
    // App shortcuts wait while the image is open, like behind any other dialog.
    await page.keyboard.press("Meta+k"); await page.waitForTimeout(200); await expect(viewer).toHaveCount(1);
    await page.keyboard.press("Escape"); await expect(viewer).toHaveCount(0);
    await page.keyboard.press("Meta+k"); await expect(viewer).toHaveCount(1); await page.keyboard.press("Escape"); await expect(viewer).toHaveCount(0);
    await viewAndClose("Generated chart");
    await openArtifacts(page);
    const library = page.getByRole("region", { name: "Artifacts library", exact: true });
    await library.getByRole("listitem").filter({ hasText: "generated-landscape.png" }).getByRole("button", { name: "Preview", exact: true }).click();
    await viewAndClose("generated-landscape.png");
    await page.getByRole("button", { name: "Close artifacts", exact: true }).click();
    await page.getByRole("button", { name: "Back to session", exact: true }).click();
  } finally { await owned.close(); }
});

test("an unsent image can be marked up, undone, kept through Escape and saved in its place", async () => {
  const owned = await imageFixture();
  try {
    const { page } = owned, name = "generated-landscape.png", original = owned.fixture.session().draft.attachments[0]!;
    const open = page.getByRole("button", { name: `Preview attachment ${name}`, exact: true }), dialog = page.getByRole("dialog", { name: `Attachment preview ${name}`, exact: true });
    const pixel = async () => {
      const attachment = owned.fixture.session().draft.attachments[0]!, read = await owned.sdk.attachments.read(owned.fixture.sessionId, attachment.id);
      if (read.content.kind !== "image") throw new Error("Generated image missing.");
      const { data, info } = await sharp(Buffer.from(read.content.data, "base64")).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      return { width: info.width, height: info.height, at: (x: number, y: number) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)] };
    };
    await open.click(); await dialog.getByRole("button", { name: "Mark up", exact: true }).click();
    const canvas = dialog.getByRole("application", { name: `Draw on ${name}` }), save = dialog.getByRole("button", { name: "Save", exact: true });
    await expect(canvas).toBeFocused(); await expect(canvas).not.toHaveAttribute("aria-busy", "true"); await expect(save).toBeDisabled();
    const box = (await canvas.boundingBox())!, scale = Math.min(box.width / 1440, box.height / 960);
    const at = (x: number, y: number) => ({ x: box.x + (box.width - 1440 * scale) / 2 + x * scale, y: box.y + (box.height - 960 * scale) / 2 + y * scale });
    const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 8 }); await page.mouse.up(); };
    await drag(at(200, 300), at(600, 300));
    await drag(at(200, 400), at(600, 400));
    await expect(dialog.getByRole("status").filter({ hasText: "2 marks" })).toHaveCount(1);
    await page.keyboard.press("Meta+z");
    await expect(dialog.getByRole("status").filter({ hasText: "1 mark" })).toHaveCount(1);
    // Neither Escape nor the close button drops a drawing without asking.
    const discard = dialog.getByRole("alertdialog", { name: "Discard your drawing?" });
    await page.keyboard.press("Escape"); await expect(discard).toBeVisible();
    await expect(discard.getByRole("button", { name: "Keep drawing" })).toBeFocused();
    await page.keyboard.press("Escape"); await expect(discard).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close attachment preview", exact: true }).click(); await expect(discard).toBeVisible();
    await discard.getByRole("button", { name: "Keep drawing" }).click(); await expect(canvas).toBeFocused();
    await dialog.getByRole("button", { name: "Arrow", exact: true }).click(); await dialog.getByRole("button", { name: "White", exact: true }).click();
    await drag(at(200, 600), at(600, 600));
    // The same arrow tool from the keyboard: start in the middle, move right, finish.
    await canvas.focus(); await page.keyboard.press("Space");
    for (let step = 0; step < 4; step++) await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Space");
    await expect(dialog.getByRole("status").filter({ hasText: "3 marks" })).toHaveCount(1);
    await page.screenshot({ path: join(artifacts, "desktop-image-markup.png") });
    await save.click();
    await expect(dialog).toHaveCount(0); await expect(open).toBeFocused();
    await expect.poll(() => owned.fixture.session().draft.attachments[0]!.digest).not.toBe(original.digest);
    expect(owned.fixture.session().draft.attachments.map((attachment) => attachment.path)).toEqual([name, "generated-portrait.png", "generated-preview-note.txt"]);
    const marked = await pixel();
    expect([marked.width, marked.height]).toEqual([1440, 960]);
    expect(marked.at(400, 300)).toEqual([0, 0, 0]); expect(marked.at(400, 400)).not.toEqual([0, 0, 0]);
    expect(marked.at(400, 600)).toEqual([255, 255, 255]); expect(marked.at(800, 480)).toEqual([255, 255, 255]);
    // Cancel on an untouched image returns to the preview and changes nothing.
    const digest = owned.fixture.session().draft.attachments[0]!.digest;
    await page.keyboard.press("Enter"); await dialog.getByRole("button", { name: "Mark up", exact: true }).click();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Mark up", exact: true })).toBeFocused();
    await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0); await expect(open).toBeFocused();
    expect(owned.fixture.session().draft.attachments[0]!.digest).toBe(digest);
    expect(owned.fixture.requests).toHaveLength(0);
  } finally { await owned.close(); }
});
