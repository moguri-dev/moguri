import { SETTINGS_GROUPS, settingsGroupOf, type SettingsTab } from "./settings-catalog.ts";
import { hostPlatform } from "./host.ts";
import { shownSettingName } from "./host-platform.ts";
import { sectionSettings, settingSlug } from "./settings-map.ts";

/**
 * Settings links (D94). `#settings/<section>` opens a Settings section; `#settings/<section>/<setting>` also scrolls to one
 * setting, focuses it and marks it. A fragment is not a URL scheme: only a click on a link the app rendered in a chat can follow
 * it, so no other app or web page can drive Settings with one.
 */
export const SETTINGS_LINK_PREFIX = "#settings";
export interface SettingsLink {
  section: SettingsTab;
  /** `settingSlug` of the requested setting, or null for the section itself. */
  setting: string | null;
  /** The section text the link asked for when no section matches; the link then opens General. */
  unknownSection?: string;
}
const ITEMS = SETTINGS_GROUPS.flatMap((group) => group.items.map((item) => ({ id: item.id as SettingsTab, label: item.label as string, group: group.label as string })));
const FALLBACK_SECTION: SettingsTab = "general";

export const settingsAddress = (section: SettingsTab, name?: string): string => `${SETTINGS_LINK_PREFIX}/${section}${name ? `/${settingSlug(name)}` : ""}`;
export const sectionLabel = (section: SettingsTab): string => ITEMS.find((item) => item.id === section)!.label;
/** The name this host shows for a setting address, or null when the map has no such setting in that section. */
export const settingName = (section: SettingsTab, slug: string): string | null => {
  const listed = sectionSettings(section).find((name) => settingSlug(name) === slug);
  return listed ? shownSettingName(listed, hostPlatform) : null;
};
/** "Interface / Appearance / Theme": where a link leads, for link titles and announcements. */
export function settingsLinkTitle(link: SettingsLink): string {
  const section = sectionLabel(link.section), group = settingsGroupOf(link.section).label;
  return [group, ...(section === group ? [] : [section]), ...(link.setting ? [settingName(link.section, link.setting) ?? link.setting.replaceAll("-", " ")] : [])].join(" / ");
}

function decoded(text: string): string { try { return decodeURIComponent(text); } catch { return text; } }
/** The section a link names: its id, or the slug of its title or of its page. Case is ignored. */
function findSection(text: string): SettingsTab | null {
  const slug = settingSlug(text);
  return ITEMS.find((item) => item.id.toLowerCase() === text.toLowerCase())?.id ?? ITEMS.find((item) => settingSlug(item.label) === slug)?.id ??
    ITEMS.find((item) => settingSlug(item.group) === slug)?.id ?? null;
}
/** Reads a settings link. Null means the href is not one; an unknown or malformed address still resolves, to the closest section. */
export function parseSettingsLink(href: string | null | undefined): SettingsLink | null {
  if (!href || href !== SETTINGS_LINK_PREFIX && !href.startsWith(`${SETTINGS_LINK_PREFIX}/`)) return null;
  const [sectionText = "", ...rest] = href.slice(SETTINGS_LINK_PREFIX.length + 1).split("/").map((part) => decoded(part).trim());
  const section = sectionText ? findSection(sectionText) : FALLBACK_SECTION, setting = settingSlug(rest.join(" ")).slice(0, 160) || null;
  return section ? { section, setting } : { section: FALLBACK_SECTION, setting, unknownSection: sectionText.replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 80) };
}

/** One line per setting the model may propose: its address, name and what it takes. */
export interface ProposableSetting { section: SettingsTab; name: string; accepts: string; /** Fields the block also needs. */ needs: readonly string[]; list: boolean; confirmed: boolean }
export interface ExplainedSettings { reason: string; settings: readonly { section: SettingsTab; name: string }[] }
const address = (section: SettingsTab, name: string) => settingsAddress(section, name).slice(SETTINGS_LINK_PREFIX.length + 1);
/** The map Ask Moguri reads (written to the bundled reference as SETTINGS.md): every address, and which settings it may propose. */
export function settingsMapMarkdown(proposable: readonly ProposableSetting[], secrets: readonly { section: SettingsTab; name: string; item?: string }[], explained: readonly ExplainedSettings[]): string {
  const lines = ["# Moguri settings map", "",
    "Generated from the desktop's settings catalog (`desktop/apps/desktop/src/settings-catalog.ts`, `settings-map.ts` and `ask-moguri-registry.ts`).",
    "Each line is a section or setting and its address. Write a link as `[Theme](#settings/appearance/theme)`.",
    "A setting's address is its section id, a slash, and its name in lowercase words joined by hyphens.", ""];
  for (const group of SETTINGS_GROUPS) {
    lines.push(`## ${group.label}`, "");
    for (const item of group.items) {
      const names = sectionSettings(item.id);
      lines.push(`### ${item.label}: \`${settingsAddress(item.id)}\``, "");
      for (const name of names) lines.push(`- ${name}: \`${settingsAddress(item.id, name)}\``);
      if (names.length) lines.push("");
    }
  }
  lines.push("## Settings you may propose to change", "",
    "The value each one takes. A list also takes `add`, `remove` and `edit`. \"asks twice\" marks a setting that can weaken protection or cost money: say so.", "");
  for (const entry of proposable) lines.push(`- \`${address(entry.section, entry.name)}\` (${entry.name}): ${entry.accepts}.${entry.list ? " A list." : ""}${entry.needs.map((need) => ` Needs ${need}.`).join("")}${entry.confirmed ? " Asks twice." : ""}`);
  lines.push("", "## Secrets", "", "Never ask for, repeat or write these values. A block with only the address (and `item`) opens the field for the user to type in.", "");
  for (const entry of secrets) lines.push(`- \`${address(entry.section, entry.name)}\` (${entry.name})${entry.item ? `. \`item\` is ${entry.item}` : ""}`);
  lines.push("", "## Link-only entries", "", "Explain these and give their link. Never write a block for them.", "");
  for (const { reason, settings } of explained) lines.push(`- ${reason} ${settings.map((entry) => `\`${address(entry.section, entry.name)}\``).join(", ")}`);
  return `${lines.join("\n")}\n`;
}
