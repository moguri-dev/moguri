import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultSettings, type MoguriSdk, type Snapshot, type UserSettings } from "@moguri-dev/sdk";
import { InvalidProposalNote, McpServerProposalCard, SettingChangeCard } from "../apps/desktop/src/AskMoguriProposals.tsx";
import { LINK_ONLY, LINK_ONLY_REASONS, SECRET_SETTINGS, type LinkOnlyReason } from "../apps/desktop/src/ask-moguri-link-only.ts";
import { answerParts, mcpServerProposal, settingChangeProposal,
  type AnswerPart, type McpServerProposal, type SettingChangeProposal } from "../apps/desktop/src/ask-moguri-proposals.ts";
import { McpInstallPanel } from "../apps/desktop/src/McpInstallPanel.tsx";
import { SettingsLinkContext } from "../apps/desktop/src/settings-focus.ts";
import { settingSlug } from "../apps/desktop/src/settings-map.ts";

const change = (value: unknown): SettingChangeProposal => {
  const part = settingChangeProposal(value);
  assert.equal(part.type, "setting", JSON.stringify(part));
  return (part as Extract<AnswerPart, { type: "setting" }>).proposal;
};
const block = (language: string, value: unknown) => `\`\`\`${language}\n${typeof value === "string" ? value : JSON.stringify(value)}\n\`\`\``;

test("a proposal is typed: one known setting and exactly one operation, no extra fields", () => {
  const theme = change({ setting: "appearance/theme", from: "dark", to: "light" });
  assert.ok(theme.kind === "change" && theme.setting.name === "Theme" && theme.assumed === "dark");
  assert.deepEqual(theme.kind === "change" && theme.operation, { type: "set", to: "light" });
  const operation = (value: unknown) => { const proposal = change(value); return proposal.kind === "change" && proposal.operation; };
  assert.deepEqual(operation({ setting: "#settings/appearance/color-palette", to: "ocean" }), { type: "set", to: "ocean" });
  assert.deepEqual(operation({ setting: "phone/allowed-tailscale-logins", add: "person@example.com" }), { type: "add", entry: "person@example.com" });
  assert.deepEqual(operation({ setting: "phone/allowed-tailscale-logins", remove: "person@example.com" }), { type: "remove", key: "person@example.com" });
  assert.deepEqual(operation({ setting: "project/project-scripts", project: "sample", edit: "test", to: { command: "npm test" } }), { type: "edit", key: "test", to: { command: "npm test" } });
  // Turning something off or clearing it is a value like any other.
  assert.deepEqual(operation({ setting: "project/preview-port", project: "sample", to: null }), { type: "set", to: null });
  for (const invalid of [undefined, null, "appearance/theme", [], {}, { setting: "appearance/theme" }, { to: "light" }, { setting: "appearance/theme", to: "light", acknowledge: true }, { setting: "", to: "light" },
    { setting: "appearance/theme", to: "light", settings: { permissions: {} } }, { setting: "appearance/theme", to: "light", confirmed: true }, { setting: "phone/allowed-tailscale-logins", add: "a@example.com", remove: "b@example.com" },
    { setting: "phone/allowed-tailscale-logins", edit: "a@example.com" }, { setting: ["appearance/theme", "appearance/clock"], to: "light" }, { setting: "appearance", to: "light" }, { setting: "no-such-section/theme", to: "light" }])
    assert.equal(settingChangeProposal(invalid).type, "invalid", JSON.stringify(invalid));
});

test("a link-only entry says why, whatever the model writes, and an unknown setting is never a change", () => {
  for (const [section, reasons] of Object.entries(LINK_ONLY)) for (const [reason, names] of Object.entries(reasons)) for (const name of names) for (const to of [true, "auto", ""]) {
    const proposal = change({ setting: `${section}/${settingSlug(name)}`, to });
    assert.deepEqual(proposal, { kind: "link-only", link: `#settings/${section}/${settingSlug(name)}`, reason: LINK_ONLY_REASONS[reason as LinkOnlyReason] }, `${section} / ${name}`);
  }
  assert.equal(change({ setting: "permissions/some-future-setting", to: "allow" }).kind, "link-only");
  assert.equal(change({ setting: "experimental/any-experiment", to: true }).kind, "link-only");
});

test("a secret never becomes a value: its card only opens the field, and a value that looks like one is dropped", () => {
  const generated = `sk-${"generated0".repeat(4)}`;
  for (const entry of SECRET_SETTINGS) {
    const proposal = change({ setting: `${entry.section}/${settingSlug(entry.name)}`, to: generated, item: "sample-row", from: generated });
    assert.equal(proposal.kind, "secret", entry.name);
    assert.ok(!JSON.stringify(proposal).includes(generated), entry.name);
  }
  assert.deepEqual(change({ setting: "general/otlp-credential-header-values", item: "x-sample-key" }), { kind: "secret", setting: SECRET_SETTINGS.find((entry) => entry.section === "general"), link: "#settings/general/otlp-x-sample-key-value", item: "x-sample-key" });
  // Everywhere else a value that carries a credential is refused without being shown or kept.
  for (const value of [{ setting: "general/your-name", to: generated }, { setting: "project/project-scripts", project: "sample", add: { name: "deploy", command: `deploy --token=${generated}` } },
    { setting: "localModels/local-model-endpoints", add: { id: "sample", name: "Sample", enabled: true, baseUrl: "http://127.0.0.1:8080/v1", auth: "bearer", apiKey: "generated-value", models: [] } }]) {
    const proposal = change(value);
    assert.ok(proposal.kind === "link-only" && /dropped it/.test(proposal.reason), JSON.stringify(value));
    assert.ok(!JSON.stringify(proposal).includes("generated"), JSON.stringify(proposal));
  }
  assert.ok(!("assumed" in change({ setting: "general/your-name", to: "Sample", from: generated })));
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
  assert.deepEqual(answerParts(block("moguri-setting-change", { setting: "skills/publisher-keys", to: "full" })).map((part) => part.type === "setting" && part.proposal.kind), ["link-only"]);
  assert.deepEqual(answerParts(""), []);
});

const sdkStub = { getState: () => ({ snapshot: null }), settings: { update: async () => { throw new Error("A static render never saves."); } } } as unknown as MoguriSdk;
const snapshotOf = (values: UserSettings) => ({ settings: { values, revision: 7 }, projects: [], provider: { models: [] } }) as unknown as Snapshot;
const card = (proposal: SettingChangeProposal, values = defaultSettings()) => renderToStaticMarkup(createElement(SettingsLinkContext.Provider, { value: () => undefined },
  createElement(SettingChangeCard, { id: "generated-message:1", sdk: sdkStub, snapshot: snapshotOf(values), proposal })));

test("the confirmation card shows the saved value before and the proposed value after, and waits for the user", () => {
  const html = card(change({ setting: "appearance/theme", from: "system", to: "light" }));
  assert.match(html, /<section class="setting-proposal" aria-label="Proposed change to Theme">/);
  assert.match(html, /<dt>Now<\/dt><dd>Dark<\/dd><dt>After<\/dt><dd>Light<\/dd>/);
  assert.match(html, /Moguri assumed it was System\. The value shown under Now is the saved one\./);
  assert.match(html, /<button type="button" class="primary">Apply change<\/button>/); assert.doesNotMatch(html, /Read this first/); assert.match(html, /<button type="button">Open in Settings<\/button>/);
  assert.match(html, /Nothing changes until you choose Apply change\./); assert.doesNotMatch(html, />Undo</);
  const same = card(change({ setting: "appearance/theme", to: "dark" }));
  assert.match(same, /Theme is already set to Dark\. Nothing to change\./); assert.doesNotMatch(same, /Apply change<\/button>/);
  const toggle = card(change({ setting: "notifications/show-in-app-attention-dots-and-icons", to: false }));
  assert.match(toggle, /<dt>Now<\/dt><dd>On<\/dd><dt>After<\/dt><dd>Off<\/dd>/);
});

test("a link-only setting gets an explanation and a link, never an Apply button", () => {
  const html = card(change({ setting: "budgets/model-prices", to: "refresh" }));
  assert.match(html, /aria-label="Settings suggestion"/); assert.match(html, /Budgets \/ Model prices/);
  assert.match(html, /Shows facts to read\. There is nothing to change\./); assert.match(html, /Open in Settings<\/button>/); assert.doesNotMatch(html, /Apply/);
  assert.match(renderToStaticMarkup(createElement(InvalidProposalNote, { reason: "Nothing was changed." })), /role="note">Nothing was changed\./);
});

test("a setting that weakens protection says what it allows and announces its second confirmation; the safe direction does not", () => {
  const html = card(change({ setting: "permissions/default-autonomy", to: "Autopilot Max" }));
  assert.match(html, /<strong>Read this first\.<\/strong> /); assert.match(html, /<button type="button" class="primary" aria-expanded="false">Apply change<\/button>/);
  assert.match(html, /Nothing changes until you choose Apply change and confirm it\./); assert.doesNotMatch(html, /Yes, change it/);
  const safer = card(change({ setting: "permissions/default-autonomy", to: "Manual" }));
  assert.match(safer, /Apply change<\/button>/); assert.doesNotMatch(safer, /Read this first/);
});

test("an invalid value says why, offers the link and has no Apply button", () => {
  for (const [value, reason] of [[{ setting: "appearance/theme", to: "sepia" }, /dark/i], [{ setting: "phone/allowed-tailscale-logins", remove: "nobody@example.com" }, /./],
    [{ setting: "retention/keep-awake-tail-minutes", to: 5000 }, /1440/], [{ setting: "project/main-branch", to: "main" }, /project/i]] as const) {
    const html = card(change(value));
    assert.doesNotMatch(html, /Apply change/, JSON.stringify(value)); assert.match(html, /Open in Settings<\/button>/);
    if (!value.setting.startsWith("phone")) { assert.match(html, reason); assert.match(html, /Nothing was changed\./); }
  }
});

test("a secret card holds no value and only opens the field", () => {
  const html = card(change({ setting: "localModels/api-key", item: "sample-endpoint", to: "generated-value" }));
  assert.match(html, /aria-label="Enter API key in Settings"/); assert.match(html, /never takes a token, key or password through a chat/);
  assert.match(html, /Enter it in Settings<\/button>/); assert.doesNotMatch(html, /generated-value|Apply change/);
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

test("a block inside a list or with Windows line ends still becomes a card", () => {
  const written = block("moguri-setting-change", { setting: "appearance/theme", to: "light" });
  for (const text of [`1. Generated step:\n\n${written.replace(/^/gm, "   ")}\n\n2. Generated next step.`, `- Generated item\n${written.replace(/^/gm, "\t")}`, `Generated.\r\n${written.replaceAll("\n", "\r\n")}\r\nGenerated.`]) {
    const parts = answerParts(text).filter((part) => part.type !== "text");
    assert.ok(parts.length === 1 && parts[0]!.type === "setting" && parts[0]!.proposal.kind === "change", text);
  }
  assert.ok(answerParts(`   \`\`\`moguri-setting-change\n   {"setting":"appearance/theme","to":"light"}`).every((part) => part.type === "text"), "an unfinished block stays text");
});
