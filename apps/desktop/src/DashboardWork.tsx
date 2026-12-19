import { useState } from "react";
import { envLabel, sessionIndicator, sessionNavigationStatus, sessionTitle, type Session, type Snapshot } from "@moguri-dev/sdk";
import { dollars } from "./BudgetControls.tsx";
import { count, knownTokens, Metric, Trend } from "./DashboardCharts.tsx";
import type { WorkspaceDashboard } from "./DashboardInsights.tsx";
import { unreadSession } from "./session-unread.ts";

const SHOWN = 6;
interface Navigation { connected: boolean; disabled: boolean; navigate: (id: string) => void }
interface Row { session: Session; label: string }

const waiting = (session: Session) => Boolean(session.pendingApproval || session.pendingQuestionId || session.status === "waiting_input");
const active = (session: Session) => session.turnId !== null || waiting(session) || ["running", "stopping"].includes(session.status);
const newest = (a: Row, b: Row) => b.session.updatedAt.localeCompare(a.session.updatedAt) || a.session.id.localeCompare(b.session.id);

/** Sessions that wait for the user, then failures the user has not opened yet; and, apart from those, everything that is running. */
export function dashboardWork(snapshot: Snapshot, projectId: string): { attention: Row[]; active: Row[] } {
  const sessions = snapshot.sessions.filter((session) => session.status !== "archived" && (!projectId || session.projectId === projectId));
  const row = (session: Session): Row => ({ session, label: sessionIndicator(session, snapshot).label });
  return {
    attention: [...sessions.filter(waiting).map(row).sort(newest),
      ...sessions.filter((session) => !active(session) && session.kind !== "subagent" && sessionNavigationStatus(session, snapshot) === "error" && unreadSession(session, snapshot)).map(row).sort(newest)],
    active: sessions.filter((session) => active(session) && !waiting(session))
      .map((session) => session.turnId !== null && ["running", "stopping"].includes(session.status) ? row(session) : { session, label: "Not confirmed" }).sort(newest),
  };
}

function SessionRows({ rows, snapshot, connected, disabled, navigate }: Navigation & { rows: Row[]; snapshot: Snapshot }) {
  const [all, setAll] = useState(false);
  return <><ul>{(all ? rows : rows.slice(0, SHOWN)).map(({ session, label }) => {
    const owner = session.projectId ? snapshot.projects.find((project) => project.id === session.projectId)?.name ?? "Unavailable project" :
      session.projectFolderId ? snapshot.projectFolders.find((folder) => folder.id === session.projectFolderId)?.name ?? "Unavailable group" : "Chat";
    return <li key={session.id}><button type="button" data-session-id={session.id} disabled={!connected || disabled} aria-label={`Open session ${sessionTitle(session)}`} onClick={() => navigate(session.id)}>
      <span className="dashboard-active-title">{sessionTitle(session)}<small>{owner} · {envLabel(session.controls.env)}</small></span>
      <span className="dashboard-active-state">{connected ? label : `Last seen: ${label}`}</span>
    </button></li>;
  })}</ul>
    {rows.length > SHOWN && <button type="button" className="quiet" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${rows.length - SHOWN} more`}</button>}</>;
}

export function SessionWork({ snapshot, projectId, ...navigation }: Navigation & { snapshot: Snapshot; projectId: string }) {
  const work = dashboardWork(snapshot, projectId), { connected } = navigation;
  return <>
    {work.attention.length > 0 && <section className="dashboard-active" data-attention aria-label="Needs attention">
      <header><h2>Needs attention</h2><span role="status">{work.attention.length}</span></header>
      <SessionRows rows={work.attention} snapshot={snapshot} {...navigation} /></section>}
    <section className="dashboard-active" aria-label="Active sessions">
      <header><h2>Active sessions</h2><span role="status" aria-atomic="true">{connected ? `${work.active.length} active` : "Not connected. Showing the last known activity."}</span></header>
      {work.active.length > 0 ? <SessionRows rows={work.active} snapshot={snapshot} {...navigation} /> :
        <p className="dashboard-empty">{connected ? `Nothing is running${projectId ? " in this project" : ""}.` : "Sessions may have changed since."}</p>}
    </section>
  </>;
}

export function WorkSummary({ data, openUsage }: { data: WorkspaceDashboard; openUsage: () => void }) {
  const { totals } = data;
  return <>
    <div className="dashboard-metrics">
      <Metric label="In progress" value={count(data.work.inProgress)} /><Metric label="Completed" value={count(data.work.completed)} />
      <Metric label="Estimated spend" value={totals.calls ? dollars(totals.knownEstimatedUsd) : "No model calls"} detail={totals.unpricedCalls ? "Some calls have no price" : totals.calls ? "An estimate, not a bill" : undefined} />
      <Metric label="Reported tokens" value={knownTokens(totals)} detail={totals.unknownTokenCalls ? "Some calls didn't report" : undefined} />
    </div>
    <button type="button" className="quiet dashboard-link" onClick={openUsage}>Usage details</button>
  </>;
}

export function ProjectWork({ snapshot, data, connected, disabled, navigate }: Navigation & { snapshot: Snapshot; data: WorkspaceDashboard }) {
  if (!data.projects.length) return null;
  return <details className="dashboard-details"><summary>Projects ({data.projects.length})</summary>
    <Trend title="Completed turns" values={data.days.map((value) => ({ date: value.date, value: value.completedTurns }))} />
    <div className="dashboard-projects">{data.projects.map((project) => <article className="dashboard-project" key={project.projectId ?? "chats"}><header><h3>{project.name}</h3><small>{knownTokens(project.totals)} tokens</small></header>
      <div className="work-ribbon" aria-hidden="true">{(["open", "inProgress", "completed", "archived"] as const).map((status) => <span key={status} className={status} style={{ flexGrow: project.work[status] }} />)}</div>
      <p className="work-counts">{project.work.open} open / {project.work.inProgress} in progress / {project.work.completed} completed{project.work.archived ? ` / ${project.work.archived} archived` : ""}</p>
      <ul>{project.sessionIds.map((id) => { const session = snapshot.sessions.find((value) => value.id === id); return session ? <li key={id}><button type="button" className="quiet" disabled={!connected || disabled} onClick={() => navigate(id)}>{session.title}</button><span>{sessionIndicator(session, snapshot).label}</span></li> : null; })}</ul>
      {!project.sessionIds.length && <p className="dashboard-empty">No sessions in this range.</p>}
    </article>)}</div>
  </details>;
}
