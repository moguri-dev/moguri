import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultCodexAgentSettings, MoguriSdk, PROTOCOL_VERSION, SDK_BUILD } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";
import { openSettingsSection } from "./navigation.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { macOnly } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
/** A generated `codex app-server` that answers only the status and limit reads. */
const codexSource = `import { createInterface } from "node:readline";
const reply = { initialize: { userAgent: "codex/1.0.0" }, "account/read": { account: { type: "chatgpt", planType: "plus" }, requiresOpenaiAuth: true },
  "model/list": { data: [{ id: "generated", model: "gpt-generated", displayName: "Generated", hidden: false, supportedReasoningEfforts: [], defaultReasoningEffort: "medium", isDefault: true }], nextCursor: null },
  "account/rateLimits/read": { rateLimits: { limitId: "codex", planType: "plus", primary: { usedPercent: 40, windowDurationMins: 300, resetsAt: 1900000000 }, secondary: { usedPercent: 85, windowDurationMins: 10080, resetsAt: 1900500000 } } } };
createInterface({ input: process.stdin }).on("line", (line) => { const { id, method } = JSON.parse(line); if (id !== undefined) process.stdout.write(JSON.stringify({ id, result: reply[method] ?? {} }) + "\\n"); });
`;

test("the logo opens the versions and the sidebar circle opens each plan's limits", async () => {
  const directory = await mkdtemp(join(tmpdir(), "moguri-generated-codex-")), script = join(directory, "codex.mjs"), executable = join(directory, "codex");
  await writeFile(script, codexSource); await writeFile(executable, `#!/bin/sh\nexec '${process.execPath}' '${script}'\n`); await chmod(executable, 0o755);
  const fixture = await setupFixture({ platform: { codexAgent: { executable, environment: { PATH: process.env.PATH!, HOME: directory } } } });
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(fixture.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  const sdk = await new MoguriSdk(fixture.service.connection).ready();
  try {
    const page = await app.firstWindow(), failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    const logo = page.getByRole("button", { name: "About Moguri", exact: true }), about = page.getByRole("dialog", { name: "About Moguri", exact: true });
    await logo.focus(); await page.keyboard.press("Enter");
    await expect(about).toContainText(`SDK${SDK_BUILD.version}`);
    await expect(about).toContainText(`Protocol${PROTOCOL_VERSION}`);
    // Only the macOS app updates itself; other hosts say how to get a newer package and link the releases page.
    await expect(about.getByRole("button", { name: macOnly ? "Open the releases page on GitHub" : "Check for updates now", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(about).toHaveCount(0); await expect(logo).toBeFocused();

    // An update restarts Moguri, so the logo offers none while a Settings edit is open.
    await page.getByRole("button", { name: "Settings", exact: true }).click(); await openSettingsSection(page, "User guidance");
    const guidance = page.getByLabel("Global user guidance", { exact: true }), unsaved = about.getByText("Save or reload your open changes before you update.", { exact: true });
    await guidance.fill("Generated open edit."); await logo.click();
    if (macOnly) await expect(unsaved).toHaveCount(0);
    else { await expect(unsaved).toBeVisible(); await expect(about.getByRole("button", { name: "Check for updates now", exact: true })).toBeDisabled(); }
    await page.keyboard.press("Escape"); await guidance.fill(""); await logo.click();
    await expect(about).toBeVisible(); await expect(unsaved).toHaveCount(0); await page.keyboard.press("Escape");

    const settings = sdk.settings.get()!;
    await sdk.settings.update({ ...settings.values, codexAgent: { ...defaultCodexAgentSettings(), enabled: true } }, settings.revision);
    const circle = page.getByRole("button", { name: /^Plan usage: / });
    await expect(circle).toHaveAccessibleName(/15% left.*\. A limit is nearly used$/, { timeout: ciTime(20_000) });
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
