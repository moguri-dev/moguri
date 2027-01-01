import { _electron as electron, expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { MoguriSdk, defaultClaudeAgentSettings } from "@moguri-dev/sdk";
import { setupFixture } from "../fixture.ts";
import { DESKTOP_HOST_REASON, desktopHost } from "../fixtures/desktop-host.ts";
import { generatedProgram } from "../fixtures/generated-program.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { waitForWorkspace } from "./navigation.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);

const signedIn = { version: "9.0.1", models: [{ value: "opus", resolvedModel: "claude-opus-9-1", displayName: "Opus", description: "" }] };

test("a banner starts Claude Code's own sign-in when it is signed out or a chat was refused", async () => {
  test.setTimeout(ciTime(120_000));
  const scratch = await mkdtemp(join(tmpdir(), "moguri-generated-claude-sign-in-")), script = join(scratch, "claude.cjs");
  const set = (state: object) => writeFile(join(scratch, "claude-state.json"), JSON.stringify(state));
  const logins = async () => (await readFile(join(scratch, "claude.log"), "utf8").catch(() => "")).split("\n").filter((line) => line.includes("login")).length;
  await copyFile(resolve("tests/fixtures/fake-claude-list.cjs"), script);
  await set({ ...signedIn, auth: "none", login: { delayMs: ciTime(60_000) } });
  const f = await setupFixture({ platform: { claudeAgent: { executable: generatedProgram(join(scratch, "claude"), script), environment: { PATH: process.env.PATH, HOME: scratch, DISPLAY: ":generated" }, latestVersion: async () => "9.0.1" } } });
  const sdk = await new MoguriSdk(f.service.connection).ready(), first = sdk.settings.get()!;
  await sdk.settings.update({ ...first.values, claudeAgent: { ...defaultClaudeAgentSettings(), enabled: true, transport: "stream-json" } }, first.revision);
  const app = await electron.launch({ executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
    env: { ...process.env, MOGURI_STATE_DIR: join(f.directory, "state"), MOGURI_TEST_WINDOW: "hidden" } });
  try {
    const page = await app.firstWindow(), errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
    await waitForWorkspace(page);
    const banner = page.getByRole("region", { name: "Claude Code sign-in", exact: true }), start = banner.getByRole("button", { name: "Sign in to Claude Code", exact: true });
    await expect(banner).toContainText("Claude Code is not signed in");
    expect(await logins()).toBe(0);
    if (process.env.MOGURI_SHOTS) await page.screenshot({ path: join(process.env.MOGURI_SHOTS, "sign-in.png") });
    await start.click();
    await expect(banner.getByRole("status")).toContainText("Finish the sign-in in your browser");
    if (process.env.MOGURI_SHOTS) await page.screenshot({ path: join(process.env.MOGURI_SHOTS, "sign-in-running.png") });
    // Windows takes a moment to start the program; cancelled before that, it would never be counted.
    await expect.poll(logins).toBe(1);
    await banner.getByRole("button", { name: "Cancel sign-in", exact: true }).click();
    await expect(start).toBeEnabled();

    await set({ ...signedIn, auth: "none", login: { set: { auth: "claude.ai" } } });
    await start.click();
    await expect(banner).toHaveCount(0);
    await expect.poll(() => sdk.models.claudeInstallation()?.signIn.last?.outcome).toBe("signed_in");
    await expect.poll(() => sdk.getState().snapshot!.provider.models.some((model) => model.id === "claude-agent.opus")).toBe(true);

    // Claude Code still says it is signed in, but its chat is refused.
    await set({ ...signedIn, turnError: "Please run /login · API Error: 401 OAuth token has expired", login: { set: { turnError: null } } });
    await sdk.sessions.configure(f.sessionId, { ...f.session().controls, modelId: "claude-agent.opus" });
    const composer = page.getByRole("form", { name: "Message composer" });
    await page.getByLabel("Prompt", { exact: true }).fill("Generated refused turn.");
    await composer.getByRole("button", { name: "Send", exact: true }).click();
    await expect(banner).toContainText("so this chat stopped");
    await start.click();
    await expect(banner).toHaveCount(0);
    expect(await logins()).toBe(3); expect(errors).toEqual([]);
  } finally { await app.close(); sdk.disconnect(); await f.close(); await rm(scratch, { recursive: true, force: true }); }
});
