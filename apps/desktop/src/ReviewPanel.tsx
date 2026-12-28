import { activeReviewRun, sessionPullRequestUrls, type MoguriSdk, type ReviewNote, type Session, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { Icon } from "./Icon.tsx";
import { REVIEW_AGENT_SCOPE, sendableReviewNotes } from "./review-notes.ts";
import { ReviewConfirmation, ReviewDiff, ReviewNotesList, ReviewRuns, useReview, type ReviewNoteActions } from "./review-parts.tsx";

/** Review notes on the lines of a Local chat's change, and the independent review agent (D126). */
export function ReviewPanel({ sdk, session, snapshot, chooseModel }: { sdk: MoguriSdk; session: Session; snapshot: Snapshot; chooseModel?: () => void }) {
  // Read again when a turn ends: the agent may have changed the files the notes are on.
  const review = useReview({ diff: (paths) => sdk.review.diff(session.id, paths), list: () => sdk.review.list(session.id),
    preview: (paths) => sdk.review.preview(session.id, "local", paths), start: (preview, paths) => sdk.review.start(session.id, preview, paths) }, [session.id, session.workspaceId, session.turnId === null]);
  const { diff, loading, busy, preview, act } = review;
  // Events keep the SDK's copies current; `list` primes them and re-anchors open notes on the files as they are now.
  const notes = sdk.review.notes(session.id), runs = sdk.review.runs(session.id), running = runs.find(activeReviewRun) ?? null;
  const actions: ReviewNoteActions = {
    edit: (note, body, severity) => act(() => sdk.review.edit(session.id, note.id, body, severity)),
    resolve: (note, resolved) => void act(() => sdk.review.resolve(session.id, note.id, resolved)),
    remove: (note: ReviewNote) => void act(() => sdk.review.remove(session.id, note.id), "Note removed."),
  };
  const sendable = sendableReviewNotes(notes), linked = sessionPullRequestUrls(session, snapshot).length > 0;
  const modelName = (id: string | null) => snapshot.provider.models.find((model) => model.id === id)?.name ?? null;
  return <section className="review-panel" aria-label="Review notes" aria-busy={loading || busy}>
    <header className="panel-toolbar"><strong>Review</strong>
      <button type="button" className="icon-button" aria-label="Refresh review" title="Read the change again" disabled={loading} onClick={() => void review.load()}><Icon name="Refresh" /></button></header>
    <p className="fine-print">Notes stay here until you send them. {REVIEW_AGENT_SCOPE}</p>
    <div className="button-row">
      {running ? <button type="button" disabled={busy} onClick={() => void act(() => sdk.review.stop(running.id), "The review was stopped.")}>Stop review</button> :
        <button type="button" className="primary" disabled={busy || loading || !diff || !diff.diff && !diff.overLimit} onClick={() => void review.openPreview()}>Review this change</button>}
      <button type="button" disabled={busy || !sendable.ids.length} title={sendable.ids.length ? "One prompt with these notes" : "There is no open note to send."}
        onClick={() => void act(() => sdk.review.send(session.id, sendable.ids), session.turnId ? "The notes are queued for the agent." : "The notes were sent to the agent.")}>{sendable.label} to the agent</button>
      <button type="button" disabled={busy || !linked} title={linked ? "Reads GitHub only. Nothing is written there." : "Link a pull request to this chat first."}
        onClick={() => void act(() => sdk.review.fromPullRequest(session.id, "checks"), "Notes were made from the pull request's failed checks.")}>Notes from failed checks</button>
      <button type="button" disabled={busy || !linked} title={linked ? "Reads GitHub only. Nothing is written there." : "Link a pull request to this chat first."}
        onClick={() => void act(() => sdk.review.fromPullRequest(session.id, "threads"), "Notes were made from the pull request's unresolved review threads.")}>Notes from review threads</button>
    </div>
    {running && <p role="status">A review is running on {modelName(running.modelId) ?? running.modelId}. It sees only the change and the work item.</p>}
    {review.status && <p className="fine-print" role="status" aria-label="Review status">{review.status}</p>}
    {review.error && <Alert as="p" className="inline-error" role="alert">{review.error}</Alert>}
    <ReviewRuns runs={runs} />
    <ReviewNotesList notes={notes} busy={busy} act={actions} empty="No notes yet. Add one on a line of the change below, or run a review." />
    {loading && !diff && <p className="fine-print">Reading the change…</p>}
    {/* The workspace changes above already report a folder or Git problem as an alert; this section says it once, quietly. */}
    {review.unread && <p className="fine-print">The change could not be read for review: {review.unread}</p>}
    {diff && <ReviewDiff diff={diff} notes={notes} chosen={review.paths.length > 0} loading={loading} busy={busy} act={actions} show={(paths) => void review.load(paths)} empty={`No change against ${diff.baseRef}.`}
      add={(path, anchor, body, severity) => act(() => sdk.review.add(session.id, { target: diff.target, path, ...anchor, body, severity }))} />}
    {preview && <ReviewConfirmation preview={preview} modelName={modelName(preview.modelId)} files={diff?.files} busy={busy} error={review.previewError} start={() => void review.start()}
      again={() => void review.openPreview()} close={review.closePreview} openSettings={chooseModel} />}
  </section>;
}
