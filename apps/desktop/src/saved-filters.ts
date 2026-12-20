import { SESSION_NAVIGATION_STATUSES, type SessionNavigationStatus, type SessionPromptOrder, type UserSettings } from "@moguri-dev/sdk";

export type SavedFilter = NonNullable<UserSettings["savedFilters"]>[number];
export interface SessionFilter { search: string; statuses: SessionNavigationStatus[]; order: SessionPromptOrder }

const STATUSES: readonly SessionNavigationStatus[] = SESSION_NAVIGATION_STATUSES.map((status) => status.value);
export const SESSION_ORDERS: readonly { value: SessionPromptOrder; label: string }[] = [
  { value: "default", label: "Default order" }, { value: "newest", label: "Newest prompt first" }, { value: "oldest", label: "Oldest prompt first" },
];
export const MAX_SAVED_FILTERS = 100;

export const isEmptyFilter = (filter: SessionFilter): boolean => !filter.search.trim() && !filter.statuses.length && filter.order === "default";

/** A filter as one line of text: the search words, then `status:` and `order:` terms. This is what `settings.savedFilters` stores. */
export function encodeFilter(filter: SessionFilter): string {
  const statuses = STATUSES.filter((status) => filter.statuses.includes(status)).map((status) => `status:${status}`);
  return [filter.search.trim().replace(/\s+/g, " "), ...statuses, ...(filter.order === "default" ? [] : [`order:${filter.order}`])].filter(Boolean).join(" ");
}

/** The reverse of {@link encodeFilter}. A term it doesn't know stays part of the search text, so a hand-written query still filters. */
export function decodeFilter(query: string): SessionFilter {
  const words: string[] = [], statuses = new Set<SessionNavigationStatus>();
  let order: SessionPromptOrder = "default";
  for (const term of query.trim().split(/\s+/).filter(Boolean)) {
    const status = STATUSES.find((value) => term === `status:${value}`), chosen = SESSION_ORDERS.find(({ value }) => term === `order:${value}`);
    if (status) statuses.add(status); else if (chosen) order = chosen.value; else words.push(term);
  }
  return { search: words.join(" "), statuses: STATUSES.filter((status) => statuses.has(status)), order };
}

/** A filter in the words its menus use. */
export function describeFilter(filter: SessionFilter): string {
  return [filter.search.trim(), ...SESSION_NAVIGATION_STATUSES.filter(({ value }) => filter.statuses.includes(value)).map(({ label }) => label),
    ...(filter.order === "default" ? [] : SESSION_ORDERS.filter(({ value }) => value === filter.order).map(({ label }) => label))].filter(Boolean).join(" · ");
}

function checked(name: string, filter: SessionFilter): { name: string; query: string } {
  const label = filterName(name), query = encodeFilter(filter);
  if (!query) throw new Error("Search or filter the sessions first, then save that.");
  return { name: label, query };
}
function filterName(name: string): string {
  const label = name.trim().replace(/\s+/g, " ").slice(0, 80);
  if (!label) throw new Error("Give the filter a name.");
  return label;
}
const sameName = (entry: SavedFilter, name: string) => entry.name.toLowerCase() === name.toLowerCase();

/** Adds a named filter, or replaces the one with the same name (case ignored), keeping the list's order. */
export function withSavedFilter(saved: readonly SavedFilter[], name: string, filter: SessionFilter, newId: () => string = () => crypto.randomUUID()): SavedFilter[] {
  const next = checked(name, filter), existing = saved.find((entry) => sameName(entry, next.name));
  if (existing) return saved.map((entry) => entry === existing ? { ...entry, ...next } : entry);
  if (saved.length >= MAX_SAVED_FILTERS) throw new Error(`Moguri keeps up to ${MAX_SAVED_FILTERS} saved filters. Remove one first.`);
  return [...saved, { id: newId(), ...next }];
}

/** Changes one saved filter's name, and what it filters when `filter` is given. It keeps its ID and place in the list. */
export function changeSavedFilter(saved: readonly SavedFilter[], id: string, name: string, filter?: SessionFilter): SavedFilter[] {
  const next = filter ? checked(name, filter) : { name: filterName(name) };
  if (!saved.some((entry) => entry.id === id)) throw new Error("This filter was removed in another window.");
  if (saved.some((entry) => entry.id !== id && sameName(entry, next.name))) throw new Error("Another saved filter has this name.");
  return saved.map((entry) => entry.id === id ? { ...entry, ...next } : entry);
}

/** Puts a removed filter back where it was. */
export function restoreSavedFilter(saved: readonly SavedFilter[], entry: SavedFilter, index: number): SavedFilter[] {
  if (saved.some((other) => other.id === entry.id)) return [...saved];
  if (saved.some((other) => sameName(other, entry.name))) throw new Error("Another saved filter has this name.");
  if (saved.length >= MAX_SAVED_FILTERS) throw new Error(`Moguri keeps up to ${MAX_SAVED_FILTERS} saved filters. Remove one first.`);
  return [...saved.slice(0, index), entry, ...saved.slice(index)];
}

/** Saved filters whose name or query contains every typed word. */
export function matchingSavedFilters(saved: readonly SavedFilter[], typed: string): SavedFilter[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return saved.filter((entry) => words.every((word) => entry.name.toLowerCase().includes(word) || entry.query.toLowerCase().includes(word)));
}
