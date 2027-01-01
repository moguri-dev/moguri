import { useCallback, useEffect, useState } from "react";
import { combinedSessions, sessionTitle, type HostSet, type HostView, type MoguriSdk, type PairedHost } from "@moguri-dev/sdk";
import { Icon } from "./Icon.tsx";
import { dayTime } from "./times.tsx";

const CHANGED = "moguri:hosts", SHOWN = 6;
/** Tells the sidebar that a computer was added, renamed or removed. */
export const hostsChanged = () => window.dispatchEvent(new Event(CHANGED));

/** Live connections to every paired computer, beside this one. No paired computer means no connection. */
export function useHosts(local: MoguriSdk): { views: readonly HostView[]; error: string } {
  const [views, setViews] = useState<readonly HostView[]>([]), [error, setError] = useState(""), [revision, setRevision] = useState(0);
  useEffect(() => { const changed = () => setRevision((value) => value + 1); window.addEventListener(CHANGED, changed); return () => window.removeEventListener(CHANGED, changed); }, []);
  useEffect(() => {
    let live = true, set: HostSet | undefined, stop: (() => void) | undefined;
    void (async () => {
      if (!(await local.hosts.list()).length) { if (live) { setViews([]); setError(""); } return; }
      const opened = await local.hosts.open();
      if (!live) { opened.close(); return; }
      set = opened; const read = () => setViews(opened.getState());
      stop = opened.subscribe(read); read(); setError("");
    })().catch((problem: unknown) => { const text = problem instanceof Error ? problem.message : "unavailable"; console.error("Paired computers could not be read:", text); if (live) setError(text); });
    return () => { live = false; stop?.(); set?.close(); };
  }, [local, revision]);
  return { views, error };
}

/** The chats of the computers this window is not showing: those that wait for the user first. */
export function HostSessionsGroup({ views, current, open }: { views: readonly HostView[]; current: string | null; open: (host: PairedHost | null, sessionId?: string) => void }) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set()), [all, setAll] = useState<ReadonlySet<string>>(new Set());
  const flip = useCallback((set: typeof setCollapsed, id: string) => set((value) => { const next = new Set(value); if (!next.delete(id)) next.add(id); return next; }), []);
  const others = views.filter(({ host }) => (host?.id ?? null) !== current);
  if (views.length < 2) return null;
  return <>{others.map((view) => {
    const id = view.host?.id ?? "local", name = view.host?.name ?? "This computer", sessions = combinedSessions([view]), waiting = sessions.filter((entry) => entry.needsYou).length, shown = !collapsed.has(id), online = view.status === "connected";
    return <section key={id} className="project-group host-sessions" aria-label={`Chats on ${name}`}>
      <header className="project-row"><button type="button" className="project-name" aria-expanded={shown} onClick={() => flip(setCollapsed, id)}><Icon name="Computer" /><span className="project-label">{name}</span></button>
        {!shown && waiting > 0 && <small className="host-waiting">{waiting} need you</small>}
        <button type="button" className="icon-button" aria-label={`Work on ${name}`} title={`Work on ${name}`} disabled={!online} onClick={() => open(view.host)}><Icon name="ArrowUpRight" /></button></header>
      {shown && <>
        {!online && <p className="nav-empty nav-empty-nested" role="status">{view.snapshot ? "Cannot be reached. These are its last known chats." : "Cannot be reached. Moguri keeps trying."}</p>}
        {sessions.slice(0, all.has(id) ? undefined : SHOWN).map(({ session, projectName, needsYou, live }) => <div className="session-row" key={session.id}>
          <button type="button" className="session-link" disabled={!live} onClick={() => open(view.host, session.id)}>
            <span className="status-dot session-status-dot" data-session-state={needsYou ? "approval" : session.turnId ? "running" : session.status === "failed" ? "failed" : "idle"} aria-hidden="true" />
            <span className="session-link-text"><span>{sessionTitle(session, 60, "New chat")}</span><small className="session-location">{projectName ? `${projectName}, ` : ""}{dayTime(session.updatedAt)}</small>{needsYou && <small>Needs you</small>}</span></button></div>)}
        {sessions.length > SHOWN && <button type="button" className="quiet nav-empty-nested" onClick={() => flip(setAll, id)}>{all.has(id) ? "Show fewer" : `Show all ${sessions.length}`}</button>}
        {!sessions.length && online && <p className="nav-empty nav-empty-nested">No chats.</p>}
      </>}
    </section>;
  })}</>;
}
