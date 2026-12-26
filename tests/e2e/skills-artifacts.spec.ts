import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { mkdir, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MoguriSdk } from "@moguri-dev/sdk";
import { setupFixture, waitFor } from "../fixture.ts";
import { waitForWorkspace } from "./navigation.ts";
import { initializeGeneratedRepository } from "../fixtures/git-project.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { DESKTOP_HOST_REASON, desktopHost, words } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);
const screenshots = process.env.MOGURI_SKILLS_CAPTURES;

test("Capabilities installs and toggles skills, lists toolsets and opens a project-free editable script request; Artifacts lists project outputs with their chat", async () => {
  test.setTimeout(ciTime(90_000));
  const f = await setupFixture(), sdk = await new MoguriSdk(f.service.connection).ready();
  const projectId = f.session().projectId!, projectPath = f.service.controller.snapshot().projects.find((project) => project.id === projectId)!.path;
  const market = join(f.directory, "generated-market", "generated-tab-skill");
  await mkdir(market, { recursive: true });
  await writeFile(join(market, "SKILL.md"), "---\nname: generated-tab-skill\ndescription: Generated marketplace skill for the Skills tab\n---\nUse generated fixtures.\n");
  await mkdir(join(f.directory, "project", "dist"), { recursive: true });
  await writeFile(join(f.directory, "project", "dist", "Generated.dmg"), "generated dmg");
  const settings = sdk.settings.get()!;
  await sdk.settings.update({ ...settings.values, evolution: { enabled: true },
    skillSources: [{ id: "generated-market", name: "Generated market", kind: "local", path: join(f.directory, "generated-market"), enabled: true }] }, settings.revision);
  await sdk.sessions.rename(f.sessionId, "Generated artifact chat");
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(f.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  try {
    const page = await app.firstWindow(); await waitForWorkspace(page);
    await page.setViewportSize({ width: 1280, height: 860 });
    const resources = page.getByRole("navigation", { name: "Profile resources", exact: true });
    await resources.getByRole("button", { name: "Capabilities", exact: true }).click();
    const workspace = page.getByRole("region", { name: "Capabilities", exact: true });
    await expect(workspace.getByRole("tab")).toHaveText(["Skills", "Custom agents", "Marketplace", "MCP", "Tools"]);
    // Every known skill is listed, expanded here (D57); a configured folder's skills are on by default.
    await expect(workspace.getByRole("region", { name: "Generated market", exact: true })
      .getByRole("switch", { name: "Enable skill generated-tab-skill from Generated market", exact: true })).toBeChecked();

    await workspace.getByRole("tab", { name: "Marketplace", exact: true }).click();
    await workspace.getByRole("combobox", { name: "Install skills into", exact: true }).selectOption({ label: "project" });
    await workspace.getByRole("button", { name: "Find skills", exact: true }).click();
    await workspace.getByRole("button", { name: "Install generated-tab-skill", exact: true }).click();
    await expect(workspace).toContainText("generated-tab-skill is installed in project and off");
    const installed = await waitFor(() => f.service.controller.snapshot().registry.find((entry) => entry.name === "generated-tab-skill"));
    expect([installed.projectId, installed.enabled]).toEqual([projectId, false]);
    if (screenshots) await page.screenshot({ path: join(screenshots, "skills-marketplace.png") });

    await workspace.getByRole("tab", { name: "Skills", exact: true }).click();
    await expect(workspace.getByRole("tab", { name: "Skills", exact: true })).toHaveAttribute("aria-selected", "true");
    await workspace.getByRole("switch", { name: "Enable skill generated-tab-skill", exact: true }).click();
    await waitFor(() => f.service.controller.snapshot().registry.find((entry) => entry.id === installed.id)?.enabled === true);
    if (screenshots) await page.screenshot({ path: join(screenshots, "skills-installed.png"), animations: "disabled" });

    await workspace.getByRole("tab", { name: "Tools", exact: true }).click();
    await expect(workspace.locator("details.toolset summary").first()).toContainText("Files");
    await expect(workspace).toContainText("Foundational scripts");
    await workspace.getByRole("textbox", { name: "Generated script name", exact: true }).fill("markdown_into_pdf");
    await workspace.getByRole("textbox", { name: "What the generated script should do", exact: true }).fill("turn a Markdown file into a PDF");
    if (screenshots) await page.screenshot({ path: join(screenshots, "skills-tools.png"), fullPage: true });
    const before = f.service.controller.snapshot().sessions.length, requests = f.requests.length;
    await workspace.getByRole("button", { name: "Open a chat with this request", exact: true }).click();
    const created = await waitFor(() => f.service.controller.snapshot().sessions.length > before ? f.service.controller.snapshot().sessions.find((session) => session.title === "Write the markdown_into_pdf tool") : undefined);
    expect(created.projectId).toBeNull();
    await waitFor(() => f.service.controller.snapshot().sessions.find((session) => session.id === created.id)?.draft.text.includes("propose_script"));
    await expect(page.locator(".app-shell")).toHaveAttribute("data-session-id", created.id);
    expect(f.requests.length).toBe(requests);

    await resources.getByRole("button", { name: "Artifacts", exact: true }).click();
    const library = page.getByRole("region", { name: "Artifacts library", exact: true });
    await library.getByRole("combobox", { name: "Artifacts project", exact: true }).selectOption(projectId);
    const item = library.locator(".artifact-item", { hasText: "Generated.dmg" });
    await expect(item).toContainText("dist/Generated.dmg");
    await library.getByRole("button", { name: /Builds and installers/ }).click();
    await expect(library.locator(".artifact-item")).toHaveCount(1);
    if (screenshots) await page.screenshot({ path: join(screenshots, "artifacts.png") });
    await item.getByRole("button", { name: words.showInFileManager, exact: true }).click();
    await expect(library).toContainText(`Located ${join(projectPath, "dist", "Generated.dmg")}`);

    await resources.getByRole("button", { name: "Automations", exact: true }).click();
    await page.getByRole("switch", { name: "Check for repeated tasks automatically", exact: true }).click();
    await waitFor(() => f.service.controller.snapshot().settings.values.automations?.toolSuggestions?.enabled === true);
    if (screenshots) await page.screenshot({ path: join(screenshots, "automations.png") });
  } finally { await app.close(); sdk.disconnect(); await f.close(); }
});

test("Artifacts deletes selected saved notes and moves selected files to the Trash only after confirmation, keeping chats and other files", async () => {
  test.setTimeout(ciTime(60_000));
  const f = await setupFixture(), sdk = await new MoguriSdk(f.service.connection).ready();
  const projectId = f.session().projectId!, dist = join(f.directory, "project", "dist"), trash = join(f.directory, "generated-trash");
  await mkdir(dist, { recursive: true });
  for (const name of ["Generated-a.dmg", "Generated-b.zip", "Generated-keep.pdf"]) await writeFile(join(dist, name), `generated ${name}`);
  const note = await sdk.artifacts.create(f.sessionId, { kind: "report", name: "Generated deletable note", text: "Generated note body.", projectId });
  // The library lists a checkout's outputs only for the chat that was active when they were made.
  await sdk.sessions.rename(f.sessionId, "Generated artifact chat");
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(f.directory, "state"), MOGURI_TEST_WINDOW: "hidden", MOGURI_TEST_TRASH_DIR: trash } });
  try {
    const page = await app.firstWindow(); await waitForWorkspace(page);
    await page.getByRole("navigation", { name: "Profile resources", exact: true }).getByRole("button", { name: "Artifacts", exact: true }).click();
    const library = page.getByRole("region", { name: "Artifacts library", exact: true });
    await library.getByRole("combobox", { name: "Artifacts project", exact: true }).selectOption(projectId);
    await expect(library.locator(".artifact-item", { hasText: "Generated-keep.pdf" })).toBeVisible();
    const deleteSelected = library.getByRole("button", { name: /^Delete selected/ });
    await expect(deleteSelected).toBeDisabled();

    await library.getByRole("button", { name: `Move Generated-a.dmg to the ${words.trash}`, exact: true }).click();
    const confirm = library.getByRole("alertdialog", { name: "Confirm artifact deletion", exact: true });
    await expect(confirm).toContainText(`Move 1 file to the ${words.trash}?`);
    await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(confirm).toHaveCount(0);
    expect(await readdir(dist)).toContain("Generated-a.dmg");

    await library.getByRole("checkbox", { name: "Select Generated-a.dmg", exact: true }).check();
    await library.getByRole("checkbox", { name: "Select Generated-b.zip", exact: true }).check();
    await library.getByRole("checkbox", { name: "Select Generated deletable note", exact: true }).check();
    await expect(deleteSelected).toHaveText("Delete selected (3)");
    await deleteSelected.click();
    await expect(confirm).toContainText(`Move 2 files to the ${words.trash} and delete 1 saved note?`);
    await confirm.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(library.getByRole("status").filter({ hasText: `Moved 2 files to the ${words.trash}. Deleted 1 saved note.` })).toBeVisible();
    expect((await readdir(dist)).sort()).toEqual(["Generated-keep.pdf"]);
    expect((await readdir(trash)).map((name) => name.replace(/^[0-9a-f-]{36}-/, "")).sort()).toEqual(["Generated-a.dmg", "Generated-b.zip"]);
    await waitFor(() => !f.service.controller.snapshot().artifacts.some((artifact) => artifact.id === note.id));
    await expect(library.locator(".artifact-item", { hasText: "Generated-a.dmg" })).toHaveCount(0);
    await expect(library.locator(".artifact-item", { hasText: "Generated-keep.pdf" })).toBeVisible();
    expect(f.service.controller.snapshot().sessions.some((session) => session.id === f.sessionId)).toBe(true);
    expect(f.requests.length).toBe(0);
  } finally { await app.close(); sdk.disconnect(); await f.close(); }
});

test("Artifacts lists nothing from a workspace folder's own read-only checkout and never moves its files to the Trash", async () => {
  test.setTimeout(ciTime(60_000));
  const f = await setupFixture(), sdk = await new MoguriSdk(f.service.connection).ready();
  const root = join(f.directory, "generated-folder"), alpha = join(root, "alpha"), trash = join(f.directory, "generated-trash");
  await mkdir(join(alpha, "dist"), { recursive: true });
  await writeFile(join(alpha, "fixture.txt"), "generated original\n");
  initializeGeneratedRepository(alpha);
  await sdk.projects.folders.import((await sdk.projects.folders.preview(root)).preview, ["alpha"], false, true);
  const project = await waitFor(() => f.service.controller.snapshot().projects.find((value) => value.name === "alpha" && value.workspaceFolderId));
  const chat = await sdk.sessions.create(project.id, "Generated folder chat");
  await writeFile(join(alpha, "dist", "Generated.dmg"), "generated dmg");
  await sdk.sessions.rename(chat.id!, "Generated folder artifact chat");
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(f.directory, "state"), MOGURI_TEST_WINDOW: "hidden", MOGURI_TEST_TRASH_DIR: trash } });
  try {
    const page = await app.firstWindow(); await waitForWorkspace(page);
    await page.getByRole("navigation", { name: "Profile resources", exact: true }).getByRole("button", { name: "Artifacts", exact: true }).click();
    const library = page.getByRole("region", { name: "Artifacts library", exact: true });
    await library.getByRole("combobox", { name: "Artifacts project", exact: true }).selectOption(project.id);
    // A workspace folder's chats work in their own worktrees, so no chat made this file in the folder's checkout and it is not an artifact.
    await expect(library.locator(".artifacts-empty")).toContainText("No artifacts yet.");
    await expect(library.locator(".artifact-item")).toHaveCount(0);
    await expect(library.getByRole("alert")).toHaveCount(0);
    const path = join(await realpath(alpha), "dist", "Generated.dmg");
    const results = await page.evaluate(([profileId, projectId, file]) => window.moguri.trashArtifacts(profileId, projectId, [file]), [sdk.profileId, project.id, path] as const);
    expect(results).toEqual([{ path, trashed: false, missing: true, error: expect.stringContaining("no longer in the artifact library") }]);
    expect(await readdir(join(alpha, "dist"))).toEqual(["Generated.dmg"]);
  } finally { await app.close(); sdk.disconnect(); await f.close(); }
});

test("Artifacts All projects lists every project and project-free note with its owner and trashes each file through its own project", async () => {
  test.setTimeout(ciTime(60_000));
  const f = await setupFixture(), sdk = await new MoguriSdk(f.service.connection).ready();
  const first = f.service.controller.snapshot().projects.find((project) => project.id === f.session().projectId)!;
  const secondRoot = join(f.directory, "generated-second"), trash = join(f.directory, "generated-trash");
  await mkdir(join(first.path, "dist"), { recursive: true }); await writeFile(join(first.path, "dist", "Generated-first.dmg"), "generated first");
  await mkdir(join(secondRoot, "dist"), { recursive: true });
  const added = await sdk.projects.add(secondRoot), second = await waitFor(() => f.service.controller.snapshot().projects.find((project) => project.id === added.id));
  const chat = await sdk.sessions.create(second.id, "Generated second chat");
  await writeFile(join(secondRoot, "dist", "Generated-second.zip"), "generated second");
  for (const [id, title] of [[f.sessionId, "Generated first artifact chat"], [chat.id!, "Generated second artifact chat"]] as const) await sdk.sessions.rename(id, title);
  await sdk.artifacts.create(null, { kind: "report", name: "Generated project-free note", text: "Generated note body.", projectId: null });
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(f.directory, "state"), MOGURI_TEST_WINDOW: "hidden", MOGURI_TEST_TRASH_DIR: trash } });
  try {
    const page = await app.firstWindow(); await waitForWorkspace(page);
    await page.getByRole("navigation", { name: "Profile resources", exact: true }).getByRole("button", { name: "Artifacts", exact: true }).click();
    const library = page.getByRole("region", { name: "Artifacts library", exact: true }), scope = library.getByRole("combobox", { name: "Artifacts project", exact: true });
    await expect(scope.locator("option").first()).toHaveText("All projects");
    await scope.selectOption({ label: "All projects" });
    const firstFile = library.locator(".artifact-item", { hasText: "Generated-first.dmg" }), secondFile = library.locator(".artifact-item", { hasText: "Generated-second.zip" });
    const note = library.locator(".artifact-item", { hasText: "Generated project-free note" });
    await expect(firstFile).toContainText(first.name);
    await expect(secondFile).toContainText(second.name);
    await expect(note).toContainText("Chats without a project");

    await library.getByRole("searchbox", { name: "Search artifacts", exact: true }).fill(second.name);
    await expect(library.locator(".artifact-item")).toHaveCount(1);
    await library.getByRole("searchbox", { name: "Search artifacts", exact: true }).fill("");

    await secondFile.getByRole("button", { name: `Move Generated-second.zip to the ${words.trash}`, exact: true }).click();
    const confirm = library.getByRole("alertdialog", { name: "Confirm artifact deletion", exact: true });
    await expect(confirm).toContainText(`dist/Generated-second.zip (${second.name})`);
    await confirm.getByRole("button", { name: "Delete", exact: true }).click();
    // The deletion also starts a rescan, whose "Looking for output files..." status can still be showing beside this notice.
    await expect(library.getByRole("status").filter({ hasText: `Moved 1 file to the ${words.trash}.` })).toBeVisible();
    expect(await readdir(join(secondRoot, "dist"))).toEqual([]);
    expect(await readdir(join(first.path, "dist"))).toEqual(["Generated-first.dmg"]);
    await expect(firstFile).toBeVisible();
    await expect(note).toBeVisible();
    expect(f.requests.length).toBe(0);
  } finally { await app.close(); sdk.disconnect(); await f.close(); }
});

test("Artifacts reports a missing file and a missing folder on their own rows and lists nothing for a deleted chat", async () => {
  test.setTimeout(ciTime(60_000));
  const f = await setupFixture(), sdk = await new MoguriSdk(f.service.connection).ready();
  const first = f.service.controller.snapshot().projects.find((project) => project.id === f.session().projectId)!, secondRoot = join(f.directory, "generated-second");
  await mkdir(join(first.path, "dist"), { recursive: true });
  for (const name of ["Generated-gone.pdf", "Generated-stay.dmg"]) await writeFile(join(first.path, "dist", name), `generated ${name}`);
  await mkdir(join(secondRoot, "dist"), { recursive: true });
  const added = await sdk.projects.add(secondRoot), second = await waitFor(() => f.service.controller.snapshot().projects.find((project) => project.id === added.id));
  const chat = await sdk.sessions.create(second.id, "Generated second chat");
  await writeFile(join(secondRoot, "dist", "Generated-second.zip"), "generated second");
  for (const [id, title] of [[f.sessionId, "Generated first artifact chat"], [chat.id!, "Generated second artifact chat"]] as const) await sdk.sessions.rename(id, title);
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(f.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  try {
    const page = await app.firstWindow(), errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
    await waitForWorkspace(page);
    await page.getByRole("navigation", { name: "Profile resources", exact: true }).getByRole("button", { name: "Artifacts", exact: true }).click();
    const library = page.getByRole("region", { name: "Artifacts library", exact: true });
    await library.getByRole("combobox", { name: "Artifacts project", exact: true }).selectOption({ label: "All projects" });
    const files = library.locator('.artifact-item[data-artifact-type="file"]'), missing = library.locator('.artifact-item[data-artifact-type="missing"]');
    await expect(files).toHaveCount(3);
    await expect(files.filter({ hasText: "Generated-stay.dmg" }).getByRole("button", { name: "Generated first artifact chat", exact: true })).toBeVisible();
    await expect(missing).toHaveCount(0);

    // A file deleted outside Moguri after the list was read gets its own row with a plain sentence, not an error.
    await rm(join(first.path, "dist", "Generated-gone.pdf"));
    await files.filter({ hasText: "Generated-gone.pdf" }).getByRole("button", { name: words.showInFileManager, exact: true }).click();
    await expect(missing).toHaveCount(1);
    await expect(missing).toContainText("Generated-gone.pdf");
    await expect(missing).toContainText("This file no longer exists. It was moved or deleted outside Moguri.");
    await expect(files).toHaveCount(2);
    await expect(library.getByRole("alert")).toHaveCount(0);
    await expect(library).not.toContainText("Error invoking");

    // A project folder that is gone is one row; the other project's files stay listed.
    await rm(secondRoot, { recursive: true });
    await library.getByRole("button", { name: "Refresh artifacts", exact: true }).click();
    await expect(missing).toHaveCount(1);
    await expect(missing).toContainText(second.path);
    await expect(missing).toContainText("This folder no longer exists.");
    await expect(missing).toContainText(second.name);
    await expect(files).toHaveCount(1);
    await expect(files).toContainText("Generated-stay.dmg");
    await expect(library.getByRole("alert")).toHaveCount(0);

    // Deleting the chat removes its outputs from the list at once; the file itself is left on disk.
    await sdk.sessions.delete(f.sessionId, true);
    await expect(files).toHaveCount(0);
    await expect(library).not.toContainText("Chat removed");
    await expect(library).not.toContainText("No linked chat");
    expect(await readdir(join(first.path, "dist"))).toEqual(["Generated-stay.dmg"]);
    expect(errors).toEqual([]);
    expect(f.requests.length).toBe(0);
  } finally { await app.close(); sdk.disconnect(); await f.close(); }
});
