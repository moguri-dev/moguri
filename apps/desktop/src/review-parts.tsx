import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { renderReviewDiff, reviewNoteLocation, reviewNotesOutsideDiff, reviewOutdated, reviewRunLine,
  type ReviewDiffEntry, type ReviewDiffResponse, type ReviewDiffRow, type ReviewNote, type ReviewNotesResponse, type ReviewPreview, type ReviewPullRequestDiffResponse, type ReviewRun, type ReviewSeverity, type ReviewSide } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { Icon } from "./Icon.tsx";
import { ModalDialog } from "./ModalDialog.tsx";
import { groupReviewNotes, newestReviewRuns, NOTE_STATE_LABELS, pickedReviewFiles, REQUIREMENT_LABELS, REVIEW_ADVICE, REVIEW_AGENT_SCOPE, reviewNoteAuthor, reviewPreviewFacts, reviewStartLabel, rowAnchor, RUN_STATUS_LABELS, SEVERITY_LABELS } from "./review-notes.ts";

/** What the reviews of a chat's change and of a pull request share: reading, the cost confirmation, runs, notes and the diff. */
const failure = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;
const SEVERITIES: ReviewSeverity[] = ["blocker", "issue", "suggestion"];
type ReviewChange = ReviewDiffResponse | ReviewPullRequestDiffResponse;

export interface ReviewSource<D extends ReviewChange> {
  diff: (paths?: string[]) => Promise<D>; list: () => Promise<ReviewNotesResponse>;
  preview: (paths?: string[]) => Promise<ReviewPreview>; start: (preview: ReviewPreview, paths?: string[]) => Promise<unknown>;
}
/** Reads the change and its notes, again whenever `reload` changes, and runs one action or cost confirmation at a time. */
export function useReview<D extends ReviewChange>(source: ReviewSource<D>, reload: readonly unknown[]) {
  const [diff, setDiff] = useState<D | null>(null), [listed, setListed] = useState<ReviewNotesResponse | null>(null), [paths, setPaths] = useState<string[]>([]);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(""), [status, setStatus] = useState(""), [unread, setUnread] = useState("");
  const [preview, setPreview] = useState<ReviewPreview | null>(null), [previewError, setPreviewError] = useState(""), generation = useRef(0);
  const chosen = (values: string[]) => values.length ? values : undefined;
  const load = async (next = paths): Promise<void> => {
    const current = ++generation.current;
    setLoading(true); setUnread("");
    const [change, notes] = await Promise.allSettled([source.diff(chosen(next)), source.list()]);
    if (generation.current !== current) return;
    setLoading(false);
    if (notes.status === "fulfilled") setListed(notes.value);
    const failed = change.status === "rejected" ? change : notes.status === "rejected" ? notes : null, text = failed ? failure(failed.reason, "The change could not be read.") : "";
    if (failed) console.error("Review diff:", text);
    if (change.status === "fulfilled" && !failed) { setDiff(change.value); setPaths(next); }
    // A refused choice of files keeps the list it was made from, so another choice can be made.
    else if (next !== paths && change.status === "rejected") setError(text);
    else { setDiff(null); setPaths([]); setUnread(text); }
  };
  useEffect(() => { void load(); return () => { generation.current++; }; }, reload);
  const act = async (action: () => Promise<unknown>, done = ""): Promise<boolean> => {
    setBusy(true); setError(""); setStatus("");
    try { await action(); setStatus(done); return true; }
    catch (problem) { const text = failure(problem, "Nothing was changed."); console.error("Review notes:", text); setError(text); return false; }
    finally { setBusy(false); }
  };
  const openPreview = async () => {
    setBusy(true); setError(""); setStatus(""); setPreviewError("");
    try {
      const next = await source.preview(chosen(paths)), from = diff?.target;
      setPreview(next);
      // The confirmation names the files of the diff shown here, so a moved head is read again.
      if (from?.kind === "pull-request" && next.target.kind === "pull-request" && from.headSha !== next.target.headSha) void load();
    } catch (problem) {
      const text = failure(problem, "The review could not be prepared."); console.error("Review preview:", text);
      if (preview) setPreviewError(text); else setError(text);
    } finally { setBusy(false); }
  };
  const start = async () => {
    if (!preview) return;
    setBusy(true); setPreviewError("");
    try { await source.start(preview, chosen(paths)); setPreview(null); setStatus("The review started. Its findings become notes here."); }
    catch (problem) { const text = failure(problem, "The review did not start."); console.error("Review run:", text); setPreviewError(text); }
    finally { setBusy(false); }
  };
  return { diff, listed, paths, loading, busy, error, status, unread, preview, previewError, load, act, openPreview, start, closePreview: () => setPreview(null) };
}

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

export interface ReviewNoteActions {
  /** Absent where notes cannot be rewritten: those of a pull request without a chat. */
  edit?: (note: ReviewNote, body: string, severity: ReviewSeverity | null) => Promise<boolean>;
  resolve: (note: ReviewNote, resolved: boolean) => void; remove: (note: ReviewNote) => void;
}
/** One note with its own actions. `located` adds where it is, for the panel; in the diff the row above says that. */
export function ReviewNoteCard({ note, located, busy, act }: { note: ReviewNote; located: boolean; busy: boolean; act: ReviewNoteActions }) {
  const [editing, setEditing] = useState(false), where = reviewNoteLocation(note), edit = act.edit;
  return <article className="review-note" data-note-state={note.state} aria-label={`Review note on ${where}`}>
    <header>{located && <code>{where}</code>}<span>{reviewNoteAuthor(note.author)}</span>{note.severity && <span className="review-severity" data-severity={note.severity}>{SEVERITY_LABELS[note.severity]}</span>}
      <span className="review-note-state">{NOTE_STATE_LABELS[note.state]}</span></header>
    {note.requirement && <p className="fine-print">Requirement: {note.requirement}</p>}
    {editing && edit ? <NoteForm label={`Edit note on ${where}`} initial={note.body} severity={note.severity} busy={busy} cancel={() => setEditing(false)}
      save={(body, severity) => { void edit(note, body, severity).then((saved) => { if (saved) setEditing(false); }); }} /> : <p className="review-note-body">{note.body}</p>}
    {!editing && <div className="button-row">
      {edit && <button type="button" disabled={busy} onClick={() => setEditing(true)}>Edit</button>}
      <button type="button" disabled={busy} onClick={() => act.resolve(note, note.state !== "resolved")}>{note.state === "resolved" ? "Reopen" : "Resolve"}</button>
      <button type="button" disabled={busy} onClick={() => act.remove(note)}>Remove</button>
    </div>}
  </article>;
}

function RunResult({ run, label, headSha }: { run: ReviewRun; label: string; headSha: string | null }) {
  return <section className="review-run" aria-label={label} data-run-status={run.status}>
    <p><strong>{RUN_STATUS_LABELS[run.status]}.</strong> {reviewRunLine(run)}</p>
    {run.target.kind === "pull-request" && reviewOutdated(run, headSha) && <p className="fine-print">Made on {run.target.headSha.slice(0, 8)}, not on the current head.</p>}
    {run.error && <p className="fine-print" role="status">{run.error}</p>}
    {run.result && <><p>{run.result.summary}</p>
      {run.result.requirements.length > 0 && <ul className="review-requirements" aria-label="Requirements of the work item">{run.result.requirements.map((requirement, index) =>
        <li key={index} data-requirement={requirement.status}><strong>{REQUIREMENT_LABELS[requirement.status]}:</strong> {requirement.text}{requirement.evidence && <span className="fine-print"> {requirement.evidence}</span>}</li>)}</ul>}
      <p className="fine-print">{REVIEW_ADVICE}{run.dropped > 0 ? ` ${run.dropped} finding${run.dropped === 1 ? "" : "s"} did not match the change and ${run.dropped === 1 ? "was" : "were"} dropped.` : ""}</p></>}
  </section>;
}
/** The newest ended run in full and the earlier ones folded. The running one has its own line and stop button. */
export function ReviewRuns({ runs, headSha = null }: { runs: readonly ReviewRun[]; headSha?: string | null }) {
  const [last, ...earlier] = newestReviewRuns(runs).filter((run) => run.status !== "running");
  return last ? <><RunResult run={last} label="Last review" headSha={headSha} />
    {earlier.length > 0 && <details className="review-earlier"><summary>Earlier reviews ({earlier.length})</summary>
      {earlier.map((run) => <RunResult key={run.id} run={run} label={`Review ${run.id.slice(0, 8)}`} headSha={headSha} />)}</details>}</> : null;
}

/** The cost confirmation of a review (D126): the run starts only from here, with this preview's digest. */
export function ReviewConfirmation({ preview, modelName, files, scope = REVIEW_AGENT_SCOPE, budget = "this chat's budget", busy, error, start, again, close, openSettings }: {
  preview: ReviewPreview; modelName: string | null; files?: readonly ReviewDiffEntry[]; scope?: string; budget?: string; busy: boolean; error: string;
  start: () => void; again?: () => void; close: () => void; openSettings?: () => void;
}) {
  const noModel = preview.missing.includes("model"), title = preview.target.kind === "pull-request" ? `Review pull request #${preview.target.number}` : "Review this change";
  return <ModalDialog label={title} className="review-confirmation" busy={busy} close={close}>
    <h2>{title}</h2>
    <p>{scope}</p>
    <dl className="facts">{reviewPreviewFacts(preview, modelName, files).map((fact, index) => <Fragment key={index}><dt>{fact.label}</dt><dd>{fact.value}</dd></Fragment>)}</dl>
    {noModel ? <p role="status">Choose a review model first. Moguri never picks one for you.</p> :
      <p className="fine-print">This makes {preview.requests === 2 ? "up to two billed model requests" : "one billed model request"}, counted against {budget}. {REVIEW_ADVICE}</p>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    <div className="button-row">
      {noModel ? openSettings && <button type="button" className="primary" onClick={() => { close(); openSettings(); }}>Choose a review model</button> :
        <button type="button" className="primary" disabled={busy} onClick={start}>{busy ? "Working…" : reviewStartLabel(preview)}</button>}
      {error && again && <button type="button" disabled={busy} onClick={again}>Preview again</button>}
      <button type="button" disabled={busy} onClick={close}>Cancel</button>
    </div>
  </ModalDialog>;
}

export function ReviewNotesList({ notes, busy, act, empty }: { notes: readonly ReviewNote[]; busy: boolean; act: ReviewNoteActions; empty: string }) {
  return <section className="review-notes-list" aria-label="Notes panel">
    <h3>Notes ({notes.length})</h3>
    {!notes.length && <p className="panel-empty-text">{empty}</p>}
    {groupReviewNotes(notes).map((group) => <details key={group.state} open={group.state !== "resolved"}><summary>{group.label} ({group.notes.length})</summary>
      {group.notes.map((note) => <ReviewNoteCard key={note.id} note={note} located busy={busy} act={act} />)}</details>)}
  </section>;
}

function FilePicker({ files, disabled, show }: { files: readonly ReviewDiffEntry[]; disabled: boolean; show: (paths: string[]) => void }) {
  const [picked, setPicked] = useState<Set<string>>(new Set()), size = pickedReviewFiles(files, picked);
  return <section aria-label="Choose files to review">
    <p role="status">This change is too large to show or review at once. Choose the files to include.</p>
    <ul className="review-file-picker">{files.map((file) => <li key={file.path}><label className="check-setting"><input type="checkbox" checked={picked.has(file.path)} disabled={file.binary}
      onChange={(event) => { const { checked } = event.target; setPicked((current) => { const next = new Set(current); if (checked) next.add(file.path); else next.delete(file.path); return next; }); }} />
      {file.path} <span className="fine-print">{Math.ceil(file.bytes / 1024)} KiB{file.binary ? ", no text diff" : ""}</span></label></li>)}</ul>
    <p className="fine-print">{size.label}</p>
    <button type="button" disabled={disabled || !size.allowed} onClick={() => show([...picked])}>Show the chosen files</button>
  </section>;
}

type AddNote = (path: string, anchor: { side: ReviewSide; line: number }, body: string, severity: ReviewSeverity | null) => Promise<boolean>;
/** The change with each note under its last line, or the file picker while it is over the limit. */
export function ReviewDiff({ diff, notes, chosen, loading, busy, act, add, show, empty }: {
  diff: ReviewChange; notes: readonly ReviewNote[]; chosen: boolean; loading: boolean; busy: boolean; act: ReviewNoteActions; add?: AddNote; show: (paths: string[]) => void; empty: string;
}) {
  const [composing, setComposing] = useState<string | null>(null), [showResolved, setShowResolved] = useState(false);
  if (diff.overLimit) return <FilePicker files={diff.files} disabled={loading} show={show} />;
  const views = diff.diff ? renderReviewDiff(diff.diff, notes, { resolved: showResolved }) : [], outside = diff.diff ? reviewNotesOutsideDiff(diff.diff, notes) : [];
  const left = diff.files.filter((file) => !file.included), unseen = new Set(diff.files.filter((file) => file.binary).map((file) => file.path));
  const row = (path: string, entry: ReviewDiffRow, index: number): ReactNode => {
    const anchor = add ? rowAnchor(entry.line) : null, key = `${path}:${index}`, sign = entry.line.kind === "add" ? "+" : entry.line.kind === "delete" ? "-" : " ";
    return <div key={key} className="review-row" data-kind={entry.line.kind}>
      <div className="review-line">
        <span className="review-line-number" aria-hidden="true">{entry.line.old ?? ""}</span><span className="review-line-number" aria-hidden="true">{entry.line.new ?? ""}</span>
        {anchor ? <button type="button" className="icon-button review-add" aria-label={`Add a note on ${path} line ${anchor.line}${anchor.side === "old" ? " (removed)" : ""}`} title="Add a note on this line"
          disabled={busy} onClick={() => setComposing(key)}><Icon name="Comment" /></button> : <span />}
        <code>{sign}{entry.line.text}</code>
      </div>
      {entry.notes.map((note) => <ReviewNoteCard key={note.id} note={note} located={false} busy={busy} act={act} />)}
      {composing === key && anchor && add && <NoteForm label={`New note on ${path} line ${anchor.line}`} busy={busy} cancel={() => setComposing(null)}
        save={(body, severity) => void add(path, anchor, body, severity).then((saved) => { if (saved) setComposing(null); })} />}
    </div>;
  };
  return <>
    {chosen && <div className="button-row"><span className="fine-print">{left.length} changed file{left.length === 1 ? " is" : "s are"} left out by your choice.</span>
      <button type="button" disabled={loading} onClick={() => show([])}>Choose other files</button></div>}
    {!views.length && <p className="panel-empty-text">{empty}</p>}
    {views.length > 0 && <div className="review-diff" role="region" aria-label="Change with review notes">
      <label className="check-setting"><input type="checkbox" checked={showResolved} onChange={(event) => setShowResolved(event.target.checked)} />Show resolved notes on their lines</label>
      {views.map((view) => <details key={view.file.path} className="file-diff" open={views.length <= 5}>
        <summary><span className="file-diff-path" title={view.file.path}>{view.file.path}</span><span className="fine-print">{view.file.status}{view.rows.some((entry) => entry.notes.length) || view.detached.length ? ", has notes" : ""}</span></summary>
        {view.file.binary ? <p className="fine-print">Binary file. It has no lines to note.</p> : unseen.has(view.file.path) ? <p className="fine-print">GitHub shows no text diff for this file, so its change is not reviewed.</p> :
          view.rows.map((entry, index) => row(view.file.path, entry, index))}
        {view.detached.map((note) => <ReviewNoteCard key={note.id} note={note} located busy={busy} act={act} />)}
      </details>)}
      {outside.length > 0 && <p className="fine-print">{outside.length} note{outside.length === 1 ? " is" : "s are"} on no file of this change (the work item, a failed check, or a file that left it). Find {outside.length === 1 ? "it" : "them"} in the notes above.</p>}
    </div>}
  </>;
}
