import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { linuxUpdateAdvice } from "../../apps/desktop/src/host-platform.ts";
import { setupFixture } from "../fixture.ts";
import { openSettingsSection } from "./navigation.ts";

const require = createRequire(import.meta.url);
test.skip(process.platform !== "linux", "What the desktop shows on a Linux host; macOS behavior is covered by every other spec.");

const launch = (state: string) => electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
  env: { ...process.env, MOGURI_STATE_DIR: state, MOGURI_TEST_WINDOW: "hidden" } });

test("the window uses the system frame, an unbroken header and Linux words for keys, tray and updates", async () => {
  const fixture = await setupFixture(), app = await launch(join(fixture.directory, "state"));
  try {
    const page = await app.firstWindow(), failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    await expect(page.locator("html")).toHaveAttribute("data-host", "linux");
    expect(await page.evaluate(() => window.moguri.platform)).toBe("linux");
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.isMenuBarAutoHide())).toBe(true);
    // macOS reserves room for its traffic lights and drags the window by the header; a framed window does neither.
    const header = page.locator("header.titlebar");
    await expect(header).toBeVisible();
    const chrome = await header.evaluate((node) => ({ left: Number.parseFloat(getComputedStyle(node).paddingLeft), drag: getComputedStyle(node).getPropertyValue("-webkit-app-region"),
      firstControl: node.querySelector("button")?.getBoundingClientRect().left ?? -1 }));
    expect(chrome.drag).not.toBe("drag"); expect(chrome.left).toBeLessThan(40);
    expect(chrome.firstControl).toBeGreaterThanOrEqual(0); expect(chrome.firstControl).toBeLessThan(60);

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const application = page.getByRole("region", { name: "Application preferences", exact: true });
    await expect(application.getByLabel("Show Moguri in the system tray", { exact: true })).toBeVisible();
    await expect(application).toContainText("The icon shows only on desktops with a system tray.");
    await expect(application.getByRole("switch", { name: "Check for and download updates automatically", exact: true })).toBeDisabled();
    await expect(application).toContainText("Automatic updates are unsupported on this computer: only the macOS app updates itself.");

    const updates = page.getByRole("region", { name: "Application updates", exact: true });
    await expect(updates.getByRole("status")).toContainText(linuxUpdateAdvice("directory"));
    await expect(updates.getByRole("button", { name: "Open the releases page on GitHub", exact: true })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Check for updates now", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Restart to (install|update)/ })).toHaveCount(0);
    await expect(page.evaluate(() => window.moguri.installUpdate("generated-update", "a".repeat(64)))).rejects.toThrow(/in place on macOS only/);

    const command = page.getByRole("region", { name: "Command line installation", exact: true });
    await expect(command).not.toContainText("macOS"); await expect(command).not.toContainText(".zshrc");

    await openSettingsSection(page, "Keyboard shortcuts");
    const shortcuts = page.locator(".settings-content");
    await expect(shortcuts.locator("kbd").filter({ hasText: /^Ctrl\+/ }).first()).toBeVisible();
    await expect(shortcuts.locator("kbd").filter({ hasText: /Cmd|⌘/ })).toHaveCount(0);
    expect(fixture.requests.length).toBe(0); expect(failures).toEqual([]);
  } finally { await app.close(); await fixture.close(); }
});

test("Sandbox, virtual disks and Stainless say they are unsupported and Sandbox never becomes Local", async () => {
  const fixture = await setupFixture(), app = await launch(join(fixture.directory, "state"));
  try {
    const page = await app.firstWindow();
    const sandbox = fixture.service.controller.snapshot().capabilities.find((capability) => capability.env === "Sandbox")!;
    expect(sandbox.ready).toBe(false); expect(sandbox.reason).toBeTruthy();
    const composer = page.locator("form.composer");
    await composer.getByRole("button", { name: "Execution environment", exact: true }).click();
    const env = page.getByRole("dialog", { name: "Execution environment", exact: true });
    const row = env.getByRole("button", { name: /^Sandbox/ });
    await expect(row).toBeDisabled(); await expect(row).toContainText("Unsupported on this computer");
    await expect(env.getByRole("note", { name: "Why Sandbox is unsupported", exact: true })).toHaveText(sandbox.reason);
    await expect(page.getByRole("dialog", { name: "Set up SendBox", exact: true })).toHaveCount(0);
    expect(fixture.session().controls.env).toBe("Local");
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await openSettingsSection(page, "Retention");
    await expect(page.getByRole("region", { name: "Session disk", exact: true })).toContainText("Virtual disks are unsupported on this computer: they are macOS disk images, and there is no port yet.");
    await openSettingsSection(page, "Sandbox");
    const setup = page.getByRole("region", { name: "Managed SendBox setup", exact: true });
    await expect(setup.getByRole("status").first()).not.toBeEmpty();
    await expect(setup.getByRole("button", { name: /^(Review bundled setup|Prepare version for review)$/ })).toBeDisabled();
    await openSettingsSection(page, "Stainless");
    await expect(page.getByText(/^Stainless is unsupported on this computer\./)).toBeVisible();
    await expect(page.getByLabel("Use Stainless", { exact: true })).toBeDisabled();
    expect(fixture.requests.length).toBe(0);
  } finally { await app.close(); await fixture.close(); }
});
