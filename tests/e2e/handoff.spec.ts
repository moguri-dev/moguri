import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setupFixture } from "../fixture.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";
import { waitForWorkspace } from "./navigation.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);

test("a second opinion shows and sends the edited note, its advice returns to the asking chat, and a handoff marks both chats", async () => {
  const fixture = await setupFixture({ responseMode: "text", maxOutputTokens: 128, replyText: "Generated reply." });
  await fixture.configure(); await fixture.send("Generated original goal."); await fixture.terminal();
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(fixture.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  try {
    const page = await app.firstWindow(), shell = page.locator(".app-shell"); await waitForWorkspace(page);
    await expect(shell).toHaveAttribute("data-session-id", fixture.sessionId);
    const open = page.getByRole("button", { name: "Hand off or ask for a second opinion", exact: true }), dialog = page.getByRole("dialog", { name: "Hand off", exact: true }), notice = page.getByRole("note", { name: "Handoff", exact: true });
    await open.click();
    const note = dialog.getByRole("textbox", { name: "What it is told", exact: true });
    await expect(note).toHaveValue(/Generated original goal\./);
    await dialog.getByRole("button", { name: "Second opinion", exact: true }).click();
    await expect(note).toHaveValue(/## Question/);
    await note.fill(`${await note.inputValue()}\n\nGenerated extra question.`);
    await dialog.getByRole("combobox", { name: "Who to ask", exact: true }).selectOption(fixture.modelId);
    if (process.env.MOGURI_SHOTS) await page.screenshot({ path: join(process.env.MOGURI_SHOTS, "handoff.png") });
    await dialog.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(notice).toContainText("Second opinion for");
    const advisor = fixture.service.controller.snapshot().sessions.find((session) => session.handoffFrom?.kind === "advice")!;
    await expect(shell).toHaveAttribute("data-session-id", advisor.id);
    await expect.poll(() => JSON.stringify(fixture.requests)).toContain("Generated extra question.");
    await notice.getByRole("button", { name: "Send advice to that chat", exact: true }).click();
    await expect(shell).toHaveAttribute("data-session-id", fixture.sessionId);
    await expect.poll(() => fixture.session().messages.some((message) => message.role === "user" && message.text.startsWith("Second opinion from"))).toBe(true);
    await expect.poll(() => fixture.session().turnId).toBeNull();

    await open.click();
    await dialog.getByRole("combobox", { name: "Who continues", exact: true }).selectOption(fixture.modelId);
    await dialog.getByRole("button", { name: "Hand off", exact: true }).last().click();
    await expect(notice).toContainText("Took over from");
    await notice.getByRole("button").first().click();
    await expect(notice).toContainText("continues this task.");
  } finally { await app.close(); await fixture.close(); }
});
