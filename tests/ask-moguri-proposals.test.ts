import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultSettings, parse, SettingsSchema, themePalettes, type MoguriSdk, type Snapshot, type UserSettings } from "@moguri-dev/sdk";
import { InvalidProposalNote, McpServerProposalCard, SettingChangeCard } from "../apps/desktop/src/AskMoguriProposals.tsx";
import { answerParts, appliedSettings, applicableSetting, ASK_MOGURI_APPLICABLE, mcpServerProposal, settingChangeProposal,
  type AnswerPart, type McpServerProposal, type SettingChangeProposal } from "../apps/desktop/src/ask-moguri-proposals.ts";
import { McpInstallPanel } from "../apps/desktop/src/McpInstallPanel.tsx";
import { SETTINGS_GROUPS, type SettingsTab } from "../apps/desktop/src/settings-catalog.ts";
import { SettingsLinkContext } from "../apps/desktop/src/settings-focus.ts";
import { SECTION_SETTINGS, settingSlug } from "../apps/desktop/src/settings-map.ts";

const change = (value: unknown): SettingChangeProposal => {
  const part = settingChangeProposal(value);
  assert.equal(part.type, "setting", JSON.stringify(part));
  return (part as Extract<AnswerPart, { type: "setting" }>).proposal;
};
const block = (language: string, value: unknown) => `\`\`\`${language}\n${typeof value === "string" ? value : JSON.stringify(value)}\n\`\`\``;

test("the allowlist is explicit data: exactly these presentation settings, each one a listed setting with closed values", () => {
  assert.deepEqual(ASK_MOGURI_APPLICABLE.map((entry) => `${entry.section}/${settingSlug(entry.name)}`), [
    "appearance/theme", "appearance/color-palette", "appearance/clock", "notifications/show-in-app-attention-dots-and-icons",
    "notifications/play-application-sounds-while-moguri-is-focused", "startup/default-response-verbosity",
  ]);
  for (const entry of ASK_MOGURI_APPLICABLE) {
    assert.ok(SECTION_SETTINGS[entry.section].includes(entry.name), `${entry.name} is a listed setting of ${entry.section}`);
    assert.ok(entry.choices.length >= 2 && new Set(entry.choices.map((choice) => choice.value)).size === entry.choices.length, entry.name);
    // Every value the allowlist can write is one the settings schema accepts, and reads back as itself.
    for (const choice of entry.choices) {
      const next = parse(SettingsSchema, entry.write(defaultSettings(), choice.value));
      assert.equal(entry.read(next), choice.value, `${entry.name} = ${String(choice.value)}`);
    }
  }
  assert.deepEqual(applicableSetting("appearance", "color-palette")!.choices.map((choice) => choice.value), themePalettes.map((palette) => palette.id));
});

test("an allowlisted change touches only its own field", () => {
  const base = defaultSettings();
  for (const entry of ASK_MOGURI_APPLICABLE) for (const choice of entry.choices) {
    const next = appliedSettings(base, entry, choice.value);
    if (entry.read(base) === choice.value) { assert.equal(next, null, `${entry.name} already has ${String(choice.value)}`); continue; }
    const before = structuredClone(base) as unknown as Record<string, Record<string, unknown>>, after = structuredClone(next) as unknown as Record<string, Record<string, unknown>>;
    const changed = Object.keys(after).filter((key) => JSON.stringify(after[key]) !== JSON.stringify(before[key]));
    assert.equal(changed.length, 1, `${entry.name} changed ${changed.join(", ")}`);
    // Undo is the same write with the value read before the change.
    const undone = parse(SettingsSchema, entry.write(next!, entry.read(base)));
    for (const other of ASK_MOGURI_APPLICABLE) assert.equal(other.read(undone), other.read(base), `${entry.name} undo keeps ${other.name}`);
  }
});

test("default deny: every setting outside the allowlist is link-only, whatever the model writes", () => {
  const allowed = new Set(ASK_MOGURI_APPLICABLE.map((entry) => `${entry.section}/${settingSlug(entry.name)}`));
  let denied = 0;
  for (const group of SETTINGS_GROUPS) for (const item of group.items) for (const name of SECTION_SETTINGS[item.id as SettingsTab]) {
    const address = `${item.id}/${settingSlug(name)}`;
    if (allowed.has(address)) continue;
    denied++;
    for (const to of [true, false, "on", "auto", "none", ""]) {
      const proposal = change({ setting: address, to });
      assert.equal(proposal.kind, "link-only", address);
      assert.equal(proposal.kind === "link-only" && proposal.link, `#settings/${address}`);
    }
  }
  assert.ok(denied > 350, `${denied} settings are link-only`);
  // The settings the owner named as never applied from a chat.
  for (const address of ["permissions/default-autonomy", "permissions/default-tool-permission", "permissions/global-allowed-environments", "permissions/allowed-execution-environments",
    "permissions/remembered-approvals", "permissions/allowed-website", "budgets/current-profile-hard-policy", "budgets/global-hard-policy", "budgets/model-specific-usd-overrides",
    "localModels/api-key", "remote/remote-model-api-key", "linear/linear-personal-api-key", "mcpServers/bearer-credential-not-saved-in-settings", "mcpServers/client-secret-only-if-required",
    "mcpServers/add-a-server", "mcpServers/allow-remote-mcp-access-forwarding", "providers/accounts", "project/repository-script-trust", "skills/pinned-skill-publisher",
    "hooks/hook-definition-json", "phone/let-paired-phones-reach-moguri", "sendbox/allow-the-selected-model-providers-https-endpoint-and-dns-aliases",
    "interactions/ask-before-attaching-content-from-a-session", "retention/confirm-before-deleting-a-session", "startup/default-model", "systemPrompt/editable-system-prompt",
    "notifications/include-session-title-and-message-preview-in-os-banners-and-phone-notifications"]) {
    assert.ok(!allowed.has(address), address);
    assert.equal(change({ setting: address, to: true }).kind, "link-only", address);
  }
  // A setting the map does not list, a whole section and an experimental feature are denied too.
  assert.equal(change({ setting: "permissions/some-future-setting", to: "allow" }).kind, "link-only");
  assert.equal(change({ setting: "experimental/any-experiment", to: true }).kind, "link-only");
  assert.equal(settingChangeProposal({ setting: "appearance", to: "light" }).type, "invalid");
  assert.equal(settingChangeProposal({ setting: "no-such-section/theme", to: "light" }).type, "invalid");
});

test("a proposal is typed and validated: closed shape, known values, no extra fields", () => {
  const theme = change({ setting: "appearance/theme", from: "dark", to: "light" });
  assert.ok(theme.kind === "change" && theme.entry.name === "Theme" && theme.to === "light" && theme.assumed === "dark");
  const linked = change({ setting: "#settings/appearance/color-palette", to: " Ocean " });
  assert.ok(linked.kind === "change" && linked.to === "ocean" && linked.assumed === undefined);
  const dots = change({ setting: "notifications/show-in-app-attention-dots-and-icons", to: false });
  assert.ok(dots.kind === "change" && dots.to === false);
  assert.ok(change({ setting: "notifications/show-in-app-attention-dots-and-icons", to: "true" }).kind === "change");
  const unknownValue = change({ setting: "appearance/theme", to: "sepia" });
  assert.ok(unknownValue.kind === "link-only" && unknownValue.link === "#settings/appearance/theme" && /value this setting does not have/.test(unknownValue.reason));
  for (const invalid of [undefined, null, "appearance/theme", [], {}, { setting: "appearance/theme" }, { to: "light" }, { setting: "appearance/theme", to: 3 },
    { setting: "appearance/theme", to: { value: "light" } }, { setting: "appearance/theme", to: "light", acknowledge: true }, { setting: "", to: "light" },
    { setting: "appearance/theme", to: "light", settings: { permissions: {} } }]) assert.equal(settingChangeProposal(invalid).type, "invalid", JSON.stringify(invalid));
});

test("an MCP server proposal carries a name and a transport only: no id, no enabled flag, no secret field", () => {
  assert.deepEqual(mcpServerProposal({ name: " docs ", transport: { type: "http", url: "https://mcp.example.com/mcp", auth: "oauth" } }),
    { type: "mcp", proposal: { name: "docs", transport: { type: "http", url: "https://mcp.example.com/mcp", auth: "oauth" } } });
  assert.deepEqual(mcpServerProposal({ name: "files", transport: { type: "stdio", command: "npx" } }),
    { type: "mcp", proposal: { name: "files", transport: { type: "stdio", command: "npx", args: [] } } });
  assert.deepEqual(mcpServerProposal({ name: "plain", transport: { type: "http", url: "http://127.0.0.1:8080/mcp" } }),
    { type: "mcp", proposal: { name: "plain", transport: { type: "http", url: "http://127.0.0.1:8080/mcp", auth: "none" } } });
  for (const invalid of [null, {}, { name: "docs" }, { name: "", transport: { type: "stdio", command: "npx" } }, { name: "docs", transport: { type: "stdio" } },
    { name: "docs", enabled: true, transport: { type: "stdio", command: "npx" } }, { id: "generated", name: "docs", transport: { type: "stdio", command: "npx" } },
    { name: "docs", transport: { type: "http", url: "https://mcp.example.com/mcp", token: "generated-token" } },
    { name: "docs", transport: { type: "http", url: "https://mcp.example.com/mcp", headers: { Authorization: "Bearer generated" } } },
    { name: "docs", transport: { type: "stdio", command: "npx", env: { API_KEY: "generated" } } },
    { name: "docs", transport: { type: "http", url: "file:///etc/hosts" } }, { name: "docs", transport: { type: "http", url: "https://mcp.example.com/mcp", auth: "basic" } },
    { name: "docs", transport: { type: "sse", url: "https://mcp.example.com/sse" } }]) assert.equal(mcpServerProposal(invalid).type, "invalid", JSON.stringify(invalid));
});

test("only closed proposal blocks of an answer become cards; other text and code stay text", () => {
  const answer = `You can switch it here: [Theme](#settings/appearance/theme).\n\n${block("moguri-setting-change", { setting: "appearance/theme", to: "light" })}\n\nAnd a server:\n\n${
    block("moguri-mcp-server", { name: "docs", transport: { type: "stdio", command: "npx", args: ["-y", "generated-mcp"] } })}\n\nDone.`;
  assert.deepEqual(answerParts(answer).map((part) => part.type), ["text", "setting", "text", "mcp", "text"]);
  assert.deepEqual(answerParts("Plain answer with `moguri-setting-change` in prose."), [{ type: "text", text: "Plain answer with `moguri-setting-change` in prose." }]);
  assert.deepEqual(answerParts(block("json", { setting: "appearance/theme", to: "light" })).map((part) => part.type), ["text"]);
  // A block that is still streaming has no closing fence and stays text.
  assert.deepEqual(answerParts('```moguri-setting-change\n{ "setting": "appearance/theme", "to": "light" }').map((part) => part.type), ["text"]);
  assert.deepEqual(answerParts(block("moguri-setting-change", "not json")).map((part) => part.type), ["invalid"]);
  assert.deepEqual(answerParts(block("moguri-setting-change", { setting: "permissions/default-autonomy", to: "full" })).map((part) => part.type === "setting" && part.proposal.kind), ["link-only"]);
  assert.deepEqual(answerParts(""), []);
});

const sdkStub = { getState: () => ({ snapshot: null }), settings: { update: async () => { throw new Error("A static render never saves."); } } } as unknown as MoguriSdk;
const snapshotOf = (values: UserSettings) => ({ settings: { values, revision: 7 } }) as unknown as Snapshot;
const card = (proposal: SettingChangeProposal, values = defaultSettings()) => renderToStaticMarkup(createElement(SettingsLinkContext.Provider, { value: () => undefined },
  createElement(SettingChangeCard, { id: "generated-message:1", sdk: sdkStub, snapshot: snapshotOf(values), proposal })));

test("the confirmation card shows the saved value before and the proposed value after, and waits for the user", () => {
  const html = card(change({ setting: "appearance/theme", from: "system", to: "light" }));
  assert.match(html, /<section class="setting-proposal" aria-label="Proposed change to Theme">/);
  assert.match(html, /<dt>Now<\/dt><dd>Dark<\/dd><dt>After<\/dt><dd>Light<\/dd>/);
  assert.match(html, /Moguri assumed it was System\. The value shown under Now is the saved one\./);
  assert.match(html, /<button type="button" class="primary">Apply change<\/button>/); assert.match(html, /<button type="button">Open in Settings<\/button>/);
  assert.match(html, /Nothing changes until you choose Apply change\./); assert.doesNotMatch(html, />Undo</);
  const same = card(change({ setting: "appearance/theme", to: "dark" }));
  assert.match(same, /Theme is already set to Dark\. Nothing to change\./); assert.doesNotMatch(same, /Apply change<\/button>/);
  const toggle = card(change({ setting: "notifications/show-in-app-attention-dots-and-icons", to: false }));
  assert.match(toggle, /<dt>Now<\/dt><dd>On<\/dd><dt>After<\/dt><dd>Off<\/dd>/);
});

test("a link-only setting gets an explanation and a link, never an Apply button", () => {
  const html = card(change({ setting: "permissions/default-autonomy", to: "full" }));
  assert.match(html, /aria-label="Settings suggestion"/); assert.match(html, /Boundaries \/ Guardrails \/ Default autonomy/);
  assert.match(html, /Moguri can&#x27;t change this setting from a chat\./); assert.match(html, /Open in Settings<\/button>/); assert.doesNotMatch(html, /Apply/);
  assert.match(renderToStaticMarkup(createElement(InvalidProposalNote, { reason: "Nothing was changed." })), /role="note">Nothing was changed\./);
});

test("an MCP proposal card shows exactly what would be added and saves nothing; the form it fills still needs Add server", () => {
  const proposal: McpServerProposal = { name: "docs", transport: { type: "stdio", command: "npx", args: ["-y", "generated-mcp"] } };
  const html = renderToStaticMarkup(createElement(SettingsLinkContext.Provider, { value: () => undefined }, createElement(McpServerProposalCard, { proposal })));
  assert.match(html, /aria-label="Proposed MCP server docs"/); assert.match(html, /<dt>Command<\/dt><dd><code>npx<\/code><\/dd>/); assert.match(html, /<code>-y generated-mcp<\/code>/);
  assert.match(html, /<button type="button">Review in Settings<\/button>/); assert.match(html, /Nothing is added yet\./);
  const remote = renderToStaticMarkup(createElement(McpServerProposalCard, { proposal: { name: "remote", transport: { type: "http", url: "https://mcp.example.com/mcp", auth: "bearer" } } }));
  assert.match(remote, /<dt>Sign-in<\/dt><dd>Bearer token<\/dd>/); assert.match(remote, /<button type="button" disabled="" title="Settings can&#x27;t be opened from here\.">Review in Settings/);
  let saved = 0;
  const panel = renderToStaticMarkup(createElement(McpInstallPanel, { servers: [], disabled: false, save: async () => { saved++; }, proposal: { id: "generated", server: proposal } }));
  assert.match(panel, /<legend>Add a server<\/legend>/); assert.equal(saved, 0);
});
