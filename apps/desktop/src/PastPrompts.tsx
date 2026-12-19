import { useEffect, useMemo, useRef, useState } from "react";
import type { MoguriSdk, Session, Snapshot, SuggestionPreview } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { ConfigurationProposals } from "./EngagementPanels.tsx";
import { Icon } from "./Icon.tsx";

const EVERYTHING = "all", WITHOUT_PROJECT = "none";
const keepModal = () => {};
type Scope = { value: string; label: string; session?: Session };

/** Everything, chats without a project, then each project, read through its most recent chat. The open chat stands for its own scope. */
export function promptScopes(snapshot: Snapshot, owner?: Session): Scope[] {
  const sources = snapshot.sessions.filter((session) => session.status !== "archived" && session.kind !== "subagent" && !session.repositories)
    .sort((a, b) => Number(b.id === owner?.id) - Number(a.id === owner?.id) || b.updatedAt.localeCompare(a.updatedAt));
  const latest = (projectId: string | null) => sources.find((session) => session.projectId === projectId);
  const free = owner && owner.projectId === null ? owner : latest(null);
  return [
    { value: EVERYTHING, label: "All projects", session: owner?.projectId === null ? owner : undefined },
    ...(free ? [{ value: WITHOUT_PROJECT, label: "Chats without a project", session: free }] : []),
    ...snapshot.projects.slice().sort((a, b) => a.name.localeCompare(b.name)).flatMap((project) => {
      const session = latest(project.id);
      return session ? [{ value: project.id, label: project.name, session }] : [];
    }),
  ];
}

/** Shows which earlier prompts and setup facts would be read, and sends them to a model only after the user agrees to that exact list. */
export function PastPromptsDialog({ sdk, snapshot, session: owner, allProjects, openSession, modal, close }: {
  sdk: MoguriSdk; snapshot: Snapshot; session?: Session; allProjects: boolean; openSession: (id: string) => Promise<void>; modal: (open: boolean) => void; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null), generation = useRef(0);
  const scopes = useMemo(() => promptScopes(snapshot, owner), [snapshot.sessions, snapshot.projects, owner]);
  const [choice, setChoice] = useState(allProjects ? EVERYTHING : owner?.projectId ?? WITHOUT_PROJECT);
  const scope = scopes.find((entry) => entry.value === choice) ?? scopes[0]!, all = scope.value === EVERYTHING, { session } = scope;
  const [preview, setPreview] = useState<SuggestionPreview | null>(null), [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { dialog.current?.showModal(); modal(true); return () => modal(false); }, [modal]);
  const sources = snapshot.sessions.map((value) => `${value.id}:${value.updatedAt}`).join(",");
  useEffect(() => { setPreview(null); }, [sdk, scope.value]);
  // Agreement covers one exact list, so it ends when a chat that is still running changes what would be sent.
  useEffect(() => { setConfirmed(false); }, [preview?.digest]);
  useEffect(() => {
    const request = ++generation.current;
    void sdk.suggestions.preview(session?.id ?? null, all).then((result) => { if (request === generation.current) { setPreview(result.preview); setError(""); } })
      .catch((failure: unknown) => { if (request === generation.current) { setPreview(null); setError(failure instanceof Error ? failure.message : "Your earlier prompts couldn't be read."); } });
    return () => { generation.current++; };
  }, [sdk, session?.id, all, snapshot.settings.revision, sources]);
  const act = (operation: () => Promise<void>, fallback: string) => {
    setBusy(true); setError("");
    void operation().catch((failure: unknown) => setError(failure instanceof Error ? failure.message : fallback)).finally(() => setBusy(false));
  };
  const model = preview?.modelId ? snapshot.provider.models.find((entry) => entry.id === preview.modelId)?.name ?? preview.modelId : null;
  const propose = (hint: SuggestionPreview["repeated"][number]) => act(async () => {
    if (!session) return;
    const before = session.projectId ? (await sdk.projects.sources(session.projectId)).instructions ?? "" : snapshot.settings.values.instructions;
    await sdk.configuration.propose(session.id, { target: session.projectId ? "repo-instructions" : "global", section: session.projectId ? "AGENTS.md" : "instructions",
      value: `${before.trim()}\n\n${hint.text}`.trim() + "\n", reason: `Repeated user guidance across ${hint.count} previous sessions. Review before applying.`, evidence: hint.messageIds });
  }, "The instruction wasn't proposed. Nothing changed.");
  const review = () => act(async () => {
    if (!preview || !confirmed) return;
    const result = await sdk.suggestions.generate(session?.id ?? null, preview.digest, all, true);
    if (!result.id) throw new Error("The review chat wasn't confirmed. Check Chats before you try again.");
    close(); await openSession(result.id);
  }, "The review didn't start. Nothing was sent.");
  return <dialog ref={dialog} className="workspace-dialog past-prompts" aria-label="Review my past prompts" onClose={close} onCancel={(event) => { if (busy) event.preventDefault(); }}>
    <header><h2>Review my past prompts</h2><button type="button" className="icon-button" aria-label="Close past prompts" disabled={busy} onClick={close}><Icon name="Close" /></button></header>
    <p className="fine-print">A model reads the prompts below and proposes better settings and instructions. Nothing is sent until you agree.</p>
    <label className="setting-field">Prompts from<select aria-label="Prompts from" value={scope.value} disabled={busy} onChange={(event) => setChoice(event.target.value)}>
      {scopes.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}</select></label>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {!preview && !error && <p className="fine-print" role="status">Reading your earlier prompts...</p>}
    {preview && <>
      {preview.repeated.length > 0 && <section aria-label="Guidance you repeat"><h3>Guidance you repeat</h3>
        {all && <p className="fine-print">Choose one project, or chats without a project, to turn these into an instruction.</p>}
        {preview.repeated.map((hint) => <article key={hint.text}><p>{hint.text}</p><small>In {hint.count} earlier chats</small>
          {!all && <button type="button" disabled={busy} onClick={() => propose(hint)}>Propose instruction</button>}</article>)}</section>}
      {session && <ConfigurationProposals sdk={sdk} session={session} snapshot={snapshot} modal={keepModal} scope />}
      <h3>What the model would read</h3>
      {preview.gaps.length > 0 && <details><summary>{preview.gaps.length} setup {preview.gaps.length === 1 ? "note" : "notes"}</summary>{preview.gaps.map((gap) => <article key={gap.id}><strong>{gap.title}</strong><p>{gap.detail}</p></article>)}</details>}
      <details><summary>{preview.sources.length} earlier {preview.sources.length === 1 ? "prompt" : "prompts"}</summary>{preview.sources.map((source) => <article key={`${source.sessionId}-${source.messageId}`}>
        <strong>{source.title}</strong><small>{source.projectId ? snapshot.projects.find((project) => project.id === source.projectId)?.name ?? "Project" : "No project"}</small><pre>{source.text}</pre></article>)}</details>
      {!preview.sources.length && !preview.gaps.length ? <p className="fine-print">No earlier prompts here yet.</p> : !preview.modelId ?
        <p className="fine-print">Choose a model in a chat, or set a startup model, first.</p> : <>
          <label className="check-setting"><input type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} />Send these prompts and setup notes to {model}</label>
          <footer><button type="button" className="primary" disabled={busy || !confirmed} onClick={review}>Start review</button></footer></>}
    </>}
  </dialog>;
}
