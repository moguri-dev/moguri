import { useEffect, useRef, useState } from "react";
import type { MoguriSdk, Session, Snapshot } from "@moguri-dev/sdk";
import { Icon } from "./Icon.tsx";
import { Alert } from "./Alert.tsx";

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
