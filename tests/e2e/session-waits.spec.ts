import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { MoguriSdk } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";
import { GeneratedIntakeClock } from "../fixtures/intake-clock.ts";
import { openSettingsSection } from "./navigation.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);
test("a chat's waits show their state, links and cancel in the chat and in Automations, and message times follow the clock setting", async () => {
  const clock = new GeneratedIntakeClock(new Date().toISOString()), run = "https://github.com/generated/project/actions/runs/42";
  let finished = false;
  const fixture = await setupFixture({ responseMode: "text", maxOutputTokens: 128, platform: { intakeClock: clock, integrations: { fetch: async (url) => {
    const endpoint = String(url), jobs = [{ name: "generated build", status: "completed", conclusion: "success", html_url: `${run}/job/1` },
      { name: "generated publish", status: finished ? "completed" : "in_progress", conclusion: finished ? "failure" : null, html_url: `${run}/job/2` }];
    return Response.json(endpoint.includes("/jobs") ? { total_count: 2, jobs } :
      { id: 42, name: "generated release", display_title: "Generated release", status: finished ? "completed" : "in_progress", conclusion: finished ? "failure" : null, head_sha: "a".repeat(40), html_url: run });
  } } } });
  await fixture.configure();
  await fixture.send("Generated request before waiting."); await fixture.terminal();
  const sdk = await new MoguriSdk(fixture.service.connection).ready();
  const app = await electron.launch({ executablePath: require("electron"), args: ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(fixture.directory, "state"), MOGURI_AGENT_CONFIG_HOME: "", MOGURI_TEST_WINDOW: "hidden" } });
  try {
    const page = await app.firstWindow();
    await expect(page.getByRole("article", { name: "User prompt", exact: true }).first()).toContainText("Generated request before waiting.");
    // A hidden window never opens the system browser, so the request itself is recorded.
    await app.evaluate(({ ipcMain }) => {
      const opened: unknown[] = []; Object.assign(globalThis, { generatedOpened: opened });
      ipcMain.removeHandler("moguri:open-external"); ipcMain.handle("moguri:open-external", (_event, url) => { opened.push(url); });
    });
    await sdk.watches.create(fixture.sessionId, { kind: "run", url: run, note: "Then write the generated notes." });
    clock.advanceBy(1);
    await sdk.watches.create(fixture.sessionId, { kind: "timer", delayMinutes: 120, note: "Check the generated deploy." });
    const waiting = page.getByRole("article", { name: "Waiting: Workflow run 42 in generated/project", exact: true }), timer = page.getByRole("article", { name: "Waiting: Timer", exact: true });
    await expect(waiting).toContainText("Running, 1 of 2 finished"); await expect(waiting).toContainText("Then write the generated notes.");
    await expect(timer).toContainText(/Due (today|tomorrow) \d{1,2}:\d{2} (AM|PM)/);

    const automations = () => page.getByRole("navigation", { name: "Profile resources" }).getByRole("button", { name: "Automations", exact: true }).click();
    await automations();
    const panel = page.getByRole("region", { name: "Waiting", exact: true }), row = panel.getByRole("article", { name: "Workflow run 42 in generated/project", exact: true });
    await expect(row).toContainText("Running, 1 of 2 finished");
    await row.getByRole("button", { name: /^Open on GitHub/ }).click();
    await expect.poll(() => app.evaluate(() => (globalThis as unknown as { generatedOpened: string[] }).generatedOpened)).toEqual([run]);
    if (process.env.MOGURI_WAITS_CAPTURE) await page.screenshot({ path: join(process.env.MOGURI_WAITS_CAPTURE, "automations.png") });
    const cancel = panel.getByRole("button", { name: "Cancel wait: Timer", exact: true });
    await cancel.focus(); await page.keyboard.press("Enter");
    await expect(panel.getByRole("article", { name: "Timer", exact: true })).toContainText("Cancelled");

    finished = true;
    await expect.poll(() => { clock.advanceBy(5 * 60_000); return fixture.requests.length; }).toBe(2);
    await expect(row).toContainText("Failed"); await expect(row.getByRole("button", { name: /^Cancel wait/ })).toHaveCount(0);
    expect(JSON.stringify(fixture.requests[1])).toContain("generated publish");
    await row.getByRole("button", { name: /^Open chat/ }).click();
    await expect(page.getByText("failed (1 failure, 1 success)", { exact: false })).toBeVisible();
    await expect(waiting).toHaveCount(0);

    const prompt = page.getByRole("article", { name: "User prompt", exact: true }).first();
    await expect(prompt.getByRole("time")).toHaveText(/^\d{1,2}:\d{2} (AM|PM)$/);
    if (process.env.MOGURI_WAITS_CAPTURE) await page.screenshot({ path: join(process.env.MOGURI_WAITS_CAPTURE, "chat.png") });
    await page.getByRole("button", { name: "Settings", exact: true }).click(); await openSettingsSection(page, "Appearance");
    await page.getByLabel("Clock", { exact: true }).selectOption("24h");
    await expect.poll(() => fixture.service.controller.snapshot().settings.values.interactions.clock).toBe("24h");
    await automations(); await row.getByRole("button", { name: /^Open chat/ }).click();
    await expect(prompt.getByRole("time")).toHaveText(/^\d{2}:\d{2}$/);
  } finally { sdk.disconnect(); await app.close(); await fixture.close(); }
});
