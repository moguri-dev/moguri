import type { LiveQueryState } from "@moguri-dev/sdk";
import { clockTime, dayTime } from "./times.tsx";

/** A time of day, with the date when it isn't today. */
export function loadedTime(time: number, now = new Date()): string {
  const at = new Date(time);
  return at.toDateString() === now.toDateString() ? clockTime(at) : dayTime(at);
}

/** What to say about one part of the page. Data that may be out of date always says from when it is. */
export function loadNote({ value, loadedAt, error }: Pick<LiveQueryState<unknown>, "value" | "loadedAt" | "error">, connected: boolean, now = new Date()): { text: string; stale: boolean } {
  const from = value !== undefined && loadedAt !== null ? loadedTime(loadedAt, now) : null;
  if (!connected) return { text: from ? `Not connected. Showing data from ${from}.` : "Not connected. Data loads when Moguri is back.", stale: true };
  if (error) return { text: from ? `Couldn't update. Showing data from ${from}.` : "Couldn't load this.", stale: true };
  return { text: from ? `Updated ${from}` : "Loading…", stale: false };
}

/** `named` also shows the label, for a part whose place on the page does not say what it is. */
export function LoadStatus({ query, connected, label, named }: { query: LiveQueryState<unknown> & { retry(): void }; connected: boolean; label: string; named?: boolean }) {
  const note = loadNote(query, connected), role = connected && query.error ? "alert" : "status";
  return <p key={role} className="load-status" data-stale={note.stale || undefined} aria-label={`${label} status`} role={role}><span title={query.error ?? undefined}>{named && `${label}: `}{note.text}</span>
    {connected && query.error && <><small>{query.error}</small><button type="button" className="quiet" disabled={query.loading} onClick={query.retry}>Retry</button></>}</p>;
}
