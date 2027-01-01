import assert from "node:assert/strict";
import test from "node:test";
import { claudeModelRefusal, type ClaudeInstallation, type MoguriSdk, type Snapshot } from "@moguri-dev/sdk";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ClaudeInstallationPanel } from "../apps/desktop/src/ClaudeInstallationPanel.tsx";
import { claudeSignInWanted } from "../apps/desktop/src/ClaudeSignIn.tsx";
import { claudeInstallationOf, goneClaudeModel } from "../apps/desktop/src/claude-installation.ts";

const PINNED = "claude-agent.claude-opus-9-1";
const installation = (extra: Partial<ClaudeInstallation> = {}, update: Partial<ClaudeInstallation["update"]> = {}, signIn: Partial<ClaudeInstallation["signIn"]> = {}): ClaudeInstallation => ({
  version: "9.0.1", latest: "9.0.2", channel: "latest", outdated: true, models: "reported", modelsDiagnostic: null, ...extra,
  update: { method: "claude-update", command: "claude update", available: true, reason: null, running: false, last: null, ...update },
  signIn: { signedOut: false, available: true, reason: null, running: false, last: null, ...signIn } });
const panel = (value: ClaudeInstallation | null, autoUpdate = false) => renderToStaticMarkup(createElement(ClaudeInstallationPanel, {
  sdk: { models: {} } as unknown as MoguriSdk, installation: value, autoUpdate, disabled: false, setAutoUpdate: () => {} }));
const snapshot = (value: ClaudeInstallation, ids: { id: string; name: string; resolvedModel?: string }[], extra: object = {}) => ({ provider: {
  models: ids.map((model) => ({ ...model, providerId: "claude-agent" })),
  catalogue: { providers: [{ id: "claude-agent", enabled: true, status: "connected", installation: value, ...extra }], models: ids.map((model) => ({ offerings: [{ model }] })) } } }) as unknown as Snapshot;

test("an outdated Claude Code shows both versions, its own update command and an Update button; the automatic switch is off", () => {
  const html = panel(installation());
  assert.match(html, /Installed version<\/dt><dd>9\.0\.1/); assert.match(html, /Newest version<\/dt><dd>9\.0\.2 \(latest channel\)/); assert.match(html, />Outdated</);
  assert.match(html, /<button[^>]*>Update Claude Code<\/button>.*<code>claude update<\/code>/);
  assert.match(html, /<input role="switch" type="checkbox"\/>Update Claude Code automatically/);
  assert.match(panel(installation(), true), /role="switch" type="checkbox" checked=""/);
});

test("a current Claude Code offers no update, and an unknown newest version is said to be unknown", () => {
  const current = panel(installation({ version: "9.0.2", outdated: false }));
  assert.match(current, />Up to date</); assert.doesNotMatch(current, /Update Claude Code<\/button>/);
  assert.match(panel(installation({ latest: null, outdated: false })), /Not known.*The newest version is not known.*Update Claude Code<\/button>/);
});

test("an install Moguri cannot update shows the reason and the command to run, and no Update button", () => {
  const html = panel(installation({}, { method: "manual", available: false, command: "sudo generated upgrade", reason: "Generated: it needs administrator rights." }));
  assert.match(html, /Generated: it needs administrator rights\./); assert.match(html, /<code aria-label="Claude Code update command">sudo generated upgrade<\/code>/);
  assert.doesNotMatch(html, /Update Claude Code<\/button>/);
});

test("progress, a failure with the updater's own words, a result and an unreadable model list are shown", () => {
  const running = panel(installation({}, { running: true }));
  assert.match(running, /aria-busy="true"/); assert.match(running, /Updating Claude Code with claude update/); assert.doesNotMatch(running, /Update Claude Code<\/button>/);
  const last = { from: "9.0.1", to: "9.0.1", at: "2026-01-05T12:00:00.000Z", automatic: false };
  assert.match(panel(installation({}, { last: { ...last, outcome: "failed", error: "Generated: no permission." } })), /role="alert".*The update of Claude Code failed, so Claude Code 9\.0\.1 stays in use\. Generated: no permission\./);
  assert.match(panel(installation({}, { last: { ...last, outcome: "failed", error: "Generated.", automatic: true } })), /The automatic update of Claude Code failed/);
  assert.match(panel(installation({ version: "9.0.2", outdated: false }, { last: { ...last, to: "9.0.2", outcome: "updated", error: null } })), /Updated from 9\.0\.1 to 9\.0\.2/);
  assert.match(panel(installation({ models: "aliases", modelsDiagnostic: "Generated: only the model families are offered." })), /data-alert-tone="warning".*only the model families are offered/);
});

test("a pinned version that is gone is named, and nothing is said for an alias, an offered version or a provider that is not ready", () => {
  const alias = { id: "claude-agent.opus", name: "Claude Agent / Opus 9.2", resolvedModel: "claude-opus-9-2" }, listed = snapshot(installation(), [alias]);
  // The service's own words, so what Send would answer and what the composer says never differ.
  for (const state of [installation(), installation({ version: "9.0.2", outdated: false }), installation({ latest: null, outdated: false }), installation({ models: "aliases" })]) {
    assert.equal(goneClaudeModel(snapshot(state, [alias]), PINNED), claudeModelRefusal(state, "claude-opus-9-1"));
  }
  assert.match(goneClaudeModel(listed, PINNED)!, /^Claude Code 9\.0\.1 doesn't list claude-opus-9-1\. Update to 9\.0\.2/);
  assert.match(goneClaudeModel(snapshot(installation(), [{ ...alias, name: "Claude Agent / Opus 9.1", resolvedModel: "claude-opus-9-1" }]), PINNED)!, /only as Claude Agent \/ Opus 9\.1/);
  assert.match(goneClaudeModel(snapshot(installation({ models: "aliases" }), [alias]), PINNED)!, /model list could not be read/);
  assert.equal(goneClaudeModel(snapshot(installation(), [alias, { id: PINNED, name: "Claude Agent / Opus 9.1" }]), PINNED), null);
  for (const id of [null, "claude-agent.haiku", "generated-other"]) assert.equal(goneClaudeModel(listed, id), null);
  for (const extra of [{ status: "connecting" }, { enabled: false }]) assert.equal(goneClaudeModel(snapshot(installation(), [alias], extra), PINNED), null);
  assert.equal(claudeInstallationOf(listed)?.version, "9.0.1");
});

test("an update that waits says why; one the user asked for is not offered again, one that is only due still is", () => {
  const reason = "Generated: it starts when your Claude Agent chat has finished.";
  const asked = panel(installation({}, { waiting: { reason, automatic: false } }));
  assert.match(asked, /role="status">Generated: it starts when/); assert.doesNotMatch(asked, /Update Claude Code<\/button>/);
  assert.match(panel(installation({}, { waiting: { reason, automatic: true } })), /Generated: it starts when.*Update Claude Code<\/button>/);
});

test("the installed version has its own Refresh, and the automatic switch does not promise to wait for every session", () => {
  const html = panel(installation());
  assert.match(html, /<dd>9\.0\.1 <button[^>]*>.*?Refresh<\/button><\/dd>/);
  assert.match(html, /once its own Claude Agent chats have finished/); assert.doesNotMatch(html, /no Claude session is running/);
});

test("a sign-in is wanted when nobody is signed in, or a Claude chat or the model list was refused because of it", () => {
  const chat = (modelId: string, lastError: string | null, updatedAt = "2026-01-02T00:00:00.000Z") => ({ controls: { modelId }, lastError, updatedAt }) as Parameters<typeof claudeSignInWanted>[1];
  const expired = "Your login expired. Sign in again to continue.", works = snapshot(installation(), []);
  assert.equal(claudeSignInWanted(works), null);
  assert.match(claudeSignInWanted(snapshot(installation({}, {}, { signedOut: true }), []))!, /not signed in/);
  assert.equal(claudeSignInWanted(snapshot(installation({}, {}, { signedOut: true }), [], { enabled: false })), null);
  assert.match(claudeSignInWanted(snapshot(installation({ modelsDiagnostic: "The model list could not be read. Its sign-in was refused." }), []))!, /couldn't be refreshed/);
  assert.match(claudeSignInWanted(works, chat("claude-agent.opus", expired))!, /this chat stopped/);
  assert.equal(claudeSignInWanted(works, chat("codex-agent.generated", expired)), null);
  assert.equal(claudeSignInWanted(works, chat("claude-agent.opus", "You've hit your limit")), null);
  const since = (at: string) => snapshot(installation({}, {}, { last: { outcome: "signed_in", at, error: null } }), []);
  assert.equal(claudeSignInWanted(since("2026-01-03T00:00:00.000Z"), chat("claude-agent.opus", expired)), null);
  assert.match(claudeSignInWanted(since("2026-01-01T00:00:00.000Z"), chat("claude-agent.opus", expired))!, /this chat stopped/);
});

test("Settings starts and cancels the sign-in, and names the command where no browser can open", () => {
  assert.match(panel(installation({}, {}, { signedOut: true })), /class="primary"[^>]*>Sign in to Claude Code/);
  assert.match(panel(installation({}, {}, { running: true })), /Cancel sign-in.*Finish the sign-in in your browser/);
  const closed = panel(installation({}, {}, { available: false, reason: "No browser here." }));
  assert.doesNotMatch(closed, />Sign in to Claude Code</); assert.match(closed, /No browser here\. Run <code>claude auth login/);
  assert.match(panel(installation({}, {}, { last: { outcome: "failed", at: "2026-01-02T00:00:00.000Z", error: "Nobody finished it." } })), /did not finish\. Nobody finished it/);
});
