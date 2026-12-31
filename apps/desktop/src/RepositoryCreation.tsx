import { useState } from "react";
import { sessionRepositoryCreation, type MoguriSdk, type Session, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { Icon } from "./Icon.tsx";

/**
 * A chat's request for a new repository while it is unfinished: what exists so far, and Retry or Dismiss when it stopped.
 * The finished move is a notice in the transcript, so nothing is shown for it here.
 */
export function RepositoryCreation({ sdk, session, snapshot }: { sdk: MoguriSdk; session: Session; snapshot: Snapshot }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const shown = sessionRepositoryCreation(session, snapshot);
  if (!shown || shown.creation.status === "moved") return null;
  const { creation } = shown, repository = `${creation.owner}/${creation.name}`;
  if (!shown.needsUser) return <p className="continuation-status repository-proposal" role="status">
    {creation.status === "moving" ? `The ${creation.visibility} repository ${repository} is ready in ${creation.path}. This chat moves under project ${shown.project?.name ?? creation.name} when its current work settles.` :
      `Creating the ${creation.visibility} repository ${repository} and setting up ${creation.path}.`}
  </p>;
  const act = async (operation: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await operation(); }
    catch (error) { setError(error instanceof Error ? error.message : "The choice was not acknowledged. Nothing was changed."); }
    finally { setBusy(false); }
  };
  return <section className="continuation-status repository-proposal has-dismiss" aria-label="New repository request">
    <Icon name="Files" />
    <div><strong>{creation.status === "unconfirmed" ? `GitHub did not confirm ${repository}` : `Setting up ${repository} stopped`}</strong>
      {creation.diagnostic && <p>{creation.diagnostic}</p>}
      <div role="list" aria-label="What exists">{shown.facts.map((fact) => <p role="listitem" key={fact}>{fact}</p>)}</div>
      <p>{shown.canRetry ? "Retry runs only the steps that are missing and never creates a second repository." : "GitHub created nothing, so there is nothing to retry. Ask again in the chat."} Dismiss closes this request and deletes nothing.</p>
      {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    </div>
    {shown.canRetry && <button type="button" className="primary" disabled={busy} onClick={() => void act(() => sdk.sessions.retryRepositoryCreation(session.id, creation))}>
      {creation.status === "unconfirmed" ? "Check GitHub" : "Retry"}</button>}
    <button type="button" className="icon-button banner-dismiss" aria-label="Dismiss" title="Dismiss" disabled={busy} onClick={() => void act(() => sdk.sessions.dismissRepositoryCreation(session.id, creation))}><Icon name="Close" /></button>
  </section>;
}
