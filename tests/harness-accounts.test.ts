import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { accountUsageRows, type HarnessAccount, type HarnessAccountGroup, type LimitAlternatives, type MoguriSdk, type PlanSubscription, type Snapshot } from "@moguri-dev/sdk";
import { HarnessAccountsSettings, LimitAlternativesList } from "../apps/desktop/src/HarnessAccounts.tsx";
import { alternativeUsage, removeRefusal, selectRefusal, signInCommandLine, usageFreshness } from "../apps/desktop/src/harness-accounts.ts";

const NOW = Date.parse("2026-01-05T12:00:00.000Z"), format = (value: string) => `at ${value.slice(11, 16)}`;
const account = (patch: Partial<HarnessAccount>): HarnessAccount => ({ id: "default", harness: "claude-agent", label: "Default", kind: "default", signedIn: "signed_in", identity: null,
  createdAt: null, active: false, checkedAt: null, diagnostic: null, ...patch });
const usage = (patch: Partial<PlanSubscription>): PlanSubscription => ({ id: "claude-agent", name: "Claude Agent", plan: "max", source: "Reported by Claude Code during a turn", refreshable: false, error: null,
  windows: [{ id: "generated-5h", model: null, minutes: 300, status: "allowed", usedPercent: 42, resetsAt: "2099-01-05T15:00:00.000Z", observedAt: "2026-01-05T11:30:00.000Z" }], ...patch });
const group = (patch: Partial<HarnessAccountGroup>): HarnessAccountGroup => ({ harness: "claude-agent", name: "Claude Agent", multiple: true, variable: "CLAUDE_CONFIG_DIR", signIn: "claude auth login",
  reason: "Generated reason.", activeAccountId: "default", accounts: [], ...patch });
const snapshot = (harnesses: HarnessAccountGroup[], planUsageAccounts: PlanSubscription[] = []): Snapshot => ({ harnessAccounts: { revision: 3, harnesses }, planUsage: [], planUsageAccounts,
  settings: { revision: 1, values: { interactions: {} } } }) as unknown as Snapshot;
const sdk = {} as MoguriSdk;

test("the sign-in command sets the account folder in the host's own shell syntax", () => {
  const signIn = { command: "claude auth login", variable: "CLAUDE_CONFIG_DIR", directory: "/generated/state/it's/acct-0a1b2c3d" };
  assert.equal(signInCommandLine(signIn, false), "CLAUDE_CONFIG_DIR='/generated/state/it'\\''s/acct-0a1b2c3d' claude auth login");
  assert.equal(signInCommandLine({ ...signIn, directory: "C:\\generated\\acct-0a1b2c3d" }, true), "$env:CLAUDE_CONFIG_DIR = 'C:\\generated\\acct-0a1b2c3d'; claude auth login");
});

test("the default account is never removable, and a managed account must be signed in to be selected", () => {
  assert.match(removeRefusal(account({}))!, /never moves or removes it/);
  assert.equal(removeRefusal(account({ kind: "managed", id: "acct-0a1b2c3d", active: true })), "Select another account before removing this one.");
  assert.equal(removeRefusal(account({ kind: "managed", id: "acct-0a1b2c3d" })), null);
  assert.equal(selectRefusal(account({ active: true })), "This account is already selected.");
  assert.equal(selectRefusal(account({ kind: "managed", signedIn: "signed_out" })), "Sign in to this account first.");
  assert.equal(selectRefusal(account({ kind: "managed", signedIn: "unknown" })), "Sign in to this account first.");
  assert.equal(selectRefusal(account({ kind: "managed" })), null);
  assert.equal(selectRefusal(account({ signedIn: "signed_out" })), null);
});

test("usage states when it was read and how, or that it was never read", () => {
  assert.equal(usageFreshness(null, null, format), "Not read yet.");
  assert.equal(usageFreshness({ checkedAt: "2026-01-05T11:30:00.000Z", readBy: "turn" }, null, format), "Read at 11:30 during a turn.");
  assert.equal(usageFreshness({ checkedAt: "2026-01-05T11:30:00.000Z", readBy: "refresh" }, "2026-01-05T11:45:00.000Z", format), "Read at 11:45 on a refresh.");
  assert.match(alternativeUsage({ usage: usage({ readBy: "turn" }), checkedAt: "2026-01-05T11:30:00.000Z" }, NOW, format), /42%.*Read at 11:30 during a turn\.$/);
  assert.equal(alternativeUsage({ usage: null, checkedAt: null }, NOW, format), "Usage unknown. Not read yet.");
});

test("Settings lists every account with its own usage, source and freshness, the sign-in command, and the reason for a single-account agent", () => {
  const work = account({ id: "acct-0a1b2c3d", label: "Generated work", kind: "managed", signedIn: "signed_out", createdAt: "2026-01-02T00:00:00.000Z", diagnostic: "Not signed in. Generated diagnostic.",
    signIn: { command: "claude auth login", variable: "CLAUDE_CONFIG_DIR", directory: "/generated/state/harness-accounts/claude-agent/acct-0a1b2c3d" } });
  const value = snapshot([
    group({ accounts: [account({ active: true, identity: "max", checkedAt: "2026-01-05T11:50:00.000Z" }), work] }),
    group({ harness: "gemini-agent", name: "Gemini CLI Agent", multiple: false, variable: null, signIn: null, reason: "Generated: no documented second sign-in.", accounts: [account({ harness: "gemini-agent", active: true, signedIn: "unknown" })] }),
  ], [usage({ accountId: "default", accountLabel: "Default", checkedAt: "2026-01-05T11:30:00.000Z", readBy: "turn" })]);
  assert.equal(accountUsageRows(value, NOW).length, 3);
  const html = renderToStaticMarkup(createElement(HarnessAccountsSettings, { sdk, snapshot: value, disabled: false }));
  assert.match(html, /aria-label="Claude Agent accounts"/);
  const [claude, gemini] = html.split('aria-label="Gemini CLI Agent accounts"');
  const [first, second] = claude!.split('data-account-id="acct-0a1b2c3d"');
  assert.match(first!, /Default \(max\)<\/strong>.*>Default<\/span>.*>Selected<\/span>.*Signed in, checked/);
  assert.match(first!, /Usage: [^<]*42%[^<]*\.<\/span>.*Source: Reported by Claude Code during a turn<\/span>.*during a turn\./);
  assert.match(first!, /never moves or removes it/);
  assert.doesNotMatch(first!, /aria-label="Remove Default"|aria-label="Use Default for Claude Agent"/);
  assert.match(first!, /aria-label="Rename Default"/);
  assert.match(second!, /Not signed in. Generated diagnostic\./);
  assert.match(second!, /Usage: Not signed in\..*Not read yet\./);
  assert.match(second!, /aria-label="Sign-in command for Generated work">CLAUDE_CONFIG_DIR=&#x27;\/generated\/state\/harness-accounts\/claude-agent\/acct-0a1b2c3d&#x27; claude auth login<\/code>/);
  assert.match(second!, /Moguri does not start the sign-in/);
  assert.match(second!, /<button type="button" disabled="" aria-label="Use Generated work for Claude Agent">Use this account<\/button><span class="fine-print">Sign in to this account first\./);
  assert.match(second!, /aria-label="Remove Generated work">Remove…/);
  assert.match(second!, /aria-label="Name for a new Claude Agent account"/);
  assert.match(gemini!, /data-single-account="true">One account only\. Generated: no documented second sign-in\./);
  assert.doesNotMatch(gemini!, /Add account|Use this account|Remove…/);
  assert.equal(renderToStaticMarkup(createElement(HarnessAccountsSettings, { sdk, snapshot: { ...value, harnessAccounts: undefined } as Snapshot, disabled: false })), "");
});

test("a full agent offers no further account", () => {
  const accounts = [account({ active: true }), ...Array.from({ length: 7 }, (_, index) => account({ id: `acct-0000000${index}`, label: `Generated ${index}`, kind: "managed" }))];
  const html = renderToStaticMarkup(createElement(HarnessAccountsSettings, { sdk, snapshot: snapshot([group({ accounts })]), disabled: false }));
  assert.match(html, /Claude Agent has 8 accounts, the most one profile keeps/);
  assert.doesNotMatch(html, /Add account/);
});

test("at a limit every other account and model is listed, with a button when offered and the reason when not; nothing is preselected for the user", () => {
  const alternatives: LimitAlternatives = { harness: "claude-agent", accountId: "default", accountsNote: null,
    accounts: [
      { kind: "account", harness: "claude-agent", accountId: "default", label: "Default (max)", offered: false, reason: "This account reached the limit.", usage: null, checkedAt: null },
      { kind: "account", harness: "claude-agent", accountId: "acct-0a1b2c3d", label: "Generated work (pro)", offered: true, reason: null, usage: usage({ readBy: "refresh" }), checkedAt: "2026-01-05T11:45:00.000Z" },
      { kind: "account", harness: "claude-agent", accountId: "acct-1a1b2c3d", label: "Generated spare", offered: false, reason: "Not signed in.", usage: null, checkedAt: null }],
    models: [
      { kind: "model", modelId: "generated-hosted-old", name: "Generated hosted old", offered: true, reason: null },
      { kind: "model", modelId: "generated-hosted", name: "Generated hosted", offered: true, reason: null },
      { kind: "model", modelId: "claude-agent.generated", name: "Generated agent model", offered: false, reason: "It runs on the account that reached the limit." }] };
  const offered = [{ id: "generated-hosted-old", name: "Generated hosted old", providerId: "generated", older: true }, { id: "generated-hosted", name: "Generated hosted", providerId: "generated" }, { id: "claude-agent.generated", name: "Generated agent model" }];
  const snapshot = { provider: { models: offered, catalogue: { providers: [{ id: "generated", name: "Generated API" }], models: [] } }, modelPrices: {} } as unknown as Snapshot;
  const html = renderToStaticMarkup(createElement(LimitAlternativesList, { snapshot, alternatives, now: NOW, busy: false, pick: () => assert.fail("Nothing may be picked while rendering.") }));
  assert.match(html, /Nothing is switched for you/);
  assert.match(html, /Default \(max\)<\/strong>.*Not offered: This account reached the limit\./);
  assert.match(html, /<button type="button">Continue on Generated work \(pro\)<\/button>/);
  assert.match(html, /Generated work \(pro\)<\/strong> <span class="fine-print">[^<]*42%[^<]*Read [^<]* on a refresh\./);
  assert.match(html, /Generated spare<\/strong>.*Not offered: Not signed in\./);
  assert.equal(html.match(/<button type="button">Continue on /g)?.length, 1);
  assert.match(html, /<optgroup label="Generated API" data-model-group="provider"><option value="generated-hosted" data-model-id="generated-hosted" selected="">Generated hosted<\/option><\/optgroup><optgroup label="Generated API \/ More models" data-model-group="older"><option value="generated-hosted-old"/, "the preset choice is never an older version");
  assert.match(html, /Continue with this model/);
  assert.match(html, /1 model is not offered<\/summary>.*Generated agent model<\/span>.*It runs on the account that reached the limit\./);
  const none = renderToStaticMarkup(createElement(LimitAlternativesList, { snapshot, alternatives: { ...alternatives, accounts: [], accountsNote: "Generated: this agent keeps one account.", models: [] }, now: NOW, busy: false, pick: () => {} }));
  assert.match(none, /Generated: this agent keeps one account\./);
  assert.match(none, /No other model can be offered\./);
  assert.doesNotMatch(none, /<button/);
});
