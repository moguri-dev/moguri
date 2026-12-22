import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { MoguriSdk } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { openSettingsSection } from "./navigation.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url), artifacts = resolve(".moguri/artifacts");
test.skip(!desktopHost, DESKTOP_HOST_REASON);

test("Ask Moguri drafts an editable bug report, reviews past prompts, and settings choose how pushes leave", async () => {
  test.setTimeout(ciTime(90_000));
  const fixture = await setupFixture({ toolCalls: [{ name: "moguri_report", args: { repository: "moguri", title: "Generated report", happened: "Generated failure in /Users/generated-person/work.", expected: "Generated success." } }] });
  const sdk = await new MoguriSdk(fixture.service.connection).ready();
  await fixture.configure();
  const created = await sdk.sessions.askMoguri(undefined, { modelId: fixture.modelId });
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(fixture.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  try {
    const page = await app.firstWindow(), errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await mkdir(artifacts, { recursive: true });
    await page.locator(".session-row").filter({ hasText: "ask Moguri" }).first().click();
    await page.getByRole("button", { name: "Review my past prompts...", exact: true }).click();
    const prompts = page.getByRole("dialog", { name: "Review my past prompts", exact: true });
    await expect(prompts.getByLabel("Prompts from", { exact: true })).toHaveValue("all");
    await expect(prompts.getByText(/setup notes?$/)).toBeVisible();
    await page.screenshot({ path: join(artifacts, "ask-moguri-past-prompts.png") });
    await page.keyboard.press("Escape"); await expect(prompts).toHaveCount(0);

    await page.getByRole("button", { name: "Draft prompt: Report a bug", exact: true }).click();
    await page.getByRole("button", { name: "Send", exact: true }).click();
    const report = page.getByRole("form", { name: "Bug report draft", exact: true });
    await expect(report.getByLabel("Report title", { exact: true })).toHaveValue("Generated report", { timeout: ciTime(30_000) });
    const text = report.getByLabel("Report text", { exact: true });
    await expect(text).toHaveValue(/Generated success\./); expect(await text.inputValue()).not.toContain("generated-person");
    await expect(report).toContainText("1 private value was replaced.");
    await text.fill("Generated edit."); await expect(report.getByRole("button", { name: "Undo edits", exact: true })).toBeVisible();
    await expect(report.getByRole("button", { name: "Open on GitHub", exact: true })).toBeEnabled();
    await page.screenshot({ path: join(artifacts, "ask-moguri-report.png") });
    expect(sdk.getState().snapshot!.sessions.find((session) => session.id === created.id)!.mode).toBe("read-only");

    await openSettingsSection(page, "GitHub");
    const method = page.getByLabel("Push method", { exact: true });
    await expect(method).toHaveValue("ssh");
    await page.getByLabel("Branch name prefix", { exact: true }).fill("generated/");
    await page.getByRole("button", { name: "Save branch name prefix", exact: true }).click();
    await expect.poll(() => sdk.settings.get()!.values.git).toEqual({ branchPrefix: "generated/" });
    await method.selectOption("gh");
    await expect.poll(() => sdk.settings.get()!.values.git).toEqual({ branchPrefix: "generated/", pushMethod: "gh" });
    await method.scrollIntoViewIfNeeded(); await page.screenshot({ path: join(artifacts, "settings-git-pushes.png") });
    expect(errors).toEqual([]);
  } finally { await app.close(); sdk.disconnect(); await fixture.close(); }
});
