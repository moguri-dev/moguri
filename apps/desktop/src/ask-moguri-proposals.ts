import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { themePalettes, type McpServerConfig, type UserSettings } from "@moguri-dev/sdk";
import type { SettingsTab } from "./settings-catalog.ts";
import { parseSettingsLink, settingsAddress, SETTINGS_LINK_PREFIX, type ProposableSetting } from "./settings-links.ts";
import { settingSlug } from "./settings-map.ts";

/**
 * What an Ask Moguri answer may propose (D94). Model output is untrusted advice: a proposal is parsed, checked against this
 * allowlist and shown as a card. Only the user's click applies it, through the same revision-checked `settings.update` the
 * Settings page uses.
 */
export type ProposedValue = string | boolean;
export interface ApplicableSetting {
  section: SettingsTab;
  /** The setting's name in `SECTION_SETTINGS`, and so its address. */
  name: string;
  /** Every value a proposal may carry, with the words the card shows. A switch has `true` and `false`. */
  choices: readonly { value: ProposedValue; label: string }[];
  read: (settings: UserSettings) => ProposedValue;
  write: (settings: UserSettings, value: ProposedValue) => UserSettings;
}
const switchChoices = [{ value: true, label: "On" }, { value: false, label: "Off" }] as const;
const VERBOSITY = [["inherit", "Use the shared default"], ["dry", "Dry"], ["minimal", "Minimal"], ["balanced", "Balanced"], ["detailed", "Detailed"]] as const;

/**
 * The allowlist, default deny: presentation and convenience preferences only. A setting belongs here only if no value of it can
 * widen what agents may do, read, send or spend, weaken a confirmation or policy, or touch a credential. Everything else,
 * including every setting added later, is link-only until it is listed here.
 */
export const ASK_MOGURI_APPLICABLE: readonly ApplicableSetting[] = [
  { section: "appearance", name: "Theme", choices: [{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }, { value: "system", label: "System" }],
    read: (settings) => settings.appearance.theme,
    write: (settings, value) => ({ ...settings, appearance: { ...settings.appearance, theme: value as UserSettings["appearance"]["theme"] } }) },
  { section: "appearance", name: "Color palette", choices: themePalettes.map((palette) => ({ value: palette.id, label: palette.name })),
    read: (settings) => settings.appearance.palette ?? "moguri",
    write: (settings, value) => ({ ...settings, appearance: { ...settings.appearance, palette: value as NonNullable<UserSettings["appearance"]["palette"]> } }) },
  { section: "appearance", name: "Clock", choices: [{ value: "12h", label: "12-hour" }, { value: "24h", label: "24-hour" }],
    read: (settings) => settings.interactions.clock ?? "12h",
    write: (settings, value) => ({ ...settings, interactions: { ...settings.interactions, clock: value === "24h" ? "24h" : "12h" } }) },
  { section: "notifications", name: "Show in-app attention dots and icons", choices: switchChoices,
    read: (settings) => settings.notifications.inApp,
    write: (settings, value) => ({ ...settings, notifications: { ...settings.notifications, inApp: value === true } }) },
  { section: "notifications", name: "Play application sounds while Moguri is focused", choices: switchChoices,
    read: (settings) => settings.notifications.soundWhileFocused ?? true,
    write: (settings, value) => ({ ...settings, notifications: { ...settings.notifications, soundWhileFocused: value === true } }) },
  { section: "startup", name: "Default response verbosity", choices: VERBOSITY.map(([value, label]) => ({ value, label })),
    read: (settings) => settings.startup.profile.verbosity ?? "inherit",
    write: (settings, value) => {
      const { verbosity: _removed, ...profile } = settings.startup.profile;
      return { ...settings, startup: { ...settings.startup, profile: value === "inherit" ? profile : { ...profile, verbosity: value as NonNullable<UserSettings["startup"]["profile"]["verbosity"]> } } };
    } },
];
/** The allowlist as the bundled settings map lists it for the model. */
export const proposableSettings = (): ProposableSetting[] => ASK_MOGURI_APPLICABLE.map((entry) => ({ section: entry.section, name: entry.name, values: entry.choices.map((choice) => String(choice.value)) }));
export const applicableSetting = (section: SettingsTab, slug: string): ApplicableSetting | null =>
  ASK_MOGURI_APPLICABLE.find((entry) => entry.section === section && settingSlug(entry.name) === slug) ?? null;
export const choiceLabel = (entry: ApplicableSetting, value: ProposedValue): string => entry.choices.find((choice) => choice.value === value)?.label ?? String(value);

export const SETTING_CHANGE_BLOCK = "moguri-setting-change";
export const MCP_SERVER_BLOCK = "moguri-mcp-server";
const SettingChangeSchema = Type.Object({
  setting: Type.String({ minLength: 1, maxLength: 240 }),
  to: Type.Union([Type.String({ maxLength: 120 }), Type.Boolean()]),
  from: Type.Optional(Type.Union([Type.String({ maxLength: 120 }), Type.Boolean()])),
}, { additionalProperties: false });
/** No `id`, `enabled` or credential field: the user names, adds and signs in to a server themselves. */
const McpServerProposalSchema = Type.Object({
  name: Type.String({ minLength: 1, maxLength: 120, pattern: "^[^\\u0000-\\u001f\\u007f]+$" }),
  transport: Type.Union([
    Type.Object({ type: Type.Literal("stdio"), command: Type.String({ minLength: 1, maxLength: 4096 }), args: Type.Optional(Type.Array(Type.String({ maxLength: 4096 }), { maxItems: 64 })) }, { additionalProperties: false }),
    Type.Object({ type: Type.Literal("http"), url: Type.String({ minLength: 1, maxLength: 2048, pattern: "^https?://" }), auth: Type.Optional(Type.Union([Type.Literal("none"), Type.Literal("bearer"), Type.Literal("oauth")])) }, { additionalProperties: false }),
  ]),
}, { additionalProperties: false });
export type McpServerProposal = Pick<McpServerConfig, "name" | "transport">;

export type SettingChangeProposal =
  | { kind: "change"; entry: ApplicableSetting; to: ProposedValue; assumed?: ProposedValue }
  /** A setting Ask Moguri may not change, or a value it does not have: the card only explains and links. */
  | { kind: "link-only"; link: string; title: string; reason: string };
export type AnswerPart =
  | { type: "text"; text: string }
  | { type: "setting"; proposal: SettingChangeProposal }
  | { type: "mcp"; proposal: McpServerProposal }
  | { type: "invalid"; reason: string };

function json(text: string): unknown { try { return JSON.parse(text); } catch { return undefined; } }
/** Checks one proposed change against the allowlist. Never throws: anything outside it becomes link-only or invalid. */
export function settingChangeProposal(value: unknown): Extract<AnswerPart, { type: "setting" | "invalid" }> {
  if (!Value.Check(SettingChangeSchema, value)) return { type: "invalid", reason: "Moguri proposed a settings change in a form this app does not accept. Nothing was changed." };
  const proposal = value as Static<typeof SettingChangeSchema>;
  const link = parseSettingsLink(proposal.setting.startsWith(SETTINGS_LINK_PREFIX) ? proposal.setting : `${SETTINGS_LINK_PREFIX}/${proposal.setting}`);
  if (!link || link.unknownSection !== undefined || !link.setting) return { type: "invalid", reason: "Moguri proposed a change to a setting this app does not have. Nothing was changed." };
  const entry = applicableSetting(link.section, link.setting), address = `${SETTINGS_LINK_PREFIX}/${link.section}/${link.setting}`;
  if (!entry) return { type: "setting", proposal: { kind: "link-only", link: address, title: link.setting.replaceAll("-", " "),
    reason: "Moguri can't change this setting from a chat. Open it in Settings and change it yourself." } };
  const match = (candidate: ProposedValue) => entry.choices.find((choice) => choice.value === candidate || typeof candidate === "string" && String(choice.value) === candidate.trim().toLowerCase());
  const to = match(proposal.to);
  if (!to) return { type: "setting", proposal: { kind: "link-only", link: settingsAddress(entry.section, entry.name), title: entry.name,
    reason: "Moguri proposed a value this setting does not have. Open it in Settings to see the choices." } };
  const assumed = proposal.from === undefined ? undefined : match(proposal.from)?.value;
  return { type: "setting", proposal: { kind: "change", entry, to: to.value, ...(assumed === undefined ? {} : { assumed }) } };
}
export function mcpServerProposal(value: unknown): Extract<AnswerPart, { type: "mcp" | "invalid" }> {
  if (!Value.Check(McpServerProposalSchema, value)) return { type: "invalid", reason: "Moguri proposed an MCP server in a form this app does not accept. Nothing was added." };
  const proposal = value as Static<typeof McpServerProposalSchema>;
  return { type: "mcp", proposal: { name: proposal.name.trim(), transport: proposal.transport.type === "stdio" ?
    { type: "stdio", command: proposal.transport.command.trim(), args: proposal.transport.args ?? [] } : { type: "http", url: proposal.transport.url.trim(), auth: proposal.transport.auth ?? "none" } } };
}

const BLOCK = new RegExp(`^\`\`\`(${SETTING_CHANGE_BLOCK}|${MCP_SERVER_BLOCK})[ \\t]*\\r?\\n([\\s\\S]*?)\\r?\\n\`\`\`[ \\t]*$`, "gm");
/**
 * Splits a finished Ask Moguri answer into prose and proposal cards. Only closed fenced blocks with the two proposal languages
 * count; a block that is still streaming, or any other code, stays text.
 */
export function answerParts(text: string): AnswerPart[] {
  const parts: AnswerPart[] = [];
  let position = 0;
  for (const match of text.matchAll(BLOCK)) {
    if (match.index > position && text.slice(position, match.index).trim()) parts.push({ type: "text", text: text.slice(position, match.index) });
    const value = json(match[2]!);
    parts.push(match[1] === SETTING_CHANGE_BLOCK ? settingChangeProposal(value) : mcpServerProposal(value));
    position = match.index + match[0].length;
  }
  if (position < text.length && text.slice(position).trim()) parts.push({ type: "text", text: text.slice(position) });
  return parts;
}

/** The settings to save for a confirmed change, on top of the newest committed values. Null when the setting already has that value. */
export function appliedSettings(current: UserSettings, entry: ApplicableSetting, value: ProposedValue): UserSettings | null {
  return entry.read(current) === value ? null : entry.write(current, value);
}
