import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { defaultKupoSettings, KUPO_MODEL_ID } from "@moguri-dev/sdk";
import { routedFixture } from "../fixtures/single-routing.ts";
import { openSettingsSection } from "./navigation.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
const launch = (directory: string) => electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"),
  args: process.env.MOGURI_TEST_APP ? [] : ["."], env: { ...process.env, MOGURI_STATE_DIR: join(directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
test.skip(!desktopHost, DESKTOP_HOST_REASON);
const SLOW = /Local decision models are usually slower than small hosted ones/;

test("a local decision model warns when chosen and on its turn, and Automatic hands the choice back to Kupo", async () => {
  const fixture = await routedFixture({ configured: false, legacy: false, thirdModelId: "generated-decider-api" });
  fixture.thirdOptions!.replyText = JSON.stringify({ pattern: "single", modelId: fixture.solverId, complexity: "simple", taskKind: "substantive", confidence: 0.95, reason: "Generated decision." });
  await fixture.sdk.routing.configure({ ...defaultKupoSettings(), approvedModelIds: [fixture.modelId, fixture.solverId] }, fixture.sdk.settings.get()!.revision);
  await fixture.sdk.sessions.selectModel(fixture.sessionId, KUPO_MODEL_ID);
  const chosen = () => { const policy = fixture.sdk.settings.get()!.values.kupo; return policy.workflow === "auto" ? policy.decisionModelId : "not automatic"; };
  const app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow(), errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await openSettingsSection(page, "Kupo routing");
    const section = page.locator("#settings-section-kupo"), picker = section.getByLabel("Kupo decision model", { exact: true });
    await expect(picker).toHaveValue(""); await expect(section.getByText(SLOW)).toHaveCount(0);
    await expect(picker.locator(`option[value="${fixture.thirdId}"]`)).toHaveText(/Generated routed third \/ local, usually slower \/ Local/);
    await picker.selectOption(fixture.thirdId!);
    await expect.poll(chosen).toBe(fixture.thirdId);
    await expect(section.getByText(SLOW)).toBeVisible();
    await expect(page.locator(".settings-toolbar").getByRole("status")).toHaveText("Saved");
    expect(fixture.requests.length + fixture.solver.requests.length + fixture.third!.requests.length, "choosing a model runs nothing").toBe(0);

    await page.getByRole("button", { name: "Back to session", exact: true }).click();
    await page.getByLabel("Prompt", { exact: true }).fill("Generated task for a chosen decision model.");
    await page.getByRole("form", { name: "Message composer" }).getByRole("button", { name: "Send", exact: true }).click();
    await expect.poll(() => fixture.session().status).toBe("completed");
    expect([fixture.third!.requests.length, fixture.requests.length, fixture.solver.requests.length]).toEqual([1, 0, 1]);
    const response = page.getByRole("region", { name: "Assistant response", exact: true });
    await expect(response.getByText(SLOW)).toBeVisible();
    await response.hover(); await response.getByRole("button", { name: "Turn information", exact: true }).click();
    await expect(page.getByRole("region", { name: "Turn information", exact: true })).toContainText(/Decision.*\(local\) in \d+\.\d\d s/);
    await page.getByText("Kupo routing provenance", { exact: true }).click();
    await expect(page.locator("details").filter({ has: page.getByText("Kupo routing provenance", { exact: true }) })).toContainText(/Decision time\d+\.\d\d s \(local model\)/);
    await page.getByRole("button", { name: /^Model:/ }).click();
    const menu = page.getByRole("dialog", { name: "Model", exact: true });
    await expect(menu.getByText(/^Last decision: Generated routed third \(local\) in \d+\.\d\d s\.$/)).toBeVisible();
    await expect(menu.getByText(SLOW)).toBeVisible();
    await page.keyboard.press("Escape");

    await openSettingsSection(page, "Kupo routing");
    await expect(picker).toHaveValue(fixture.thirdId!);
    await picker.selectOption("");
    await expect.poll(chosen).toBeNull();
    await expect(picker).toHaveValue(""); await expect(section.getByText(SLOW)).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally { await app.close(); await fixture.close(); }
});

test("a model the policy blocks cannot be chosen and says why, and a failed read keeps the saved choice", async () => {
  const fixture = await routedFixture({ configured: false, legacy: false });
  await fixture.sdk.routing.configure({ ...defaultKupoSettings(), allowHosted: false, decisionModelId: fixture.solverId }, fixture.sdk.settings.get()!.revision);
  const { platform } = fixture.service.controller, query = platform.query.bind(platform);
  let failing = true;
  platform.query = async (input) => {
    if (failing && input.type === "routing.decision-models") throw new Error("Generated decision model read failure.");
    return query(input);
  };
  const app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow();
    await openSettingsSection(page, "Kupo routing");
    const section = page.locator("#settings-section-kupo"), picker = section.getByLabel("Kupo decision model", { exact: true });
    await expect(section.getByRole("alert").filter({ hasText: "Decision models could not be read" })).toBeVisible();
    await expect(picker).toHaveValue(fixture.solverId);
    failing = false;
    await section.getByRole("button", { name: "Try again", exact: true }).click();
    const hosted = picker.locator(`option[value="${fixture.modelId}"]`);
    await expect(hosted).toHaveAttribute("disabled", ""); await expect(hosted).toHaveText(/unavailable$/);
    await section.getByText(/^Why \d+ models? can't decide$/).click();
    await expect(section.locator(".kupo-decision-reasons")).toContainText("does not allow hosted data");
    await expect(section.getByRole("alert")).toHaveCount(0);
  } finally { platform.query = query; await app.close(); await fixture.close(); }
});
