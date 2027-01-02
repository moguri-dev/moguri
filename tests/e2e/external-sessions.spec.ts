import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { execFileSync, spawn } from "node:child_process";
import { appendFile, chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MoguriSdk } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";
import { waitForWorkspace } from "./navigation.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { DESKTOP_HOST_REASON, desktopHost } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);
test.skip(process.platform === "win32", "The generated Claude Code stand-in is a script with a shebang.");

const NATIVE_ID = "0d1f6f3a-7c1e-4b55-9d0a-5f3b2a9c4e10", IDLE_ID = "1e2f7a4b-8d2f-4c66-8e1b-6a4c3b0d5f21";
const freePort = () => new Promise<number>((resolve, reject) => { const server = createServer(); server.once("error", reject);
  server.listen(0, "127.0.0.1", () => { const address = server.address(); server.close(() => typeof address === "object" && address ? resolve(address.port) : reject(new Error("No free port."))); }); });

const at = (second: number) => new Date(Date.UTC(2030, 0, 1, 10, 0, second)).toISOString();
const said = (uuid: string, text: string, second: number) => ({ type: "user", uuid, timestamp: at(second), message: { role: "user", content: text } });
const answered = (uuid: string, content: unknown[], second: number) => ({ type: "assistant", uuid, timestamp: at(second), gitBranch: "feat/generated", message: { id: `msg-${uuid}`, role: "assistant", model: "claude-generated-1", content,
  usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 } } });
const jsonl = (entries: unknown[]) => entries.map((entry) => `${JSON.stringify(entry)}\n`).join("");

test("external Claude Code sessions: hook consent shows the exact change, the sidebar lists them, the transcript reads as a chat with its side panels, a permission request is answered, a message is sent and withdrawn, an idle session is woken, and turning off removes the hook", async () => {
  test.setTimeout(ciTime(120_000));
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "moguri-generated-external-"))), home = join(scratch, "home"), cwd = join(scratch, "generated-work"), claude = join(scratch, "claude"), calls = join(scratch, "calls.log");
  const transcripts = join(home, ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-")), transcript = join(transcripts, `${NATIVE_ID}.jsonl`);
  await mkdir(transcripts, { recursive: true }); await mkdir(cwd);
  execFileSync("git", ["init", "--quiet", "--initial-branch=main", cwd]); await writeFile(join(cwd, "parser.ts"), "export const generated = true;\n");
  await writeFile(transcript, jsonl([
    said("u1", "Fix the **generated** parser", 1),
    answered("a1", [{ type: "thinking", thinking: "Generated thought" }, { type: "text", text: "Reading the parser:\n\n- one\n- two" }, { type: "tool_use", id: "c1", name: "Read", input: { file_path: join(cwd, "parser.ts") } }], 2),
    { ...said("r1", "", 3), message: { role: "user", content: [{ type: "tool_result", tool_use_id: "c1", content: "export const generated = true;" }] } },
    answered("a2", [{ type: "tool_use", id: "c2", name: "TodoWrite", input: { todos: [{ content: "Generated first task", status: "completed" }, { content: "Generated second task", status: "in_progress" }] } }], 4),
    { type: "pr-link", timestamp: at(4), prUrl: "https://github.com/generated-owner/fixture/pull/7" },
    said("u2", "And the docs", 5),
    answered("a3", [{ type: "tool_use", id: "c3", name: "Bash", input: { command: "npm run generated-docs" } }], 6),
  ]));
  // The user's own settings: they must survive the install and the removal untouched.
  await writeFile(join(home, ".claude", "settings.json"), `${JSON.stringify({ model: "generated-own-setting" }, null, 2)}\n`);
  // A stand-in for the Claude Code CLI: it lists one background session and accepts a stop.
  await writeFile(claude, `#!/usr/bin/env node
const args = process.argv.slice(2);
require("node:fs").appendFileSync(${JSON.stringify(calls)}, args.join(" ") + "\\n");
const started = ${JSON.stringify(join(scratch, "started.json"))}, fs = require("node:fs");
if (args[0] === "--bg") {
  if (args[1].includes("refused")) { process.stderr.write("generated: Workspace not trusted\\n"); process.exit(1); }
  fs.writeFileSync(started, JSON.stringify([{ kind: "background", cwd: process.cwd(), id: "9ab01c2d", sessionId: "3a4b9c6d-0f41-4e88-8a3d-8c6e5d2f7143", name: args[1], state: "working", status: "busy", startedAt: 1790000000003 }]));
  process.stdout.write("backgrounded · 9ab01c2d\\n");
}
if (args[0] === "agents") process.stdout.write(JSON.stringify([...(fs.existsSync(started) ? JSON.parse(fs.readFileSync(started, "utf8")) : []), { kind: "background", cwd: ${JSON.stringify(cwd)}, id: "gen12345", sessionId: "${NATIVE_ID}", name: "Generated external work", state: "working", status: "busy", startedAt: 1790000000000 },
  { kind: "interactive", cwd: ${JSON.stringify(cwd)}, sessionId: "${IDLE_ID}", name: "Generated idle terminal", status: "idle", startedAt: 1790000000001 },
  { kind: "background", cwd: ${JSON.stringify(cwd)}, id: "gen67890", sessionId: "2f3a8b5c-9e30-4d77-9f2c-7b5d4c1e6032", name: "Generated finished work", state: "done", startedAt: 1790000000002 }]));
`);
  await chmod(claude, 0o755);
  const port = await freePort();
  const github = async (input: unknown) => String(input).endsWith("repos/generated-owner/fixture/pulls/7") ? Response.json({ number: 7, html_url: "https://github.com/generated-owner/fixture/pull/7", title: "Generated external pull request",
    body: "Generated body", state: "open", draft: true, merged: false, merged_at: null, user: { login: "generated-user" }, updated_at: at(4), additions: 12, deletions: 3, changed_files: 2, comments: 0, labels: [], head: { sha: "a".repeat(40), ref: "feat/generated" }, base: { ref: "main" } }) :
    Response.json({ total_count: 0, check_runs: [], statuses: [] });
  const f = await setupFixture({ platform: { integrations: { fetch: github, githubCliRead: async (endpoint) => (await github(`https://api.github.com/${endpoint}`)).json() }, external: { home, managedSettingsDir: null, claude: { executable: claude }, pollMs: { fast: 300, slow: 300 } } } }), sdk = await new MoguriSdk(f.service.connection).ready();
  const first = sdk.settings.get()!;
  await sdk.settings.update({ ...first.values, externalSessions: { enabled: false, hookPort: port } }, first.revision);
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(f.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  const settingsFile = () => readFile(join(home, ".claude", "settings.json"), "utf8");
  try {
    const page = await app.firstWindow(), errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
    await waitForWorkspace(page);
    const group = page.getByRole("region", { name: "External sessions", exact: true });
    await expect(group).toHaveCount(0);

    // Off by default; the switch starts the watcher only.
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("navigation", { name: "Settings categories", exact: true }).getByRole("button", { name: "Models", exact: true }).click();
    const settings = page.getByRole("region", { name: "Claude Code sessions outside Moguri", exact: true }), watch = settings.getByRole("switch", { name: "Watch Claude Code sessions started outside Moguri", exact: true });
    await expect(watch).not.toBeChecked();
    await expect(settings.getByRole("status", { name: "External sessions status", exact: true })).toHaveText("Off. No process is started and nothing listens.");
    await watch.click();
    await expect.poll(() => sdk.settings.get()!.values.externalSessions?.enabled).toBe(true);
    await expect(settings.getByRole("status", { name: "External sessions status", exact: true })).toContainText("The hook is not installed");
    expect(await settingsFile()).not.toContain("/v1/external/hooks/");

    // The hook: the exact diff first, nothing written before the confirmation.
    await settings.getByRole("button", { name: "Review and install the hook…", exact: true }).click();
    const consent = page.getByRole("dialog", { name: "Install the Claude Code hook", exact: true });
    await expect(consent).toContainText(join(home, ".claude", "settings.json"));
    await expect(consent).toContainText(`127.0.0.1:${port}`);
    const change = consent.getByRole("region", { name: "Exact change to your Claude Code settings", exact: true });
    await expect(change).toContainText(`/v1/external/hooks/PermissionRequest`);
    expect(await settingsFile()).not.toContain("/v1/external/hooks/");
    await consent.getByRole("button", { name: "Install this hook", exact: true }).click();
    await expect(consent).toHaveCount(0);
    await expect.poll(() => sdk.getState().snapshot!.external?.hooks?.installed).toBe(true);
    const written = JSON.parse(await settingsFile()) as { model: string; hooks: Record<string, { hooks: { url: string; headers: Record<string, string> }[] }[]> };
    expect(written.model).toBe("generated-own-setting");
    const handler = written.hooks.PermissionRequest!.flatMap((entry) => entry.hooks).find((entry) => entry.url.includes(`:${port}/v1/external/hooks/`))!;
    await expect(settings.getByRole("status", { name: "External sessions status", exact: true })).toContainText(`The hook is installed and Moguri listens on port ${port}.`);

    // The sidebar lists the session with its status; its view says Moguri does not own it.
    await page.getByRole("button", { name: "Back to session", exact: true }).click();
    const row = group.getByRole("button", { name: /Generated external work/ });
    await expect(row).toContainText("working");
    // A finished session is hidden until asked for; search, filters and order work like the chat list's.
    const names = group.locator("[data-external-session-id] .session-link-text > span"), finished = group.getByRole("button", { name: /Generated finished work/ });
    await expect(names).toHaveText(["Generated external work", "Generated idle terminal"]); await expect(group.getByRole("status")).toContainText("1 more hidden");
    await group.getByRole("button", { name: "Filter external sessions", exact: true }).click();
    const filters = page.getByRole("menu", { name: "External session filters", exact: true });
    await expect(filters.getByRole("menuitemcheckbox", { checked: true })).toHaveText(["Working", "Waiting for you", "Idle"]);
    await mkdir(".moguri/artifacts", { recursive: true }); await page.screenshot({ path: ".moguri/artifacts/external-session-filters.png" });
    await filters.getByRole("menuitemcheckbox", { name: "Done", exact: true }).click();
    await expect(finished).toBeVisible();
    await group.getByRole("button", { name: "Order external sessions", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "Name", exact: true }).click();
    await expect(names).toHaveText(["Generated external work", "Generated finished work", "Generated idle terminal"]);
    await group.getByRole("button", { name: "Search external sessions", exact: true }).click();
    await group.getByRole("searchbox", { name: "Find external sessions", exact: true }).fill("finished");
    await expect(names).toHaveText(["Generated finished work"]);
    await group.getByRole("button", { name: "Search external sessions", exact: true }).click();
    await group.getByRole("button", { name: "Reset external session filters and ordering", exact: true }).click();
    await expect(finished).toHaveCount(0);
    await row.click();
    await expect(page.locator(".session-link.selected")).toHaveCount(1);
    const view = page.getByRole("main"), chat = view.getByRole("log", { name: "Transcript of Generated external work", exact: true });
    await expect(row.locator('[data-provider-logo="claude"]')).toBeVisible();
    await expect(view.getByRole("heading", { name: "Generated external work", exact: true })).toBeVisible();
    await expect(view).toContainText("Moguri watches this session but does not own it: no budget, cap or Moguri approval rule applies to it.");

    // The transcript reads as a chat: Markdown, thoughts, tool calls with their result, and what runs now.
    await expect(chat.getByRole("article", { name: "User prompt", exact: true })).toHaveCount(2);
    await expect(chat.locator(".message.user strong").getByText("generated", { exact: true })).toBeVisible();
    await expect(chat.locator(".message.assistant li")).toHaveCount(2);
    const read = chat.locator('[data-activity-id="c1"]');
    await expect(read).toContainText("Read file"); await expect(read).toContainText("parser.ts");
    await read.locator("summary").click();
    await expect(read.getByRole("region", { name: "Operation result", exact: true })).toContainText("export const generated = true;");
    await chat.locator('[data-kind="thought"] summary').click();
    await expect(chat.locator('[data-kind="thought"]')).toContainText("Generated thought");
    await expect(chat.locator(".current-activity")).toContainText("npm run generated-docs");
    await chat.getByRole("button", { name: "Turn information", exact: true }).click();
    await expect(chat.getByRole("region", { name: "Turn information", exact: true })).toContainText("claude-generated-1");
    // It follows the session.
    await appendFile(transcript, jsonl([{ ...said("r3", "", 7), message: { role: "user", content: [{ type: "tool_result", tool_use_id: "c3", content: "generated", is_error: true }] } }, answered("a4", [{ type: "text", text: "The generated docs failed." }], 8)]));
    await expect(chat).toContainText("The generated docs failed.", { timeout: ciTime(15_000) });
    await expect(chat.locator('[data-activity-id="c3"]')).toContainText("Failed");

    // The right sidebar shows what this session has.
    const rail = page.getByRole("navigation", { name: "Sidebar panels", exact: true }), sidebar = page.getByRole("complementary", { name: "Session sidebar", exact: true });
    await expect(rail.getByRole("button")).toHaveCount(5);
    const panel = async (name: string) => { const button = rail.getByRole("button", { name, exact: true }); if (await button.getAttribute("aria-pressed") !== "true") await button.click(); };
    // The commands Claude Code ran read like an agent's in a normal chat.
    await panel("Terminal");
    await expect(sidebar.getByRole("region", { name: "Agent harness commands", exact: true })).toContainText("npm run generated-docs");
    await expect(sidebar).toContainText("Claude Code ran these commands outside Moguri");
    await panel("Insights");
    await expect(sidebar).toContainText(cwd); await expect(sidebar).toContainText("feat/generated"); await expect(sidebar).toContainText("claude-generated-1");
    await panel("Plan");
    await expect(sidebar.getByRole("checkbox", { name: "Generated first task", exact: true })).toBeChecked();
    await expect(sidebar.getByRole("checkbox", { name: "Generated second task", exact: true })).not.toBeChecked();
    await panel("Files");
    await sidebar.getByRole("button", { name: "parser.ts", exact: true }).click();
    await expect(sidebar).toContainText("export const generated = true;");
    await panel("Code change");
    await expect(sidebar.getByRole("region", { name: "Changed files", exact: true })).toContainText("parser.ts");
    const linkedPull = sidebar.getByRole("article", { name: "Pull request generated-owner/fixture#7", exact: true });
    await expect(linkedPull).toContainText("Generated external pull request"); await expect(linkedPull).toContainText("Draft"); await expect(linkedPull).toContainText("+12");
    await expect(linkedPull.getByRole("button", { name: "Open on GitHub", exact: true })).toBeVisible();
    await expect(chat).toBeVisible();

    // Take over needs an idle session: disabled with the SDK's reason while it works.
    const takeOver = view.getByRole("button", { name: "Take over into a Moguri chat", exact: true });
    await expect(takeOver).toBeDisabled(); await expect(takeOver).toHaveAttribute("title", /.+/);

    // A message to a working session waits for its current step, and can be withdrawn.
    await view.getByRole("textbox", { name: "Message to Claude Code", exact: true }).fill("Generated note for Claude.");
    await view.getByRole("button", { name: "Send message", exact: true }).click();
    const queued = view.getByRole("region", { name: "Waiting messages", exact: true });
    await expect(queued).toContainText("Generated note for Claude.");
    await queued.getByRole("button", { name: "Withdraw waiting message 1", exact: true }).click();
    await expect(queued).toHaveCount(0);

    // An idle terminal session wakes with the message: the installed hook's own command hands it to Claude Code and exits with 2.
    await group.getByRole("button", { name: /Generated idle terminal/ }).click();
    await expect(view.getByRole("textbox", { name: "Message to Claude Code", exact: true })).toHaveAttribute("placeholder", /^Moguri can't wake this session yet\./);
    await view.getByRole("textbox", { name: "Message to Claude Code", exact: true }).fill("Generated wake-up.");
    await view.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(queued).toContainText("Generated wake-up.");
    const wake = (JSON.parse(await settingsFile()) as { hooks: { Stop: { hooks: { type: string; command?: string }[] }[] } }).hooks.Stop.flatMap((entry) => entry.hooks).find((entry) => entry.type === "command")!;
    const woken = await new Promise<{ code: number | null; stderr: string }>((resolve, reject) => {
      const child = spawn("sh", ["-c", wake.command!], { env: { PATH: process.env.PATH }, stdio: ["pipe", "ignore", "pipe"], timeout: ciTime(20_000) });
      let stderr = "";
      child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
      child.once("error", reject).once("close", (code) => resolve({ code, stderr }));
      child.stdin.end(JSON.stringify({ hook_event_name: "Stop", session_id: IDLE_ID, cwd }));
    });
    expect(woken.code).toBe(2); expect(woken.stderr).toContain("Generated wake-up.");
    await expect(queued).toHaveCount(0);
    await group.getByRole("button", { name: /Generated external work/ }).click();

    // A permission request waits for the user's own answer and is written to the one hook call that asked.
    const asked = fetch(handler.url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: handler.headers.Authorization! },
      body: JSON.stringify({ hook_event_name: "PermissionRequest", session_id: NATIVE_ID, cwd, tool_name: "Bash", tool_input: { command: "generated-command --dry-run" } }) }).then(async (response) => ({ status: response.status, body: await response.json() as unknown }));
    const card = view.getByRole("region", { name: "Permission request from Generated external work", exact: true });
    await expect(card).toContainText("Claude Code asks to use Bash"); await expect(card).toContainText("generated-command --dry-run");
    await expect(card).toContainText("Only you answer this. Moguri's approval rules, Autopilot and Kupo never do.");
    await expect(group.getByRole("button", { name: /Generated external work/ })).toContainText("Needs your answer");
    // The Inbox shows the same request.
    await page.getByRole("navigation", { name: "Profile resources", exact: true }).getByRole("button", { name: "Inbox", exact: true }).click();
    const inbox = page.getByRole("region", { name: "Claude Code requests", exact: true });
    await expect(inbox.getByRole("heading", { name: "Claude Code is waiting for you (1)", exact: true })).toBeVisible();
    await inbox.getByRole("button", { name: "Allow this call", exact: true }).click();
    expect(await asked).toEqual({ status: 200, body: { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } } });
    await expect(inbox).toHaveCount(0);

    // Questions get a box with the offered answers. One question is answered by its button, in the Inbox too.
    const ask = (questions: unknown[]) => fetch(handler.url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: handler.headers.Authorization! },
      body: JSON.stringify({ hook_event_name: "PermissionRequest", session_id: NATIVE_ID, cwd, tool_name: "AskUserQuestion", tool_input: { questions } }) }).then(async (response) => (await response.json() as { hookSpecificOutput: { decision: { behavior: string; updatedInput?: { answers: unknown } } } }).hookSpecificOutput.decision);
    const colour = { question: "Generated colour?", header: "Look", multiSelect: false, options: [{ label: "Red", description: "Generated warm" }, { label: "Blue", description: "" }] };
    const parts = { question: "Generated parts?", header: "Scope", multiSelect: true, options: [{ label: "Parser", description: "" }, { label: "Docs", description: "" }] };
    const single = ask([colour]), inboxBox = inbox.getByRole("region", { name: "Questions from Generated external work", exact: true });
    await inboxBox.getByRole("button", { name: /Blue/ }).click();
    expect(await single).toMatchObject({ behavior: "allow", updatedInput: { answers: { "Generated colour?": "Blue" } } });
    await expect(inbox).toHaveCount(0);
    await group.getByRole("button", { name: /Generated external work/ }).click();
    const both = ask([colour, parts]), box = view.getByRole("region", { name: "Questions from Generated external work", exact: true });
    await expect(box.getByRole("button", { name: "Send answers", exact: true })).toBeDisabled();
    await box.getByRole("button", { name: /Red/ }).click(); await box.getByRole("button", { name: /Docs/ }).click(); await box.getByRole("button", { name: /Parser/ }).click();
    await box.getByRole("textbox", { name: "Your own answer to: Generated parts?", exact: true }).fill("Generated tests");
    await page.screenshot({ path: ".moguri/artifacts/external-question.png" });
    await box.getByRole("button", { name: "Send answers", exact: true }).click();
    expect(await both).toMatchObject({ behavior: "allow", updatedInput: { answers: { "Generated colour?": "Red", "Generated parts?": "Parser, Docs, Generated tests" } } });
    await expect(box).toHaveCount(0);
    const declined = ask([colour]);
    await box.getByRole("button", { name: "Don't answer", exact: true }).click();
    expect((await declined).behavior).toBe("deny");

    // Following is off until the user asks for it.
    const follow = view.getByRole("button", { name: "Follow", exact: true });
    await expect(follow).toHaveAttribute("aria-pressed", "false"); await follow.click();
    await expect(view.getByRole("button", { name: "Following", exact: true })).toHaveAttribute("aria-pressed", "true");
    await view.getByRole("button", { name: "Following", exact: true }).click(); await expect(follow).toBeVisible();

    // Stop is possible for a background session and runs Claude Code's own command.
    await group.getByRole("button", { name: /Generated external work/ }).click();
    await view.getByRole("button", { name: "Stop session", exact: true }).click();
    await expect(view.getByRole("status", { name: "External session status", exact: true })).toHaveText("Claude Code was asked to stop this session.");
    await expect.poll(async () => (await readFile(calls, "utf8")).split("\n")).toContain("stop gen12345");

    // A new session starts in Claude Code itself, in the project's folder, and opens. A refusal keeps the text.
    await group.getByRole("button", { name: "New Claude Code session", exact: true }).click();
    const fresh = page.getByRole("dialog", { name: "New Claude Code session", exact: true }), task = fresh.getByRole("textbox", { name: "What should Claude do?", exact: true });
    await expect(fresh.getByRole("button", { name: "Start session", exact: true })).toBeDisabled();
    await task.fill("Generated refused work"); await fresh.getByRole("button", { name: "Start session", exact: true }).click();
    await expect(fresh.getByRole("alert")).toContainText("Workspace not trusted"); await expect(task).toHaveValue("Generated refused work");
    await page.screenshot({ path: ".moguri/artifacts/external-start.png" });
    await task.fill("Generated new work"); await fresh.getByRole("button", { name: "Start session", exact: true }).click();
    await expect(fresh).toHaveCount(0);
    await expect(view.getByRole("heading", { name: "Generated new work", exact: true })).toBeVisible();
    await expect(group.getByRole("button", { name: /Generated new work/ })).toHaveAttribute("aria-current", "page");
    expect((await readFile(calls, "utf8")).split("\n")).toContain("--bg Generated new work");

    // Turning the switch off removes the hook first, after showing that change too.
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("navigation", { name: "Settings categories", exact: true }).getByRole("button", { name: "Models", exact: true }).click();
    const followAll = settings.getByRole("switch", { name: "Notify my phone about all Claude Code sessions", exact: true });
    await expect(followAll).not.toBeChecked(); await followAll.click();
    await expect.poll(() => sdk.settings.get()!.values.externalSessions?.followAgents).toEqual(["claude-code"]);
    await expect(followAll).toBeEnabled(); await settings.screenshot({ path: ".moguri/artifacts/external-settings.png" });
    await followAll.click();
    await expect.poll(() => sdk.settings.get()!.values.externalSessions?.followAgents).toBe(undefined);
    await watch.click();
    const removal = page.getByRole("dialog", { name: "Remove the Claude Code hook", exact: true });
    await expect(removal).toContainText("Turning this off removes Moguri's hook from your Claude Code settings first.");
    expect(await settingsFile()).toContain("/v1/external/hooks/");
    await removal.getByRole("button", { name: "Remove this hook", exact: true }).click();
    await expect(removal).toHaveCount(0);
    await expect.poll(() => sdk.settings.get()!.values.externalSessions?.enabled).toBe(false);
    expect(JSON.parse(await settingsFile())).toEqual({ model: "generated-own-setting" });
    await expect(watch).not.toBeChecked();
    expect(errors).toEqual([]); expect(f.requests).toHaveLength(0);
  } finally { await app.close(); await f.close(); await rm(scratch, { recursive: true, force: true }); }
});
