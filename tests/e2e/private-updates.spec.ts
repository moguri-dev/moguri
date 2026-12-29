import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { MoguriSdk } from "@moguri-dev/sdk";
import { startService } from "@moguri-dev/sdk/testing";
import { generatedApplication, generatedUpdateFeed } from "../fixtures/updates.ts";
import { setupFixture } from "../fixture.ts";
import { focusByKeyboard } from "./navigation.ts";
import { desktopHost, DESKTOP_HOST_REASON, macOnly, MAC_ONLY_REASON } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);
test.skip(macOnly, MAC_ONLY_REASON.updates);
test("the automatic-check flag saves, and an explicit hidden check stages a public release without a token but never replaces or opens an app", async () => {
  const fixture = await setupFixture(); await fixture.service.close();
  const generated = await generatedApplication(join(fixture.directory, "release")), feed = generatedUpdateFeed(generated, "public"), values = new Map<string, string>();
  const vault = { read: async (id: string) => values.get(id) ?? null, write: async (id: string, value: string) => { values.set(id, value); }, remove: async (id: string) => { values.delete(id); } };
  const service = await startService({ stateDir: join(fixture.directory, "state"), provider: fixture.provider, retentionKey: fixture.retentionKey,
    updates: { version: "0.30.0-alpha.1", arch: "arm64", fetch: feed.fetcher, vault, quarantine: async () => {} } });
  const sdk = await new MoguriSdk(service.connection).ready(), app = await electron.launch({
    executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(fixture.directory, "state"), MOGURI_TEST_WINDOW: "hidden" },
  });
  try {
    const page = await app.firstWindow(), failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("region", { name: "Application updates", exact: true })).not.toContainText(/access token/i);
    await page.getByLabel("Check for and download updates automatically", { exact: true }).uncheck();
    await expect.poll(async () => (await sdk.application.status()).configuration.values.automaticUpdates).toBe(false);
    expect(values.size).toBe(0); expect(feed.requests.length).toBe(0);
    await page.getByRole("button", { name: "Check for updates now", exact: true }).click();
    await expect.poll(async () => (await sdk.application.updates.status()).update.operation?.status).toBe("ready");
    await expect(page.getByText("Installing updates requires Moguri's packaged app.", { exact: true })).toBeVisible();
    await focusByKeyboard(page.getByRole("button", { name: "About source-runtime update limits", exact: true }));
    await expect(page.getByRole("tooltip")).toContainText("This development build can check for and download updates, but it can't install them.");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Restart to install verified update", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "About Moguri", exact: true }).click();
    const banner = page.getByRole("dialog", { name: "About Moguri", exact: true }).locator('.update-actions[data-update-status="ready"]');
    await expect(banner.getByRole("status")).toContainText("is downloaded and verified.");
    await page.keyboard.press("Escape");
    expect(values.size).toBe(0); expect(feed.requests.every((request) => request.authorization === null)).toBe(true);
    expect(fixture.requests.length).toBe(0); expect(failures).toEqual([]);
  } finally { await app.close(); sdk.disconnect(); await service.close(); await fixture.close(); }
});

test("Restart now goes straight to a version that came out after the waiting download", async () => {
  const fixture = await setupFixture(); await fixture.service.close();
  const [installed, waiting, latest] = await Promise.all([["Applications", "0.30.0-alpha.1"], ["waiting", "0.31.0"], ["latest", "0.34.0"]].map(([folder, version]) => generatedApplication(join(fixture.directory, folder!), version)));
  let feed = generatedUpdateFeed(waiting!, "public");
  const service = await startService({ stateDir: join(fixture.directory, "state"), provider: fixture.provider, retentionKey: fixture.retentionKey,
    updates: { version: "0.30.0-alpha.1", arch: "arm64", installationRoot: await realpath(installed!.root), fetch: (input, init) => feed.fetcher(input, init), vault: { read: async () => null, write: async () => {}, remove: async () => {} }, quarantine: async () => {} } });
  const sdk = await new MoguriSdk(service.connection).ready(), operation = async () => (await sdk.application.updates.status()).update.operation;
  await sdk.application.updates.check(); await expect.poll(async () => (await operation())?.status).toBe("ready");
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(fixture.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  try {
    const page = await app.firstWindow(), prompt = (version: string) => page.getByRole("region", { name: `Moguri ${version} is ready.`, exact: false });
    await expect(prompt("0.31.0")).toBeVisible(); feed = generatedUpdateFeed(latest!, "public");
    await prompt("0.31.0").getByRole("button", { name: "Restart now", exact: true }).click();
    await expect(prompt("0.34.0").getByRole("button", { name: "Restart now", exact: true })).toBeEnabled();
    await expect(prompt("0.31.0")).toHaveCount(0);
    expect(await operation()).toMatchObject({ status: "ready", installation: null, release: { manifest: { version: "0.34.0" } } });
  } finally { await app.close(); sdk.disconnect(); await service.close(); await fixture.close(); }
});
