import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { join } from "node:path";
import { setupFixture } from "../fixture.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";
import { waitForWorkspace } from "./navigation.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);
const freePort = () => new Promise<number>((done, failed) => { const server = createServer().once("error", failed).listen(0, "127.0.0.1", () => { const address = server.address(); server.close(() => done(typeof address === "object" && address ? address.port : 0)); }); });

test("an automation that starts from a webhook shows its secret once, answers only with it, and shows what started the run", async () => {
  const fixture = await setupFixture({ responseMode: "text", maxOutputTokens: 128 }), port = await freePort();
  await fixture.configure();
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(fixture.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  try {
    const page = await app.firstWindow(); await waitForWorkspace(page);
    await page.getByRole("navigation", { name: "Profile resources" }).getByRole("button", { name: "Automations", exact: true }).click();
    const panel = page.getByRole("region", { name: "Recurring automations", exact: true });
    await panel.getByRole("button", { name: "New automation", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New automation", exact: true });
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Generated webhook");
    await dialog.getByRole("combobox", { name: "Repeat", exact: true }).selectOption("event");
    await expect(dialog.getByRole("group", { name: "Start when", exact: true }).getByRole("checkbox")).toHaveCount(7);
    if (process.env.MOGURI_SHOTS) await page.screenshot({ path: join(process.env.MOGURI_SHOTS, "trigger.png") });
    await dialog.getByRole("combobox", { name: "Event from", exact: true }).selectOption("webhook");
    await dialog.getByRole("spinbutton", { name: "Port", exact: true }).fill(String(port));
    await dialog.getByRole("textbox", { name: "Prompt", exact: true }).fill("Look at the generated event.");
    await dialog.getByRole("combobox", { name: "Model", exact: true }).selectOption(fixture.modelId);
    await dialog.getByRole("button", { name: "Create automation", exact: true }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Create the webhook's secret first.");
    await dialog.getByRole("button", { name: "Create the secret", exact: true }).click();
    const secret = await dialog.getByRole("textbox", { name: "Secret, shown only now", exact: true }).inputValue();
    expect(secret).toMatch(/^[a-f0-9]{64}$/);
    await dialog.getByRole("button", { name: "Create automation", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    const card = panel.getByRole("article", { name: "Generated webhook", exact: true }), url = await card.locator("code").first().innerText();
    expect(url).toContain(`http://127.0.0.1:${port}/hooks/`);
    expect(JSON.stringify(fixture.service.controller.snapshot().automations)).not.toContain(secret);
    const call = (token: string) => fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ title: "Generated deploy failed" }) }).then((response) => response.status);
    await expect.poll(() => call("generated-wrong").catch(() => 0)).toBe(401);
    expect(fixture.requests).toHaveLength(0);
    expect(await call(secret)).toBeLessThan(300);
    const run = card.getByRole("list", { name: "Recent runs", exact: true }).getByRole("listitem").first();
    await expect(run).toContainText("Completed"); await expect(run).not.toContainText("Scheduled");
    await card.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Edit automation", exact: true })).toContainText("The saved secret stays in use.");
  } finally { await app.close(); await fixture.close(); }
});
