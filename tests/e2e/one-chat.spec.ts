import { _electron as electron, expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";
import { routedFixture } from "../fixtures/single-routing.ts";
import { openSettingsSection, waitForWorkspace } from "./navigation.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);

function repository(directory: string, name: string, description: string) {
  const path = join(directory, name), git = (...args: string[]) => execFileSync("git", ["-C", path, "-c", "user.name=Generated", "-c", "user.email=generated@example.com", ...args], { stdio: "ignore" });
  mkdirSync(path); writeFileSync(join(path, "package.json"), JSON.stringify({ name, description }));
  git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-q", "-m", "Generated"); return path;
}

test("one chat hands a message to a project, answers its task, lists projects, and gives the standard view back with every chat", async () => {
  test.setTimeout(90_000);
  const fixture = await routedFixture({ configured: false, legacy: false, toolInput: true }), { sdk } = fixture;
  await sdk.projects.add(repository(fixture.directory, "generated-app", "A generated mobile app"));
  let routed = false;
  const answer = (request: Record<string, any>) => {
    const text = JSON.stringify(request.messages), last = request.messages.at(-1);
    if (request.tools?.some((tool: any) => tool.function?.name === "route_work") && last.role !== "tool" && !routed) { routed = true; return { tool: { name: "route_work", args: { routes: [{ action: "start", project: "generated-app", title: "Add a menu", task: "Add a menu to the app." }] } } }; }
    return { text: /complexity/.test(text) && !request.tools ? JSON.stringify({ pattern: "single", modelId: fixture.modelId, complexity: "simple", confidence: 0.95, reason: "Generated" }) : text.includes("Generated follow-up") ? "Generated: it is blue now." : text.includes("moguri-single-chat") ? "Generated: the menu is there." : "Handed over." };
  };
  fixture.options.respond = answer as never; fixture.solverOptions.respond = answer as never;
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(fixture.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  const shot = async (page: import("@playwright/test").Page, name: string) => { if (process.env.MOGURI_SHOTS) await page.screenshot({ path: join(process.env.MOGURI_SHOTS, `${name}.png`) }); };
  try {
    const page = await app.firstWindow(), errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message)); await waitForWorkspace(page);
    const chat = page.getByRole("region", { name: "One chat", exact: true }), sidebar = page.locator("#project-navigation"), card = chat.getByRole("article", { name: "Task Add a menu", exact: true });
    await expect(chat).toHaveCount(0);
    await openSettingsSection(page, "Experimental");
    const toggle = page.getByRole("switch", { name: "One chat", exact: true });
    await expect(toggle).not.toBeChecked(); await expect(page.getByText(/any imported project without asking you first/)).toBeVisible();
    await toggle.click(); await expect.poll(() => fixture.service.controller.snapshot().settings.values.experiments?.oneChat).toBe(true);
    await page.getByRole("button", { name: "Back to session", exact: true }).click();
    await expect(chat).toBeVisible(); await expect(sidebar).toBeHidden(); await expect(page.locator(".panel-rail")).toBeHidden();
    await chat.getByRole("group", { name: "Suggestions", exact: true }).getByRole("button").first().click();
    const box = chat.getByRole("textbox", { name: "Message", exact: true }); await expect(box).not.toHaveValue("");
    expect(fixture.service.controller.snapshot().oneChat.sessionId, "a suggestion starts nothing").toBeNull();
    await box.fill("/model"); await expect(chat.getByText(/^\/model does not work in one chat\./)).toBeVisible(); await expect(chat.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
    await box.fill("/rev"); const commands = chat.getByRole("listbox", { name: "Slash commands", exact: true });
    await expect(commands.getByRole("option")).toHaveCount(1); await shot(page, "one-chat-commands"); await box.press("Enter"); await expect(box).toHaveValue("/review "); await expect(commands).toHaveCount(0);
    await box.fill("Please add a menu to my mobile app"); await shot(page, "one-chat-empty");
    const notes = join(fixture.directory, "generated-menu.txt"); writeFileSync(notes, "Generated menu notes.");
    await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }); }, notes);
    const attach = async () => { await chat.getByRole("button", { name: "Attach", exact: true }).click(); await page.getByRole("button", { name: /^Local file/ }).click(); };
    const files = chat.locator(".one-chat-footer .attachment-list");
    await attach(); await expect(files).toContainText("generated-menu.txt"); await expect(box, "opening the chat keeps what was typed").toHaveValue("Please add a menu to my mobile app");
    await files.getByRole("button", { name: /^Remove/ }).click(); await expect(files).toHaveCount(0);
    await attach(); await expect(files).toContainText("generated-menu.txt"); await shot(page, "one-chat-file"); await box.press("Enter");
    await expect(files).toHaveCount(0); await expect(box).toHaveValue("");
    await expect(card).toContainText("Generated: the menu is there.", { timeout: 60_000 }); await expect(card).toHaveAttribute("data-state", "done");
    await expect(chat.locator(".one-chat-user")).toContainText("generated-menu.txt");
    const task = fixture.service.controller.snapshot().oneChat.tasks[0]!, started = fixture.service.controller.snapshot().sessions.find((session) => session.id === task.sessionId)!;
    expect(started.messages.find((message) => message.role === "user")?.attachments?.map((attachment) => attachment.path).join()).toContain("generated-menu.txt");
    await expect(chat).not.toContainText("Handed over."); await shot(page, "one-chat");

    await card.getByRole("button", { name: "Reply", exact: true }).click();
    await card.getByRole("textbox", { name: "Reply to Add a menu", exact: true }).fill("Generated follow-up: make it blue"); await card.getByRole("button", { name: "Send reply", exact: true }).click();
    await expect(card).toContainText("Generated: it is blue now.", { timeout: 60_000 });
    expect(fixture.service.controller.snapshot().oneChat.tasks).toHaveLength(1);
    await card.getByRole("button", { name: "Wrong project", exact: true }).click(); await expect(box).toHaveValue('"Add a menu" was the wrong project. The right one is ');

    await chat.getByRole("button", { name: "Projects", exact: true }).click(); await chat.getByRole("button", { name: /generated-app/ }).click();
    await expect(chat.getByRole("region", { name: "generated-app chat", exact: true }).getByRole("article", { name: "Task Add a menu", exact: true })).toBeVisible();
    await chat.getByRole("button", { name: "Inbox", exact: true }).click();
    await expect(chat.getByRole("region", { name: "GitHub inbox", exact: true })).toContainText(/could not be read|Nothing is open/); await shot(page, "one-chat-inbox");
    await chat.getByRole("button", { name: "Settings", exact: true }).click(); await expect(page.getByRole("button", { name: "Back to session", exact: true })).toBeVisible(); await expect(sidebar).toBeHidden();
    await page.getByRole("button", { name: "Back to session", exact: true }).click();
    await chat.getByRole("button", { name: "Standard view", exact: true }).click();
    await expect(chat).toHaveCount(0); await expect(sidebar).toBeVisible(); await expect(sidebar).toContainText("Add a menu");
    expect(errors).toEqual([]);
  } finally { await app.close(); await fixture.close(); }
});
