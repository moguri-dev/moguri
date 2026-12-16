import { SESSION_NAVIGATION_STATUSES, type SessionNavigationStatus, type SessionPromptOrder, type UserSettings } from "@moguri-dev/sdk";

export type SavedFilter = NonNullable<UserSettings["savedFilters"]>[number];
export interface SessionFilter { search: string; statuses: SessionNavigationStatus[]; order: SessionPromptOrder }

const STATUSES: readonly SessionNavigationStatus[] = SESSION_NAVIGATION_STATUSES.map((status) => status.value);
const ORDERS: readonly SessionPromptOrder[] = ["default", "newest", "oldest"];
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
    const status = STATUSES.find((value) => term === `status:${value}`), chosen = ORDERS.find((value) => term === `order:${value}`);
    if (status) statuses.add(status); else if (chosen) order = chosen; else words.push(term);
  }
  return { search: words.join(" "), statuses: STATUSES.filter((status) => statuses.has(status)), order };
}

/** Adds a named filter, or replaces the one with the same name (case ignored), keeping the list's order. */
export function withSavedFilter(saved: readonly SavedFilter[], name: string, filter: SessionFilter, newId: () => string = () => crypto.randomUUID()): SavedFilter[] {
  const label = name.trim().replace(/\s+/g, " ").slice(0, 80), query = encodeFilter(filter);
  if (!label) throw new Error("Give the filter a name.");
  if (!query) throw new Error("Search or filter the sessions first, then save that.");
  const existing = saved.find((entry) => entry.name.toLowerCase() === label.toLowerCase());
  if (existing) return saved.map((entry) => entry === existing ? { ...entry, name: label, query } : entry);
  if (saved.length >= MAX_SAVED_FILTERS) throw new Error(`Moguri keeps up to ${MAX_SAVED_FILTERS} saved filters. Delete one first.`);
  return [...saved, { id: newId(), name: label, query }];
}

/** Saved filters whose name or query contains every typed word. */
export function matchingSavedFilters(saved: readonly SavedFilter[], typed: string): SavedFilter[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return saved.filter((entry) => words.every((word) => entry.name.toLowerCase().includes(word) || entry.query.toLowerCase().includes(word)));
}
