import { _electron as electron, expect, test, type ElectronApplication } from "@playwright/test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setupFixture } from "../fixture.ts";
import { openSessionSearch, openSettingsSection, waitForWorkspace } from "./navigation.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);
const launch = (directory: string) => electron.launch({
  executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
  env: { ...process.env, MOGURI_STATE_DIR: join(directory, "state"), MOGURI_TEST_WINDOW: "hidden" },
});
const close = async (app: ElectronApplication) => {
  await app.evaluate(({ BrowserWindow }) => { for (const window of BrowserWindow.getAllWindows()) { window.webContents.removeAllListeners("will-prevent-unload"); window.webContents.on("will-prevent-unload", (event) => event.preventDefault()); } });
  await app.close();
};

test("worktree mode, cleanup days, the temporary folder and video sampling save as they change", async () => {
  const fixture = await setupFixture(), app = await launch(fixture.directory);
  const settings = () => fixture.service.controller.snapshot().settings.values;
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await openSettingsSection(page, "Worktrees");
    await expect(page.getByRole("radio", { name: /^Worktrees in your Moguri folder/ })).toBeChecked();
    await page.getByRole("radio", { name: /^Worktrees inside the repository/ }).check();
    await expect.poll(() => settings().workspace?.mode).toBe("repository");
    await expect(page.getByLabel("Worktrees folder", { exact: true })).toHaveCount(0);
    const days = page.getByLabel("Remove unused worktrees after this many days", { exact: true });
    await days.fill("3"); await days.blur();
    await expect.poll(() => settings().workspace?.staleWorktreeDays).toBe(3);
    await expect(page.getByText("A worktree nothing touched for 3 days is removed when it has no uncommitted work.", { exact: false })).toBeVisible();
    await page.getByRole("radio", { name: /^Work directly in the repository/ }).check();
    await expect.poll(() => settings().workspace?.mode).toBe("direct");
    await expect(days).toHaveCount(0);
    await page.getByLabel("Give each session a temporary folder", { exact: true }).uncheck();
    await expect.poll(() => settings().workspace?.scratch).toBe(false);
    await page.getByRole("radio", { name: /^Worktrees in your Moguri folder/ }).check();
    await expect.poll(() => settings().workspace?.mode).toBeUndefined();
    await page.getByLabel("Worktrees folder", { exact: true }).fill("relative/generated");
    await page.getByRole("button", { name: "Save folder", exact: true }).click();
    await expect(page.getByText("Enter an absolute folder, or one starting with ~/.", { exact: true })).toBeVisible();
    await page.getByLabel("Worktrees folder", { exact: true }).fill(join(fixture.directory, "generated-worktrees"));
    await page.getByRole("button", { name: "Save folder", exact: true }).click();
    await expect.poll(() => settings().workspace?.worktreesFolder).toBe(join(fixture.directory, "generated-worktrees"));

    await openSettingsSection(page, "Video attachments");
    const fps = page.getByLabel("Frames sampled per second of video", { exact: true });
    await expect(fps).toHaveValue("5");
    await fps.fill("2"); await fps.blur();
    await expect.poll(() => settings().video?.fps).toBe(2);
    await page.getByLabel("Transcribe the video's audio", { exact: true }).uncheck();
    await expect.poll(() => settings().video?.transcribeAudio).toBe(false);
    expect(fixture.requests.length).toBe(0);
  } finally { await close(app); await fixture.close(); }
});

test("a session filter is saved under a name, found by typing and applied again", async () => {
  const fixture = await setupFixture(), app = await launch(fixture.directory);
  const saved = () => fixture.service.controller.snapshot().settings.values.savedFilters ?? [];
  try {
    const page = await app.firstWindow();
    await waitForWorkspace(page);
    const search = await openSessionSearch(page);
    await search.fill("zzz-generated-no-match");
    await page.getByRole("button", { name: "Saved filters", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Saved filters", exact: true });
    await expect(dialog.getByText("Current: zzz-generated-no-match", { exact: true })).toBeVisible();
    await dialog.getByLabel("Name for the current filter", { exact: true }).fill("Generated nothing");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(saved).toEqual([{ id: expect.any(String), name: "Generated nothing", query: "zzz-generated-no-match" }]);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await search.fill("");
    await page.getByRole("button", { name: "Saved filters", exact: true }).click();
    await dialog.getByRole("searchbox", { name: "Search saved filters", exact: true }).fill("missing");
    await expect(dialog.getByText("No saved filter matches.", { exact: true })).toBeVisible();
    await dialog.getByRole("searchbox", { name: "Search saved filters", exact: true }).fill("gen noth");
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("searchbox", { name: "Search sessions", exact: true })).toHaveValue("zzz-generated-no-match");
    await expect(page.getByRole("button", { name: "Saved filters", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Saved filters", exact: true }).click();
    const id = saved()[0]!.id, action = async (filter: string, name: string) => {
      await dialog.getByRole("button", { name: `Actions for saved filter ${filter}`, exact: true }).press("Enter");
      const menu = page.getByRole("menu", { name: `Actions for saved filter ${filter}`, exact: true });
      await expect(menu.getByRole("menuitem")).toHaveText(["Rename", "Edit", "Remove"]);
      await menu.getByRole("menuitem", { name, exact: true }).press("Enter");
    };
    await action("Generated nothing", "Rename");
    const rename = dialog.getByLabel("New name for Generated nothing", { exact: true });
    await expect(rename).toBeFocused(); await rename.fill("Generated renamed"); await page.keyboard.press("Enter");
    await expect.poll(saved).toEqual([{ id, name: "Generated renamed", query: "zzz-generated-no-match" }]);
    await action("Generated renamed", "Edit");
    await page.getByRole("searchbox", { name: "Search sessions", exact: true }).fill("");
    await page.getByRole("button", { name: "Filter sessions", exact: true }).click();
    const statuses = page.getByRole("menu", { name: "Session status filters", exact: true });
    await expect(statuses.getByRole("menuitemcheckbox")).toHaveText(["Finished", "Error", "Needs attention", "In progress", "Stopped", "Queued", "Idle", "Draft", "New chat"]);
    await statuses.getByRole("menuitemcheckbox", { name: "Draft", exact: true }).click();
    await expect(dialog.getByLabel("Filter name", { exact: true })).toHaveValue("Generated renamed");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(saved).toEqual([{ id, name: "Generated renamed", query: "status:draft" }]);
    await action("Generated renamed", "Remove");
    await expect.poll(saved).toEqual([]);
    const undo = dialog.getByRole("button", { name: "Undo", exact: true });
    await expect(undo).toBeFocused(); await page.keyboard.press("Enter");
    await expect.poll(saved).toEqual([{ id, name: "Generated renamed", query: "status:draft" }]);
  } finally { await close(app); await fixture.close(); }
});
