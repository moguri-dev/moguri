import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setupFixture } from "../fixture.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);

test("a Local that is not ready says why in the composer and the environment menu, and keeps the draft unsent", async () => {
  const fixture = await setupFixture(), reason = "Generated: Local commands need Bash from Git for Windows. Install it from https://gitforwindows.org.";
  await fixture.configure();
  const { controller } = fixture.service, snapshot = controller.snapshot;
  controller.snapshot = () => { const value = snapshot.call(controller); return { ...value, capabilities: value.capabilities.map((capability) => capability.env === "Local" ? { ...capability, ready: false, reason } : capability) }; };
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(fixture.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  try {
    const page = await app.firstWindow(), composer = page.locator("form.composer");
    await expect(composer.getByText(reason, { exact: true })).toBeVisible();
    await composer.locator("textarea").first().fill("Generated unsent draft");
    await expect(composer.getByRole("button", { name: "Send message", exact: true })).toBeDisabled();
    await composer.getByRole("button", { name: "Execution environment", exact: true }).click();
    const row = page.getByRole("dialog", { name: "Execution environment", exact: true }).getByRole("button", { name: /^Local/ });
    await expect(row).toBeDisabled(); await expect(row).toContainText("Not ready"); await expect(row).not.toContainText("Host execution");
    expect(fixture.requests.length).toBe(0);
  } finally { controller.snapshot = snapshot; await app.close(); await fixture.close(); }
});
