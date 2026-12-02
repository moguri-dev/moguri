import { useEffect, useRef, useState } from "react";
import {
  formatElapsed, formatGroupTokens, formatGroupUsd, groupMemberStatusLabels, groupStopOutcomeLabels, sessionGroupStopReview,
  type GroupMemberStatus, type GroupStopOutcome, type MoguriSdk, type SessionGroupOverview as Overview, type Snapshot, type StatusLabel,
} from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { StatusBadge } from "./StatusBadge.tsx";

const memberTone: Record<GroupMemberStatus, StatusLabel["tone"]> = {
  running: "running", waiting_approval: "attention", queued: "queued", idle: "neutral", failed: "failed", completed: "completed",
};
const stopTone: Record<GroupStopOutcome, StatusLabel["tone"]> = { stopping: "running", stopped: "stopped", already_idle: "neutral", failed: "failed" };
const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

/** Group overview (D84): every member's status, time and usage from the service, pending approvals, and a reviewed Stop group. */
export function SessionGroupOverview({ sdk, group, sequence, chooseSession, modal, close }: {
  sdk: MoguriSdk; group: Snapshot["sessionGroups"][number]; sequence: number; chooseSession: (id: string) => Promise<void>; modal: (open: boolean) => void; close: () => void;
}) {
  const [overview, setOverview] = useState<Overview | null>(null), [error, setError] = useState(""), [review, setReview] = useState<Overview | null>(null);
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null), heading = useRef<HTMLHeadingElement>(null), generation = useRef(0);
  useEffect(() => { modal(true); return () => modal(false); }, [modal]);
  useEffect(() => { if (!dialog.current?.open) { dialog.current?.showModal(); heading.current?.focus(); } }, []);
  useEffect(() => {
    const current = ++generation.current;
    void sdk.sessionGroups.overview(group.id).then((value) => { if (generation.current === current) { setOverview(value); setError(""); } })
      .catch((error: unknown) => { if (generation.current === current) setError(message(error, "The group overview could not be read. Nothing was changed.")); });
  }, [sdk, group.id, sequence]);
  const stale = Boolean(review && overview && review.stop.digest !== overview.stop.digest);
  const stop = async () => {
    if (!review || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await sdk.sessionGroups.stop(review, true);
      setReview(null); setNotice("Stop requested for every chat in this group. Each chat's outcome is listed below.");
    } catch (error) { setError(message(error, "Stop group did not complete. Check each chat; nothing was reported as stopped.")); }
    finally { setBusy(false); }
  };
  const open = (id: string) => { close(); void chooseSession(id); };
  const totals = overview?.totals;
  return <dialog ref={dialog} className="workspace-dialog group-overview" aria-labelledby="group-overview-title" onClose={close} onCancel={(event) => { if (busy) event.preventDefault(); }}>
    <header><h2 id="group-overview-title" ref={heading} tabIndex={-1}>{group.name}</h2>
      {overview && totals && <p className="group-overview-totals" aria-label="Group totals">
        {overview.members.length} {overview.members.length === 1 ? "chat" : "chats"} · {formatElapsed(overview.wallMs)} wall time · {formatGroupTokens(totals)} · {formatGroupUsd(totals)}
      </p>}</header>
    {!overview && !error && <p role="status">Reading the group…</p>}
    {overview && <GroupOverviewDetails overview={overview} review={review} stale={stale} open={open} />}
    <p role="status" className="fine-print">{notice}</p>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    <footer>
      <button type="button" disabled={busy} onClick={close}>Close</button>
      {overview && !review && <button type="button" className="danger" disabled={busy || !overview.stop.sessionIds.length || Boolean(overview.lastStop && !overview.lastStop.settled)}
        onClick={() => { setNotice(""); setError(""); setReview(overview); }}>Stop group…</button>}
      {review && <><button type="button" disabled={busy} onClick={() => setReview(stale ? overview : null)}>{stale ? "Review again" : "Back"}</button>
        <button type="button" className="danger" disabled={busy || stale} onClick={() => void stop()}>{busy ? "Stopping…" : `Stop ${review.stop.sessionIds.length} ${review.stop.sessionIds.length === 1 ? "chat" : "chats"}`}</button></>}
    </footer>
  </dialog>;
}

/** The overview body, separate from the dialog so its labels and structure are testable without a live service. */
export function GroupOverviewDetails({ overview, review, stale, open }: { overview: Overview; review: Overview | null; stale: boolean; open: (sessionId: string) => void }) {
  return <>
      <table className="group-overview-members">
        <caption>Chats in this group</caption>
        <thead><tr><th scope="col">Chat</th><th scope="col">Status</th><th scope="col">Time</th><th scope="col">Tokens</th><th scope="col">Cost</th></tr></thead>
        <tbody>{overview.members.map((member) => <tr key={member.sessionId}>
          <th scope="row"><button type="button" className="link-button" onClick={() => open(member.sessionId)} aria-label={`Open ${member.title}`}>{member.title}</button>
            {member.env !== "Local" && <span className="fine-print"> {member.env}</span>}</th>
          <td><StatusBadge status={{ label: groupMemberStatusLabels[member.status], tone: memberTone[member.status] }} />
            {member.queued > 0 && <span className="fine-print"> {member.queued} queued</span>}</td>
          <td>{formatElapsed(member.elapsedMs)}</td><td>{formatGroupTokens(member.totals)}</td><td>{formatGroupUsd(member.totals)}</td>
        </tr>)}
          {!overview.members.length && <tr><td colSpan={5}>No chats in this group.</td></tr>}</tbody>
        <tfoot><tr><th scope="row">Total</th><td>{overview.stop.active.length} active</td><td>{formatElapsed(overview.wallMs)} wall</td>
          <td>{formatGroupTokens(overview.totals)}</td><td>{formatGroupUsd(overview.totals)}</td></tr></tfoot>
      </table>
      {overview.former.length > 0 && <details><summary>{overview.former.length} {overview.former.length === 1 ? "chat" : "chats"} left this group</summary>
        <p className="fine-print">Only the time and usage they had while in the group count here. Their full history stays on the chat.</p>
        <ul>{overview.former.map((member) => <li key={member.sessionId}>{member.title ?? "Deleted chat"}: {formatElapsed(member.elapsedMs)}, {formatGroupTokens(member.totals)}, {formatGroupUsd(member.totals)}</li>)}</ul>
      </details>}
      {overview.pendingApprovals.length > 0 && <section aria-labelledby="group-overview-approvals"><h3 id="group-overview-approvals">Waiting for approval</h3>
        <p className="fine-print">Approve each request in its own chat.</p>
        <ul>{overview.pendingApprovals.map((approval) => <li key={approval.approvalId}>
          <button type="button" className="link-button" onClick={() => open(approval.sessionId)} aria-label={`Open ${approval.title} to review ${approval.toolName}`}>{approval.title}</button>: {approval.toolName}
        </li>)}</ul></section>}
      {overview.lastStop && <section aria-labelledby="group-overview-stop"><h3 id="group-overview-stop">Last Stop group{overview.lastStop.settled ? "" : " (settling)"}</h3>
        <ul>{overview.lastStop.members.map((member) => <li key={member.sessionId}>{member.title ?? "Deleted chat"}{" "}
          <StatusBadge status={{ label: groupStopOutcomeLabels[member.outcome], tone: stopTone[member.outcome] }} />{member.diagnostic && <span className="fine-print"> {member.diagnostic}</span>}</li>)}</ul></section>}
      {review && <section className="group-overview-review" aria-labelledby="group-overview-review">
        <h3 id="group-overview-review">Review Stop group</h3>
        <pre>{sessionGroupStopReview(review)}</pre>
        {stale && <Alert as="p" className="inline-error" role="alert">The chats in this group changed. Review the current set again.</Alert>}
      </section>}
  </>;
}
