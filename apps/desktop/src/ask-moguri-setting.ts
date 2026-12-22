import type { TSchema } from "typebox";
import { Value } from "typebox/value";
import type { MoguriSdk, Snapshot } from "@moguri-dev/sdk";
import type { SettingsTab } from "./settings-catalog.ts";
import { settingSlug } from "./settings-map.ts";

/**
 * How Ask Moguri reads, checks and saves one setting (D94). `ask-moguri-registry.ts` lists every setting in these terms, so the
 * card, the model's instructions, the docs and the tests all work from the same entries.
 */

/** A reason in plain words that the card can show as it is. */
export class SettingProblem extends Error {}

export interface AskContext {
  sdk: MoguriSdk; snapshot: Snapshot;
  /** The project a project setting belongs to, and the row (a model, a folder, one list of a structured setting) it names. */
  projectId?: string; item?: string;
}
export interface Loaded<D = unknown> { document: D; revision: number }
/** The saved document a setting lives in, and the same command Settings uses to save it. */
export interface SettingScope<D> {
  /** True when `read` answers from the snapshot, so the card always shows the live value without asking the service. */
  live: boolean;
  read: (context: AskContext) => Loaded<D> | Promise<Loaded<D>>;
  save: (context: AskContext, next: D, current: Loaded<D>) => Promise<unknown>;
}
export interface SettingState<D = unknown> { document: D; context: AskContext }
export interface Lens<D> { read: (state: SettingState<D>) => unknown; write: (state: SettingState<D>, value: never) => D }
export interface Choice { value: string; label: string; /** Why it can't be chosen now. */ blocked?: string | null; /** Shown on the card before saving. */ notice?: string | null }
export type SettingKind = "toggle" | "choice" | "number" | "text" | "list" | "structured";
export interface SettingOptions<D> {
  /** What a setting that weakens protection or spends money allows. Such a card needs a second confirmation. */
  protect?: string | ((before: unknown, after: unknown, state: SettingState<D>) => string | null);
  notice?: (value: unknown, state: SettingState<D>) => string | null;
  project?: true;
  /** What `item` names, for a setting with one value per row. */
  item?: string;
  /** The setting to open in Settings, when this one has no control of its own there. */
  link?: string;
}
export interface AskSetting<D = unknown> extends SettingOptions<D> {
  section: SettingsTab;
  /** The setting's name in `settings-map.ts`, and so its address. */
  name: string;
  kind: SettingKind;
  scope: SettingScope<D>;
  /** The values it takes, in the words the model reads and an invalid proposal is answered with. */
  accepts: string;
  read: (state: SettingState<D>) => unknown;
  write: (state: SettingState<D>, value: unknown) => D;
  /** Returns the value to save, or throws a `SettingProblem`. */
  check: (value: unknown, state: SettingState<D>) => unknown;
  show: (value: unknown, state: SettingState<D>) => string;
}
/** One operation on one setting: set it, or add, remove or edit one entry of it. */
export type SettingOperation = { type: "set"; to: unknown } | { type: "add"; entry: unknown } | { type: "remove"; key: string } | { type: "edit"; key: string; to: unknown };

type Dictionary = Record<string, unknown>;
export const isPlainObject = (value: unknown): value is Dictionary => typeof value === "object" && value !== null && !Array.isArray(value);
/** Deep equality of saved JSON; an absent field and `undefined` are the same. */
export function same(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && left.every((value, index) => same(value, right[index]));
  if (isPlainObject(left) && isPlainObject(right)) return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((key) => same(left[key], right[key]));
  return Object.is(left, right);
}
/** Drops `undefined` fields, which the service's closed schemas would refuse. */
export const saved = <T>(value: T): T => value === undefined ? value : JSON.parse(JSON.stringify(value)) as T;

/** Zero-width, direction-changing and tag characters can make the shown text differ from the saved text. */
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]|[\u{e0000}-\u{e007f}]/u;
const CREDENTIAL = new RegExp(["-----BEGIN [A-Z ]*PRIVATE KEY", "\\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{10,}", "\\bsk-[A-Za-z0-9_-]{16,}", "\\bxox[a-z]-[A-Za-z0-9-]{10,}",
  "\\bAKIA[A-Z0-9]{16}\\b", "\\bAIza[A-Za-z0-9_-]{30,}", "\\bglpat-[A-Za-z0-9_-]{16,}", "\\blin_api_[A-Za-z0-9]{16,}", "\\bBearer\\s+[A-Za-z0-9._~+/-]{12,}", "\\beyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.",
  "://[^/\\s:@]+:[^/\\s@]+@", "(?:--?|\\b)(?:api[-_]?key|access[-_]?token|auth[-_]?token|token|secret|password)[=:]\\s*[^\\s$<{][^\\s]{7,}"].join("|"), "i");
const CREDENTIAL_FIELD = /^(?:(?:proxy-)?authorization|cookie|.*(?:api[-_]?key|password|secret|[-_]token|^token|credential))$/i;
/** Whether a proposed value looks like it carries a token, key or password. Such a value is dropped before anything shows it. */
export function carriesCredential(value: unknown, field = ""): boolean {
  if (typeof value === "string") return CREDENTIAL.test(value) || value.trim() !== "" && CREDENTIAL_FIELD.test(field);
  if (Array.isArray(value)) return value.some((entry) => carriesCredential(entry));
  return isPlainObject(value) && Object.entries(value).some(([key, entry]) => carriesCredential(entry, key));
}
export function hasHiddenText(value: unknown): boolean {
  if (typeof value === "string") return HIDDEN.test(value);
  if (Array.isArray(value)) return value.some(hasHiddenText);
  return isPlainObject(value) && Object.entries(value).some(([key, entry]) => HIDDEN.test(key) || hasHiddenText(entry));
}

/** The first thing a schema refuses, as "tools / 0 / decision must be one of ask, allow, deny." */
export function schemaReason(schema: TSchema, value: unknown): string | null {
  if (Value.Check(schema, value)) return null;
  const issues = [...Value.Errors(schema, value)], issue = issues.find((entry) => entry.keyword !== "boolean" && entry.keyword !== "anyOf") ?? issues[0];
  if (!issue) return "It does not have the right shape.";
  const place = issue.instancePath.split("/").filter(Boolean).join(" / ") || "The value";
  if (issue.keyword === "additionalProperties") return `${place} has a field it does not take: ${issue.params.additionalProperties.join(", ")}.`;
  if (issue.keyword === "required") return `${place} needs ${issue.params.requiredProperties.join(", ")}.`;
  if (issue.keyword === "const") return `${place} must be one of ${[...new Set(issues.flatMap((entry) => entry.keyword === "const" && entry.instancePath === issue.instancePath ? [String(entry.params.allowedValue)] : []))].join(", ")}.`;
  return `${place} ${issue.message}.`;
}

const define = <D>(setting: AskSetting<D>): AskSetting => setting as unknown as AskSetting;
const writer = <D>(lens: Lens<D>) => (state: SettingState<D>, value: unknown) => lens.write(state, value as never);
type Options<D> = SettingOptions<D>;

export function toggle<D>(section: SettingsTab, name: string, scope: SettingScope<D>, lens: Lens<D>, options: Options<D> = {}): AskSetting {
  return define<D>({ section, name, kind: "toggle", scope, accepts: "`true` or `false`", ...options, read: lens.read, write: writer(lens), show: (value) => value ? "On" : "Off",
    check: (value) => {
      const text = typeof value === "string" ? value.trim().toLowerCase() : value;
      if (text === true || text === "true" || text === "on") return true;
      if (text === false || text === "false" || text === "off") return false;
      throw new SettingProblem(`${name} is either on or off.`);
    } });
}
export function choice<D>(section: SettingsTab, name: string, scope: SettingScope<D>, choices: readonly Choice[] | { from: string; list: (state: SettingState<D>) => readonly Choice[] }, lens: Lens<D>, options: Options<D> = {}): AskSetting {
  const offered = (state: SettingState<D>) => "list" in choices ? choices.list(state) : choices;
  const find = (value: unknown, state: SettingState<D>) => offered(state).find((entry) => entry.value === value);
  return define<D>({ section, name, kind: "choice", scope, accepts: "list" in choices ? choices.from : choices.map((entry) => `\`${entry.value}\`${settingSlug(entry.label) === settingSlug(entry.value) ? "" : ` (${entry.label})`}`).join(", "), ...options,
    read: lens.read, write: writer(lens), show: (value, state) => find(value, state)?.label ?? String(value),
    notice: (value, state) => options.notice?.(value, state) ?? find(value, state)?.notice ?? null,
    check: (value, state) => {
      const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : null, list = offered(state);
      const found = text === null ? undefined : list.find((entry) => entry.value === text) ?? list.find((entry) => entry.value.toLowerCase() === text.toLowerCase() || entry.label.toLowerCase() === text.toLowerCase());
      if (!found) throw new SettingProblem(list.length ? `${name} has no such choice. It has: ${list.slice(0, 12).map((entry) => entry.label).join(", ")}${list.length > 12 ? " and more" : ""}.` : `${name} has nothing to choose from yet.`);
      if (found.blocked) throw new SettingProblem(`${found.label} can't be chosen now. ${found.blocked}`);
      return found.value;
    } });
}
export function number<D>(section: SettingsTab, name: string, scope: SettingScope<D>, limits: { min: number; max: number; integer?: boolean; unit?: string; empty?: string }, lens: Lens<D>, options: Options<D> = {}): AskSetting {
  const unit = limits.unit ? ` ${limits.unit}` : "", accepts = `a ${limits.integer === false ? "number" : "whole number"} from ${limits.min} to ${limits.max}${unit}${limits.empty ? `, or \`null\` for ${limits.empty}` : ""}`;
  return define<D>({ section, name, kind: "number", scope, accepts, ...options, read: lens.read, write: writer(lens), show: (value) => value === null ? limits.empty ?? "Not set" : `${value as number}${unit}`,
    check: (value) => {
      if (value === null && limits.empty) return null;
      const parsed = typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : value;
      if (typeof parsed !== "number" || !Number.isFinite(parsed) || limits.integer !== false && !Number.isInteger(parsed) || parsed < limits.min || parsed > limits.max) throw new SettingProblem(`${name} takes ${accepts.replaceAll("`", "")}.`);
      return parsed;
    } });
}
export function text<D>(section: SettingsTab, name: string, scope: SettingScope<D>, rules: { max: number; multiline?: boolean; accepts?: string; empty?: string; pattern?: string; check?: (value: string, state: SettingState<D>) => string }, lens: Lens<D>, options: Options<D> = {}): AskSetting {
  const accepts = `${rules.accepts ?? "text"}, up to ${rules.max} characters${rules.empty ? `, or \`""\` for ${rules.empty}` : ""}`;
  return define<D>({ section, name, kind: "text", scope, accepts, ...options, read: lens.read, write: writer(lens), show: (value) => value === "" || value === null ? rules.empty ? rules.empty[0]!.toUpperCase() + rules.empty.slice(1) : "Empty" : String(value),
    check: (value, state) => {
      if (typeof value !== "string" && !(value === null && rules.empty)) throw new SettingProblem(`${name} takes ${accepts.replaceAll("`", "")}.`);
      const plain = rules.multiline ? value ?? "" : (value ?? "").trim();
      if (!plain.trim()) { if (rules.empty) return ""; throw new SettingProblem(`${name} can't be empty.`); }
      if (!rules.multiline && /[\r\n]/.test(plain)) throw new SettingProblem(`${name} is a single line.`);
      if (plain.length > rules.max) throw new SettingProblem(`${name} is longer than ${rules.max} characters.`);
      if (rules.pattern && !new RegExp(rules.pattern).test(plain)) throw new SettingProblem(`${name} takes ${accepts.replaceAll("`", "")}.`);
      return rules.check ? rules.check(plain, state) : plain;
    } });
}
interface Structure<D> { schema: TSchema; accepts: string; check?: (value: never, state: SettingState<D>) => unknown }
function structure<D>(kind: "list" | "structured", section: SettingsTab, name: string, scope: SettingScope<D>, rules: Structure<D>, lens: Lens<D>, options: Options<D>): AskSetting {
  return define<D>({ section, name, kind, scope, accepts: rules.accepts, ...options, read: lens.read, write: writer(lens), show: (value) => JSON.stringify(value, null, 2),
    check: (value, state) => {
      const reason = schemaReason(rules.schema, value);
      if (reason) throw new SettingProblem(`${name} can't take that value: ${reason}`);
      return saved(rules.check ? rules.check(value as never, state) : value);
    } });
}
/** A list whose entries are added, removed or edited one at a time. */
export const list = <D>(section: SettingsTab, name: string, scope: SettingScope<D>, rules: Structure<D>, lens: Lens<D>, options: Options<D> = {}): AskSetting => structure("list", section, name, scope, rules, lens, options);
/** A setting Settings edits as JSON. A proposal carries only the fields to change; `item` names a list inside it. */
export const structured = <D>(section: SettingsTab, name: string, scope: SettingScope<D>, rules: Structure<D>, lens: Lens<D>, options: Options<D> = {}): AskSetting => structure("structured", section, name, scope, rules, lens, options);

const NAMING = ["id", "modelId", "name", "site", "tool", "command"] as const;
/** The words that name one list entry, its key first. */
export const entryNames = (entry: unknown): string[] => isPlainObject(entry) ? NAMING.flatMap((field) => typeof entry[field] === "string" ? [entry[field] as string] : []) : [typeof entry === "string" ? entry : JSON.stringify(entry)];
function findEntry(entries: readonly unknown[], key: string, name: string): number {
  const wanted = key.trim().toLowerCase(), exact = entries.findIndex((entry) => entryNames(entry)[0]?.toLowerCase() === wanted);
  if (exact >= 0) return exact;
  const matches = entries.flatMap((entry, index) => entryNames(entry).some((value) => value.toLowerCase() === wanted) ? [index] : []);
  if (matches.length === 1) return matches[0]!;
  throw new SettingProblem(matches.length ? `More than one entry of ${name} is called "${key}". Open it in Settings to choose.` : `${name} has no entry called "${key}".`);
}
/** A new entry without an id gets one from its name, so the card shows the exact entry that is saved. */
function identified(entry: unknown, entries: readonly unknown[], schema: (value: unknown) => boolean): unknown {
  if (!isPlainObject(entry) || Object.hasOwn(entry, "id")) return entry;
  const base = settingSlug(entryNames(entry).at(entry.name ? 0 : -1) ?? "").replace(/^[^a-z]+/, "").slice(0, 40).replace(/-$/, "") || "entry";
  const taken = new Set(entries.map((other) => isPlainObject(other) ? other.id : other));
  let id = base;
  for (let count = 2; taken.has(id); count++) id = `${base}-${count}`;
  const withId = { id, ...entry };
  return schema(withId) ? withId : entry;
}
/** Merges the proposed fields into the saved value. Lists are replaced; `null` is saved as null, or clears the field when null is not a value it takes. */
function merged(before: unknown, patch: unknown, clearNull: boolean): unknown {
  if (!isPlainObject(before) || !isPlainObject(patch)) return patch;
  const next: Dictionary = { ...before };
  for (const [key, value] of Object.entries(patch)) { if (value === null && clearNull) delete next[key]; else next[key] = merged(before[key], value, clearNull); }
  return next;
}

export interface PlannedChange { before: unknown; after: unknown; next: unknown; unchanged: boolean; warning: string | null; notice: string | null }
const accepted = (attempt: () => unknown): boolean => { try { attempt(); return true; } catch (error) { if (error instanceof SettingProblem) return false; throw error; } };

/** What a proposal would save on top of the saved document it is given. Throws a `SettingProblem` when it can't. */
export function planChange(setting: AskSetting, loaded: Loaded, context: AskContext, operation: SettingOperation): PlannedChange {
  const state: SettingState = { document: loaded.document, context }, before = setting.read(state);
  const nested = setting.kind === "structured" && context.item && !setting.item ? context.item : null;
  const place = nested ? `${setting.name} / ${nested}` : setting.name;
  const patched = (current: unknown, patch: unknown, whole: (value: unknown) => unknown): unknown => {
    const next = merged(current, patch, false);
    return accepted(() => setting.check(whole(next), state)) ? next : merged(current, patch, true);
  };
  let wanted: unknown;
  if (operation.type === "set") {
    if (hasHiddenText(operation.to)) throw new SettingProblem("The proposed value has hidden or control characters, so it can't be shown exactly.");
    if (nested) {
      if (!isPlainObject(before) || !Object.hasOwn(before, nested)) throw new SettingProblem(`${setting.name} has no part called "${nested}".`);
      const inside = patched(before[nested], operation.to, (value) => ({ ...before, [nested]: value }));
      wanted = { ...before, [nested]: inside };
    } else wanted = setting.kind === "structured" ? patched(before, operation.to, (value) => value) : operation.to;
  } else {
    if (setting.kind !== "list" && setting.kind !== "structured") throw new SettingProblem(`${setting.name} is not a list. It takes ${setting.accepts.replaceAll("`", "")}.`);
    const entries = nested ? isPlainObject(before) ? before[nested] : undefined : before;
    if (!Array.isArray(entries)) throw new SettingProblem(nested ? `${setting.name} has no list called "${nested}".` : `Name the list inside ${setting.name} to change.`);
    const whole = (next: unknown[]): unknown => nested ? { ...before as Dictionary, [nested]: next } : next;
    const fits = (next: unknown[]) => accepted(() => setting.check(whole(next), state));
    if (operation.type === "add") {
      if (hasHiddenText(operation.entry)) throw new SettingProblem("The proposed entry has hidden or control characters, so it can't be shown exactly.");
      const entry = identified(operation.entry, entries, (candidate) => fits([...entries, candidate]));
      const key = entryNames(entry)[0]?.toLowerCase();
      if (entries.some((other) => same(other, entry) || entryNames(other)[0]?.toLowerCase() === key)) throw new SettingProblem(`${place} already has "${entryNames(entry)[0]}".`);
      wanted = whole([...entries, entry]);
    } else {
      const index = findEntry(entries, operation.key, place);
      if (operation.type === "remove") wanted = whole(entries.filter((_, position) => position !== index));
      else {
        if (hasHiddenText(operation.to)) throw new SettingProblem("The proposed entry has hidden or control characters, so it can't be shown exactly.");
        const replace = (value: unknown) => entries.map((entry, position) => position === index ? value : entry);
        wanted = whole(replace(patched(entries[index], operation.to, (value) => whole(replace(value)))));
      }
    }
  }
  const after = setting.check(wanted, state), unchanged = same(before, after);
  const warning = unchanged ? null : protection(setting, before, after, state);
  return { before, after, next: unchanged ? loaded.document : saved(setting.write(state, after)), unchanged, warning, notice: setting.notice?.(after, state) ?? null };
}
/** The warning a change from `before` to `after` needs, or null. */
export const protection = (setting: AskSetting, before: unknown, after: unknown, state: SettingState): string | null =>
  typeof setting.protect === "function" ? setting.protect(before, after, state) : setting.protect ?? null;

/** A saved change, kept so Undo can put back exactly the fields it touched. */
export interface AppliedChange { before: unknown; after: unknown; previous: unknown; next: unknown }
/** The document with only the fields between `previous` and `next` put back. Refused when one of them changed since. */
export function undone(current: unknown, previous: unknown, next: unknown): unknown {
  if (same(previous, next)) return current;
  if (isPlainObject(previous) && isPlainObject(next) && isPlainObject(current)) {
    const result: Dictionary = { ...current };
    for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) {
      if (same(previous[key], next[key])) continue;
      const value = undone(current[key], previous[key], next[key]);
      if (value === undefined) delete result[key]; else result[key] = value;
    }
    return result;
  }
  if (!same(current, next)) throw new SettingProblem("This setting was changed again after you applied it, so Undo would overwrite that change. Open it in Settings.");
  return previous;
}

export interface Difference { place: string; before: string | null; after: string | null }
const plain = (value: unknown): string => typeof value === "string" ? value : JSON.stringify(value, null, isPlainObject(value) || Array.isArray(value) ? 2 : 0);
/** Only the fields and entries that differ, so a change inside a long list or JSON setting is readable. */
export function differences(before: unknown, after: unknown, place = ""): Difference[] {
  if (same(before, after)) return [];
  const inside = (key: string) => place ? `${place} / ${key}` : key;
  if (isPlainObject(before) && isPlainObject(after)) return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key) => differences(before[key], after[key], inside(key)));
  if (Array.isArray(before) && Array.isArray(after)) {
    const keyed = (entries: unknown[]) => new Map(entries.map((entry) => [entryNames(entry)[0] ?? JSON.stringify(entry), entry]));
    const left = keyed(before), right = keyed(after);
    if (left.size === before.length && right.size === after.length) {
      const changes = [...new Set([...left.keys(), ...right.keys()])].flatMap((key) => differences(left.get(key), right.get(key), inside(key)));
      if (changes.length) return changes;
    }
  }
  return [{ place, before: before === undefined ? null : plain(before), after: after === undefined ? null : plain(after) }];
}
