import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { MoguriSdk } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";
import { waitForWorkspace } from "./navigation.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);

test("an idea is saved without any model reading it, gets its project from a mention, and starts a chat of that project", async () => {
  const f = await setupFixture({ responseMode: "text", replyText: "Generated reply." }), sdk = await new MoguriSdk(f.service.connection).ready();
  await f.configure();
  const settings = sdk.settings.get()!;
  await sdk.settings.update({ ...settings.values, startup: { ...settings.values.startup, profile: { ...settings.values.startup.profile, modelId: f.modelId } } }, settings.revision);
  const project = sdk.getState().snapshot!.projects[0]!;
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(f.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  try {
    const page = await app.firstWindow(), errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
    await waitForWorkspace(page);
    await page.getByRole("navigation", { name: "Profile resources", exact: true }).getByRole("button", { name: "Ideas", exact: true }).click();
    const ideas = page.getByRole("region", { name: "Ideas", exact: true }), input = ideas.getByRole("textbox", { name: "Idea", exact: true });
    await expect(ideas).toContainText("No model reads it until you start work on it.");
    await input.fill(`@${project.name.slice(0, 3)}`);
    await ideas.getByRole("group", { name: "Projects to mention", exact: true }).getByRole("button", { name: project.name, exact: true }).click();
    await expect(input).toHaveValue(`@${project.name} `);
    await input.fill(`@${project.name} write the generated guide`); await input.press("Enter");
    await expect(input).toHaveValue("");
    await input.fill("Something without a project"); await input.press("Enter");
    const rows = ideas.getByRole("list", { name: "Open ideas", exact: true }).getByRole("listitem");
    await expect(rows).toHaveCount(2);
    await expect(rows.first().getByRole("combobox", { name: "Project", exact: true })).toHaveValue(project.id);
    await expect(rows.last().getByRole("combobox", { name: "Project", exact: true })).toHaveValue("");
    expect(f.requests).toHaveLength(0);
    if (process.env.MOGURI_SHOTS) await page.screenshot({ path: join(process.env.MOGURI_SHOTS, "ideas.png") });

    await rows.first().hover();
    await rows.first().getByRole("button", { name: "Start work", exact: true }).click();
    await expect(rows).toHaveCount(1);
    // One call does the work; the other only names the chat.
    await expect.poll(() => f.requests.filter((request) => !JSON.stringify(request).includes("first-user-prompt")).length).toBe(1);
    const started = sdk.ideas.list().find((idea) => idea.status === "started")!, chat = sdk.getState().snapshot!.sessions.find((session) => session.id === started.sessionId)!;
    expect(chat.projectId).toBe(project.id);
    expect(chat.messages.find((message) => message.role === "user")?.text).toBe(`@${project.name} write the generated guide`);

    await rows.first().hover();
    await rows.first().getByRole("button", { name: "Delete idea", exact: true }).click();
    await rows.first().getByRole("button", { name: "Delete idea", exact: true }).click();
    await expect(rows).toHaveCount(0);
    await ideas.getByRole("button", { name: "Started (1)", exact: true }).click();
    await ideas.getByRole("list", { name: "Started ideas", exact: true }).locator(".idea-meta > button.quiet").click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-session-id", chat.id);
    expect(errors).toEqual([]);
  } finally { await app.close(); sdk.disconnect(); await f.close(); }
});
