import { _electron as electron, chromium, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { MoguriSdk } from "@moguri-dev/sdk";
import { setupFixture, waitFor } from "../fixture.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { generatedGit } from "../fixtures/git.ts";
import { GENERATED_LOGIN, generatedServe } from "../fixtures/phone-serve.ts";
import { openSettingsSection } from "./navigation.ts";
import { terminalPage } from "../fixtures/terminal-picture.ts";
import { TIDEWATER_PAGE, tidewaterFiles, tidewaterReply } from "../fixtures/tidewater.ts";

// Opt-in captures for moguri.synctune.it: the desktop app, the terminal UI and the phone client on one invented project.
// Set MOGURI_WEBSITE_CAPTURE_DIR to an absolute directory. The terminal UI is captured through tmux (brew install tmux). Nothing here comes from a real person, repository or model.
const directory = process.env.MOGURI_WEBSITE_CAPTURE_DIR ?? "";
const require = createRequire(import.meta.url), execute = promisify(execFile);
test.skip(process.platform !== "darwin" || !isAbsolute(directory), "Website captures are opt-in generated macOS screenshots.");

async function resize(app: ElectronApplication, page: Page, width: number, height: number) {
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]!.setContentSize(Math.max(840, size.width), size.height), { width, height });
  await page.setViewportSize({ width, height });
  await expect.poll(() => page.evaluate(() => [window.innerWidth, window.innerHeight])).toEqual([width, height]);
  await page.waitForTimeout(300);
}
const capture = (page: Page, name: string) => page.screenshot({ path: join(directory, `${name}.png`), scale: "device", animations: "disabled", caret: "hide" });
/** Electron windows ignore Playwright's deviceScaleFactor, so this draws the window at twice its size or more and saves two pixels per point. */
async function captureApp(page: Page, name: string) {
  const devtools = await page.context().newCDPSession(page), [width, height] = await page.evaluate(() => [window.innerWidth, window.innerHeight]);
  const { data } = await devtools.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: width!, height: height!, scale: 2 } });
  await devtools.detach(); await sharp(Buffer.from(data, "base64")).resize(width! * 2).png().toFile(join(directory, `${name}.png`));
}

test("captures the website's desktop, terminal and phone screenshots", async () => {
  test.setTimeout(ciTime(240_000));
  await mkdir(directory, { recursive: true });
  const run = "https://github.com/example/tidewater/actions/runs/1842";
  const fixture = await setupFixture({ respond: tidewaterReply, usage: { prompt_tokens: 18_420, completion_tokens: 1_260, total_tokens: 19_680, prompt_tokens_details: { cached_tokens: 14_300 } },
    modelId: "demo-model", imageInput: true, platform: { integrations: { fetch: async (url) => {
      const jobs = [{ name: "test", status: "completed", conclusion: "success", html_url: `${run}/job/1` }, { name: "deploy", status: "in_progress", conclusion: null, html_url: `${run}/job/2` }];
      return Response.json(String(url).includes("/jobs") ? { total_count: 2, jobs } : { id: 1842, name: "Release", display_title: "Release 2.4", status: "in_progress", conclusion: null, head_sha: "a".repeat(40), html_url: run });
    } } }, phone: { port: 0, staticDir: join(dirname(require.resolve("@moguri-dev/mobile-client/package.json")), "dist") } });
  fixture.provider.state.models[0]!.name = "Demo model";
  const sdk = await new MoguriSdk(fixture.service.connection).ready();
  const snapshot = () => sdk.getState().snapshot!, session = (id: string) => snapshot().sessions.find((item) => item.id === id)!;
  const root = join(fixture.directory, "tidewater");
  for (const [path, text] of Object.entries(tidewaterFiles)) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), text); }
  await generatedGit(root, "init", "--initial-branch=main");
  await generatedGit(root, "config", "user.name", "Generated Fixture"); await generatedGit(root, "config", "user.email", "generated@example.invalid");
  await generatedGit(root, "add", "."); await generatedGit(root, "commit", "--no-gpg-sign", "-m", "Serve tide tables");
  const projectId = (await sdk.projects.add(root)).id!;
  const spare = fixture.session().projectId;
  await sdk.sessions.delete(fixture.sessionId, true);
  await sdk.projects.remove(spare, true, (await sdk.projects.configuration(spare)).configuration.revision, { action: "retain", expectedDigest: (await sdk.artifacts.projectPreview(spare)).preview.digest });
  const { settings } = snapshot();
  await sdk.settings.update({ ...settings.values, wrapUp: { enabled: false, followUps: false } }, settings.revision);
  const group = (await sdk.sessions.group(projectId, "Release 2.4")).id!;
  const start = async (title: string, text: string) => {
    const id = (await sdk.sessions.create(projectId, title)).id!;
    await sdk.sessions.configure(id, { ...session(id).controls, modelId: fixture.modelId }, session(id).revision);
    await sdk.sessions.organize(id, { groupId: group });
    const saved = await sdk.command({ type: "draft.save", sessionId: id, text, attachments: [], expectedRevision: session(id).draft.revision });
    await sdk.command({ type: "message.send", sessionId: id, expectedRevision: saved.revision!, delivery: "queue" });
    return id;
  };
  const idle = (id: string) => waitFor(() => !session(id).turnId && ["completed", "stopped", "failed"].includes(session(id).status));
  const main = await start("Fix tide times after clock change", "Tide times are an hour off after the clocks change. Find out why and fix it.");
  await waitFor(() => session(main).pendingApproval);
  await idle(await start("Add nearby stations endpoint", "Add GET /stations/nearby. Sort by distance and cap it at 20."));
  await idle(await start("Draft the 2.4 release notes", "Draft release notes for 2.4 from the merged changes."));
  const question = await start("Cache station lookups", "Station lookups are slow. Add a cache.");
  await waitFor(() => session(question).pendingQuestionId);
  const stateDir = join(fixture.directory, "state"), title = "Fix tide times after clock change";
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: stateDir, MOGURI_TEST_WINDOW: "hidden" } });
  let serve: Awaited<ReturnType<typeof generatedServe>> | undefined, browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const terminal = `moguri-website-${process.pid}`;
  try {
    const page = await app.firstWindow(), approval = page.getByRole("region", { name: "Tool approval", exact: true });
    await resize(app, page, 1280, 800);
    const sessions = page.getByRole("navigation", { name: "Projects and sessions" });
    const open = async (name: string) => { await sessions.getByRole("button", { name, exact: true }).click(); await page.mouse.move(700, 20); await page.waitForTimeout(700); };
    const resource = async (name: string) => { await page.getByRole("navigation", { name: "Profile resources", exact: true }).getByRole("button", { name, exact: true }).click(); await page.mouse.move(700, 20); await page.waitForTimeout(900); };
    await open(title); await expect(approval).toBeVisible(); await captureApp(page, "approval");
    await resize(app, page, 560, 900); await page.getByRole("button", { name: "Hide session sidebar", exact: true }).click(); await page.waitForTimeout(500); await captureApp(page, "approval-narrow"); await page.getByRole("navigation", { name: "Sidebar panels", exact: true }).getByRole("button", { name: "Insights", exact: true }).click(); await resize(app, page, 1280, 800);

    browser = await chromium.launch();
    const size = { columns: 118, rows: 38 };
    await execute("tmux", ["-L", terminal, "-f", "/dev/null", "new-session", "-d", "-x", String(size.columns), "-y", String(size.rows), "-e", `MOGURI_STATE_DIR=${stateDir}`, "-e", "COLORTERM=truecolor",
      process.execPath, resolve("dist/cli.mjs"), "tui", "--project", root]);
    const screen = async () => (await execute("tmux", ["-L", terminal, "capture-pane", "-p", "-e"])).stdout;
    await expect.poll(screen, { timeout: 30_000 }).toContain("tidewater"); await page.waitForTimeout(2500);
    const picture = await browser.newPage({ viewport: { width: 1100, height: 720 }, deviceScaleFactor: 2 });
    await picture.setContent(terminalPage(await screen(), size.columns, size.rows));
    await picture.locator("pre").screenshot({ path: join(directory, "terminal.png") });
    await execute("tmux", ["-L", terminal, "kill-server"]);

    const gateway = sdk.application.phone;
    await gateway.configure({ enabled: true, allowedLogins: [GENERATED_LOGIN] }, (await gateway.status()).gateway.revision);
    serve = await generatedServe((await gateway.status()).gateway.listening!.port);
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, colorScheme: "dark" });
    await phone.goto(serve.url);
    await phone.getByLabel("Pairing code").fill((await gateway.pair()).code); await phone.getByLabel("Name for this phone").fill("Demo phone");
    await phone.getByRole("button", { name: "Pair", exact: true }).click();
    await phone.getByRole("tab", { name: "Sessions", exact: true }).click();
    await phone.getByRole("list", { name: "Sessions", exact: true }).getByRole("button", { name: new RegExp(title) }).first().click();
    await expect(phone.getByRole("region", { name: "Approval needed", exact: true })).toBeVisible(); await phone.waitForTimeout(600); await capture(phone, "phone-approval");
    await phone.getByRole("button", { name: "Allow once", exact: true }).click();
    await idle(main);

    await open(title); await captureApp(page, "conversation");
    await page.getByRole("navigation", { name: "Sidebar panels", exact: true }).getByRole("button", { name: "Code change", exact: true }).click();
    await page.waitForTimeout(900);
    await page.getByRole("button", { name: "Autonomy level", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Autonomy level", exact: true })).toBeVisible(); await captureApp(page, "autonomy");
    await page.keyboard.press("Escape");
    const widen = page.getByRole("separator", { name: "Resize session sidebar", exact: true });
    await widen.press("End"); await widen.blur(); await page.mouse.move(700, 20); await page.waitForTimeout(400); await captureApp(page, "code-change");
    const theme = async (name: "light" | "dark") => { const { settings } = snapshot(); await sdk.settings.update({ ...settings.values, appearance: { ...settings.values.appearance, theme: name } }, settings.revision); await page.waitForTimeout(700); };
    await theme("light"); await captureApp(page, "light"); await theme("dark"); await widen.press("Home");

    await sdk.watches.create(main, { kind: "run", url: run, note: "Then post the release notes." });
    await sdk.watches.create(main, { kind: "timer", delayMinutes: 120, note: "Check the error rate after the deploy." });
    const timeZone = "Europe/Lisbon";
    await sdk.automations.create(projectId, { name: "Dependency check", schedule: { kind: "weekly", days: [1], time: "09:00", timeZone }, steps: [{ kind: "prompt", text: "List outdated packages and say which updates look risky." }] }, { enabled: true });
    await sdk.automations.create(projectId, { name: "Morning triage", schedule: { kind: "daily", time: "08:30", timeZone }, steps: [{ kind: "prompt", text: "Summarise new issues and suggest an owner for each." }] }, { enabled: true });
    await resize(app, page, 960, 600); // These appear at half width on the site, so the window is smaller.
    await resource("Automations"); await captureApp(page, "waiting");
    await resource("Dashboard"); await captureApp(page, "dashboard");
    await page.getByRole("navigation", { name: "Dashboard pages", exact: true }).getByRole("button", { name: "Live", exact: true }).click(); await page.waitForTimeout(600);
    await page.getByRole("main").getByRole("button", { name: new RegExp(title) }).click(); await page.getByRole("button", { name: "Fit", exact: true }).click(); await page.getByRole("button", { name: "Open session", exact: true }).evaluate((button) => button.scrollIntoView({ block: "start" })); await page.mouse.move(700, 20); await page.waitForTimeout(700); await captureApp(page, "live");

    await page.getByRole("button", { name: /^Overview of group Release 2\.4/ }).click(); await page.waitForTimeout(900); await captureApp(page, "group-overview");
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Settings", exact: true }).click(); await openSettingsSection(page, "Appearance"); await page.waitForTimeout(700); await captureApp(page, "settings");

    await resize(app, page, 1280, 800);
    const image = join(fixture.directory, "gull-point.png"); await sharp(Buffer.from(TIDEWATER_PAGE)).png().toFile(image);
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, image);
    await open("Cache station lookups"); await page.getByRole("button", { name: "Attach", exact: true }).click();
    await page.getByRole("button", { name: /^Local file/ }).click();
    await page.getByRole("button", { name: "Preview attachment gull-point.png", exact: true }).click();
    const preview = page.getByRole("dialog", { name: "Attachment preview gull-point.png", exact: true });
    await preview.getByRole("button", { name: "Mark up", exact: true }).click();
    const canvas = preview.getByRole("application", { name: "Draw on gull-point.png" }); await expect(canvas).toBeFocused(); await expect(canvas).not.toHaveAttribute("aria-busy", "true"); await page.waitForTimeout(400);
    const box = (await canvas.boundingBox())!, at = (x: number, y: number) => [box.x + box.width * x, box.y + box.height * y] as const;
    await page.mouse.move(...at(0.215, 0.295)); await page.mouse.down();
    for (let step = 0; step <= 40; step++) { const turn = Math.PI * 2 * step / 38 - Math.PI / 2; await page.mouse.move(...at(0.215 + Math.cos(turn) * 0.085, 0.37 + Math.sin(turn) * 0.075)); }
    await page.mouse.up(); await page.waitForTimeout(300); await captureApp(page, "markup");
  } finally {
    await execute("tmux", ["-L", terminal, "kill-server"]).catch(() => undefined);
    await browser?.close(); await serve?.close(); await app.close().catch(() => undefined); sdk.disconnect(); await fixture.close();
  }
});
