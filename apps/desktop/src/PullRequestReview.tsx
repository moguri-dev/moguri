import { Fragment, useEffect, useRef, useState } from "react";
import { activeReviewRun, sessionPullRequestUrls, type MoguriSdk, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { Icon } from "./Icon.tsx";
import { PULL_REQUEST_REVIEW_SCOPE, pullRequestReviewBlock, pullRequestReviewFacts, sendableReviewNotes } from "./review-notes.ts";
import { ReviewConfirmation, ReviewDiff, ReviewNotesList, ReviewRuns, useReview, type ReviewNoteActions } from "./review-parts.tsx";

/** A pull request of a project, as the lists that offer its review name it. */
export interface PullRequestReviewTarget { projectId: string; repository: string; number: number }

/** The review and notes of a pull request itself, with or without a chat (D104). It never writes to GitHub. */
export function PullRequestReview({ sdk, snapshot, target, close, openSession, chooseModel }: {
  sdk: MoguriSdk; snapshot: Snapshot; target: PullRequestReviewTarget; close: () => void; openSession: (id: string) => Promise<void>; chooseModel?: () => void;
}) {
  const { projectId, number } = target, api = sdk.review.pullRequest, heading = useRef<HTMLHeadingElement>(null), [chat, setChat] = useState("");
  useEffect(() => { heading.current?.focus(); }, []);
  // Which chats can receive notes depends on the project's chats, their worktrees and their linked pull requests.
  const chats = JSON.stringify(snapshot.sessions.filter((session) => session.projectId === projectId || session.repositories?.some((value) => value.projectId === projectId))
    .map((session) => [session.id, session.status === "archived", session.workspaceId, sessionPullRequestUrls(session, snapshot)]));
  const review = useReview({ diff: (paths) => api.diff(projectId, number, paths), list: () => api.list(projectId, number),
    preview: (paths) => api.preview(projectId, number, paths), start: (preview, paths) => api.start(projectId, number, preview, paths) }, [sdk, projectId, number, chats]);
  const { diff, loading, busy, preview, act } = review, state = review.listed?.pullRequest ?? null;
  const notes = api.notes(projectId, number), runs = api.runs(projectId, number), running = runs.find(activeReviewRun) ?? null;
  const actions: ReviewNoteActions = {
    resolve: (note, resolved) => void act(() => api.resolve(projectId, number, note.id, resolved)),
    remove: (note) => void act(() => api.remove(projectId, number, note.id), "Note removed."),
  };
  const sendable = sendableReviewNotes(notes), modelName = (id: string | null) => snapshot.provider.models.find((model) => model.id === id)?.name ?? null;
  const eligible = (state?.send.sessionIds ?? []).flatMap((id) => snapshot.sessions.find((session) => session.id === id) ?? []), receiver = eligible.find((session) => session.id === chat) ?? eligible[0];
  const send = async () => {
    if (!receiver) return;
    const sent = await act(() => api.send(projectId, number, { sessionId: receiver.id, noteIds: sendable.ids }), `The notes were sent to "${receiver.title}".`);
    // The chat may have lost the branch or the link since the last read; the reason shown must be the current one.
    if (!sent) void review.load();
  };
  // A card can link a pull request of another repository, whose number means something else in the project's own.
  const elsewhere = state?.repository && state.repository.toLowerCase() !== target.repository.toLowerCase() ? state.repository : null;
  const block = pullRequestReviewBlock(state);
  return <section className="review-panel pull-request-review" aria-label={`Review of ${target.repository}#${number}`} aria-busy={loading || busy}>
    <header className="panel-toolbar"><h2 ref={heading} tabIndex={-1}>Review of {target.repository}#{number}</h2>
      <button type="button" className="icon-button" aria-label="Refresh review" title="Read the pull request again" disabled={loading} onClick={() => void review.load()}><Icon name="Refresh" /></button>
      <button type="button" className="icon-button" aria-label="Close review" title="Close. A running review goes on." disabled={busy} onClick={close}><Icon name="Close" /></button></header>
    {elsewhere ? <Alert as="p" className="inline-error" role="alert">This pull request belongs to {target.repository}, but this project's repository is {elsewhere}. Only pull requests of the project's own repository can be reviewed.</Alert> : <>
      <p className="fine-print">{PULL_REQUEST_REVIEW_SCOPE} Nothing is posted to GitHub.</p>
      {state && <dl className="facts" aria-label="Pull request">{pullRequestReviewFacts(state).map((fact) => <Fragment key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></Fragment>)}</dl>}
      {state?.diagnostic && <Alert as="p" className="inline-error" role="alert">{state.diagnostic}</Alert>}
      <div className="button-row">
        {running ? <button type="button" disabled={busy} onClick={() => void act(() => sdk.review.stop(running.id), "The review was stopped.")}>Stop review</button> :
          <button type="button" className="primary" disabled={busy || loading || block !== null || !diff || !diff.diff} title={block ?? (diff?.overLimit ? "Choose the files first." : undefined)}
            onClick={() => void review.openPreview()}>Review this pull request</button>}
        {eligible.length > 1 && <label className="review-receiver">Chat<select aria-label="Chat that receives the notes" value={receiver?.id} disabled={busy} onChange={(event) => setChat(event.target.value)}>
          {eligible.map((session) => <option key={session.id} value={session.id}>{session.title}</option>)}</select></label>}
        <button type="button" disabled={busy || !receiver || !sendable.ids.length} title={!sendable.ids.length ? "There is no open note to send." : receiver ? "One prompt with these notes" : undefined}
          onClick={() => void send()}>{sendable.label}{receiver ? ` to "${receiver.title}"` : " to a chat"}</button>
        {receiver && <button type="button" className="quiet" disabled={busy} onClick={() => void act(() => openSession(receiver.id))}>Open chat</button>}
      </div>
      {state && state.state !== "open" && state.state !== "unknown" && <p className="fine-print">{block}</p>}
      {state?.send.reason && <p className="fine-print" role="note" aria-label="Why notes cannot be sent">{state.send.reason}</p>}
      {running && <p role="status">A review is running on {modelName(running.modelId) ?? running.modelId}.</p>}
      {review.status && <p className="fine-print" role="status" aria-label="Review status">{review.status}</p>}
      {review.error && <Alert as="p" className="inline-error" role="alert">{review.error}</Alert>}
      <ReviewRuns runs={runs} headSha={state?.headSha} />
      <ReviewNotesList notes={notes} busy={busy} act={actions} empty="No notes yet. A review's findings become notes here." />
      {loading && !diff && <p className="fine-print">Reading the pull request…</p>}
      {review.unread && review.unread !== state?.diagnostic && <Alert as="p" className="inline-error" role="alert">The change could not be read: {review.unread}</Alert>}
      {diff && <ReviewDiff diff={diff} notes={notes} chosen={review.paths.length > 0} loading={loading} busy={busy} act={actions} show={(paths) => void review.load(paths)} empty="This pull request changes no files." />}
    </>}
    {preview && <ReviewConfirmation preview={preview} modelName={modelName(preview.modelId)} files={diff?.files} scope={PULL_REQUEST_REVIEW_SCOPE} budget="the profile's and the global budget" busy={busy}
      error={review.previewError} start={() => void review.start()} again={() => void review.openPreview()} close={review.closePreview} openSettings={chooseModel} />}
  </section>;
}
