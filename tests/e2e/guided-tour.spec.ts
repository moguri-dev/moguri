import { _electron as electron, expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { MoguriSdk } from "@moguri-dev/sdk";
import { GUIDE_LEVELS, tourSteps, type GuideLevel, type GuideState } from "../../apps/desktop/src/guide.ts";
import { setupFixture } from "../fixture.ts";
import { openSettingsSection, waitForWorkspace } from "./navigation.ts";
import { ciTime } from "../fixtures/time-scale.ts";
import { desktopHost, DESKTOP_HOST_REASON } from "../fixtures/desktop-host.ts";

const require = createRequire(import.meta.url);
test.skip(!desktopHost, DESKTOP_HOST_REASON);
const launch = (directory: string, onboarding = false) => electron.launch({
  executablePath: process.env.MOGURI_TEST_APP ?? require("electron"), args: process.env.MOGURI_TEST_APP ? [] : ["."],
  env: { ...process.env, MOGURI_STATE_DIR: join(directory, "state"), MOGURI_TEST_WINDOW: "hidden", ...(onboarding ? { MOGURI_TEST_ONBOARDING: "1" } : {}) },
});
const card = (page: Page) => page.locator(".guide-card");
const next = (page: Page) => card(page).getByRole("button", { name: "Next", exact: true });
const shot = async (page: Page, name: string) => {
  await mkdir(resolve(".moguri/artifacts"), { recursive: true });
  // The outline and the card settle on the next tick after a step changes.
  await page.waitForTimeout(500);
  await page.screenshot({ path: resolve(`.moguri/artifacts/tour-${name}.png`) });
};
/** Writes the guide's state the way the app stores it, then reloads. */
const seed = async (page: Page, state: Partial<GuideState>) => {
  await page.evaluate((value) => localStorage.setItem(`moguri.guide.${document.querySelector<HTMLElement>(".app-shell")!.dataset.profileId}`, JSON.stringify(value)), state);
  await page.reload(); await waitForWorkspace(page);
};

test("a new user picks a level, takes the tour and does its last steps in the app", async () => {
  test.setTimeout(ciTime(180_000));
  const fixture = await setupFixture(), sdk = await new MoguriSdk(fixture.service.connection).ready();
  const configuration = (await sdk.projects.configuration(fixture.session().projectId)).configuration;
  await sdk.projects.remove(fixture.session().projectId, true, configuration.revision);
  await fixture.provider.logout();
  const sessions = () => fixture.service.controller.snapshot().sessions, app = await launch(fixture.directory, true);
  try {
    const page = await app.firstWindow(), errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const setup = page.getByRole("region", { name: "Getting started" });
    for (let step = 0; step < 4; step++) await setup.getByRole("button", { name: "Continue" }).click();
    await shot(page, "experience");
    await setup.getByRole("radio", { name: /AI in my editor/ }).click();
    await setup.getByRole("button", { name: "Continue" }).click();
    await setup.getByRole("button", { name: "Start the tour" }).click();

    await expect(card(page).getByRole("heading", { name: "Not sure? Ask Moguri" })).toBeFocused();
    await expect(page.getByRole("status", { name: "Hint" })).toHaveCount(0);
    const showing = tourSteps("ide").filter((step) => !step.task && step.id !== "end");
    for (const [index, step] of showing.entries()) {
      await expect(card(page)).toHaveAttribute("data-guide-step", step.id);
      await expect(page.locator(".guide-ring"), step.id).toBeVisible();
      await shot(page, `ide-${index + 1}-${step.id}`);
      await next(page).click();
    }

    const at = (step: string) => expect(card(page)).toHaveAttribute("data-guide-step", step), prompt = page.getByLabel("Prompt", { exact: true });
    const send = page.getByRole("button", { name: "Send", exact: true }), skip = card(page).getByRole("button", { name: "Skip this step", exact: true });
    const ringOn = (selector: string, ring = ".guide-ring") => expect.poll(() => page.evaluate(([target, outline]) => {
      const inside = document.querySelector(target!)?.getBoundingClientRect(), around = document.querySelector(outline!)?.getBoundingClientRect();
      return Boolean(inside && around && Math.abs(inside.left - around.left) < 6 && Math.abs(inside.top - around.top) < 6 && Math.abs(inside.right - around.right) < 6);
    }, [selector, ring])).toBe(true);

    // Every task can be skipped, and Back never bounces forward again.
    await at("do-provider"); await expect(skip).toBeEnabled();
    await shot(page, "do-provider");
    await skip.click(); await at("do-chat");
    await skip.click(); await at("do-project");
    await card(page).getByRole("button", { name: "I'll import one later" }).click(); await at("end");
    for (const step of ["do-project-chat", "do-project", "do-chat", "do-provider"]) { await card(page).getByRole("button", { name: "Back", exact: true }).click(); await at(step); }

    await page.getByRole("button", { name: "Sign in with GitHub Copilot", exact: true }).click();
    await expect(page.getByLabel("GitHub device code")).toHaveText("TEST-0000");
    fixture.provider.authorize();
    await at("do-chat");
    await ringOn('.general-chats [aria-label="New chat"]');
    await shot(page, "do-chat");
    await page.getByRole("button", { name: "New", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New", exact: true });
    await expect(dialog.getByRole("note")).toContainText("New chat");
    await shot(page, "do-chat-dialog");
    await dialog.getByRole("button", { name: /^New chat/ }).click();
    const chooseModel = async () => {
      const model = page.getByRole("button", { name: /^Model:/ });
      if (/Generated Copilot model/.test(await model.innerText())) return;
      await model.click();
      await page.getByRole("dialog", { name: "Model", exact: true }).getByRole("button", { name: "Choose model", exact: true }).click();
      await page.getByRole("menu", { name: "Models", exact: true }).getByRole("menuitemradio", { name: /Generated Copilot model/ }).click();
      await page.keyboard.press("Escape");
    };
    await expect(prompt).toHaveValue("What can Moguri do?");
    await chooseModel();
    await expect(card(page).getByRole("heading")).toHaveText("Send your first prompt");
    await ringOn(".main-pane .composer-send");
    await shot(page, "do-chat-send");
    await send.click();

    await at("do-project");
    await shot(page, "do-project");
    await card(page).getByRole("button", { name: "Import a folder" }).click();
    await dialog.getByLabel("Local folder path").fill(fixture.project);
    await dialog.getByRole("button", { name: "Import", exact: true }).click();
    await at("do-project-chat");
    const project = page.locator(".project-group[data-tour]");
    await ringOn(".project-group[data-tour] > .project-row");
    await ringOn(".project-group[data-tour] .project-new-session", ".guide-ring-button");
    await expect(project.locator(".project-new-session")).toHaveCSS("opacity", "1");
    await shot(page, "do-project-chat");
    await project.locator(".project-new-session").click();
    await page.getByRole("menuitem", { name: "New session" }).click();
    await expect(prompt).toHaveValue("Explain how this project is organized.");
    await chooseModel();
    await ringOn(".main-pane .composer-send");
    await shot(page, "do-project-chat-send");
    await send.click();
    await at("end");
    // Only external sessions carry a provider logo (D108).
    await expect(page.locator(".session-link").first()).toBeVisible();
    await expect(page.locator(".session-link .provider-logo")).toHaveCount(0);
    expect(sessions().filter((session) => session.messages.some((message) => message.role === "user"))).toHaveLength(2);
    await shot(page, "end");
    await card(page).getByRole("button", { name: "Finish", exact: true }).click();
    await expect(card(page)).toHaveCount(0);

    await page.reload(); await waitForWorkspace(page);
    await expect(card(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally { await app.close(); sdk.disconnect(); await fixture.close(); }
});

test("every level points at controls that exist, and a tour left halfway continues from Settings", async () => {
  test.setTimeout(ciTime(120_000));
  const fixture = await setupFixture(), app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow();
    await waitForWorkspace(page);
    await expect(page.getByRole("status", { name: "Hint" })).toHaveCount(0);
    for (const level of GUIDE_LEVELS.map((entry) => entry.id).filter((id): id is Exclude<GuideLevel, "ide"> => id !== "ide")) {
      const steps = tourSteps(level).filter((step) => !step.task);
      await seed(page, { level, tour: { status: "active", step: steps[0]!.id } });
      for (const step of steps.filter((entry) => entry.id !== "end")) {
        await expect(card(page)).toHaveAttribute("data-guide-step", step.id);
        await expect(page.locator(".guide-ring"), `${level}: ${step.id}`).toBeVisible();
        const overlap = () => page.evaluate(() => {
          const ring = document.querySelector(".guide-ring")!.getBoundingClientRect(), box = document.querySelector(".guide-card")!.getBoundingClientRect();
          return box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight ? "off screen" : box.left < ring.right - 4 && box.right > ring.left + 4 && box.top < ring.bottom - 4 && box.bottom > ring.top + 4 ? "covers its target" : "clear";
        });
        await expect.poll(overlap, `${level}: ${step.id}`).toBe("clear");
        await shot(page, `${level}-${step.id}`);
        await next(page).click();
      }
      await expect(card(page)).toHaveAttribute("data-guide-step", "do-provider");
    }

    // Escape on the card leaves the tour; the app stays as it was.
    await card(page).getByRole("button", { name: "Back", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(card(page)).toHaveCount(0);
    await openSettingsSection(page, "General");
    await page.getByRole("button", { name: "Continue the tour" }).click();
    await expect(card(page)).toHaveAttribute("data-guide-step", "ask");
    await card(page).getByRole("button", { name: "Leave tour" }).click();
    await openSettingsSection(page, "General");
    await page.getByLabel("Experience with coding agents").selectOption("cli");
    await page.getByRole("button", { name: "Continue the tour" }).click();
    await expect(card(page)).toContainText("You know it as");
  } finally { await app.close(); await fixture.close(); }
});

test("hints appear one at a time after the tour and turn off from the hint or Settings", async () => {
  test.setTimeout(ciTime(90_000));
  const fixture = await setupFixture(), app = await launch(fixture.directory);
  try {
    const page = await app.firstWindow(), hint = page.locator(".guide-hint");
    await waitForWorkspace(page);
    const finished = { level: "cli", tour: { status: "finished", step: "end" } } as const;
    await seed(page, finished);
    await expect(hint).toHaveAttribute("data-hint", "ask");
    await shot(page, "hint");
    await hint.getByRole("button", { name: "Dismiss hint" }).click();
    await expect(hint).toHaveCount(0);
    await page.reload(); await waitForWorkspace(page);
    await expect(page.getByLabel("Prompt", { exact: true })).toBeVisible();
    await expect(hint).toHaveCount(0);

    await seed(page, finished);
    await hint.getByRole("button", { name: "Turn off hints" }).click();
    await expect(hint).toHaveCount(0);
    await openSettingsSection(page, "General");
    const toggle = page.getByRole("switch", { name: "Show hints while I work" });
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect(toggle).toBeChecked();
    await shot(page, "settings");
    await page.getByRole("button", { name: "Back to session", exact: true }).click();
    await hint.getByRole("button", { name: "Ask Moguri" }).click();
    await expect(page.getByRole("button", { name: "Draft prompt: Tour the app" })).toBeVisible();
    await expect(hint).toHaveCount(0);
  } finally { await app.close(); await fixture.close(); }
});
