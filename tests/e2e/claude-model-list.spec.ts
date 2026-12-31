import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { MoguriSdk, defaultClaudeAgentSettings } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";
import { DESKTOP_HOST_REASON, desktopHost } from "../fixtures/desktop-host.ts";
import { generatedProgram } from "../fixtures/generated-program.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { openModelChoices, openSettingsSection, waitForWorkspace } from "./navigation.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);
test.skip(process.platform === "win32", "The generated Claude Code sits at the native installer's macOS and Linux location.");

const PINNED = "claude-agent.claude-opus-9-1";
const models = (opus: string, ...older: string[]) => [{ value: "opus", resolvedModel: opus, displayName: "Opus", description: "" }, { value: "sonnet", resolvedModel: "claude-sonnet-9", displayName: "Sonnet", description: "" },
  ...older.map((value) => ({ value, resolvedModel: value, displayName: value, description: "" }))];
const before = { version: "9.0.1", models: models("claude-opus-9-1", "claude-opus-8") }, after = { version: "9.0.2", models: models("claude-opus-9-2", "claude-opus-9-1", "claude-opus-8") };

test("Claude Code's own models: update it from Settings, pick an older version under More models, and choose again once it is gone", async () => {
  test.setTimeout(ciTime(150_000));
  const scratch = await mkdtemp(join(tmpdir(), "moguri-generated-claude-list-")), versions = join(scratch, "share", "claude", "versions"), script = join(scratch, "claude.cjs");
  const set = (state: object) => writeFile(join(scratch, "claude-state.json"), JSON.stringify(state));
  const log = async () => (await readFile(join(scratch, "claude.log"), "utf8").catch(() => "")).split("\n").filter(Boolean).map((line) => JSON.parse(line) as { model?: string; update?: boolean });
  await mkdir(versions, { recursive: true });
  await copyFile(resolve("tests/fixtures/fake-claude-list.cjs"), script);
  await set({ ...before, agents: "fail", update: { code: 1, output: "generated: no permission to write" } });
  const f = await setupFixture({ platform: { claudeAgent: { executable: generatedProgram(join(versions, "9.0.1"), script), environment: { PATH: process.env.PATH, HOME: scratch }, latestVersion: async () => "9.0.2" } } });
  const sdk = await new MoguriSdk(f.service.connection).ready(), first = sdk.settings.get()!;
  await sdk.settings.update({ ...first.values, claudeAgent: { ...defaultClaudeAgentSettings(), enabled: true, transport: "stream-json" } }, first.revision);
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(f.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  try {
    const page = await app.firstWindow(), errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
    const composer = page.getByRole("form", { name: "Message composer" }), back = () => page.getByRole("button", { name: "Back to session", exact: true }).click();
    const picker = async () => { await composer.getByRole("button", { name: /^Model:|^Model$/ }).click(); return openModelChoices(page); };
    const closePicker = async () => { await page.keyboard.press("Escape"); await page.keyboard.press("Escape"); await expect(page.getByRole("dialog", { name: "Model", exact: true })).toBeHidden(); };
    const panelRefresh = async () => {
      await openSettingsSection(page, "Providers");
      await page.getByRole("region", { name: "Installed Claude Code", exact: true }).getByRole("button", { name: "Refresh", exact: true }).click();
      await expect(page.getByRole("region", { name: "Installed Claude Code", exact: true })).toContainText("9.0.1");
      await back();
    };
    await waitForWorkspace(page);

    // Outdated is said; the native installer updates beside open sessions, so an unreadable session list does not stop it, and a failed update keeps the working version.
    await openSettingsSection(page, "Providers");
    const panel = page.getByRole("region", { name: "Installed Claude Code", exact: true }), update = panel.getByRole("button", { name: "Update Claude Code", exact: true });
    await expect(panel).toContainText("9.0.2 (latest channel)"); await expect(panel).toContainText("Outdated");
    await expect(panel.getByRole("switch", { name: "Update Claude Code automatically", exact: true })).not.toBeChecked();
    await update.click();
    await expect(panel.getByRole("alert")).toContainText("generated: no permission to write");
    await expect(panel.getByRole("alert")).toContainText("Claude Code 9.0.1 stays in use.");
    await expect(page.getByRole("dialog", { name: "Update Claude Code", exact: true })).toHaveCount(0);

    // The next one works: progress, the new version, and its models without a restart.
    await set({ ...before, update: { delayMs: ciTime(1500), set: after } });
    await update.click();
    await expect(panel).toContainText("Updating Claude Code with claude update.");
    await expect(panel).toContainText("Updated from 9.0.1 to 9.0.2");
    await expect(panel).toContainText("Up to date"); await expect(update).toHaveCount(0);
    await panel.getByRole("switch", { name: "Update Claude Code automatically", exact: true }).check();
    await expect.poll(() => sdk.settings.get()!.values.claudeAgent?.autoUpdate).toBe(true);
    await openSettingsSection(page, "Startup defaults");
    const groups = await page.getByRole("combobox", { name: "Global default model", exact: true }).locator("optgroup").evaluateAll((all) => all.map((group) => [(group as HTMLOptGroupElement).label, [...group.children].map((option) => option.textContent)]));
    expect(groups).toContainEqual(["Claude Agent", ["Claude Agent / Sonnet 9", "Claude Agent / Opus 9.2"]]);
    expect(groups).toContainEqual(["Claude Agent / More models", ["Claude Agent / Opus 9.1", "Claude Agent / Opus 8"]]);
    await back();

    // The composer: latest first, older ones under More models, found by search, and the chosen one stays visible.
    let menu = await picker();
    const agent = menu.getByRole("group", { name: "Claude Agent models", exact: true }), more = agent.getByRole("menuitem", { name: "More models from Claude Agent", exact: true });
    await expect(agent.getByRole("menuitemradio")).toHaveText([/Opus 9\.2|Sonnet 9/, /Opus 9\.2|Sonnet 9/]);
    await menu.getByLabel("Search models", { exact: true }).fill("opus 8");
    await expect(agent.getByRole("menuitemradio")).toHaveText([/Opus 8/]);
    await menu.getByLabel("Search models", { exact: true }).fill("");
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await more.click();
    await agent.getByRole("menuitemradio", { name: /Opus 9\.1/ }).click();
    await expect.poll(() => f.session().controls.modelId).toBe(PINNED);
    await closePicker();
    menu = await picker();
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await expect(agent.getByRole("menuitemradio", { name: /Opus 9\.1/ })).toHaveAttribute("aria-checked", "true");
    await expect(agent.getByRole("menuitemradio", { name: /Opus 8/ })).toHaveCount(0);
    await closePicker();
    await page.getByLabel("Prompt", { exact: true }).fill("Generated pinned turn.");
    await composer.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText("Generated reply from claude-opus-9-1.", { exact: true })).toBeVisible();
    expect((await log()).flatMap((entry) => entry.model ?? [])).toEqual(["claude-opus-9-1"]);

    // An outdated Claude Code does not list the version: the chat says so and updates it from here, and a failure is shown here too.
    const settings = sdk.settings.get()!;
    await sdk.settings.update({ ...settings.values, claudeAgent: { ...settings.values.claudeAgent!, autoUpdate: false } }, settings.revision);
    await set({ version: "9.0.1", models: models("claude-opus-9-0"), update: { code: 1, output: "generated: no permission to write" } });
    await panelRefresh();
    const outdated = composer.getByRole("button", { name: /^Claude Code 9\.0\.1 doesn't list claude-opus-9-1\. Update to 9\.0\.2/ }), here = composer.getByRole("button", { name: "Update Claude Code", exact: true });
    await expect(outdated).toBeVisible();
    await here.click();
    await expect(composer.getByRole("alert")).toContainText("generated: no permission to write");
    await set({ version: "9.0.1", models: models("claude-opus-9-0"), update: { set: after } });
    await here.click();
    await expect(outdated).toHaveCount(0); await expect(here).toHaveCount(0);
    expect(f.session().controls.modelId).toBe(PINNED);

    // The version leaves the list: the chat says what the service would answer, keeps its choice, and lets the user pick.
    await set({ ...after, models: models("claude-opus-9-2") });
    await sdk.models.refresh();
    const refused = await sdk.sessions.configure(f.sessionId, { ...f.session().controls }).then(() => "", (error: Error) => error.message);
    expect(refused).toContain("no longer offers claude-opus-9-1");
    const gone = composer.getByRole("button", { name: refused, exact: true });
    await expect(gone).toBeVisible();
    await expect(composer.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
    expect(f.session().controls.modelId).toBe(PINNED);
    await gone.click();
    menu = await openModelChoices(page);
    await expect(more).toHaveCount(0);
    await agent.getByRole("menuitemradio", { name: /Opus 9\.2/ }).click();
    await expect.poll(() => f.session().controls.modelId).toBe("claude-agent.opus");
    await expect(gone).toHaveCount(0);
    await closePicker();

    // Without a readable list only the four families are offered, and Settings says why.
    await set({ ...after, list: "error" });
    await sdk.models.refresh();
    menu = await picker();
    await expect(agent.getByRole("menuitemradio")).toHaveCount(4);
    await expect(page.getByRole("dialog", { name: "Model", exact: true })).toContainText("only the model families are offered");
    await closePicker();
    await openSettingsSection(page, "Providers");
    await expect(panel).toContainText("The model list of Claude Code 9.0.2 could not be read, so only the model families are offered.");
    expect(f.requests).toHaveLength(0); expect(errors).toEqual([]);
  } finally { await app.close(); sdk.disconnect(); await f.close(); await rm(scratch, { recursive: true, force: true }); }
});
