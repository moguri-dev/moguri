import { useState } from "react";
import type { MoguriSdk, Project } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { externalFailure } from "./ExternalSessions.tsx";
import { ModalDialog } from "./ModalDialog.tsx";

/** Starts a session in Claude Code itself, in a project's folder (SDK D158). Claude Code owns it from then on. */
export function StartExternalSession({ sdk, projects, close, started }: { sdk: MoguriSdk; projects: readonly Project[]; close: () => void; started: (id: string | null) => void }) {
  const [projectId, setProjectId] = useState(projects[0]?.id ?? ""), [text, setText] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const project = projects.find((entry) => entry.id === projectId);
  const start = async () => {
    setBusy(true); setError("");
    try { const { id } = await sdk.external.start(projectId, text.trim()); close(); started(id ?? null); }
    catch (problem) { const message = externalFailure(problem, "Claude Code did not start the session."); console.error("Starting a Claude Code session:", message); setError(message); setBusy(false); }
  };
  return <ModalDialog label="New Claude Code session" className="handoff-dialog start-external-dialog" busy={busy} close={close}>
    <header><h2>New Claude Code session</h2></header>
    <form onSubmit={(event) => { event.preventDefault(); void start(); }}>
      <p>It runs in Claude Code in the background, with Claude Code's own settings and permissions. Moguri's budgets and approval rules don't apply.</p>
      <label className="setting-field">Project<select value={projectId} required disabled={busy} onChange={(event) => setProjectId(event.target.value)}>
        {projects.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
      {project && <p className="fine-print path">{project.path}</p>}
      <label className="setting-field">What should Claude do?<textarea rows={6} value={text} maxLength={32_000} required autoFocus disabled={busy} onChange={(event) => setText(event.target.value)} /></label>
      <p className="fine-print">For a chat with Moguri's own controls, or with Codex or another agent, use + next to the project.</p>
      {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
      <footer><button type="button" disabled={busy} onClick={close}>Cancel</button><button type="submit" className="primary" disabled={busy || !project || !text.trim()}>{busy ? "Starting…" : "Start session"}</button></footer>
    </form>
  </ModalDialog>;
}
