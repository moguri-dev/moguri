import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { git, groupGithubFixture } from "../fixtures/group-github.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);
const launch = (stateDir: string) => electron.launch({ executablePath: require("electron"), args: ["."],
  env: { ...process.env, MOGURI_STATE_DIR: stateDir, MOGURI_TEST_WINDOW: "hidden" } });

test("a group chat shows every repository's changes and opens one linked draft pull request per changed repository", async () => {
  test.setTimeout(ciTime(120_000));
  // Publishing runs many Git commands per repository: about 7 s for two on an idle developer Mac.
  const publishing = { timeout: ciTime(30_000) };
  const fixture = await groupGithubFixture(), id = await fixture.chat("Generated cross-repository change");
  await fixture.commit(id, "generated-api", "api.txt"); await fixture.commit(id, "generated-web", "web.txt");
  await writeFile(join(fixture.root(id, "generated-web"), "loose.txt"), "Generated loose file.\n");
  const app = await launch(fixture.stateDir);
  try {
    const page = await app.firstWindow(), errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
    await page.getByRole("button", { name: "Generated cross-repository change", exact: true }).click();
    await page.getByRole("navigation", { name: "Sidebar panels", exact: true }).getByRole("button", { name: "Code change", exact: true }).click();
    const list = page.getByRole("region", { name: "Repositories of this chat", exact: true }), row = (name: string) => list.getByRole("button", { name: new RegExp(`^${name}`) });
    await expect(row("generated-api")).toContainText("1 commit, no pull request");
    await expect(row("generated-web")).toContainText("Uncommitted changes, 1 commit");
    await expect(row("generated-docs")).toContainText("No changes");
    await expect(page.getByText("Choose a repository to see its changes and pull request.", { exact: true })).toBeVisible();
    await row("generated-web").click();
    const change = page.getByRole("region", { name: "Session code change", exact: true });
    await expect(change.getByRole("region", { name: "Changed files", exact: true })).toContainText("loose.txt");
    await expect(change).toHaveAttribute("data-code-change", "changes");

    // A repository with uncommitted work is named and left out; the others can still go ahead.
    await list.getByRole("button", { name: "Open draft pull requests...", exact: true }).click();
    const form = list.getByRole("form", { name: "Open draft pull requests", exact: true });
    await expect(form.getByRole("checkbox")).toHaveCount(1); await expect(form).toContainText("generated-web: not included, commit or discard the open changes first.");
    await form.getByRole("button", { name: "Cancel", exact: true }).click(); expect(fixture.writes).toEqual([]);
    git(fixture.root(id, "generated-web"), "add", "."); git(fixture.root(id, "generated-web"), "commit", "-q", "-m", "Generated loose file");
    await list.getByRole("button", { name: "Refresh repositories", exact: true }).click();
    await expect(row("generated-web")).toContainText("2 commits, no pull request");
    await list.getByRole("button", { name: "Open draft pull requests...", exact: true }).click();
    await expect(form.getByRole("checkbox")).toHaveCount(2);
    await form.getByLabel("Title", { exact: true }).fill("Generated change"); await form.getByLabel("Description", { exact: true }).fill("Generated description.");
    await form.getByRole("button", { name: "Push and open 2 drafts", exact: true }).click();
    const results = list.getByRole("status", { name: "Pull request results", exact: true });
    await expect(results.locator("li")).toHaveText([/^generated-api: draft pull request opened/, /^generated-web: draft pull request opened/], publishing);
    await expect(row("generated-api")).toContainText("Draft pull request #11"); await expect(row("generated-web")).toContainText("Draft pull request #21");
    expect(fixture.pulls.get("generated-docs")).toEqual([]);
    expect(fixture.pulls.get("generated-api")![0]!.body).toContain("generated-owner/generated-web#21"); expect(fixture.pulls.get("generated-web")![0]!.body).toContain("generated-owner/generated-api#11");

    // Each repository shows its own pull request, and the chat's other surfaces follow the choice.
    await expect(change.getByRole("region", { name: "Pull request 21", exact: true }).locator(".pr-view-title")).toContainText("Generated change");
    await row("generated-api").click();
    await expect(change.getByRole("region", { name: "Pull request 11", exact: true }).locator(".pr-view-title")).toContainText("Generated change");
    await expect(change.getByRole("tab", { name: /^Pull request #/ })).toHaveCount(1);
    await expect(change.getByRole("region", { name: "Pull request follow-up", exact: true }).getByRole("status")).toContainText(/Checked .*: open on/);
    await row("generated-docs").click(); await expect(change).toHaveAttribute("data-code-change", "changes");

    await fixture.commit(id, "generated-api", "more.txt");
    await list.getByRole("button", { name: "Refresh repositories", exact: true }).click();
    await expect(row("generated-api")).toContainText("new commits not pushed");
    await list.getByRole("button", { name: "Push new commits...", exact: true }).click();
    await form.getByRole("button", { name: "Push", exact: true }).click();
    await expect(results).toContainText("generated-api: new commits pushed", publishing);
    expect(fixture.pulls.get("generated-api")).toHaveLength(1);

    await row("generated-api").click(); await change.getByRole("button", { name: "Detach PR #11", exact: true }).click();
    await expect.poll(() => fixture.session(id).prAssociations?.map((value) => value.pullRequest.number)).toEqual([21]);
    await expect(change).toHaveAttribute("data-code-change", "changes");
    await page.getByRole("navigation", { name: "Sidebar panels", exact: true }).getByRole("button", { name: "Insights", exact: true }).click();
    await page.getByText("Session identity and workspace", { exact: true }).click();
    for (const name of ["generated-api", "generated-web", "generated-docs"]) {
      await expect(page.locator(".session-identity")).toContainText(`${name}: ${git(fixture.root(id, name), "branch", "--show-current")}`);
    }
    expect(errors).toEqual([]);
  } finally { await app.close(); await fixture.close(); }
});

test("a project group's chat becomes its orchestrator from the menu, one at a time, with the normal model, Env, autonomy and budget choices", async () => {
  const fixture = await groupGithubFixture(["generated-api", "generated-web"]);
  const first = await fixture.chat("Generated lead chat"), second = await fixture.chat("Generated second chat");
  expect(new Set([first, second].flatMap((id) => fixture.session(id).repositories!.map((binding) => binding.root.root))).size).toBe(4);
  const app = await launch(fixture.stateDir);
  try {
    const page = await app.firstWindow(), role = page.getByRole("menuitemcheckbox", { name: "Orchestrate Generated product", exact: true });
    const lead = page.getByRole("button", { name: "Generated lead chat", exact: true }), other = page.getByRole("button", { name: "Generated second chat", exact: true });
    await lead.click();
    for (const name of [/^Execution environment/, /^Model/, /^Autonomy/, /^Budget/]) await expect(page.getByRole("button", { name }).first()).toBeEnabled();
    await lead.click({ button: "right" }); await expect(role).toHaveAttribute("aria-checked", "false"); await role.click();
    await expect.poll(() => fixture.session(first).orchestrator?.projectFolderId).toBe(fixture.folderId);
    await expect(page.locator(`[data-session-id="${first}"]`).getByRole("img", { name: "Group orchestrator", exact: true })).toBeVisible();
    await other.click({ button: "right" }); await expect(role).toBeDisabled(); await expect(role).toHaveAttribute("title", /Generated lead chat already orchestrates this group/);
    await page.keyboard.press("Escape");
    await lead.click({ button: "right" }); await expect(role).toHaveAttribute("aria-checked", "true"); await role.click();
    await expect.poll(() => fixture.session(first).orchestrator).toBeUndefined();
  } finally { await app.close(); await fixture.close(); }
});
