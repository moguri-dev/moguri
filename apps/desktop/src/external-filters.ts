import { externalSessionTitle, externalStateLabel, fuzzyMatch, sortExternalSessions, type ExternalSession, type ExternalSessionState } from "@moguri-dev/sdk";

export type ExternalOrder = "default" | "newest" | "oldest" | "name";
export type ExternalUpdated = "any" | "hour" | "day" | "week";
export interface ExternalFilter { search: string; providers: ExternalSession["agent"][]; statuses: ExternalSessionState[]; updated: ExternalUpdated; order: ExternalOrder }

export const EXTERNAL_PROVIDERS: Record<ExternalSession["agent"], string> = { "claude-code": "Claude Code" };
/** An ended session (`gone`) is never listed, so it is no choice. */
export const EXTERNAL_STATUSES: readonly { value: ExternalSessionState; label: string }[] =
  (["working", "waiting", "idle", "done", "failed", "stopped"] as const).map((value) => ({ value, label: externalStateLabel(value) }));
export const EXTERNAL_UPDATED: readonly { value: ExternalUpdated; label: string; ms: number }[] = [
  { value: "any", label: "Any time", ms: Infinity }, { value: "hour", label: "Last hour", ms: 3_600_000 }, { value: "day", label: "Last 24 hours", ms: 86_400_000 }, { value: "week", label: "Last 7 days", ms: 604_800_000 },
];
export const EXTERNAL_ORDERS: readonly { value: ExternalOrder; label: string }[] = [
  { value: "default", label: "Default order" }, { value: "newest", label: "Last updated first" }, { value: "oldest", label: "Oldest update first" }, { value: "name", label: "Name" },
];
/** Finished sessions stay out until asked for. One that waits for the user is at work, and hiding it would hide its question. */
export const DEFAULT_EXTERNAL_FILTER: ExternalFilter = { search: "", providers: [], statuses: ["working", "waiting", "idle"], updated: "any", order: "default" };
export const ALL_EXTERNAL_FILTER: ExternalFilter = { ...DEFAULT_EXTERNAL_FILTER, statuses: [] };

const sameStatuses = (statuses: readonly ExternalSessionState[]) => statuses.length === DEFAULT_EXTERNAL_FILTER.statuses.length && DEFAULT_EXTERNAL_FILTER.statuses.every((status) => statuses.includes(status));
export const externalFilterChanged = (filter: ExternalFilter): boolean => filter.providers.length > 0 || !sameStatuses(filter.statuses) || filter.updated !== "any";
/** `lastSeenAt` moves with every listing, so it says nothing about the session's own work. */
export const externalUpdatedAt = (session: Pick<ExternalSession, "lastActivityAt" | "startedAt" | "firstSeenAt">): string => session.lastActivityAt ?? session.startedAt ?? session.firstSeenAt;

/** The sessions to list. `asking` holds those with an open permission request, which count as waiting whatever their last state was. */
export function filterExternalSessions(sessions: readonly ExternalSession[], filter: ExternalFilter, asking: ReadonlySet<string>, now = Date.now()): ExternalSession[] {
  const since = now - EXTERNAL_UPDATED.find(({ value }) => value === filter.updated)!.ms;
  const matching = sortExternalSessions(sessions).filter((session) => {
    const status = asking.has(session.id) ? "waiting" : session.state;
    return (!filter.providers.length || filter.providers.includes(session.agent)) && (!filter.statuses.length || filter.statuses.includes(status)) && Date.parse(externalUpdatedAt(session)) >= since &&
      (!filter.search.trim() || fuzzyMatch(filter.search, `${externalSessionTitle(session)} ${session.cwd.split(/[\\/]/).at(-1)} ${EXTERNAL_PROVIDERS[session.agent]}`));
  });
  const updated = (a: ExternalSession, b: ExternalSession) => Date.parse(externalUpdatedAt(a)) - Date.parse(externalUpdatedAt(b));
  switch (filter.order) {
    case "default": return matching;
    case "newest": return matching.sort((a, b) => updated(b, a));
    case "oldest": return matching.sort(updated);
    case "name": return matching.sort((a, b) => externalSessionTitle(a).localeCompare(externalSessionTitle(b)));
  }
}
