import { useEffect, useId, useRef, useState } from "react";
import type { MoguriSdk, Session, Snapshot } from "@moguri-dev/sdk";
import { AgentTerminal } from "./AgentTerminal.tsx";
import { GhosttyTerminal } from "./GhosttyTerminal.tsx";
import { Tooltip } from "./Tooltip.tsx";
import { RepositoryPicker, useSessionRepository } from "./RepositoryPicker.tsx";
import type { TerminalCommand } from "./run-command.ts";

export function SessionTerminal({ sdk, session, snapshot, active, visible, autoStart, showAgent = false, onAutoStartHandled, command = null, onCommandHandled, openAgent }: {
  sdk: MoguriSdk; session: Session; snapshot: Snapshot; active: boolean; visible: boolean; autoStart: boolean; onAutoStartHandled?: () => void;
  showAgent?: boolean; openAgent?: (id: string) => Promise<void>;
  command?: TerminalCommand | null; onCommandHandled?: (id: string) => void;
}) {
  const [selected, setSelected] = useState<"user" | "agent">(showAgent ? "agent" : "user"), id = useId();
  useEffect(() => {
    if (!showAgent) return;
    setSelected("agent"); onAutoStartHandled?.();
  }, [showAgent, onAutoStartHandled]);
  useEffect(() => { if (command) setSelected("user"); }, [command?.id]);
  const [repository, setRepository] = useSessionRepository(session);
  // Kept here so switching to Agent and back still types a Run command into the console the user had selected.
  const [consoleId, setConsoleId] = useState<string | null>(null);
  const root = session.repositories?.find((value) => value.projectId === repository)?.root.root;
  // A Run request belongs to the repository console chosen when it was armed (or the first one picked for it);
  // switching repositories afterwards discards it rather than typing it into another console.
  const commandRoot = useRef<{ id: string; root: string | undefined } | null>(null);
  useEffect(() => {
    if (!command) { commandRoot.current = null; return; }
    if (commandRoot.current?.id !== command.id) { commandRoot.current = { id: command.id, root }; return; }
    if (commandRoot.current.root === undefined) commandRoot.current.root = root;
    else if (commandRoot.current.root !== root) onCommandHandled?.(command.id);
  }, [command?.id, root]);
  const user = useRef<HTMLButtonElement>(null), agent = useRef<HTMLButtonElement>(null);
  const workspace = snapshot.managedWorkspaces.find((workspace) => workspace.id === session.workspaceId);
  if (workspace && workspace.status !== "ready") return <section className="session-terminal" aria-label="Preparing session console">
    <p role="status">{workspace.status === "creating" ? "Preparing the owned worktree before opening its console." : workspace.diagnostic ?? "The original worktree is not ready. Inspect its actual job; no base console was opened."}</p>
  </section>;
  return <section className="session-terminal">
    <div className="terminal-ownership" role="tablist" aria-label="Terminal ownership" onKeyDown={(event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === "Home" ? "user" : event.key === "End" ? "agent" : selected === "user" ? "agent" : "user";
      setSelected(next); (next === "user" ? user : agent).current?.focus();
    }}>
      <Tooltip content="Your private interactive console"><button ref={user} id={`${id}-user`} type="button" role="tab" aria-selected={selected === "user"} aria-controls={`${id}-panel`} tabIndex={selected === "user" ? 0 : -1} onClick={() => setSelected("user")}>User</button></Tooltip>
      <Tooltip content="Background agents and approved commands; read-only output"><button ref={agent} id={`${id}-agent`} type="button" role="tab" aria-selected={selected === "agent"} aria-controls={`${id}-panel`} tabIndex={selected === "agent" ? 0 : -1} onClick={() => setSelected("agent")}>Agent</button></Tooltip>
    </div>
    {selected === "user" && <RepositoryPicker session={session} value={repository} change={setRepository} label="Terminal" />}
    {command && <p className="fine-print terminal-pending-run" role="status">Waiting to run <code>{command.text}</code> in this console.{" "}
      <button type="button" onClick={() => onCommandHandled?.(command.id)}>Cancel</button></p>}
    <div className="terminal-owned-panel" id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${selected}`}>
      {selected === "user" ? session.repositories && !root ? <p className="fine-print">Select the exact repository for this private console{command ? " to run the command" : ""}. No HOME or common-parent shell is opened.</p> :
        <GhosttyTerminal key={`${session.id}:${root ?? ""}`} sdk={sdk} session={session} snapshot={snapshot} active={active} visible={visible} autoStart={autoStart} requestedRoot={root} onAutoStartHandled={onAutoStartHandled} selected={consoleId} onSelect={setConsoleId} command={command} onCommandHandled={onCommandHandled} /> :
        <AgentTerminal sdk={sdk} session={session} snapshot={snapshot} active={active} openAgent={openAgent} />}
    </div>
  </section>;
}
