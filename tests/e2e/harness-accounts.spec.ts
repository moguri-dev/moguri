import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { access, chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MoguriSdk, defaultClaudeAgentSettings } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";
import { openSettingsSection, waitForWorkspace } from "./navigation.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { DESKTOP_HOST_REASON, desktopHost } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);
test.skip(process.platform === "win32", "The generated Claude Code stand-in is a script with a shebang.");

test("agent accounts: add shows the sign-in command without starting it, then rename, select and remove; the default stays and single-account agents give their reason", async () => {
  test.setTimeout(ciTime(120_000));
  const scratch = await mkdtemp(join(tmpdir(), "moguri-generated-accounts-")), claude = join(scratch, "claude"), calls = join(scratch, "calls.log");
  // A stand-in for the Claude Code CLI: the usual location is signed in, an account folder only once it holds the marker the "sign-in" leaves.
  await writeFile(claude, `#!/usr/bin/env node
const fs = require("node:fs"), path = require("node:path"), args = process.argv.slice(2), folder = process.env.CLAUDE_CONFIG_DIR;
fs.appendFileSync(${JSON.stringify(calls)}, args.join(" ") + "\\n");
if (args[0] === "--version") process.stdout.write("2.1.334 (Claude Code)\\n");
else if (args[0] === "auth" && args[1] === "status") {
  const signedIn = !folder || fs.existsSync(path.join(folder, "generated-signed-in"));
  process.stdout.write(JSON.stringify(signedIn ? { loggedIn: true, authMethod: "claude.ai", subscriptionType: folder ? "pro" : "max" } : { loggedIn: false, authMethod: "none" }));
  process.exitCode = signedIn ? 0 : 1;
}
`);
  await chmod(claude, 0o755);
  const f = await setupFixture(), sdk = await new MoguriSdk(f.service.connection).ready();
  const first = sdk.settings.get()!;
  await sdk.settings.update({ ...first.values, claudeAgent: { ...defaultClaudeAgentSettings(), enabled: true, executablePath: claude } }, first.revision);
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(f.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  try {
    const page = await app.firstWindow(), errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
    await waitForWorkspace(page);
    await openSettingsSection(page, "Providers");
    const accounts = page.getByRole("region", { name: "Agent accounts", exact: true }), group = accounts.getByRole("region", { name: "Claude accounts", exact: true });
    const view = () => sdk.accounts.view()!.harnesses.find((entry) => entry.harness === "claude-agent")!;
    await expect(group.locator('[data-account-id="default"]')).toContainText("Selected");
    await expect(group.locator('[data-account-id="default"]')).toContainText("Moguri never moves or removes it.");
    await expect(group.locator('[data-account-id="default"]').getByRole("button", { name: /Remove/ })).toHaveCount(0);
    const single = accounts.getByRole("region", { name: "GitHub Copilot accounts", exact: true });
    await expect(single).toContainText("One account only.");
    await expect(single.getByRole("button", { name: "Add account", exact: true })).toHaveCount(0);

    // Add: an empty folder and the command to run. Moguri runs no sign-in.
    await group.getByLabel("Name for a new Claude account", { exact: true }).fill("Generated work");
    const add = group.getByRole("button", { name: "Add account", exact: true }), nameField = group.getByLabel("Name for a new Claude account", { exact: true });
    await nameField.fill("  "); await expect(add).toBeDisabled(); await nameField.press("Enter");
    expect(view().accounts).toHaveLength(1);
    await nameField.fill("Generated work"); await nameField.press("Enter");
    await expect.poll(() => view().accounts.length).toBe(2);
    const added = view().accounts[1]!, row = group.locator(`[data-account-id="${added.id}"]`);
    await expect(row).toContainText("Not signed in");
    const command = row.getByLabel("Sign-in command for Generated work", { exact: true });
    await expect(command).toContainText(`CLAUDE_CONFIG_DIR='${added.signIn!.directory}' claude auth login`);
    await expect(row).toContainText("Moguri does not start the sign-in");
    await expect(row.getByRole("button", { name: "Use Generated work for Claude", exact: true })).toBeDisabled();
    await expect(row).toContainText("Sign in to this account first.");
    await expect(row).toContainText("Not read yet.");

    // The user's own sign-in, here the marker, then a refresh.
    await writeFile(join(added.signIn!.directory, "generated-signed-in"), "generated\n");
    await accounts.getByRole("button", { name: "Refresh accounts", exact: true }).click();
    await expect(accounts.getByRole("button", { name: "Refreshing accounts...", exact: true })).toBeDisabled();
    await expect(accounts.getByRole("button", { name: "Refresh accounts", exact: true })).toBeEnabled();
    await expect(row).toContainText("Generated work (pro)");
    await expect(row.getByLabel("Sign-in command for Generated work", { exact: true })).toHaveCount(0);

    await row.getByRole("button", { name: "Rename Generated work", exact: true }).click();
    await row.getByLabel("New name for Generated work", { exact: true }).fill("Generated team");
    await row.getByRole("button", { name: "Save name", exact: true }).click();
    await expect.poll(() => view().accounts[1]!.label).toBe("Generated team");

    // Selecting is the user's own click; the selected account cannot be removed.
    expect(view().activeAccountId).toBe("default");
    await row.getByRole("button", { name: "Use Generated team for Claude", exact: true }).click();
    await expect.poll(() => view().activeAccountId).toBe(added.id);
    await expect(row).toContainText("Selected");
    await expect(row.getByRole("button", { name: "Remove Generated team", exact: true })).toBeDisabled();
    await expect(row).toContainText("Select another account before removing this one.");

    await group.getByRole("button", { name: "Use Default for Claude", exact: true }).click();
    await expect.poll(() => view().activeAccountId).toBe("default");
    await row.getByRole("button", { name: "Remove Generated team", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Remove account", exact: true });
    await expect(dialog).toContainText("Remove Generated team?");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(view().accounts).toHaveLength(2);
    await row.getByRole("button", { name: "Remove Generated team", exact: true }).click();
    await dialog.getByRole("button", { name: "Remove account", exact: true }).click();
    await expect.poll(() => view().accounts.map((account) => account.id)).toEqual(["default"]);
    await expect(row).toHaveCount(0);
    await expect(access(added.signIn!.directory)).rejects.toThrow();
    await expect(accounts.getByRole("alert")).toHaveCount(0);

    // A path to one version of the native installer stays on it: Settings says so, in a one-line field, and offers the launcher.
    const field = page.getByLabel("Claude Code executable", { exact: true }), launcher = "/generated-home/.local/bin/claude";
    await field.fill("/generated-home/.local/share/claude/versions/9.0.1");
    await page.getByRole("button", { name: "Save Claude Agent executable", exact: true }).click();
    expect((await field.boundingBox())!.height).toBeLessThan(50);
    await page.getByRole("button", { name: `Use ${launcher}`, exact: true }).click();
    await expect.poll(() => sdk.settings.get()!.values.claudeAgent?.executablePath).toBe(launcher);
    await expect(field).toHaveValue(launcher);
    await expect(page.getByRole("button", { name: `Use ${launcher}`, exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally { await app.close(); sdk.disconnect(); await f.close(); await rm(scratch, { recursive: true, force: true }); }
});
