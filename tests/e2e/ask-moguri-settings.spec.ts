import { _electron as electron, expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { execFile } from "node:child_process";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { MoguriSdk } from "@moguri-dev/sdk";
import { HIGHLIGHT_MS } from "../../apps/desktop/src/settings-focus.ts";
import { setupFixture } from "../fixture.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { openSettingsSection } from "./navigation.ts";
import { desktopHost, DESKTOP_HOST_REASON, words } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url), artifacts = resolve(".moguri/artifacts");
test.skip(!desktopHost, DESKTOP_HOST_REASON);

const fence = (language: string, value: unknown) => `\`\`\`${language}\n${JSON.stringify(value)}\n\`\`\``;
const ANSWER = [
  "Change it under [Theme](#settings/appearance/theme) or [the tray icon](#settings/general/show-moguri-in-the-menu-bar). Older links: [a removed setting](#settings/appearance/generated-removed-setting) and [a removed section](#settings/generated-removed-section).",
  `1. Generated step:\n\n${fence("moguri-setting-change", { setting: "appearance/theme", from: "system", to: "light" }).replace(/^/gm, "   ")}`,
  fence("moguri-setting-change", { setting: "budgets/model-prices", to: "refresh" }),
  fence("moguri-mcp-server", { name: "generated-docs", transport: { type: "stdio", command: "generated-mcp", args: ["--stdio"] } }),
  "Generated closing line.",
].join("\n\n");

const launch = (state: string) => electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
  env: { ...process.env, MOGURI_STATE_DIR: state, MOGURI_TEST_WINDOW: "hidden" } });
const categories = (page: Page) => page.getByRole("navigation", { name: "Settings categories", exact: true });
const currentPage = (page: Page, name: string) => expect(categories(page).getByRole("button", { name, exact: true })).toHaveAttribute("aria-current", "page");

test("Ask Moguri links to a setting, applies a change only after the user confirms it, and prepares an MCP server for review", async () => {
  test.setTimeout(ciTime(120_000));
  const fixture = await setupFixture({ replyText: ANSWER });
  const sdk = await new MoguriSdk(fixture.service.connection).ready();
  await fixture.configure();
  await sdk.sessions.askMoguri(undefined, { modelId: fixture.modelId });
  const app = await launch(join(fixture.directory, "state"));
  try {
    const page = await app.firstWindow(), errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await mkdir(artifacts, { recursive: true });
    const askRow = page.locator(".session-row").filter({ hasText: "ask Moguri" }).first();
    const openAsk = async () => { await askRow.click(); await expect(page.getByRole("region", { name: "Proposed change to Theme", exact: true })).toBeVisible({ timeout: ciTime(30_000) }); };
    await askRow.click();
    await page.getByRole("button", { name: "Draft prompt: Report a bug", exact: true }).click();
    await page.getByRole("button", { name: "Send", exact: true }).click();

    // The proposal is a card with the saved value before and the proposed value after. Nothing is saved yet.
    const card = page.getByRole("region", { name: "Proposed change to Theme", exact: true });
    await expect(card).toBeVisible({ timeout: ciTime(30_000) });
    await expect(card.locator("dl")).toHaveText("NowDarkAfterLight");
    await expect(card).toContainText("Moguri assumed it was System.");
    const before = sdk.settings.get()!;
    expect([before.values.appearance.theme, before.values.mcpServers.length]).toEqual(["dark", 0]);
    // An entry that is not a saved setting only gets its reason and a link.
    const denied = page.getByRole("region", { name: "Settings suggestion", exact: true });
    await expect(denied).toContainText("Budgets / Model prices");
    await expect(denied).toContainText("Shows facts to read. There is nothing to change.");
    await expect(denied.getByRole("button")).toHaveText(["Open in Settings"]);
    const server = page.getByRole("region", { name: "Proposed MCP server generated-docs", exact: true });
    await expect(server).toContainText("generated-mcp"); await expect(server).toContainText("Nothing is added yet.");
    await card.scrollIntoViewIfNeeded(); await page.screenshot({ path: join(artifacts, "ask-moguri-setting-proposal.png") });
    expect(sdk.settings.get()!.revision).toBe(before.revision);

    // Apply saves through the revision-checked settings update; Undo restores the value the card showed.
    await card.getByRole("button", { name: "Apply change", exact: true }).click();
    await expect(card.getByRole("status")).toHaveText("Applied. Theme is now Light.");
    await expect(card.getByRole("button", { name: "Undo", exact: true })).toBeFocused();
    await expect.poll(() => [sdk.settings.get()!.values.appearance.theme, sdk.settings.get()!.revision]).toEqual(["light", before.revision + 1]);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    // Undo survives leaving the chat: the card's own link shows the changed setting, and the card still offers Undo afterwards.
    await card.getByRole("button", { name: "Open in Settings", exact: true }).click();
    await currentPage(page, "Interface"); await expect(page.getByLabel("Theme", { exact: true })).toHaveValue("light");
    await openAsk();
    await card.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(card.getByRole("status")).toHaveText("Undone. Theme is Dark again.");
    await expect.poll(() => [sdk.settings.get()!.values.appearance.theme, sdk.settings.get()!.revision]).toEqual(["dark", before.revision + 2]);
    await expect(card.getByRole("button", { name: "Apply change", exact: true })).toBeVisible();

    // A settings link opens the section, scrolls to the setting, focuses it, marks it and says so.
    await page.getByRole("link", { name: "Theme", exact: true }).click();
    await currentPage(page, "Interface");
    const theme = page.getByLabel("Theme", { exact: true });
    await expect(theme).toBeFocused(); await expect(theme).toBeInViewport();
    const marked = page.locator("#settings-section-appearance [data-setting-highlight]");
    await expect(marked).toHaveCount(1); await expect(marked).toContainText("Theme");
    await expect(page.locator("[data-setting-link-status]")).toHaveText("Showing Theme in Appearance.");
    expect(await marked.evaluate((element) => getComputedStyle(element).textDecorationLine)).toBe("underline");
    await page.screenshot({ path: join(artifacts, "settings-link-highlight.png") });
    await expect(marked).toHaveCount(0, { timeout: ciTime(HIGHLIGHT_MS + 10_000) });
    await expect(theme).toBeFocused();
    // A followed link never pulls the user back: another Settings page opens and stays open.
    await categories(page).getByRole("button", { name: "About", exact: true }).click();
    await currentPage(page, "About"); await expect(page.locator("#settings-section-about")).toBeVisible();

    // One address works on every host, also for a setting whose name follows the host.
    await openAsk();
    await page.getByRole("link", { name: "the tray icon", exact: true }).click();
    await expect(page.getByLabel(`Show Moguri in the ${words.tray}`, { exact: true })).toBeFocused();
    await expect(page.locator("[data-setting-link-status]")).toContainText(`Showing Show Moguri in the ${words.tray} in General`);

    // A stale setting opens its section and says the setting was not found; a stale section opens General and says so.
    await openAsk();
    await page.getByRole("link", { name: "a removed setting", exact: true }).click();
    await currentPage(page, "Interface");
    const notice = page.locator(".settings-alerts").getByRole("status").filter({ hasText: "was not found" });
    await expect(notice).toHaveText(/The setting "generated removed setting" was not found in Appearance\..*Showing Appearance instead\./);
    await expect(page.locator("#settings-section-appearance")).toBeInViewport(); await expect(page.locator("[data-setting-highlight]")).toHaveCount(0);
    await notice.getByRole("button", { name: "Dismiss alert", exact: true }).click(); await expect(notice).toHaveCount(0);
    await openAsk();
    await page.getByRole("link", { name: "a removed section", exact: true }).click();
    await currentPage(page, "General");
    await expect(page.locator(".settings-alerts").getByRole("status").filter({ hasText: "does not have" })).toHaveText(/section named "generated-removed-section", which Moguri does not have\. Showing General instead\./);

    // The MCP proposal only fills the reviewed Add a server form. The user adds it.
    await openAsk();
    await server.getByRole("button", { name: "Review in Settings", exact: true }).click();
    await currentPage(page, "Integrations");
    const name = page.getByLabel("MCP server name", { exact: true });
    await expect(name).toHaveValue("generated-docs"); await expect(name).toBeFocused();
    await expect(page.locator("[data-setting-link-status]")).toHaveText("Showing MCP server name in MCP gateway.");
    await expect(page.getByLabel("MCP server type", { exact: true })).toHaveValue("stdio");
    await expect(page.getByLabel("MCP server command", { exact: true })).toHaveValue("generated-mcp");
    await expect(page.getByLabel("MCP server arguments", { exact: true })).toHaveValue("--stdio");
    await expect(page.locator(".mcp-prefilled")).toContainText("Nothing is saved yet");
    await name.scrollIntoViewIfNeeded(); await page.screenshot({ path: join(artifacts, "ask-moguri-mcp-review.png") });
    expect(sdk.settings.get()!.values.mcpServers).toEqual([]);
    await page.getByRole("button", { name: "Add server", exact: true }).click();
    await expect.poll(() => sdk.settings.get()!.values.mcpServers.map((entry) => [entry.name, entry.transport])).toEqual([["generated-docs", { type: "stdio", command: "generated-mcp", args: ["--stdio"] }]]);
    await expect(page.locator(".mcp-prefilled")).toHaveCount(0);
    // The proposal is used once: coming back to the page does not fill the form again.
    await categories(page).getByRole("button", { name: "About", exact: true }).click(); await currentPage(page, "About");
    await categories(page).getByRole("button", { name: "Integrations", exact: true }).click(); await currentPage(page, "Integrations");
    await expect(page.getByLabel("MCP server name", { exact: true })).toHaveValue("");

    // The same text in any other chat is only text: no card, no Apply. Its settings links still work.
    await fixture.send("Generated question about the theme.");
    await page.locator(".session-row").filter({ hasText: "New session" }).first().click();
    await expect(page.getByText("Generated closing line.", { exact: true })).toBeVisible({ timeout: ciTime(30_000) });
    await expect(page.locator("pre").filter({ hasText: "appearance/theme" })).toBeVisible();
    await expect(page.locator(".setting-proposal")).toHaveCount(0); await expect(page.getByRole("button", { name: "Apply change", exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "Theme", exact: true }).click();
    await currentPage(page, "Interface"); await expect(page.getByLabel("Theme", { exact: true })).toBeFocused();
    expect(errors).toEqual([]);
  } finally { await app.close(); sdk.disconnect(); await fixture.close(); }
});

const GENERATED_SECRET = `sk-${"generated0".repeat(4)}`;
const KINDS = [
  "Generated settings of every kind.",
  fence("moguri-setting-change", { setting: "notifications/show-in-app-attention-dots-and-icons", to: false }),
  fence("moguri-setting-change", { setting: "retention/keep-awake-tail-minutes", to: 25 }),
  fence("moguri-setting-change", { setting: "general/your-name", to: "Sample Person" }),
  fence("moguri-setting-change", { setting: "phone/allowed-tailscale-logins", add: "sample@example.com" }),
  fence("moguri-setting-change", { setting: "project/screenshots-of-ui-changes", project: "project", to: "off" }),
  fence("moguri-setting-change", { setting: "permissions/default-autonomy", to: "Autopilot Max" }),
  fence("moguri-setting-change", { setting: "project/repository-script-trust", project: "project", to: true }),
  fence("moguri-setting-change", { setting: "localModels/api-key", item: "sample-local", to: GENERATED_SECRET }),
  fence("moguri-setting-change", { setting: "retention/completed-archive-days", to: 0 }),
  "Generated end of the list.",
].join("\n\n");

test("Ask Moguri cards change a toggle, a number, text, a list and a project setting; a protected one asks twice, a secret only opens its field and an invalid value is refused", async () => {
  test.setTimeout(ciTime(150_000));
  const fixture = await setupFixture({ replyText: KINDS });
  const sdk = await new MoguriSdk(fixture.service.connection).ready();
  await fixture.configure();
  const folder = join(fixture.directory, "project"), git = (...args: string[]) => promisify(execFile)("git", ["-c", "user.name=Generated", "-c", "user.email=generated@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: folder });
  const commitScript = async (name: string) => { await writeFile(join(folder, name), "#!/bin/sh\nexit 0\n"); await git("add", name); await git("commit", "-qm", "Generated"); };
  await git("init", "-q"); await commitScript("generated-check.sh");
  const start = sdk.settings.get()!;
  await sdk.settings.update({ ...start.values, localModels: ["first", "sample"].map((name) => ({ id: `${name}-local`, name: `${name} server`, enabled: true, baseUrl: "http://127.0.0.1:9/v1", auth: "bearer" as const,
    models: [{ id: `${name}-model`, name: `${name} model`, contextWindow: 32_768, maxTokens: 4096, imageInput: false }] })) }, start.revision);
  await sdk.sessions.askMoguri(undefined, { modelId: fixture.modelId });
  const app = await launch(join(fixture.directory, "state"));
  try {
    const page = await app.firstWindow(), errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await mkdir(artifacts, { recursive: true });
    const values = () => sdk.settings.get()!.values;
    const card = (name: string) => page.getByRole("region", { name: `Proposed change to ${name}`, exact: true });
    const button = (name: string, label: string) => card(name).getByRole("button", { name: label, exact: true });
    const askRow = page.locator(".session-row").filter({ hasText: "ask Moguri" }).first();
    await askRow.click();
    await page.getByRole("button", { name: "Draft prompt: Report a bug", exact: true }).click();
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText("Generated end of the list.", { exact: true })).toBeVisible({ timeout: ciTime(30_000) });
    const revision = sdk.settings.get()!.revision;

    const toggle = "Show in-app attention dots and icons";
    await expect(card(toggle).locator("dl")).toHaveText("NowOnAfterOff");
    await button(toggle, "Apply change").click();
    await expect(card(toggle).getByRole("status")).toHaveText(`Applied. ${toggle} is now Off.`);
    await expect.poll(() => [values().notifications.inApp, sdk.settings.get()!.revision]).toEqual([false, revision + 1]);

    const number = "Keep-awake tail minutes";
    await expect(card(number).locator("dl")).toContainText("After25 minutes");
    await button(number, "Apply change").click();
    await expect(card(number).getByRole("status")).toHaveText(`Applied. ${number} is now 25 minutes.`);

    const text = "Your name";
    await button(text, "Apply change").click();
    await expect.poll(() => values().user?.name).toBe("Sample Person");

    // A list shows only the entry that is added. Letting a login reach this computer asks twice, and Undo takes only that entry away.
    const list = "Allowed Tailscale logins";
    await expect(card(list).locator("dl")).toContainText("sample@example.com"); await expect(card(list)).toContainText("Read this first.");
    await button(list, "Apply change").click();
    await card(list).getByRole("group", { name: `Confirm change to ${list}`, exact: true }).getByRole("button", { name: "Yes, change it", exact: true }).click();
    await expect(card(list).getByRole("status")).toHaveText(`Applied. ${list} is saved.`);
    const logins = async () => (await sdk.application.phone.status()).gateway.settings.allowedLogins;
    await expect.poll(logins).toEqual(["sample@example.com"]);
    await button(list, "Undo").click();
    await expect(card(list).getByRole("status")).toHaveText(`Undone. ${list} is back as it was.`);
    await expect.poll(logins).toEqual([]);

    const project = "Screenshots of UI changes";
    await expect(card(project)).toContainText("/ project");
    await button(project, "Apply change").click();
    await expect(card(project).getByRole("status")).toContainText("Applied.");

    // A setting that weakens protection says so and needs a second, separate confirmation. Cancel has the focus and saves nothing.
    const autonomy = "Default autonomy", confirm = card(autonomy).getByRole("group", { name: `Confirm change to ${autonomy}`, exact: true });
    await expect(card(autonomy)).toContainText("Read this first."); await expect(confirm).toHaveCount(0);
    const unprotected = sdk.settings.get()!;
    await button(autonomy, "Apply change").click();
    await expect(confirm.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await card(autonomy).scrollIntoViewIfNeeded(); await page.screenshot({ path: join(artifacts, "ask-moguri-protected-setting.png") });
    await page.keyboard.press("Enter");
    await expect(confirm).toHaveCount(0); await expect(button(autonomy, "Apply change")).toBeFocused();
    expect([sdk.settings.get()!.revision, values().startup.profile.autonomy]).toEqual([unprotected.revision, unprotected.values.startup.profile.autonomy]);
    await button(autonomy, "Apply change").click();
    await confirm.getByRole("button", { name: "Yes, change it", exact: true }).click();
    await expect.poll(() => values().startup.profile.autonomy).toBe("Autopilot Max");
    await expect(card(autonomy).getByRole("status")).toContainText("Applied. Default autonomy is now");

    // Script trust covers exactly the scripts the card lists. A script added after that is not trusted unseen.
    const trust = "Repository script trust", trusting = card(trust).getByRole("group", { name: `Confirm change to ${trust}`, exact: true }).getByRole("button", { name: "Yes, change it", exact: true });
    await expect(card(trust).locator("dl")).toContainText("generated-check.sh  sha256=");
    // A read that fails for a moment, here because Git's folder is away, says why and recovers by itself.
    const settled = sdk.settings.get()!;
    await rename(join(folder, ".git"), join(folder, "..", "generated-git"));
    await sdk.settings.update({ ...settled.values, lifecycle: { ...settled.values.lifecycle!, tailMinutes: 26 } }, settled.revision);
    await expect(button(trust, "Try again")).toBeVisible(); await expect(button(trust, "Apply change")).toHaveCount(0);
    await rename(join(folder, "..", "generated-git"), join(folder, ".git"));
    await expect(card(trust).locator("dl")).toContainText("generated-check.sh  sha256=");
    await commitScript("generated-late.sh");
    await button(trust, "Apply change").click(); await trusting.click();
    await expect(card(trust).getByRole("alert")).toContainText("This setting changed since you looked.");
    await expect(card(trust).locator("dl")).toContainText("generated-late.sh");
    expect(sdk.getState().snapshot!.repositoryTrusts).toEqual([]);
    await button(trust, "Apply change").click(); await trusting.click();
    await expect.poll(() => sdk.getState().snapshot!.repositoryTrusts.map((entry) => [entry.status, entry.files])).toEqual([["trusted", 2]]);

    // The value under Now is always the saved one. A change made elsewhere shows up, and an old card can't overwrite it.
    const latest = sdk.settings.get()!;
    await sdk.settings.update({ ...latest.values, lifecycle: { ...latest.values.lifecycle!, tailMinutes: 40 } }, latest.revision);
    await expect(card(number).getByRole("status")).toContainText("is now 40 minutes");
    await button(number, "Undo").click();
    await expect(card(number).getByRole("alert")).toContainText("changed again after you applied it");
    expect(values().lifecycle?.tailMinutes).toBe(40);

    // An invalid value says why and only links.
    const invalid = "Completed archive days";
    await expect(card(invalid)).toContainText("takes a whole number from 1 to 3650 days"); await expect(card(invalid)).toContainText("Nothing was changed.");
    await expect(card(invalid).getByRole("button")).toHaveText(["Open in Settings"]);

    // A secret is never shown or taken. The card opens the empty field of the right endpoint, focused and marked.
    const secret = page.getByRole("region", { name: "Enter API key in Settings", exact: true });
    await expect(secret).toContainText("never takes a token, key or password through a chat"); await expect(secret).not.toContainText(GENERATED_SECRET);
    await secret.scrollIntoViewIfNeeded(); await page.screenshot({ path: join(artifacts, "ask-moguri-secret.png") });
    await secret.getByRole("button", { name: "Enter it in Settings", exact: true }).click();
    await currentPage(page, "Models");
    const field = page.locator("#settings-section-localModels").getByLabel("API key", { exact: true });
    await expect(field).toBeFocused(); await expect(field).toHaveValue("");
    await expect(page.locator("#settings-section-localModels [data-setting-highlight]")).toHaveCount(1);
    await expect(page.getByLabel("Local model credential endpoint", { exact: true })).toHaveValue("sample-local");

    // A project card opens that project's settings on the changed control.
    await askRow.click();
    await button(project, "Open in Settings").click();
    await expect(page.getByLabel(project, { exact: true })).toBeFocused();
    await expect(page.getByLabel(project, { exact: true })).toHaveValue("off");
    expect(errors).toEqual([]);
  } finally { await app.close(); sdk.disconnect(); await fixture.close(); }
});

test("Settings has an Experimental page with its own rail entry, search, warning and features switched off", async () => {
  test.setTimeout(ciTime(60_000));
  const fixture = await setupFixture();
  const app = await launch(join(fixture.directory, "state"));
  try {
    const page = await app.firstWindow(), errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await mkdir(artifacts, { recursive: true });
    await openSettingsSection(page, "General");
    const rail = categories(page), entry = rail.getByRole("button", { name: "Experimental", exact: true });
    await expect(rail.locator(".settings-groups > li > button")).toHaveText(["General", "Models", "Integrations", "Boundaries", "Sessions", "Instructions", "Interface", "Experimental", "About"]);
    await expect(entry.locator("svg")).toHaveCount(1);
    // The rail entry works from the keyboard like every other page.
    await entry.focus(); await page.keyboard.press("Enter");
    await expect(entry).toHaveAttribute("aria-current", "page");
    const section = page.getByRole("region", { name: "Experimental features", exact: true });
    await expect(section.getByRole("heading", { name: "Experimental features", exact: true, level: 2 })).toBeVisible();
    await expect(section).toContainText("Experimental features may change, stop working or be removed in any update.");
    await expect(section.getByRole("switch")).toHaveCount(1);
    await expect(section.getByRole("switch", { name: "One chat", exact: true })).not.toBeChecked();
    await page.screenshot({ path: join(artifacts, "settings-experimental.png") });
    // Search finds the page from another one.
    await rail.getByRole("button", { name: "About", exact: true }).click();
    await page.getByLabel("Search settings", { exact: true }).fill("experiments");
    await expect(entry).toContainText("1 match"); await expect(rail.getByRole("button", { name: "General", exact: true })).toHaveCount(0);
    await entry.click();
    await expect(section).toBeVisible();
    expect(errors).toEqual([]);
  } finally { await app.close(); await fixture.close(); }
});
