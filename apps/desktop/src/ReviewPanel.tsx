import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { activeReviewRun, renderReviewDiff, reviewNoteLocation, reviewNotesOutsideDiff, reviewRunLine, sessionPullRequestUrls,
  type MoguriSdk, type ReviewDiffResponse, type ReviewDiffRow, type ReviewNote, type ReviewPreview, type ReviewRun, type ReviewSeverity, type Session, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { Icon } from "./Icon.tsx";
import { ModalDialog } from "./ModalDialog.tsx";
import { groupReviewNotes, NOTE_STATE_LABELS, REQUIREMENT_LABELS, REVIEW_ADVICE, REVIEW_AGENT_SCOPE, reviewNoteAuthor, reviewPreviewFacts, reviewStartLabel, rowAnchor, RUN_STATUS_LABELS, SEVERITY_LABELS } from "./review-notes.ts";

const failure = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;
const SEVERITIES: ReviewSeverity[] = ["blocker", "issue", "suggestion"];

function NoteForm({ label, initial = "", severity: first = null, busy, save, cancel }: {
  label: string; initial?: string; severity?: ReviewSeverity | null; busy: boolean; save: (body: string, severity: ReviewSeverity | null) => void; cancel: () => void;
}) {
  const [body, setBody] = useState(initial), [severity, setSeverity] = useState<ReviewSeverity | null>(first);
  return <form className="review-note-form" aria-label={label} onSubmit={(event) => { event.preventDefault(); if (body.trim()) save(body.trim(), severity); }}>
    <textarea aria-label="Note" value={body} disabled={busy} autoFocus rows={3} onChange={(event) => setBody(event.target.value)}
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); cancel(); } }} />
    <div className="button-row">
      <select aria-label="Severity" value={severity ?? ""} disabled={busy} onChange={(event) => setSeverity((event.target.value || null) as ReviewSeverity | null)}>
        <option value="">No severity</option>{SEVERITIES.map((value) => <option key={value} value={value}>{SEVERITY_LABELS[value]}</option>)}</select>
      <button type="submit" className="primary" disabled={busy || !body.trim()}>Save note</button><button type="button" disabled={busy} onClick={cancel}>Cancel</button>
    </div>
  </form>;
}

/** One note with its own actions. `located` adds where it is, for the panel; in the diff the row above says that. */
export function ReviewNoteCard({ note, located, busy, act }: {
  note: ReviewNote; located: boolean; busy: boolean;
  act: { edit: (note: ReviewNote, body: string, severity: ReviewSeverity | null) => Promise<boolean>; resolve: (note: ReviewNote, resolved: boolean) => void; remove: (note: ReviewNote) => void };
}) {
  const [editing, setEditing] = useState(false), where = reviewNoteLocation(note);
  return <article className="review-note" data-note-state={note.state} aria-label={`Review note on ${where}`}>
    <header>{located && <code>{where}</code>}<span>{reviewNoteAuthor(note.author)}</span>{note.severity && <span className="review-severity" data-severity={note.severity}>{SEVERITY_LABELS[note.severity]}</span>}
      <span className="review-note-state">{NOTE_STATE_LABELS[note.state]}</span></header>
    {note.requirement && <p className="fine-print">Requirement: {note.requirement}</p>}
    {editing ? <NoteForm label={`Edit note on ${where}`} initial={note.body} severity={note.severity} busy={busy} cancel={() => setEditing(false)}
      save={(body, severity) => { void act.edit(note, body, severity).then((saved) => { if (saved) setEditing(false); }); }} /> : <p className="review-note-body">{note.body}</p>}
    {!editing && <div className="button-row">
      <button type="button" disabled={busy} onClick={() => setEditing(true)}>Edit</button>
      <button type="button" disabled={busy} onClick={() => act.resolve(note, note.state !== "resolved")}>{note.state === "resolved" ? "Reopen" : "Resolve"}</button>
      <button type="button" disabled={busy} onClick={() => act.remove(note)}>Remove</button>
    </div>}
  </article>;
}

function RunResult({ run }: { run: ReviewRun }) {
  return <section className="review-run" aria-label="Last review" data-run-status={run.status}>
    <p><strong>{RUN_STATUS_LABELS[run.status]}.</strong> {reviewRunLine(run)}</p>
    {run.error && <p className="fine-print" role="status">{run.error}</p>}
    {run.result && <><p>{run.result.summary}</p>
      {run.result.requirements.length > 0 && <ul className="review-requirements" aria-label="Requirements of the work item">{run.result.requirements.map((requirement, index) =>
        <li key={index} data-requirement={requirement.status}><strong>{REQUIREMENT_LABELS[requirement.status]}:</strong> {requirement.text}{requirement.evidence && <span className="fine-print"> {requirement.evidence}</span>}</li>)}</ul>}
      <p className="fine-print">{REVIEW_ADVICE}{run.dropped > 0 ? ` ${run.dropped} finding${run.dropped === 1 ? "" : "s"} did not match the change and ${run.dropped === 1 ? "was" : "were"} dropped.` : ""}</p></>}
  </section>;
}

/** The cost confirmation of a review (D126): the run starts only from here, with this preview's digest. */
export function ReviewConfirmation({ preview, modelName, busy, error, start, close, openSettings }: {
  preview: ReviewPreview; modelName: string | null; busy: boolean; error: string; start: () => void; close: () => void; openSettings?: () => void;
}) {
  const noModel = preview.missing.includes("model");
  return <ModalDialog label="Review this change" className="review-confirmation" busy={busy} close={close}>
    <h2>Review this change</h2>
    <p>{REVIEW_AGENT_SCOPE}</p>
    <dl className="facts">{reviewPreviewFacts(preview, modelName).map((fact, index) => <Fragment key={index}><dt>{fact.label}</dt><dd>{fact.value}</dd></Fragment>)}</dl>
    {noModel ? <p role="status">Choose a review model first. Moguri never picks one for you.</p> :
      <p className="fine-print">This makes {preview.requests === 2 ? "up to two billed model requests" : "one billed model request"}, counted against this chat's budget. {REVIEW_ADVICE}</p>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    <div className="button-row">
      {noModel ? openSettings && <button type="button" className="primary" onClick={() => { close(); openSettings(); }}>Choose a review model</button> :
        <button type="button" className="primary" disabled={busy} onClick={start}>{busy ? "Starting…" : reviewStartLabel(preview)}</button>}
      <button type="button" disabled={busy} onClick={close}>Cancel</button>
    </div>
  </ModalDialog>;
}

/** Review notes on the lines of a Local chat's change, and the independent review agent (D126). */
export function ReviewPanel({ sdk, session, snapshot, openSettings }: { sdk: MoguriSdk; session: Session; snapshot: Snapshot; openSettings?: () => void }) {
  const [diff, setDiff] = useState<ReviewDiffResponse | null>(null), [paths, setPaths] = useState<string[]>([]), [picked, setPicked] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(""), [status, setStatus] = useState(""), [unread, setUnread] = useState("");
  const [composing, setComposing] = useState<string | null>(null), [showResolved, setShowResolved] = useState(false);
  const [preview, setPreview] = useState<ReviewPreview | null>(null), [previewError, setPreviewError] = useState(""), generation = useRef(0);
  // Events keep the SDK's copies current; `list` primes them and re-anchors open notes on the files as they are now.
  const notes = sdk.review.notes(session.id), runs = sdk.review.runs(session.id), last = runs.at(-1) ?? null, running = runs.find(activeReviewRun) ?? null;
  const load = async (chosen = paths) => {
    const current = ++generation.current;
    setLoading(true); setUnread("");
    try {
      const [next] = await Promise.all([sdk.review.diff(session.id, chosen.length ? chosen : undefined), sdk.review.list(session.id)]);
      if (generation.current === current) setDiff(next);
    } catch (problem) {
      // The workspace changes above already report a folder or Git problem as an alert; this section says it once, quietly.
      const text = failure(problem, "The change could not be read."); console.error("Review diff:", text);
      if (generation.current === current) { setDiff(null); setUnread(text); }
    }
    finally { if (generation.current === current) setLoading(false); }
  };
  // Read again when a turn ends: the agent may have changed the files the notes are on.
  useEffect(() => { void load(); return () => { generation.current++; }; }, [session.id, session.workspaceId, session.turnId === null]);
  const act = async (action: () => Promise<unknown>, done = ""): Promise<boolean> => {
    setBusy(true); setError(""); setStatus("");
    try { await action(); setStatus(done); return true; }
    catch (problem) { const text = failure(problem, "Nothing was changed."); console.error("Review notes:", text); setError(text); return false; }
    finally { setBusy(false); }
  };
  const noteActions = {
    edit: (note: ReviewNote, body: string, severity: ReviewSeverity | null) => act(() => sdk.review.edit(session.id, note.id, body, severity)),
    resolve: (note: ReviewNote, resolved: boolean) => void act(() => sdk.review.resolve(session.id, note.id, resolved)),
    remove: (note: ReviewNote) => void act(() => sdk.review.remove(session.id, note.id), "Note removed."),
  };
  const open = notes.filter((note) => note.state === "open"), linked = sessionPullRequestUrls(session, snapshot).length > 0;
  const openPreview = async () => {
    setPreviewError("");
    await act(async () => setPreview(await sdk.review.preview(session.id, "local", paths.length ? paths : undefined)));
  };
  const start = async () => {
    if (!preview) return;
    setBusy(true); setPreviewError("");
    try { await sdk.review.start(session.id, preview, paths.length ? paths : undefined); setPreview(null); setStatus("The review started. Its findings become notes here."); }
    catch (problem) { const text = failure(problem, "The review did not start."); console.error("Review run:", text); setPreviewError(text); }
    finally { setBusy(false); }
  };
  const views = diff?.diff ? renderReviewDiff(diff.diff, notes, { resolved: showResolved }) : [];
  const outside = diff?.diff ? reviewNotesOutsideDiff(diff.diff, notes) : [];
  const modelName = (id: string | null) => snapshot.provider.models.find((model) => model.id === id)?.name ?? null;
  const row = (path: string, entry: ReviewDiffRow, index: number): ReactNode => {
    const anchor = rowAnchor(entry.line), key = `${path}:${index}`, sign = entry.line.kind === "add" ? "+" : entry.line.kind === "delete" ? "-" : " ";
    return <div key={key} className="review-row" data-kind={entry.line.kind}>
      <div className="review-line">
        <span className="review-line-number" aria-hidden="true">{entry.line.old ?? ""}</span><span className="review-line-number" aria-hidden="true">{entry.line.new ?? ""}</span>
        {anchor && diff ? <button type="button" className="icon-button review-add" aria-label={`Add a note on ${path} line ${anchor.line}${anchor.side === "old" ? " (removed)" : ""}`} title="Add a note on this line"
          disabled={busy} onClick={() => setComposing(key)}><Icon name="Comment" /></button> : <span />}
        <code>{sign}{entry.line.text}</code>
      </div>
      {entry.notes.map((note) => <ReviewNoteCard key={note.id} note={note} located={false} busy={busy} act={noteActions} />)}
      {composing === key && anchor && diff && <NoteForm label={`New note on ${path} line ${anchor.line}`} busy={busy} cancel={() => setComposing(null)}
        save={(body, severity) => void act(() => sdk.review.add(session.id, { target: diff.target, path, line: anchor.line, side: anchor.side, body, severity })).then((saved) => { if (saved) setComposing(null); })} />}
    </div>;
  };
  return <section className="review-panel" aria-label="Review notes" aria-busy={loading || busy}>
    <header className="panel-toolbar"><strong>Review</strong>
      <button type="button" className="icon-button" aria-label="Refresh review" title="Read the change again" disabled={loading} onClick={() => void load()}><Icon name="Refresh" /></button></header>
    <p className="fine-print">Notes stay here until you send them. {REVIEW_AGENT_SCOPE}</p>
    <div className="button-row">
      {running ? <button type="button" disabled={busy} onClick={() => void act(() => sdk.review.stop(running.id), "The review was stopped.")}>Stop review</button> :
        <button type="button" className="primary" disabled={busy || loading || !diff || !diff.diff && !diff.overLimit} onClick={() => void openPreview()}>Review this change</button>}
      <button type="button" disabled={busy || !open.length} title={open.length ? "One prompt with every open note" : "There is no open note to send."}
        onClick={() => void act(() => sdk.review.send(session.id, undefined, session.turnId ? "queue" : undefined), session.turnId ? "The notes are queued for the agent." : "The notes were sent to the agent.")}>
        Send {open.length || "no"} open note{open.length === 1 ? "" : "s"} to the agent</button>
      <button type="button" disabled={busy || !linked} title={linked ? "Reads GitHub only. Nothing is written there." : "Link a pull request to this chat first."}
        onClick={() => void act(() => sdk.review.fromPullRequest(session.id, "checks"), "Notes were made from the pull request's failed checks.")}>Notes from failed checks</button>
      <button type="button" disabled={busy || !linked} title={linked ? "Reads GitHub only. Nothing is written there." : "Link a pull request to this chat first."}
        onClick={() => void act(() => sdk.review.fromPullRequest(session.id, "threads"), "Notes were made from the pull request's unresolved review threads.")}>Notes from review threads</button>
    </div>
    {running && <p role="status">A review is running on {modelName(running.modelId) ?? running.modelId}. It sees only the change and the work item.</p>}
    <p className="fine-print" role="status" aria-label="Review status">{status}</p>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {!running && last && <RunResult run={last} />}
    <section className="review-notes-list" aria-label="Notes panel">
      <h3>Notes ({notes.length})</h3>
      {!notes.length && <p className="panel-empty-text">No notes yet. Add one on a line of the change below, or run a review.</p>}
      {groupReviewNotes(notes).map((group) => <details key={group.state} open={group.state !== "resolved"}><summary>{group.label} ({group.notes.length})</summary>
        {group.notes.map((note) => <ReviewNoteCard key={note.id} note={note} located busy={busy} act={noteActions} />)}</details>)}
    </section>
    {loading && !diff && <p className="fine-print" role="status">Reading the change…</p>}
    {unread && <p className="fine-print" role="status" aria-label="Review change unavailable">The change could not be read for review: {unread}</p>}
    {diff?.overLimit && <section aria-label="Choose files to review">
      <p role="status">This change is too large to show or review at once. Choose the files to include.</p>
      <ul className="review-file-picker">{diff.files.map((file) => <li key={file.path}><label className="check-setting"><input type="checkbox" checked={picked.has(file.path)} disabled={file.binary}
        onChange={(event) => setPicked((current) => { const next = new Set(current); if (event.target.checked) next.add(file.path); else next.delete(file.path); return next; })} />
        {file.path} <span className="fine-print">{Math.ceil(file.bytes / 1024)} KiB{file.binary ? ", binary" : ""}</span></label></li>)}</ul>
      <button type="button" disabled={loading || !picked.size} onClick={() => { const chosen = [...picked]; setPaths(chosen); void load(chosen); }}>Show the chosen files</button>
    </section>}
    {diff && !diff.overLimit && !diff.diff && <p className="panel-empty-text" role="status">No change against {diff.baseRef}.</p>}
    {views.length > 0 && <div className="review-diff" role="region" aria-label="Change with review notes">
      <label className="check-setting"><input type="checkbox" checked={showResolved} onChange={(event) => setShowResolved(event.target.checked)} />Show resolved notes on their lines</label>
      {views.map((view) => <details key={view.file.path} className="file-diff" open={views.length <= 5}>
        <summary><span className="file-diff-path" title={view.file.path}>{view.file.path}</span><span className="fine-print">{view.file.status}{view.rows.some((entry) => entry.notes.length) || view.detached.length ? ", has notes" : ""}</span></summary>
        {view.file.binary ? <p className="fine-print">Binary file. It has no lines to note.</p> : view.rows.map((entry, index) => row(view.file.path, entry, index))}
        {view.detached.map((note) => <ReviewNoteCard key={note.id} note={note} located busy={busy} act={noteActions} />)}
      </details>)}
      {outside.length > 0 && <p className="fine-print">{outside.length} note{outside.length === 1 ? " is" : "s are"} on no file of this change (the work item, a failed check, or a file that left it). Find {outside.length === 1 ? "it" : "them"} in the notes above.</p>}
    </div>}
    {preview && <ReviewConfirmation preview={preview} modelName={modelName(preview.modelId)} busy={busy} error={previewError} start={() => void start()} close={() => setPreview(null)} openSettings={openSettings} />}
  </section>;
}
