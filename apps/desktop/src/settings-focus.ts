import { createContext } from "react";
import type { McpServerProposal } from "./ask-moguri-proposals.ts";
import { hostPlatform } from "./host.ts";
import { listedSettingName } from "./host-platform.ts";
import { settingSlug } from "./settings-map.ts";

/** What a link opens besides the setting: a proposed server for the Add a server form, the project, and the row a field belongs to. It saves nothing. */
export interface SettingsLinkTarget { mcp?: McpServerProposal; projectId?: string; item?: string }
export type OpenSettingsLink = (href: string, target?: SettingsLinkTarget) => void;
/** Provided by the app shell. Chat surfaces opt in per message list; GitHub and other outside text never follow settings links. */
export const SettingsLinkContext = createContext<OpenSettingsLink | null>(null);

/** A request to show one setting, made by a settings link. `id` changes with every request so the same link can be followed twice. */
export interface SettingFocusRequest { id: string; section: string; setting: string | null; unknownSection?: string; item?: string }
export interface SettingTarget { row: HTMLElement; focus: HTMLElement; name: string }

const CONTROLS = 'input:not([type="hidden"]), select, textarea';
const TITLES = "h3, h4, h5, legend, summary";
const ROWS = "label.setting-field, label.check-setting, .setting-editor, .settings-help-row, .experiment-row";
export const HIGHLIGHT_MS = 6000;
const clean = (text: string) => text.replace(/\s+/g, " ").trim().replace(/[:.]+$/, "").trim();

/** The visible name of a label without the text of the controls, helpers and tooltips inside it. */
function labelName(label: HTMLElement): string {
  const copy = label.cloneNode(true) as HTMLElement;
  for (const inner of copy.querySelectorAll('select, textarea, input, button, small, [role="tooltip"], .sr-only, .fine-print')) inner.remove();
  return clean(copy.textContent ?? "");
}
function controlNames(control: HTMLElement): string[] {
  const label = (control as HTMLInputElement).labels?.[0] ?? control.closest("label");
  return [control.getAttribute("aria-label") ?? "", label ? labelName(label) : ""].map(clean).filter(Boolean);
}
/**
 * Finds a setting in one rendered Settings section by its address slug: first a control whose accessible name or label matches,
 * then a group of choices or a group title. A name that only starts with the slug (a label that ends in a live value) is the second choice.
 */
export function findSettingTarget(section: ParentNode, slug: string): SettingTarget | null {
  const candidates: SettingTarget[] = [];
  for (const control of section.querySelectorAll<HTMLElement>(CONTROLS)) {
    const row = control.closest<HTMLElement>(ROWS) ?? control.closest<HTMLElement>("label") ?? control;
    for (const name of controlNames(control)) candidates.push({ row, focus: control, name });
  }
  for (const group of section.querySelectorAll<HTMLElement>("fieldset[aria-label]")) {
    candidates.push({ row: group, focus: group.querySelector<HTMLElement>("input:checked") ?? group, name: clean(group.getAttribute("aria-label")!) });
  }
  for (const title of section.querySelectorAll<HTMLElement>(TITLES)) candidates.push({ row: title, focus: title, name: clean(title.textContent ?? "") });
  const address = (candidate: SettingTarget) => settingSlug(listedSettingName(candidate.name, hostPlatform));
  return candidates.find((candidate) => address(candidate) === slug) ?? candidates.find((candidate) => address(candidate).startsWith(`${slug}-`)) ?? null;
}

/**
 * Brings a setting into view, moves keyboard focus to it and marks its row for a few seconds. Closed disclosures around it are
 * opened. Scrolling is instant, so nothing animates under reduced motion. A control that is still disabled while its value loads gets
 * the focus once it is usable, unless the user has moved on. Returns the function that removes the mark early.
 */
export function revealSetting(target: SettingTarget): () => void {
  for (let parent = target.row.parentElement; parent; parent = parent.parentElement) if (parent instanceof HTMLDetailsElement) parent.open = true;
  target.row.scrollIntoView({ block: "center" });
  const control = target.focus.matches(`${CONTROLS}, summary`), focusable = control && !target.focus.matches(":disabled");
  const receiver = focusable ? target.focus : target.row;
  const addedTabIndex = !focusable && !receiver.hasAttribute("tabindex");
  if (addedTabIndex) receiver.setAttribute("tabindex", "-1");
  receiver.focus({ preventScroll: true });
  target.row.setAttribute("data-setting-highlight", "");
  const usable = new MutationObserver(() => {
    if (target.focus.matches(":disabled")) return;
    usable.disconnect();
    if (document.activeElement === receiver) target.focus.focus({ preventScroll: true });
  });
  // A panel that loads disables the fieldset around its controls instead of each one.
  if (control && !focusable) for (let element: HTMLElement | null = target.focus; element; element = element.parentElement)
    if (element === target.focus || element instanceof HTMLFieldSetElement) usable.observe(element, { attributes: true, attributeFilter: ["disabled"] });
  const clear = () => {
    clearTimeout(timer); usable.disconnect(); target.row.removeAttribute("data-setting-highlight");
    if (addedTabIndex) receiver.removeAttribute("tabindex");
  };
  const timer = setTimeout(clear, HIGHLIGHT_MS);
  return clear;
}
