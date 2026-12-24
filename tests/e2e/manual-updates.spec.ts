import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { GLOBAL_PROFILE_ID, type ApplicationUpdate } from "@moguri-dev/sdk";
import { startService } from "@moguri-dev/sdk/testing";
import { setupFixture } from "../fixture.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";
import { packageUpdates, skipping } from "../fixtures/windows.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);
test.skip(...skipping(packageUpdates));
const vault = { read: async () => null, write: async () => {}, remove: async () => {} };
const entry = (name: string) => ({ name, bytes: 1, sha512: "a".repeat(128) });
const record = (id: string, version: string, staged: string | null): ApplicationUpdate => ({ id, commandId: `generated-${id}`, currentVersion: "1.0.0", installation: null, diagnostic: null, stagedBundle: staged,
  ...(staged ? { status: "ready", release: { repositoryId: 42, releaseId: 1, manifestAssetId: 2, archiveAssetId: 3, manifest: { schemaVersion: 1, platform: "linux", repository: "moguri-dev/moguri", version, arch: "x64", appId: "dev.moguri.app",
    packages: { appimage: entry("generated.AppImage"), deb: entry("generated.deb") } } } } : { status: "completed", release: null, available: version }) });

async function open(updates: (directory: string) => Promise<Parameters<typeof startService>[0]["updates"]>, first: ApplicationUpdate) {
  const fixture = await setupFixture(), global = fixture.service.store.view("_global"), commit = (store: typeof global, update: ApplicationUpdate) => store.commit([{ event_type: "application.update_recorded", profile_id: GLOBAL_PROFILE_ID, payload: { update } }]);
  commit(global, first); global.close(); await fixture.service.close();
  const start = async () => startService({ stateDir: join(fixture.directory, "state"), provider: fixture.provider, retentionKey: fixture.retentionKey, updates: await updates(fixture.directory) });
  let service = await start();
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(fixture.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  return { page: await app.firstWindow(), close: async () => { await app.close(); await service.close(); await fixture.close(); },
    offer: async (update: ApplicationUpdate) => { await service.close(); service = await start(); const view = service.store.view("_global"); commit(view, update); view.close(); await service.close(); service = await start(); } };
}

test("a .deb shows a banner with the exact command, copies it, and a dismissed version stays away until a newer one", async () => {
  const path = "/generated/It's a folder/Moguri-1.1.0-linux-x64.deb", command = `sudo apt install '/generated/It'\\''s a folder/Moguri-1.1.0-linux-x64.deb'`;
  const host = await open(async (directory) => ({ version: "1.0.0", arch: "x64", vault, linux: { kind: "deb", root: join(directory, "opt/Moguri"), version: "1.0.0" } }), record("10000000-0000-4000-8000-000000000001", "1.1.0", path));
  try {
    const { page } = host, failures: string[] = []; page.on("pageerror", (error) => failures.push(error.message));
    const banner = page.getByRole("region", { name: "Moguri 1.1.0 is available.", exact: true });
    await expect(banner.getByLabel("Update command", { exact: true })).toHaveText(command);
    await expect(banner).toContainText("downloaded and verified"); await expect(banner).toContainText("quit Moguri and open it again");
    await expect(banner.getByRole("button", { name: "Release notes", exact: true })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Restart now", exact: true })).toHaveCount(0);
    await banner.getByRole("button", { name: "Copy update command", exact: true }).click();
    await expect(banner.getByRole("button", { name: "Copy update command", exact: true })).toHaveText("Copied");
    await banner.getByRole("button", { name: "Dismiss Moguri 1.1.0", exact: true }).click(); await expect(banner).toHaveCount(0);
    await page.reload(); await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible(); await expect(banner).toHaveCount(0);
    // Settings keeps the command for a dismissed version.
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("region", { name: "Application updates", exact: true }).getByLabel("Update command", { exact: true })).toHaveText(command);
    await host.offer(record("10000000-0000-4000-8000-000000000002", "1.2.0", "/generated/Moguri-1.2.0-linux-x64.deb"));
    await page.reload();
    await expect(page.getByRole("region", { name: "Moguri 1.2.0 is available.", exact: true }).getByLabel("Update command", { exact: true })).toHaveText("sudo apt install /generated/Moguri-1.2.0-linux-x64.deb");
    expect(failures).toEqual([]);
  } finally { await host.close(); }
});

test("an app Homebrew installed offers to restart into the update, with no brew command", async () => {
  const inherited = process.env.HOMEBREW_PREFIX;
  const host = await open(async (directory) => {
    const prefix = join(directory, "homebrew"), caskroom = join(prefix, "Caskroom/moguri/1.0.0"), name = process.platform === "darwin" ? "Moguri.app" : "Moguri.AppImage", installed = join(directory, "Applications", name);
    await mkdir(caskroom, { recursive: true }); await mkdir(join(directory, "Applications"), { recursive: true }); await writeFile(installed, "generated");
    if (!existsSync(join(caskroom, name))) await symlink(installed, join(caskroom, name));
    process.env.HOMEBREW_PREFIX = prefix;
    return process.platform === "darwin" ? { version: "1.0.0", arch: "arm64", vault, installationRoot: installed }
      : { version: "1.0.0", arch: "x64", vault, linux: { kind: "appimage", root: join(directory, "opt/Moguri"), version: "1.0.0", appImage: installed } };
  }, record("10000000-0000-4000-8000-000000000003", "1.1.0", "/generated/Moguri-1.1.0"));
  try {
    const ready = host.page.getByRole("region", { name: "Moguri 1.1.0 is ready.", exact: false });
    await expect(ready.getByRole("button", { name: "Restart now", exact: true })).toBeEnabled();
    await expect(host.page.getByText("brew upgrade")).toHaveCount(0);
  } finally {
    await host.close();
    if (inherited === undefined) delete process.env.HOMEBREW_PREFIX; else process.env.HOMEBREW_PREFIX = inherited;
  }
});
