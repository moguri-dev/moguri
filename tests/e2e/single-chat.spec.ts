import { _electron as electron, expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MoguriSdk } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";
import { ciTime } from "../fixtures/time-scale.ts";

const require = createRequire(import.meta.url), artifacts = join(process.cwd(), "test-results", "single-chat");
const launch = (directory: string) => electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"),
  args: process.env.MOGURI_TEST_APP ? [] : ["."], env: { ...process.env, MOGURI_STATE_DIR: join(directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
test.skip(!desktopHost, DESKTOP_HOST_REASON);

type ModelRequest = { messages: { role: string; content: unknown }[]; tools?: { function?: { name: string } }[] };
/** The router obeys "CALL {routes}"; an agent asks to run a command on "APPROVE" and otherwise reports. */
function respond(raw: Record<string, unknown>) {
  const { messages, tools } = raw as ModelRequest, latest = messages.slice(messages.findLastIndex((message) => message.role === "assistant") + 1);
  const text = latest.map(({ content }) => typeof content === "string" ? content : JSON.stringify(content)).join("\n"), router = tools?.some((tool) => tool.function?.name === "route_work");
  if (latest.some((message) => message.role === "tool")) return { text: router ? "Generated router note." : "Generated report after the command." };
  if (router) {
    const call = /CALL (\[.*?\])(?:\n|$)/.exec(text);
    return call ? { tool: { name: "route_work", args: { routes: JSON.parse(call[1]!) as unknown } } } : { text: "Which project do you mean?" };
  }
  return /APPROVE/.test(text) ? { tool: { name: "run_command", args: { command: "echo generated", timeoutMs: 5000 } } } : { text: "Generated report: the total is there." };
}
const say = async (page: Page, words: string, routes?: unknown[]) => {
  const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
  await prompt.fill(routes ? `${words} CALL ${JSON.stringify(routes)}` : words); await prompt.press("Enter");
};

test("single chat hides projects and sessions, shows each agent's last reply, and leaves ordinary chats behind", async () => {
  test.setTimeout(ciTime(90_000));
  await mkdir(artifacts, { recursive: true });
  const fixture = await setupFixture({ respond }), sdk = await new MoguriSdk(fixture.service.connection).ready(), state = () => sdk.getState().snapshot!;
  const path = join(fixture.directory, "generated-shop"); await mkdir(path); await writeFile(join(path, "README.md"), "# generated-shop\n\nSells generated goods.\n");
  const project = (await sdk.projects.add(path)).id!, settings = sdk.settings.get()!;
  await sdk.settings.update({ ...settings.values, startup: { ...settings.values.startup, global: { modelId: fixture.modelId, autonomy: "Manual" } } }, settings.revision);
  const app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("navigation", { name: "Settings categories" }).getByRole("button", { name: "Experimental", exact: true }).click();
    const toggle = page.getByRole("switch", { name: "Single chat", exact: true });
    await expect(toggle).not.toBeChecked();
    await toggle.click(); await expect(toggle).toBeChecked();
    await expect.poll(() => state().settings.values.experiments?.singleChat).toBe(true);
    await page.getByRole("button", { name: "Back to session", exact: true }).click();

    await expect(page.getByRole("heading", { name: "What do you want done?" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Projects and sessions" })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Sidebar panels" })).toHaveCount(0);
    await expect(page.getByRole("complementary", { name: "Open pull requests" })).toContainText("Pull requests your agents open appear here.");
    await page.screenshot({ path: join(artifacts, "empty.png") });

    await say(page, "Do it.");
    await expect(page.getByRole("article", { name: "Moguri", exact: true })).toContainText("Which project do you mean?");
    await say(page, "Show a generated total.", [{ action: "start", project, title: "Show the total", task: "Show the total." }]);
    const card = page.getByRole("article", { name: "Task: Show the total", exact: true });
    await expect(card).toContainText("Generated report: the total is there."); await expect(card).toContainText("Done"); await expect(card).toContainText("generated-shop");
    await expect(page.getByText("Generated router note.")).toHaveCount(0);

    await say(page, "Check it.", [{ action: "start", project, title: "Check the shop", task: "APPROVE" }]);
    const second = page.getByRole("article", { name: "Task: Check the shop", exact: true });
    await expect(second).toContainText("Needs you");
    await second.getByRole("button", { name: "Approve this action", exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(artifacts, "approval.png") });
    await second.getByRole("button", { name: "Approve this action", exact: true }).click();
    await expect(second).toContainText("Generated report after the command.");

    await card.getByRole("button", { name: "Reply to Show the total", exact: true }).click();
    await card.getByRole("textbox").fill("Make it bold, please."); await card.getByRole("textbox").press("Enter");
    await expect(page.getByRole("article", { name: "Your message", exact: true }).filter({ hasText: "Make it bold, please." })).toBeVisible();
    await expect(card).toContainText("Done"); await expect(card.getByRole("textbox")).toHaveCount(0);
    await page.screenshot({ path: join(artifacts, "tasks.png") });

    await card.getByRole("button", { name: "Wrong project: Show the total", exact: true }).click();
    const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
    await expect(prompt).toHaveValue('"Show the total" is in the wrong project. It belongs in '); await expect(prompt).toBeFocused();
    await prompt.fill("");

    await page.setViewportSize({ width: 620, height: 700 });
    await expect(page.getByRole("complementary", { name: "Open pull requests" })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: join(artifacts, "narrow.png") });
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("navigation", { name: "Settings categories" }).getByRole("button", { name: "Experimental", exact: true }).click();
    await toggle.click(); await expect(toggle).not.toBeChecked();
    await page.getByRole("button", { name: "Back to session", exact: true }).click();
    for (const title of ["Show the total", "Check the shop", "Single chat"]) await expect(page.getByRole("navigation", { name: "Projects and sessions" }).getByRole("button", { name: title, exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Show the total", exact: true }).click();
    await expect(page.getByRole("log", { name: "Session transcript" })).toContainText("Make it bold, please.");
  } finally { await app.close(); sdk.disconnect(); await fixture.close(); }
});
