import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { MoguriSdk } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";
import { openSettingsSection, waitForWorkspace } from "./navigation.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);

test("a paired computer's chats are listed, the window works on it and comes back, and removing it ends its access", async () => {
  const far = await setupFixture({ responseMode: "text", replyText: "Generated far reply." }), near = await setupFixture({ responseMode: "text", replyText: "Generated near reply." });
  await far.configure(); await near.configure(); await far.send("Generated far goal."); await far.terminal();
  const farSdk = await new MoguriSdk(far.service.connection).ready(), access = farSdk.application.hostAccess;
  await access.configure({ enabled: true }, (await access.status()).revision);
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(near.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  try {
    const page = await app.firstWindow(), shell = page.locator(".app-shell"); await waitForWorkspace(page);
    const remote = page.getByRole("region", { name: "Chats on Generated attic", exact: true });
    await expect(shell).toHaveAttribute("data-session-id", near.sessionId); await expect(page.locator(".host-sessions")).toHaveCount(0);
    await openSettingsSection(page, "Other computers");
    const panel = page.getByRole("region", { name: "Other computers", exact: true });
    await expect(panel.getByRole("switch", { name: "Let paired computers use Moguri here", exact: true })).not.toBeChecked();
    await panel.getByRole("textbox", { name: "Address of the other computer", exact: true }).fill(`http://127.0.0.1:${(await access.status()).listening!.port}`);
    await panel.getByRole("textbox", { name: "Pairing code from the other computer", exact: true }).fill((await access.pair()).code);
    await panel.getByRole("textbox", { name: "Name for the other computer", exact: true }).fill("Generated attic");
    await panel.getByRole("textbox", { name: "Name of this computer there", exact: true }).fill("Generated laptop");
    await panel.getByRole("button", { name: "Pair", exact: true }).click();
    await expect(panel.getByRole("list", { name: "Paired computers", exact: true })).toContainText("Generated attic");
    expect((await access.status()).clients.map((client) => client.name)).toEqual(["Generated laptop"]);
    if (process.env.MOGURI_SHOTS) await page.screenshot({ path: join(process.env.MOGURI_SHOTS, "other-computers-settings.png") });
    await page.getByRole("button", { name: "Back to session", exact: true }).click();

    await remote.locator(".session-link").first().click();
    await expect(shell).toHaveAttribute("data-session-id", far.sessionId);
    await expect(page.locator(".host-current")).toContainText("Working on Generated attic"); await expect(remote).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Chats on This computer", exact: true })).toBeVisible();
    const composer = page.getByRole("form", { name: "Message composer" });
    await composer.getByRole("textbox", { name: "Prompt", exact: true }).fill("Generated message from the laptop.");
    await composer.getByRole("button", { name: "Send", exact: true }).click();
    await expect.poll(() => far.session().messages.some((message) => message.text === "Generated message from the laptop.")).toBe(true);
    expect(near.session().messages).toHaveLength(0);
    if (process.env.MOGURI_SHOTS) await page.screenshot({ path: join(process.env.MOGURI_SHOTS, "other-computers.png") });
    await page.getByRole("button", { name: "Back to this computer", exact: true }).click();
    await expect(page.locator(".host-current")).toHaveCount(0); await expect(remote).toBeVisible();

    await openSettingsSection(page, "Other computers");
    await panel.getByRole("button", { name: "Remove", exact: true }).click(); await panel.getByRole("button", { name: "Remove now", exact: true }).click();
    await expect(panel).toContainText("No other computer is paired.");
    await expect.poll(async () => (await access.status()).clients.filter((client) => !client.revokedAt).length).toBe(0);
    await page.getByRole("button", { name: "Back to session", exact: true }).click();
    await expect(page.locator(".host-sessions")).toHaveCount(0);
  } finally { await app.close(); farSdk.disconnect(); await near.close(); await far.close(); }
});
