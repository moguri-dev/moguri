import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultCodexAgentSettings, MoguriSdk, PROTOCOL_VERSION, SDK_BUILD } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";
import { openSettingsSection } from "./navigation.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { generatedProgram } from "../fixtures/generated-program.ts";
import { onWindows } from "../fixtures/windows.ts";

const require = createRequire(import.meta.url);
/** A generated `codex app-server` that answers only the status and limit reads. */
const codexSource = `import { createInterface } from "node:readline";
const reply = { initialize: { userAgent: "codex/1.0.0" }, "account/read": { account: { type: "chatgpt", planType: "plus" }, requiresOpenaiAuth: true },
  "model/list": { data: [{ id: "generated", model: "gpt-generated", displayName: "Generated", hidden: false, supportedReasoningEfforts: [], defaultReasoningEffort: "medium", isDefault: true }], nextCursor: null },
  "account/rateLimits/read": { rateLimits: { limitId: "codex", planType: "plus", primary: { usedPercent: 40, windowDurationMins: 300, resetsAt: 1900000000 }, secondary: { usedPercent: 85, windowDurationMins: 10080, resetsAt: 1900500000 } } } };
createInterface({ input: process.stdin }).on("line", (line) => { const { id, method } = JSON.parse(line); if (id !== undefined) process.stdout.write(JSON.stringify({ id, result: reply[method] ?? {} }) + "\\n"); });
`;

test("the logo opens the versions and the sidebar circle opens each plan's limits", async () => {
  const directory = await mkdtemp(join(tmpdir(), "moguri-generated-codex-")), script = join(directory, "codex.mjs");
  await writeFile(script, codexSource); const executable = generatedProgram(join(directory, "codex"), script);
  const fixture = await setupFixture({ platform: { codexAgent: { executable, environment: { PATH: process.env.PATH!, HOME: directory } } } });
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(fixture.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  const sdk = await new MoguriSdk(fixture.service.connection).ready();
  try {
    const page = await app.firstWindow(), failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    const logo = page.getByRole("button", { name: "About Moguri", exact: true }), about = page.getByRole("dialog", { name: "About Moguri", exact: true });
    const update = about.getByRole("button", { name: onWindows ? "Open the releases page" : "Check for updates now", exact: true });
    await logo.focus(); await page.keyboard.press("Enter");
    await expect(about).toContainText(`SDK${SDK_BUILD.version}`);
    await expect(about).toContainText(`Protocol${PROTOCOL_VERSION}`);
    await expect(update).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(about).toHaveCount(0); await expect(logo).toBeFocused();

    // An update restarts Moguri, so the logo offers none while a Settings edit is open.
    await page.getByRole("button", { name: "Settings", exact: true }).click(); await openSettingsSection(page, "User guidance");
    const guidance = page.getByLabel("Global user guidance", { exact: true }), unsaved = about.getByText("Save or reload your open changes before you update.", { exact: true });
    await guidance.fill("Generated open edit."); await logo.click();
    await expect(unsaved).toBeVisible(); if (!onWindows) await expect(update).toBeDisabled();
    await page.keyboard.press("Escape"); await guidance.fill(""); await logo.click();
    await expect(about).toBeVisible(); await expect(unsaved).toHaveCount(0); await page.keyboard.press("Escape");

    const settings = sdk.settings.get()!;
    await sdk.settings.update({ ...settings.values, codexAgent: { ...defaultCodexAgentSettings(), enabled: true } }, settings.revision);
    const circle = page.getByRole("button", { name: /^Plan usage: / });
    await expect(circle).toHaveAccessibleName(/15% left.*\. A limit is nearly used$/, { timeout: ciTime(20_000) });

    // The chat on that plan is told before the limit stops it, and can go on by itself at the reset.
    const banner = page.getByRole("status", { name: "Usage limit is close", exact: true }), chat = () => fixture.session();
    await expect(banner).toHaveCount(0);
    const modelId = sdk.models.catalogue().models.flatMap((entry) => entry.offerings).find((offering) => offering.model.id.includes("gpt-generated"))!.model.id;
    await sdk.sessions.selectModel(fixture.sessionId, modelId, chat().revision);
    await page.getByRole("button", { name: "Back to session", exact: true }).click();
    await expect(banner).toContainText("85% used");
    const goOn = banner.getByRole("switch", { name: "Continue work when the limit resets", exact: true }), before = await goOn.isChecked();
    await goOn.click();
    await expect.poll(() => chat().continueAtReset).toBe(!before);
    if (process.env.MOGURI_SHOTS) await page.screenshot({ path: join(process.env.MOGURI_SHOTS, "limit-banner.png") });
    await banner.getByRole("button", { name: "Dismiss", exact: true }).click();
    await expect(banner).toHaveCount(0);

    await circle.click();
    const plans = page.getByRole("dialog", { name: "Plan usage", exact: true }), codex = plans.getByRole("region", { name: "Codex plan", exact: true });
    await expect(codex.getByRole("meter", { name: "Weekly limit", exact: true })).toHaveAttribute("aria-valuetext", "85% used");
    await expect(codex.getByRole("meter", { name: "5-hour limit", exact: true })).toHaveAttribute("aria-valuenow", "40");
    await plans.getByRole("combobox", { name: "Plan warning", exact: true }).selectOption("90");
    await expect.poll(() => fixture.service.controller.snapshot().settings.values.interactions.planWarningPercent).toBe(90);
    await page.keyboard.press("Escape");
    await expect(circle).toHaveAccessibleName(/^((?!nearly used).)*$/);
    expect(failures).toEqual([]);
  } finally { sdk.disconnect(); await app.close(); await fixture.close(); await rm(directory, { recursive: true, force: true }); }
});
