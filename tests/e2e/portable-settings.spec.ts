import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setupFixture } from "../fixture.ts";
import { openSettingsSection } from "./navigation.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);

test("settings export to a file and come back after a reviewed import", async () => {
  const fixture = await setupFixture(), exports = join(fixture.directory, "exports"); await mkdir(exports);
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(fixture.directory, "state"), MOGURI_TEST_WINDOW: "hidden", MOGURI_TEST_EXPORT_DIR: exports } });
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await openSettingsSection(page, "General");
    const section = page.getByRole("region", { name: "Settings file", exact: true });
    await expect(section).toContainText("this Moguri uses its own data folder");
    await section.getByRole("button", { name: "Export settings", exact: true }).click();
    await expect(section.getByRole("status")).toContainText("Exported to");
    const [name] = await readdir(exports), path = join(exports, name!);
    const file = JSON.parse(await readFile(path, "utf8")); expect(file.format).toBe("moguri-settings");
    file.profiles[0].settings.instructions = "Generated imported guidance."; await writeFile(path, JSON.stringify(file));

    await app.evaluate(({ dialog }, chosen) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] }); }, path);
    await section.getByRole("button", { name: "Import settings", exact: true }).click();
    const review = section.getByRole("region", { name: "Review settings import", exact: true });
    await expect(review).toContainText("replaces this profile's settings");
    expect(fixture.service.controller.snapshot().settings.values.instructions).not.toBe("Generated imported guidance.");
    await review.getByRole("button", { name: "Replace settings", exact: true }).click();
    await expect(section.getByRole("status")).toHaveText("Settings imported.");
    expect(fixture.service.controller.snapshot().settings.values.instructions).toBe("Generated imported guidance.");

    await openSettingsSection(page, "User guidance");
    const source = page.getByRole("region", { name: "Instructions from Git", exact: true });
    await expect(source.getByRole("status")).toContainText("this Moguri uses its own data folder");
    await expect(source.getByLabel("Instructions repository", { exact: true })).toBeDisabled();
  } finally { await app.close(); await fixture.close(); }
});
