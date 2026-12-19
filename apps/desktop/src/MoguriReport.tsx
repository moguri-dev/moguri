import { useState } from "react";
import { MOGURI_REPOSITORIES, moguriIssueUrl, type MoguriReportDraft } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { CopyButton } from "./CopyButton.tsx";

/** Edits survive leaving the chat while the app runs; the original draft stays in the conversation. */
const edits = new Map<string, MoguriReportDraft>();

/** A bug report Ask Moguri drafted. Nothing leaves this Mac until the user opens the prefilled page and submits it there. */
export function MoguriReportCard({ id, draft }: { id: string; draft: MoguriReportDraft }) {
  const [report, setReport] = useState(() => edits.get(id) ?? draft), [error, setError] = useState("");
  const edit = (patch: Partial<MoguriReportDraft>) => { const next = { ...report, ...patch }; edits.set(id, next); setReport(next); };
  const url = moguriIssueUrl(report), ready = Boolean(report.title.trim() && report.body.trim());
  return <form className="moguri-report" aria-label="Bug report draft" onSubmit={(event) => {
    event.preventDefault(); setError("");
    if (url && ready) void window.moguri.openExternal(url).catch((failure: unknown) =>
      setError(failure instanceof Error ? failure.message : "The page couldn't be opened. Copy the text instead."));
  }}>
    <header><strong>Bug report draft</strong>{edits.has(id) && <button type="button" className="quiet" onClick={() => { edits.delete(id); setReport(draft); }}>Undo edits</button>}</header>
    <p className="fine-print">{draft.redacted > 0 ? `${draft.redacted} private ${draft.redacted === 1 ? "value was" : "values were"} replaced. ` : ""}Read it before you open it: Moguri can't recognize every name.</p>
    <label className="setting-field">Repository<select aria-label="Report repository" value={report.repository} onChange={(event) => {
      const repository = MOGURI_REPOSITORIES.find((name) => name === event.target.value);
      if (repository) edit({ repository });
    }}>{MOGURI_REPOSITORIES.map((name) => <option key={name} value={name}>moguri-dev/{name}</option>)}</select></label>
    <label className="setting-field">Title<input aria-label="Report title" value={report.title} maxLength={200} onChange={(event) => edit({ title: event.target.value })} /></label>
    <label className="setting-field">Text<textarea aria-label="Report text" rows={12} value={report.body} maxLength={16 * 1024} onChange={(event) => edit({ body: event.target.value })} /></label>
    {!url && <p className="fine-print" role="status">This text is too long for a GitHub link. Shorten it, or copy it into a new issue.</p>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    <footer><CopyButton label="Copy report" text={`${report.title}\n\n${report.body}`} />
      <button type="submit" className="primary" disabled={!url || !ready}>Open on GitHub</button></footer>
    <p className="fine-print">Opens a new issue with this text in your browser. Nothing is posted until you submit it there.</p>
  </form>;
}
