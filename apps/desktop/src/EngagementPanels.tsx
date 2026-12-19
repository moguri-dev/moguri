import { useEffect, useRef, useState } from "react";
import { attentionDescription, attentionTypeLabels, AttentionFiltersSchema, filterInboxAttention, inboxAttention, parse, type AttentionFilters, type MoguriSdk, type Session, type Snapshot } from "@moguri-dev/sdk";
import { Icon } from "./Icon.tsx";
import { Alert } from "./Alert.tsx";
import { ScriptReviewsPanel } from "./ScriptReviewsPanel.tsx";
import { dayTime } from "./times.tsx";

export function ConfigurationProposals({ sdk, session, snapshot, modal, scope = false }: {
  sdk: MoguriSdk; session: Session; snapshot: Snapshot; modal: (open: boolean) => void; scope?: boolean;
}) {
  const [review, setReview] = useState<string | null>(null);
  useEffect(() => { modal(review !== null); return () => modal(false); }, [review, modal]);
  const proposals = snapshot.configurationProposals.filter((proposal) => proposal.status === "pending" && (scope ? proposal.projectId === session.projectId : proposal.sessionId === session.id));
  if (!proposals.length && !review) return null;
  return <section className="configuration-proposals" aria-label="Reviewed configuration proposals">{scope ? <h3>Pending configuration review</h3> : <h2>Pending configuration review</h2>}{proposals.slice(-8).map((proposal) => <div className="configuration-proposal-row" key={proposal.id}><div><strong>{proposal.target} / {proposal.section}</strong><small>{proposal.actor === "model" ? "Model suggestion, not user approval" : "User-authored proposal"} / {proposal.projectId ? "Project scope" : "Global scope"}</small></div><button onClick={() => setReview(proposal.id)}>Review</button></div>)}
    {review && <ConfigurationReview sdk={sdk} id={review} close={() => setReview(null)} />}
  </section>;
}
function ConfigurationReview({ sdk, id, close }: { sdk: MoguriSdk; id: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<Awaited<ReturnType<MoguriSdk["configuration"]["review"]>> | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { dialog.current?.showModal(); void sdk.configuration.review(id).then(setData).catch((error: unknown) => setError(error instanceof Error ? error.message : "Proposal review is unavailable.")); }, [id]);
  const decide = async (approve: boolean) => {
    if (!data) return;
    setBusy(true); setError("");
    try { await sdk.configuration.decide(id, approve, data.proposal.contentDigest, approve && confirmed); close(); }
    catch (error) { setError(error instanceof Error ? error.message : "The proposal was not applied. Reload its current base."); }
    finally { setBusy(false); }
  };
  const text = (value: unknown) => typeof value === "string" ? value : JSON.stringify(value, null, 2);
  const project = sdk.getState().snapshot?.projects.find((project) => project.id === data?.proposal.projectId);
  return <dialog ref={dialog} className="workspace-dialog configuration-review" onClose={close} aria-label="Review configuration change"><header><h2>Review exact change</h2><button className="icon-button" aria-label="Close configuration review" disabled={busy} onClick={close}><Icon name="Close" /></button></header>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}{data && <><p><strong>{project?.name ?? (data.proposal.projectId ? data.proposal.projectId : "Global")} / {data.proposal.section}</strong></p>{project && <p className="fine-print path">{project.path}</p>}<p>{data.proposal.reason}</p><details open><summary>Current base</summary><pre>{text(data.before)}</pre></details><details open><summary>Proposed value</summary><pre>{text(data.spec.value)}</pre></details>
      {data.proposal.evidence.length > 0 && <details><summary>Verified source references</summary>{data.proposal.evidence.map((source) => <article key={source.messageId}><strong>{source.title}</strong><pre>{source.text}</pre></article>)}</details>}
      <Alert as="p" tone="warning" className="settings-warning">{data.warning}</Alert><label className="check-setting"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />I reviewed this exact scope and change, and approve the configuration risk.</label>
      <footer><button disabled={busy} onClick={() => void decide(false)}>Reject</button><button className="primary" disabled={!confirmed || busy} onClick={() => void decide(true)}>{data.proposal.target === "skill" ? "Install disabled skill" : data.proposal.target === "repo-instructions" ? "Write instructions locally" : "Apply"}</button></footer>
    </>}
  </dialog>;
}
export function AttentionPanel({ sdk, snapshot, chooseSession, chooseWork, openTools, openAutomations }: { sdk: MoguriSdk; snapshot: Snapshot; chooseSession: (id: string) => Promise<void>; chooseWork?: (id: string) => void; openTools?: () => void; openAutomations?: () => void }) {
  const [error, setError] = useState("");
  const [filters, setFilters] = useState<AttentionFilters>({});
  const [deleting, setDeleting] = useState<string | null>(null);
  const container = useRef<HTMLElement>(null), heading = useRef<HTMLHeadingElement>(null), owner = useRef(sdk); owner.current = sdk;
  const active = inboxAttention(snapshot.attention);
  const filtered = filterInboxAttention(snapshot, filters);
  const scriptSessions = new Set<string | null>();
  const visible = filtered.filter((entry) => {
    if (entry.reason !== "script-review") return true;
    if (scriptSessions.has(entry.sessionId)) return false;
    scriptSessions.add(entry.sessionId); return true;
  });
  useEffect(() => { setError(""); setDeleting(null); setFilters({}); }, [sdk]);
  const read = async (ids: string[]) => {
    setError("");
    try { for (let offset = 0; offset < ids.length; offset += 100) await sdk.attention.acknowledge(ids.slice(offset, offset + 100)); }
    catch (error) { if (owner.current === sdk) setError(error instanceof Error ? error.message : "Read acknowledgement failed."); }
  };
  const remove = async (ids: string[], button: HTMLButtonElement) => {
    const buttons = [...container.current?.querySelectorAll<HTMLButtonElement>("[data-delete-notification]") ?? []];
    const index = buttons.indexOf(button), focused = document.activeElement === button;
    setError(""); setDeleting(ids[0]!);
    try {
      for (let offset = 0; offset < ids.length; offset += 100) await sdk.attention.delete(ids.slice(offset, offset + 100));
      requestAnimationFrame(() => {
        if (!focused || owner.current !== sdk || !container.current?.isConnected) return;
        const remaining = container.current.querySelectorAll<HTMLButtonElement>("[data-delete-notification]");
        const next = remaining[Math.min(index, remaining.length - 1)];
        (next ?? heading.current)?.focus();
      });
    } catch (error) { if (owner.current === sdk) setError(error instanceof Error ? error.message : "The notification was not deleted. Refresh Inbox."); }
    finally { if (owner.current === sdk) setDeleting(null); }
  };
  return <section ref={container} aria-label="Inbox notifications"><h2 ref={heading} tabIndex={-1}>Needs your attention</h2>
    <div className="inbox-filter-controls" aria-label="Notification filters">
      <label className="setting-field">Search<input type="search" aria-label="Search notifications" maxLength={200} value={filters.query ?? ""}
        placeholder="Search notifications" onChange={(event) => setFilters({ ...filters, query: event.target.value })} /></label>
      <label className="setting-field">Type<select aria-label="Notification type" value={filters.type ?? "all"}
        onChange={(event) => setFilters(parse(AttentionFiltersSchema, { ...filters, type: event.target.value }))}>
        <option value="all">All types</option>{Object.entries(attentionTypeLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select></label>
      <label className="setting-field">Read state<select aria-label="Notification read state" value={filters.state ?? "all"}
        onChange={(event) => setFilters(parse(AttentionFiltersSchema, { ...filters, state: event.target.value }))}>
        <option value="all">All notifications</option><option value="unread">Unread</option><option value="read">Read</option>
      </select></label>
      <button type="button" className="quiet" onClick={() => setFilters({})}>Clear filters</button>
    </div>
    <p className="fine-print" role="status">{filtered.length} of {active.length} notifications</p>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}{!active.length ? <p className="fine-print">No notifications. Questions, approvals, completed work and automation runs appear here. Reading or deleting never answers or approves.</p> :
      !filtered.length && <p className="fine-print">No matching notifications. Clear the filters to see all pending work.</p>}
    {visible.map((entry) => {
      const session = snapshot.sessions.find((session) => session.id === entry.sessionId);
      const group = entry.reason === "script-review" ? filtered.filter((other) => other.reason === "script-review" && other.sessionId === entry.sessionId) : [entry];
      const ids = group.map((other) => other.id);
      const operation = entry.reason === "ci" ? snapshot.githubOperations.find((operation) => operation.id === entry.messageId) : undefined;
      const work = entry.myWork ? snapshot.myWorkRefreshes.find((refresh) => refresh.id === entry.myWork?.refreshId)?.attention.find((value) => value.itemId === entry.messageId) : undefined;
      return <article className={`attention-item ${group.every((other) => other.acknowledged) ? "read" : "unread"}`} key={entry.reason === "script-review" ? `scripts:${entry.sessionId}` : entry.id}><Icon name={entry.kind === "question" ? "Question" : entry.kind === "done" ? "Waiting" : "Attention"} />
        <div>{entry.reason === "tool-suggestion" ? <button className="quiet" disabled={!openTools} onClick={() => openTools?.()}>Suggested tool: {entry.messageId}</button> :
          entry.automation && !session ? <button className="quiet" disabled={!openAutomations} onClick={() => openAutomations?.()}>Automation: {entry.automation.name}</button> :
          <button className="quiet" disabled={work ? !chooseWork : !session} onClick={() => {
          if (work) chooseWork?.(work.itemId); else if (entry.sessionId) void chooseSession(entry.sessionId);
        }}>{work ? `${work.repository}#${work.number}` : session?.title ?? "Session removed"}</button>}
          {entry.reason === "script-review" && session ? <ScriptReviewsPanel sdk={sdk} session={session} snapshot={snapshot}
            reviewIds={group.flatMap((other) => other.messageId ? [other.messageId] : [])} onReviewed={() => requestAnimationFrame(() => {
              if (owner.current !== sdk) return;
              (container.current?.querySelector<HTMLButtonElement>(".script-reviews button") ?? heading.current)?.focus();
            })} /> : <p>{attentionDescription(entry, snapshot)}</p>}
          {operation?.ci && <button type="button" className="quiet" onClick={() => {
            const target = operation.ci!.target;
            void window.moguri.openExternal(`https://github.com/${target.repository}/pull/${target.number}`)
              .catch((error: unknown) => setError(error instanceof Error ? error.message : "The original PR link could not be opened."));
          }}>Open original PR</button>}
          <small>{dayTime(entry.createdAt)}</small>
        </div>{group.some((other) => !other.acknowledged) && <button className="icon-button" aria-label={`Mark attention read ${entry.id}`} title="Mark read, not resolved" onClick={() => void read(ids)}><Icon name="Check" /></button>}
        <button type="button" className="icon-button" data-delete-notification={entry.id} disabled={deleting !== null} aria-label="Delete notification" title="Delete notification"
          onClick={(event) => void remove(ids, event.currentTarget)}><Icon name="Trash" /></button>
      </article>;
    })}
  </section>;
}
