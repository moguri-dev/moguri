import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { MoguriSdk } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
const launch = (directory: string) => electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"),
  args: process.env.MOGURI_TEST_APP ? [] : ["."], env: { ...process.env, MOGURI_STATE_DIR: join(directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
test.skip(!desktopHost, DESKTOP_HOST_REASON);

test("the chat header offers Run with a project settings shortcut; archive and delete stay in the sidebar menu", async () => {
  const fixture = await setupFixture(), sdk = await new MoguriSdk(fixture.service.connection).ready(), app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow(), title = fixture.session().title;
    const project = sdk.getState().snapshot!.projects.find((entry) => entry.id === fixture.session().projectId)!;
    await page.getByRole("button", { name: title, exact: true }).click();
    const header = page.locator(".session-header");
    await expect(header.getByRole("button", { name: "Choose how to run this project", exact: true })).toBeVisible();
    await expect(header.getByRole("button", { name: /Archive this chat|Delete this chat/ })).toHaveCount(0);

    const shortcut = header.getByRole("button", { name: `Project settings for ${project.name}`, exact: true });
    await expect.poll(() => shortcut.evaluate((element) => getComputedStyle(element).opacity)).toBe("0");
    await header.getByRole("button", { name: "Choose how to run this project", exact: true }).hover();
    await expect.poll(() => shortcut.evaluate((element) => getComputedStyle(element).opacity)).toBe("1");
    await shortcut.click();
    await expect(page.getByRole("heading", { name: /Project settings|Project/ }).first()).toBeVisible();
    await page.getByRole("button", { name: title, exact: true }).click();

    await page.locator(`.session-link[data-session-id="${fixture.sessionId}"]`).click({ button: "right" });
    await page.getByRole("menu", { name: `Actions for ${title}`, exact: true }).getByRole("menuitem", { name: /^Archive/ }).click();
    const archive = page.getByRole("dialog", { name: "Archive session", exact: true });
    await archive.getByRole("button", { name: "Archive session", exact: true }).click();
    await expect.poll(() => sdk.getState().snapshot?.sessions.find((session) => session.id === fixture.sessionId)?.status).toBe("archived");
    await header.getByRole("button", { name: "Unarchive this chat", exact: true }).click();
    await expect.poll(() => sdk.getState().snapshot?.sessions.find((session) => session.id === fixture.sessionId)?.status).not.toBe("archived");
    expect(fixture.requests).toHaveLength(0);
  } finally { await app.close(); sdk.disconnect(); await fixture.close(); }
});
