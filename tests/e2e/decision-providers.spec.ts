import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setupFixture } from "../fixture.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";
import { openSettingsSection, waitForWorkspace } from "./navigation.ts";

const require = createRequire(import.meta.url), REVISION = "b".repeat(40);
test.skip(!desktopHost, DESKTOP_HOST_REASON);

test("the form chooses a decision provider, says what is missing, keeps keys out of settings and takes Laya's loaded revision", async () => {
  const secrets = new Map<string, string>(), sent: string[] = [];
  const fixture = await setupFixture({ responseMode: "text", platform: { decisions: {
    fetch: async (input) => { sent.push(String(input)); return Response.json({ status: "ok", revisions: { multilingual: REVISION } }); },
    vault: { read: async (id) => secrets.get(id) ?? null, write: async (id, value) => { secrets.set(id, value); }, remove: async (id) => { secrets.delete(id); } } } } });
  await fixture.configure();
  const saved = () => fixture.service.controller.snapshot().settings.values.decisions;
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(fixture.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  try {
    const page = await app.firstWindow(); await waitForWorkspace(page); await openSettingsSection(page, "Decision providers");
    const who = page.getByRole("group", { name: "Who answers", exact: true });
    await who.getByRole("radio", { name: "Decide with Jev by TypeSafe", exact: true }).click();
    await expect.poll(() => saved().provider).toBe("jev");
    await expect(who).toContainText("Not proven yet"); await expect(who.locator("label.selected")).toContainText("Not ready");
    await page.getByLabel("TypeSafe key", { exact: true }).fill("generated-key"); await page.getByRole("button", { name: "Save key", exact: true }).click();
    await expect(page.getByRole("button", { name: "Remove key", exact: true })).toBeVisible();
    expect([...secrets.values()]).toEqual(["generated-key"]); expect(JSON.stringify(fixture.service.controller.snapshot())).not.toContain("generated-key");
    await page.getByRole("button", { name: "Remove key", exact: true }).click(); await expect.poll(() => secrets.size).toBe(0);

    await who.getByRole("radio", { name: "Decide with Laya on your own server", exact: true }).click();
    await expect.poll(() => saved().provider).toBe("laya"); expect(sent).toEqual([]);
    await page.getByRole("button", { name: "Check the server", exact: true }).click();
    await page.getByRole("button", { name: "Use the loaded revision", exact: true }).click();
    await expect.poll(() => saved().laya?.revision).toBe(REVISION);
    await expect(who.locator("label.selected")).toContainText("Ready");
    await page.getByRole("switch", { name: "Use decision advice", exact: true }).click();
    await expect.poll(() => saved().enabled).toBe(true);
    if (process.env.MOGURI_SHOTS) await page.screenshot({ path: join(process.env.MOGURI_SHOTS, "decision-providers.png") });
  } finally { await app.close(); await fixture.close(); }
});
