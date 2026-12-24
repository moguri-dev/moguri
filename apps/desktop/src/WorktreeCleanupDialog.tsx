import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { MoguriSdk, WorktreeCleanupEntry } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";

const count = (value: number) => `${value} worktree${value === 1 ? "" : "s"}`;
const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

/** Reviews the managed worktrees of one project, or of all, and removes the ticked ones. Branches and uncommitted changes always stay. */
export function WorktreeCleanupDialog({ sdk, title, projectId, children, actions, modal, close }: {
  sdk: MoguriSdk; title: string; projectId?: string; children?: ReactNode; actions?: ReactNode; modal?: (open: boolean) => void; close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null), stop = useRef(false), reading = useRef<AbortController | null>(null);
  const [entries, setEntries] = useState<WorktreeCleanupEntry[] | null>(null), [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null), [failures, setFailures] = useState<ReadonlyMap<string, string>>(new Map());
  const [result, setResult] = useState(""), [error, setError] = useState("");
  const review = useCallback(async () => {
    reading.current?.abort();
    const controller = reading.current = new AbortController();
    setEntries(null); setError("");
    try {
      const next = await sdk.workspaces.reviewCleanup(projectId, controller.signal);
      if (controller.signal.aborted) return;
      setEntries(next); setChosen(new Set(next.filter((entry) => entry.state === "ready").map((entry) => entry.workspace.id)));
    } catch (error) {
      if (!controller.signal.aborted) { setEntries([]); setError(message(error, "The worktrees couldn't be read. Nothing was removed.")); }
    }
  }, [sdk, projectId]);
  useEffect(() => { modal?.(true); ref.current?.showModal(); return () => modal?.(false); }, [modal]);
  useEffect(() => { void review(); return () => { stop.current = true; reading.current?.abort(); }; }, [review]);
  const remove = async () => {
    const targets = (entries ?? []).filter((entry) => chosen.has(entry.workspace.id)), failed = new Map<string, string>();
    let done = 0;
    stop.current = false; setResult(""); setFailures(failed); setProgress({ done, total: targets.length });
    for (const entry of targets) {
      if (stop.current) break;
      try { await sdk.workspaces.cleanUp(entry); }
      catch (error) { failed.set(entry.workspace.id, message(error, "It couldn't be removed.")); }
      setProgress({ done: ++done, total: targets.length });
    }
    setFailures(failed); setProgress(null);
    setResult(`Removed ${count(done - failed.size)}. Their branches are still there.`);
    await review();
  };
  const toggle = (id: string, checked: boolean) => setChosen((current) => { const next = new Set(current); if (checked) next.add(id); else next.delete(id); return next; });
  const projects = [...new Set((entries ?? []).map((entry) => entry.projectName))].sort((a, b) => a.localeCompare(b));
  return <dialog ref={ref} className="workspace-dialog worktree-cleanup" aria-label={title} onCancel={(event) => { event.preventDefault(); if (!progress) close(); }}>
    <header><h2>{title}</h2></header>
    {children}
    <p>Removes the folders of the ticked worktrees. Branches stay, and worktrees with a chat or uncommitted changes are kept.</p>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    <p className="fine-print" role="status">{progress ? `Removing ${Math.min(progress.done + 1, progress.total)} of ${progress.total}...` :
      !entries ? "Checking the worktrees..." : result || (entries.length ? `${count(entries.length)}, ${entries.filter((entry) => entry.state === "ready").length} safe to remove.` : "No worktrees to clean up.")}</p>
    <div className="worktree-cleanup-list">{projects.map((project) => <section key={project} aria-label={project}>
      {!projectId && <h3>{project}</h3>}
      {entries!.filter((entry) => entry.projectName === project).map(({ workspace, state, reason }) => <label key={workspace.id} className="check-setting" data-cleanup-state={state}>
        <input type="checkbox" aria-label={`Remove worktree ${workspace.branch}`} checked={chosen.has(workspace.id)} disabled={Boolean(progress) || state === "kept"}
          onChange={(event) => toggle(workspace.id, event.target.checked)} />
        <span><span className="path" title={workspace.path}>{workspace.branch}</span><small>{failures.get(workspace.id) ?? reason}</small></span>
      </label>)}
    </section>)}</div>
    <footer>{actions}{progress ? <button onClick={() => { stop.current = true; }}>Stop</button> : <button onClick={close}>Close</button>}
      <button className="danger" disabled={Boolean(progress) || !entries || !chosen.size} onClick={() => void remove()}>{chosen.size ? `Remove ${count(chosen.size)}` : "Remove"}</button></footer>
  </dialog>;
}
