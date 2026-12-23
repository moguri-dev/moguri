import { _electron as electron, expect, test } from "@playwright/test";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFile, cp, mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { promisify } from "node:util";
import { registryUserPath } from "../../apps/desktop/src/user-path.ts";
import { setupFixture } from "../fixture.ts";
import { onWindows } from "../fixtures/windows.ts";
import { openSettingsSection } from "./navigation.ts";

const require = createRequire(import.meta.url), execute = promisify(execFile);
test.skip(!onWindows, "What the desktop shows on a Windows host; macOS behavior is covered by every other spec.");

const launch = (state: string, env: Record<string, string> = {}) => electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
  env: { ...process.env, MOGURI_STATE_DIR: state, MOGURI_TEST_WINDOW: "hidden", ...env } });

test("the window uses the system frame, an unbroken header and Windows words for keys, tray, files and updates", async () => {
  const fixture = await setupFixture(), app = await launch(join(fixture.directory, "state"));
  try {
    const page = await app.firstWindow(), failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    await expect(page.locator("html")).toHaveAttribute("data-host", "windows");
    expect(await page.evaluate(() => window.moguri.platform)).toBe("win32");
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isMenuBarAutoHide())).toBe(true);
    // macOS reserves room for its traffic lights and drags the window by the header; a framed window does neither.
    const header = page.locator("header.titlebar");
    await expect(header).toBeVisible();
    const chrome = await header.evaluate((node) => ({ left: Number.parseFloat(getComputedStyle(node).paddingLeft), drag: getComputedStyle(node).getPropertyValue("-webkit-app-region") }));
    expect(chrome.drag).not.toBe("drag"); expect(chrome.left).toBeLessThan(40);

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const application = page.getByRole("region", { name: "Application preferences", exact: true });
    await expect(application.getByLabel("Show Moguri in the notification area", { exact: true })).toBeVisible();
    await expect(application).toContainText("hidden icons menu beside the clock");
    await expect(application.getByRole("switch", { name: "Check for and download updates automatically", exact: true })).toBeDisabled();
    const updates = page.getByRole("region", { name: "Application updates", exact: true });
    await expect(updates).toContainText("Moguri can't check for or install updates on Windows yet.");
    await expect(updates.getByRole("button", { name: "Open the releases page", exact: true })).toBeEnabled();
    await expect(page.getByRole("button", { name: /Restart to (install|update)|Check for updates now/ })).toHaveCount(0);
    await expect(page.evaluate(() => window.moguri.installUpdate("generated-update", "a".repeat(64)))).rejects.toThrow(/can't install updates on this system/);
    await expect(page.locator(".settings-content")).not.toContainText(/macOS|Linux|Finder|\.zshrc/);

    await openSettingsSection(page, "Keyboard shortcuts");
    const shortcuts = page.locator(".settings-content");
    await expect(shortcuts.locator("kbd").filter({ hasText: /^Ctrl\+/ }).first()).toBeVisible();
    await expect(shortcuts.locator("kbd").filter({ hasText: /Cmd|⌘|Super/ })).toHaveCount(0);
    expect(fixture.requests.length).toBe(0); expect(failures).toEqual([]);
  } finally { await app.close(); await fixture.close(); }
});

test("Sandbox, virtual disks and Stainless say they are unsupported and Sandbox never becomes Local", async () => {
  const fixture = await setupFixture(), app = await launch(join(fixture.directory, "state"));
  try {
    const page = await app.firstWindow();
    const sandbox = fixture.service.controller.snapshot().capabilities.find((capability) => capability.env === "Sandbox")!;
    expect(sandbox.ready).toBe(false); expect(sandbox.reason).toBeTruthy();
    await page.locator("form.composer").getByRole("button", { name: "Execution environment", exact: true }).click();
    const env = page.getByRole("dialog", { name: "Execution environment", exact: true }), row = env.getByRole("button", { name: /^Sandbox/ });
    await expect(row).toBeDisabled(); await expect(row).toContainText("Unsupported on this PC");
    await expect(env.getByRole("note", { name: "Why Sandbox is unsupported", exact: true })).toHaveText(sandbox.reason);
    expect(fixture.session().controls.env).toBe("Local");
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await openSettingsSection(page, "Retention");
    await expect(page.getByRole("region", { name: "Session disk", exact: true })).toContainText("Virtual disks are unsupported on this PC");
    await openSettingsSection(page, "Sandbox");
    await expect(page.getByRole("region", { name: "Managed SendBox setup", exact: true }).getByRole("button", { name: /^(Review bundled setup|Prepare version for review)$/ })).toBeDisabled();
    await openSettingsSection(page, "Stainless");
    await expect(page.getByText(/^Stainless is unsupported on this PC\./)).toBeVisible();
    await expect(page.getByLabel("Use Stainless", { exact: true })).toBeDisabled();
    expect(fixture.requests.length).toBe(0);
  } finally { await app.close(); await fixture.close(); }
});

test("Settings adds the command's folder to the user PATH, runs it, and takes exactly that folder off again", async () => {
  const fixture = await setupFixture(), install = join(fixture.directory, "Generated install", "Moguri"), root = join(install, "resources", "app"), key = `Software\\Moguri Tests\\${randomUUID()}`;
  await mkdir(join(root, "node_modules", "node", "bin"), { recursive: true }); await mkdir(join(root, "dist"));
  await copyFile(process.execPath, join(root, "node_modules", "node", "bin", "node.exe"));
  await writeFile(join(root, "dist", "cli.mjs"), "console.log(JSON.stringify(process.argv.slice(2))); process.exitCode = 7;");
  await cp("dist/windows-bin", join(install, "bin"), { recursive: true });
  const store = registryUserPath(key), before = { text: "%USERPROFILE%\\Generated tools;C:\\Generated;;", kind: "expandable" as const };
  await store.write(before);
  const app = await launch(join(fixture.directory, "state"), { MOGURI_TEST_CLI_APP_ROOT: root, MOGURI_TEST_CLI_REGISTRY_KEY: key });
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const section = page.getByRole("region", { name: "Command line installation", exact: true });
    const add = section.getByRole("button", { name: "Install moguri command", exact: true }), remove = section.getByRole("button", { name: "Remove moguri command", exact: true });
    await expect(section.getByRole("status")).toHaveText("The moguri command is not on your PATH."); await expect(remove).toBeDisabled();
    await expect(section).not.toContainText("export PATH");
    await add.click();
    await expect(section.getByRole("status")).toHaveText("The moguri command is on your PATH.");
    expect(store.read()).toEqual({ text: `${before.text}${join(install, "bin")}`, kind: "expandable" });
    const args = ["generated argument", "a&b in quotes", "100%"];
    // PowerShell quotes only an argument with spaces, and cmd.exe, which runs the .cmd, splits at an unquoted &.
    const ran = await execute("powershell.exe", ["-NoProfile", "-Command", "& $env:GENERATED_COMMAND 'generated argument' 'a&b in quotes' '100%'; exit $LASTEXITCODE"], { env: { ...process.env, GENERATED_COMMAND: join(install, "bin", "moguri.cmd") } })
      .then(() => null, (error: { code: number; stdout: string }) => error);
    expect(ran?.code).toBe(7); expect(JSON.parse(ran!.stdout)).toEqual(args);

    // A PATH edited elsewhere is never overwritten from a stale view.
    await store.write({ ...before, text: `C:\\Generated later;${store.read()!.text}` });
    await remove.click();
    await expect(section.getByRole("alert")).toContainText("Your PATH changed since it was read");
    await section.getByRole("button", { name: "Refresh command status", exact: true }).click();
    await remove.click();
    await expect(section.getByRole("status")).toHaveText("The moguri command is not on your PATH.");
    expect(store.read()).toEqual({ text: `C:\\Generated later;${before.text.replace(/;$/, "")}`, kind: "expandable" });
    expect(fixture.requests.length).toBe(0);
  } finally {
    await app.close(); await fixture.close();
    await execute("reg.exe", ["delete", `HKCU\\${key}`, "/f"]);
  }
});
