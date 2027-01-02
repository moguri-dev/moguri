import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import type { McpServerConfig } from "@moguri-dev/sdk";
import { LINK_ONLY, LINK_ONLY_REASONS, SECRET_SETTINGS, linkOnlyReason, type LinkOnlyReason, type SecretSetting } from "./ask-moguri-link-only.ts";
import { ASK_MOGURI_SETTINGS } from "./ask-moguri-registry.ts";
import { carriesCredential, type AskSetting, type SettingOperation } from "./ask-moguri-setting.ts";
import type { SettingsTab } from "./settings-catalog.ts";
import { parseSettingsLink, settingName, settingsAddress, settingsMapMarkdown, SETTINGS_LINK_PREFIX } from "./settings-links.ts";
import { settingSlug } from "./settings-map.ts";

/**
 * What an Ask Moguri answer may propose (D94). Model output is untrusted advice: a proposal is parsed here, checked against the
 * registry and shown as a card. Only the user's click applies it, with the same revision-checked command the Settings page uses.
 */
export const askSetting = (section: SettingsTab, slug: string): AskSetting | null =>
  ASK_MOGURI_SETTINGS.find((entry) => entry.section === section && settingSlug(entry.name) === slug) ?? null;
const secretSetting = (section: SettingsTab, slug: string): SecretSetting | null =>
  SECRET_SETTINGS.find((entry) => entry.section === section && settingSlug(entry.name) === slug) ?? null;

/** The settings map the bundled reference holds as SETTINGS.md, built from the same registry the cards use. */
export function askMoguriSettingsMap(): string {
  const explained = (Object.keys(LINK_ONLY_REASONS) as LinkOnlyReason[]).map((reason) => ({ reason: LINK_ONLY_REASONS[reason],
    settings: (Object.keys(LINK_ONLY) as SettingsTab[]).flatMap((section) => (LINK_ONLY[section]![reason] ?? []).map((name) => ({ section, name }))) }));
  return settingsMapMarkdown(ASK_MOGURI_SETTINGS.map((entry) => ({ section: entry.section, name: entry.name, accepts: entry.accepts, confirmed: entry.protect !== undefined,
    list: entry.kind === "list" || entry.kind === "structured", needs: [...(entry.project ? ["`project`"] : []), ...(entry.item ? [`\`item\`, ${entry.item}`] : [])] })), SECRET_SETTINGS, explained);
}

export const SETTING_CHANGE_BLOCK = "moguri-setting-change";
export const MCP_SERVER_BLOCK = "moguri-mcp-server";
const reference = Type.String({ minLength: 1, maxLength: 4096 });
const SettingChangeSchema = Type.Object({
  setting: Type.String({ minLength: 1, maxLength: 240 }),
  to: Type.Optional(Type.Unknown()), add: Type.Optional(Type.Unknown()), remove: Type.Optional(reference), edit: Type.Optional(reference),
  project: Type.Optional(reference), item: Type.Optional(reference), from: Type.Optional(Type.Unknown()),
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
  | { kind: "change"; setting: AskSetting; operation: SettingOperation; project?: string; item?: string; /** What Moguri believed the value was. Never shown as the saved one. */ assumed?: unknown }
  /** A token, key or password: the card only opens its field. Nothing the model wrote for it is kept. */
  | { kind: "secret"; setting: SecretSetting; link: string; item?: string }
  /** An entry that is not a saved setting, or a proposal that was dropped: the card only explains and links. */
  | { kind: "link-only"; link: string; reason: string };
export type AnswerPart =
  | { type: "text"; text: string }
  | { type: "setting"; proposal: SettingChangeProposal }
  | { type: "mcp"; proposal: McpServerProposal }
  | { type: "invalid"; reason: string };

function json(text: string): unknown { try { return JSON.parse(text); } catch { return undefined; } }
/** The one operation a block asks for, or null when it asks for none or several. */
function operationOf(block: Static<typeof SettingChangeSchema>): SettingOperation | null {
  const has = (key: "to" | "add" | "remove" | "edit") => Object.hasOwn(block, key), given = [has("to") && !has("edit"), has("add"), has("remove"), has("edit")].filter(Boolean).length;
  if (given !== 1 || has("edit") && !has("to")) return null;
  return has("edit") ? { type: "edit", key: block.edit!, to: block.to } : has("add") ? { type: "add", entry: block.add } : has("remove") ? { type: "remove", key: block.remove! } : { type: "set", to: block.to };
}
/** Reads one proposed change. Never throws: anything the registry does not have becomes link-only or invalid. */
export function settingChangeProposal(value: unknown): Extract<AnswerPart, { type: "setting" | "invalid" }> {
  if (!Value.Check(SettingChangeSchema, value)) return { type: "invalid", reason: "Moguri proposed a settings change in a form this app does not accept. Nothing was changed." };
  const block = value as Static<typeof SettingChangeSchema>;
  const link = parseSettingsLink(block.setting.startsWith(SETTINGS_LINK_PREFIX) ? block.setting : `${SETTINGS_LINK_PREFIX}/${block.setting}`);
  if (!link || link.unknownSection !== undefined || !link.setting) return { type: "invalid", reason: "Moguri proposed a change to a setting this app does not have. Nothing was changed." };
  const { section, setting: slug } = link, linkOnly = (reason: string, address = `${SETTINGS_LINK_PREFIX}/${section}/${slug}`) => ({ type: "setting", proposal: { kind: "link-only", link: address, reason } } as const);
  const secret = secretSetting(section, slug), hidesCredential = carriesCredential([block.to, block.add, block.edit, block.remove, block.item, block.project], "");
  if (secret) {
    const item = secret.item && block.item && !carriesCredential(block.item) ? block.item : undefined;
    return { type: "setting", proposal: { kind: "secret", setting: secret, link: settingsAddress(section, secret.open?.(item) ?? secret.name), ...(item ? { item } : {}) } };
  }
  if (hidesCredential) return linkOnly("The proposed value looked like it holds a token, key or password, so Moguri dropped it. Enter secrets in Settings yourself, never in a chat.");
  const setting = askSetting(section, slug);
  if (!setting) {
    const name = settingName(section, slug), why = name && linkOnlyReason(section, name);
    return linkOnly(why ? LINK_ONLY_REASONS[why] : "Moguri has no setting with this name. It may have been renamed or removed.");
  }
  const operation = operationOf(block);
  if (!operation) return { type: "invalid", reason: "Moguri proposed a settings change without saying one exact change. Nothing was changed." };
  return { type: "setting", proposal: { kind: "change", setting, operation, ...(block.project ? { project: block.project } : {}), ...(block.item ? { item: block.item } : {}),
    ...(block.from === undefined || carriesCredential(block.from) ? {} : { assumed: block.from }) } };
}
export function mcpServerProposal(value: unknown): Extract<AnswerPart, { type: "mcp" | "invalid" }> {
  if (!Value.Check(McpServerProposalSchema, value)) return { type: "invalid", reason: "Moguri proposed an MCP server in a form this app does not accept. Nothing was added." };
  const proposal = value as Static<typeof McpServerProposalSchema>;
  return { type: "mcp", proposal: { name: proposal.name.trim(), transport: proposal.transport.type === "stdio" ?
    { type: "stdio", command: proposal.transport.command.trim(), args: proposal.transport.args ?? [] } : { type: "http", url: proposal.transport.url.trim(), auth: proposal.transport.auth ?? "none" } } };
}

const BLOCK = new RegExp(`^[ \\t]*\`\`\`(${SETTING_CHANGE_BLOCK}|${MCP_SERVER_BLOCK})[ \\t]*\\r?\\n([\\s\\S]*?)\\r?\\n[ \\t]*\`\`\`[ \\t]*$`, "gm");
/**
 * Splits a finished Ask Moguri answer into prose and proposal cards. Only closed fenced blocks with the two proposal languages
 * count, also indented ones, such as a block inside a list; a block that is still streaming, or any other code, stays text.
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
