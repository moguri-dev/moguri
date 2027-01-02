import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MoguriSdk } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";
import { waitForWorkspace } from "./navigation.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { DESKTOP_HOST_REASON, desktopHost, localRuntime } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);
test.skip(!localRuntime, "Review notes read a Local checkout.");

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: { ...process.env, GIT_AUTHOR_NAME: "Generated Author", GIT_AUTHOR_EMAIL: "generated@example.invalid",
  GIT_COMMITTER_NAME: "Generated Author", GIT_COMMITTER_EMAIL: "generated@example.invalid" } });
const FINDING = { summary: "Generated review summary.", requirements: [],
  findings: [{ path: "fixture.txt", line: 2, endLine: 2, side: "new", severity: "issue", title: "Generated finding", body: "Generated finding body.", requirement: null, quote: "generated added line" }] };

test("review notes are added, edited, resolved and removed on a line, sent to the agent, and a review runs only after its cost is confirmed", async () => {
  test.setTimeout(ciTime(120_000));
  const f = await setupFixture({ exposeModels: true, replyText: JSON.stringify(FINDING) }), sdk = await new MoguriSdk(f.service.connection).ready();
  git(f.project, "init", "-q", "-b", "main"); git(f.project, "add", "."); git(f.project, "commit", "-q", "-m", "Generated base");
  await writeFile(join(f.project, "fixture.txt"), "generated original\ngenerated added line\n");
  await f.configure();
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(f.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  try {
    const page = await app.firstWindow(), errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
    await waitForWorkspace(page);
    await page.getByRole("navigation", { name: "Sidebar panels", exact: true }).getByRole("button", { name: "Code change", exact: true }).click();
    const review = page.getByRole("region", { name: "Review notes", exact: true });
    await expect(review).toContainText("The review agent sees only the change, its changed files, the work item and the repository's rules. It never sees this chat");
    const diff = review.getByRole("region", { name: "Change with review notes", exact: true });
    await expect(diff).toContainText("+generated added line");
    const send = review.getByRole("button", { name: /^Send .* to the agent$/ });
    await expect(send).toBeDisabled();
    await expect(review.getByRole("button", { name: "Notes from failed checks", exact: true })).toBeDisabled();

    // Add a note on the added line.
    await diff.getByRole("button", { name: "Add a note on fixture.txt line 2", exact: true }).click();
    const form = diff.getByRole("form", { name: "New note on fixture.txt line 2", exact: true });
    await form.getByLabel("Note", { exact: true }).fill("Generated note: rename this.");
    await form.getByLabel("Severity", { exact: true }).selectOption("suggestion");
    await form.getByRole("button", { name: "Save note", exact: true }).click();
    await expect.poll(() => sdk.review.notes(f.sessionId).map((note) => [note.path, note.line, note.side, note.body, note.severity, note.state]))
      .toEqual([["fixture.txt", 2, "new", "Generated note: rename this.", "suggestion", "open"]]);
    const inline = diff.getByRole("article", { name: "Review note on fixture.txt:2", exact: true });
    await expect(inline).toContainText("You"); await expect(inline).toContainText("Suggestion");
    const panel = review.getByRole("region", { name: "Notes panel", exact: true });
    await expect(panel.getByRole("heading", { name: "Notes (1)", exact: true })).toBeVisible();
    await expect(send).toHaveText("Send 1 open note to the agent");

    // Edit, resolve, reopen.
    await inline.getByRole("button", { name: "Edit", exact: true }).click();
    await inline.getByLabel("Note", { exact: true }).fill("Generated note: rename this line.");
    await inline.getByRole("button", { name: "Save note", exact: true }).click();
    await expect.poll(() => sdk.review.notes(f.sessionId)[0]?.body).toBe("Generated note: rename this line.");
    await inline.getByRole("button", { name: "Resolve", exact: true }).click();
    await expect.poll(() => sdk.review.notes(f.sessionId)[0]?.state).toBe("resolved");
    await expect(diff.getByRole("article")).toHaveCount(0);
    await expect(send).toBeDisabled();
    const listed = panel.getByRole("article", { name: "Review note on fixture.txt:2", exact: true });
    await panel.getByText("Resolved (1)", { exact: true }).click();
    await listed.getByRole("button", { name: "Reopen", exact: true }).click();
    await expect.poll(() => sdk.review.notes(f.sessionId)[0]?.state).toBe("open");

    // Nothing reaches the agent until the notes are sent, as one prompt.
    expect(f.requests).toHaveLength(0);
    await send.click();
    await expect.poll(() => sdk.review.notes(f.sessionId)[0]?.state).toBe("sent");
    await expect.poll(() => f.requests.length).toBe(1);
    expect(JSON.stringify(f.requests[0])).toContain("Generated note: rename this line.");
    await expect.poll(() => f.session().turnId).toBeNull();

    // A review asks for a model first, then shows what it sends and costs, and starts only on confirmation.
    const confirmation = page.getByRole("dialog", { name: "Review this change", exact: true });
    // The panel reads the change again when the turn ends and disables the button meanwhile, so a click then opens nothing.
    await expect(async () => {
      if (!await confirmation.isVisible()) await review.getByRole("button", { name: "Review this change", exact: true }).click({ timeout: ciTime(2000) });
      await expect(confirmation).toBeVisible({ timeout: ciTime(2000) });
    }).toPass({ timeout: ciTime(20_000) });
    await expect(confirmation).toContainText("Choose a review model first. Moguri never picks one for you.");
    await expect(confirmation.getByRole("button", { name: /^Start review/ })).toHaveCount(0);
    await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
    const settings = sdk.settings.get()!;
    await sdk.settings.update({ ...settings.values, review: { model: f.modelId } }, settings.revision);
    await review.getByRole("button", { name: "Review this change", exact: true }).click();
    await expect(confirmation).toContainText("The review agent sees only the change");
    await expect(confirmation).toContainText("Local changes against the base branch");
    await expect(confirmation.getByText("Estimated cost", { exact: true })).toBeVisible();
    expect(f.requests).toHaveLength(1);
    await confirmation.getByRole("button", { name: /^Start review \(/ }).click();
    await expect(confirmation).toHaveCount(0);
    await expect.poll(() => sdk.review.runs(f.sessionId).at(-1)?.status, { timeout: ciTime(30_000) }).toBe("finished");
    expect(f.requests).toHaveLength(2);
    // The reviewer's request holds the change and never the chat.
    const sent = JSON.stringify(f.requests[1]);
    expect(sent).toContain("generated added line"); expect(sent).not.toContain("Generated note: rename this line.");
    const last = review.getByRole("region", { name: "Last review", exact: true });
    await expect(last).toContainText("Generated review summary."); await expect(last).toContainText("Findings are advice, never an approval.");
    const finding = diff.getByRole("article", { name: "Review note on fixture.txt:2", exact: true }).filter({ hasText: "Review agent" });
    await expect(finding).toContainText("Generated finding body."); await expect(finding).toContainText("Issue");

    // Remove the reviewer's note.
    await finding.getByRole("button", { name: "Remove", exact: true }).click();
    await expect.poll(() => sdk.review.notes(f.sessionId).filter((note) => note.author.kind === "review-agent")).toEqual([]);

    // The review model is chosen in Settings with the shared model dropdown.
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("navigation", { name: "Settings categories", exact: true }).getByRole("button", { name: "Models", exact: true }).click();
    const model = page.getByRole("combobox", { name: "Review model", exact: true });
    await expect(model).toHaveValue(f.modelId);
    await model.selectOption("");
    await expect.poll(() => sdk.settings.get()!.values.review?.model ?? null).toBeNull();
    expect(errors).toEqual([]);
  } finally { await app.close(); await f.close(); }
});
