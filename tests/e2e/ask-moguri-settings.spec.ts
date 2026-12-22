import { _electron as electron, expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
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
  fence("moguri-setting-change", { setting: "appearance/theme", from: "system", to: "light" }),
  fence("moguri-setting-change", { setting: "permissions/default-autonomy", to: "full" }),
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
    // A setting outside the allowlist only gets an explanation and a link.
    const denied = page.getByRole("region", { name: "Settings suggestion", exact: true });
    await expect(denied).toContainText("Boundaries / Guardrails / Default autonomy");
    await expect(denied).toContainText("Moguri can't change this setting from a chat.");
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

test("Settings has an Experimental page with its own rail entry, search, warning and empty state", async () => {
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
    await expect(section).toContainText("No experimental features are available in this version. New ones appear here, switched off.");
    await expect(section.getByRole("checkbox")).toHaveCount(0);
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
