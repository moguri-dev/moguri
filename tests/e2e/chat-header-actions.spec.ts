import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { MoguriSdk } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";

const require = createRequire(import.meta.url);
const launch = (directory: string) => electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"),
  args: process.env.MOGURI_TEST_APP ? [] : ["."], env: { ...process.env, MOGURI_STATE_DIR: join(directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
test.skip(process.platform !== "darwin", "Chat header actions use generated hidden macOS windows.");

test("the open chat's header archives, restores and deletes it through the same reviewed dialogs", async () => {
  const fixture = await setupFixture(), sdk = await new MoguriSdk(fixture.service.connection).ready(), app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow(), title = fixture.session().title;
    await page.getByRole("button", { name: title, exact: true }).click();
    const header = page.locator(".session-header");
    await header.getByRole("button", { name: "Archive this chat", exact: true }).click();
    const archive = page.getByRole("dialog", { name: "Archive session", exact: true });
    await archive.getByRole("button", { name: "Archive session", exact: true }).click();
    await expect.poll(() => sdk.getState().snapshot?.sessions.find((session) => session.id === fixture.sessionId)?.status).toBe("archived");
    await header.getByRole("button", { name: "Unarchive this chat", exact: true }).click();
    await expect.poll(() => sdk.getState().snapshot?.sessions.find((session) => session.id === fixture.sessionId)?.status).not.toBe("archived");
    await header.getByRole("button", { name: "Delete this chat", exact: true }).click();
    const deletion = page.getByRole("dialog", { name: "Delete session", exact: true });
    await deletion.getByRole("checkbox").first().check();
    await deletion.getByRole("button", { name: "Delete session", exact: true }).click();
    await expect.poll(() => sdk.getState().snapshot?.sessions.some((session) => session.id === fixture.sessionId)).toBe(false);
    expect(fixture.requests).toHaveLength(0);
  } finally { await app.close(); sdk.disconnect(); await fixture.close(); }
});
