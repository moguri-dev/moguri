import { _electron as electron, expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { MoguriSdk } from "@moguri-dev/sdk";
import { runProgram } from "@moguri-dev/sdk/testing";
import { setupFixture, waitFor } from "../fixture.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { desktopHost, DESKTOP_HOST_REASON, localRuntime, LOCAL_RUNTIME_REASON } from "../fixtures/desktop-host.ts";

test.skip(!desktopHost, DESKTOP_HOST_REASON);

const require = createRequire(import.meta.url);
const owner = "generated-owner";
const launch = (directory: string) => electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"),
  args: process.env.MOGURI_TEST_APP ? [] : ["."], env: { ...process.env, MOGURI_STATE_DIR: join(directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
const respond = (name: string, visibility = "private") => (request: Record<string, unknown>) => {
  const messages = request.messages as Record<string, unknown>[], user = messages.findLastIndex((message) => message.role === "user");
  return messages.slice(user + 1).some((message) => message.role === "tool") ? { text: "Generated repository request complete." } :
    { tool: { name: "create_repository", args: { owner, name, visibility } } };
};
/** A GitHub that exists only in this test process. Nothing leaves the machine, and Git runs without the user's configuration. */
function generatedGithub() {
  const creates: Record<string, string>[] = [], control = { git: null as string | null };
  const answer = (status: number, body: unknown) => `HTTP/2.0 ${status} Generated\ncontent-type: application/json\n\n${JSON.stringify(body)}`;
  const program: typeof runProgram = async (executable, args, request) => {
    if (executable !== "gh") {
      if (control.git && args.join(" ").startsWith(control.git)) throw new Error(`Generated ${control.git} failure.`);
      return runProgram(executable, args, { ...request, env: { ...request.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
    }
    if (args[0] === "config") return "https\n";
    const at = args.indexOf("--method"), method = args[at + 1], path = args[at + 2];
    if (path === "user") return answer(200, { login: owner });
    if (method !== "POST" || path !== "user/repos") throw new Error("The generated GitHub has no such route.");
    const fields = Object.fromEntries(args.flatMap((value, index) => ["--raw-field", "--field"].includes(args[index - 1] ?? "") ? [value.split(/=(.*)/s).slice(0, 2) as [string, string]] : []));
    creates.push(fields);
    const fullName = `${owner}/${fields.name}`;
    return answer(201, { full_name: fullName, private: fields.private === "true", html_url: `https://github.com/${fullName}`,
      clone_url: `https://github.com/${fullName}.git`, ssh_url: `git@github.com:${fullName}.git` });
  };
  return { program, creates, control };
}
/** A titled chat under the fixture's project that asked for a repository and waits for the user's approval. */
async function askingChat(title: string, name: string, prompt: string, visibility = "private", free = false) {
  const github = generatedGithub(), fixture = await setupFixture({ respond: respond(name, visibility), platform: { github: { runProgram: github.program } } });
  const sdk = await new MoguriSdk(fixture.service.connection).ready();
  try {
    const from = free ? null : fixture.session().projectId!, id = (await sdk.sessions.create(from, title, { modelId: fixture.modelId })).id!;
    const session = () => fixture.service.controller.snapshot().sessions.find((value) => value.id === id)!;
    // Automatic approvals are on, so every scenario also shows that they never skip this question.
    await sdk.command({ type: "session.autonomy", sessionId: id, expectedRevision: session().revision, autonomy: "Autopilot" });
    await sdk.command({ type: "draft.save", sessionId: id, expectedRevision: session().draft.revision, text: prompt, attachments: [] });
    await sdk.command({ type: "message.send", sessionId: id, expectedRevision: session().draft.revision, delivery: "queue" });
    await waitFor(() => session().pendingApproval, ciTime(20_000));
    return { fixture, sdk, github, id, from, session, target: join(await realpath(free ? fixture.home : fixture.directory), name), close: async () => { sdk.disconnect(); await fixture.close(); } };
  } catch (error) { sdk.disconnect(); await fixture.close(); throw error; }
}
const open = async (page: Page, title: string) => {
  await page.locator(".session-link").filter({ hasText: title }).click();
  return page.getByRole("region", { name: "Tool approval", exact: true });
};

test("a chat under a project is asked with owner, name and visibility, then moves under the new project and stays open", async () => {
  const title = "Generated bootstrap chat", { fixture, github, id, from, session, target, close } = await askingChat(title, "generated-desk-repo", "Create a new generated repository for this tool.");
  const app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow(), approval = await open(page, title);
    await expect(approval.locator(".approval-summary")).toContainText("Create private GitHub repository");
    await expect(approval.locator(".approval-subject")).toHaveText("generated-owner/generated-desk-repo");
    await expect(approval.locator(".approval-args dt")).toHaveText(["owner", "name", "visibility"]);
    await expect(approval.locator(".approval-args dd")).toHaveText([owner, "generated-desk-repo", "private"]);
    await expect(approval).toContainText("Creates a new private repository on GitHub with your GitHub CLI account.");
    await expect(approval).toContainText("This approval can't be remembered, and no autonomy level skips it.");
    await expect(approval.getByLabel("Approval scope", { exact: true })).toHaveCount(0);
    expect(github.creates).toHaveLength(0);
    expect(existsSync(target)).toBe(false);
    await page.screenshot({ path: test.info().outputPath("repository-creation-approval.png") });
    await approval.getByRole("button", { name: "Create private repository", exact: true }).click();
    const project = await waitFor(() => fixture.service.controller.snapshot().projects.find((value) => value.path === target), ciTime(20_000));
    await expect.poll(() => session().projectId, { timeout: ciTime(20_000) }).toBe(project.id);
    expect(github.creates).toEqual([{ name: "generated-desk-repo", private: "true" }]);
    expect(execFileSync("git", ["-C", target, "config", "--get", "remote.origin.url"], { encoding: "utf8" }).trim()).toBe("https://github.com/generated-owner/generated-desk-repo.git");
    // The chat the user is looking at stays open, now listed under its new project, and says where it went.
    const previous = fixture.service.controller.snapshot().projects.find((value) => value.id === from)!;
    await expect(page.getByRole("region", { name: `Project ${project.name}`, exact: true }).getByRole("button", { name: title, exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: `Project ${previous.name}`, exact: true }).getByRole("button", { name: title, exact: true })).toHaveCount(0);
    await expect(page.locator(".message.notice").filter({ hasText: `Moved to project ${project.name}. Project ${previous.name}, its branch and its worktree were left as they are.` })).toBeVisible();
    await expect(page.locator(".message.user").filter({ hasText: "Create a new generated repository for this tool." })).toBeVisible();
    await expect(page.getByRole("region", { name: "New repository request", exact: true })).toHaveCount(0);
    expect(session().id).toBe(id);
    await page.screenshot({ path: test.info().outputPath("repository-creation-moved.png") });
  } finally { await app.close(); await close(); }
});

test("a free chat leaves Chats and is listed under the project of the repository it created", async () => {
  test.skip(!localRuntime, LOCAL_RUNTIME_REASON);
  const title = "Generated free bootstrap chat", { fixture, github, session, target, close } = await askingChat(title, "generated-home-repo", "Create a new generated repository from this free chat.", "private", true);
  const app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow(), approval = await open(page, title);
    await expect(approval.locator(".approval-subject")).toHaveText("generated-owner/generated-home-repo");
    await approval.getByRole("button", { name: "Create private repository", exact: true }).click();
    const project = await waitFor(() => fixture.service.controller.snapshot().projects.find((value) => value.path === target), ciTime(20_000));
    await expect.poll(() => session().projectId, { timeout: ciTime(20_000) }).toBe(project.id);
    await expect(page.getByRole("region", { name: `Project ${project.name}`, exact: true }).getByRole("button", { name: title, exact: true })).toBeVisible();
    await expect(page.locator(".message.notice").filter({ hasText: /^.*Moved to project generated-home-repo\.$/ })).toBeVisible();
    expect([github.creates.length, session().homeRoot]).toEqual([1, undefined]);
  } finally { await app.close(); await close(); }
});

test("a public repository is named as public before it is created, and denying creates nothing", async () => {
  const title = "Generated public chat", { fixture, github, from, session, target, close } = await askingChat(title, "generated-open-repo", "Create a new public generated repository.", "public");
  const app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow(), approval = await open(page, title);
    await expect(approval.locator(".approval-summary")).toContainText("Create PUBLIC GitHub repository");
    await expect(approval.locator(".approval-args dd")).toHaveText([owner, "generated-open-repo", "public"]);
    await expect(approval).toContainText("PUBLIC repository, visible to everyone,");
    await expect(approval.getByRole("button", { name: "Create public repository", exact: true })).toBeVisible();
    await approval.getByRole("button", { name: "Deny", exact: true }).click();
    await expect(approval).toHaveCount(0);
    await expect.poll(() => session().turnId, { timeout: ciTime(20_000) }).toBeNull();
    expect([github.creates.length, existsSync(target), session().projectId, session().repositoryCreation]).toEqual([0, false, from, undefined]);
  } finally { await app.close(); await close(); }
});

test("a stopped request says exactly what exists, and Retry finishes it without a second repository", async () => {
  const title = "Generated stopped chat", { fixture, sdk, github, from, session, target, close } = await askingChat(title, "generated-stopped-repo", "Create a new generated repository that stops.");
  github.control.git = "remote add";
  await sdk.approvals.respond(session().id, session().pendingApproval!.id, true);
  await waitFor(() => session().repositoryCreation?.status === "failed" && !session().turnId, ciTime(20_000));
  const app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow();
    await page.locator(".session-link").filter({ hasText: title }).click();
    const card = page.getByRole("region", { name: "New repository request", exact: true });
    await expect(card).toContainText("Setting up generated-owner/generated-stopped-repo stopped");
    await expect(card.getByRole("list", { name: "What exists", exact: true }).getByRole("listitem")).toHaveText([
      "GitHub: the private repository generated-owner/generated-stopped-repo exists (https://github.com/generated-owner/generated-stopped-repo).",
      `Folder: ${target} is not set up yet.`, "Project: not added to Moguri yet.", "Chat: not moved."]);
    await expect(card).toContainText("never creates a second repository");
    await page.screenshot({ path: test.info().outputPath("repository-creation-stopped.png") });
    // The same failure is reported again, not hidden.
    const stopped = session().repositoryCreation!.revision;
    await card.getByRole("button", { name: "Retry", exact: true }).click();
    await expect.poll(() => { const creation = session().repositoryCreation!; return creation.status === "failed" && creation.revision > stopped; }, { timeout: ciTime(20_000) }).toBe(true);
    await expect(card).toContainText("Generated remote add failure.");
    expect(session().projectId).toBe(from);
    github.control.git = null;
    await card.getByRole("button", { name: "Retry", exact: true }).click();
    const project = await waitFor(() => fixture.service.controller.snapshot().projects.find((value) => value.path === target), ciTime(20_000));
    await expect.poll(() => session().projectId, { timeout: ciTime(20_000) }).toBe(project.id);
    await expect(card).toHaveCount(0);
    await expect(page.getByRole("region", { name: `Project ${project.name}`, exact: true }).getByRole("button", { name: title, exact: true })).toBeVisible();
    expect(github.creates).toHaveLength(1);
  } finally { await app.close(); await close(); }
});

test("Dismiss closes a stopped request and deletes nothing", async () => {
  const title = "Generated dismissed chat", { fixture, sdk, github, from, session, target, close } = await askingChat(title, "generated-kept-repo", "Create a new generated repository to dismiss.");
  github.control.git = "init";
  await sdk.approvals.respond(session().id, session().pendingApproval!.id, true);
  await waitFor(() => session().repositoryCreation?.status === "failed" && !session().turnId, ciTime(20_000));
  const app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow();
    await page.locator(".session-link").filter({ hasText: title }).click();
    const card = page.getByRole("region", { name: "New repository request", exact: true });
    await card.getByRole("button", { name: "Dismiss", exact: true }).click();
    await expect(card).toHaveCount(0);
    await expect.poll(() => session().repositoryCreation?.status).toBe("dismissed");
    expect([github.creates.length, existsSync(target), session().projectId]).toEqual([1, true, from]);
    expect(fixture.service.controller.snapshot().projects.some((value) => value.path === target)).toBe(false);
  } finally { await app.close(); await close(); }
});
