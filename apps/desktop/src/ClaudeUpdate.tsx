import { useState, type ReactNode } from "react";
import type { ClaudeInstallation, MoguriSdk } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { claudeUpdateWanted } from "./claude-installation.ts";
import { CopyButton } from "./CopyButton.tsx";
import { ModalDialog } from "./ModalDialog.tsx";

/** The service asks for a confirmation with these when open sessions would lose the files they run from, or may. */
const ASKS_FIRST = new Set(["claude_update_sessions", "claude_update_unlisted"]);

/** Everything about updating the installed Claude Code (D130, D112): the button, why it waits, how far it is and why it failed. */
export function ClaudeUpdate({ sdk, installation, disabled = false, primary = installation.outdated }: {
  sdk: Pick<MoguriSdk, "models">; installation: ClaudeInstallation; disabled?: boolean; primary?: boolean;
}): ReactNode {
  const [starting, setStarting] = useState(false), [error, setError] = useState(""), [asked, setAsked] = useState("");
  const { version, update } = installation, { command, last, running, waiting } = update;
  const start = async (confirmNoSessions?: true) => {
    setStarting(true); setError("");
    try { await sdk.models.updateClaude(confirmNoSessions ? { confirmNoSessions } : {}); setAsked(""); }
    catch (problem) {
      const message = problem instanceof Error ? problem.message : "The update was not started.";
      if (!confirmNoSessions && problem instanceof Error && "code" in problem && ASKS_FIRST.has(String(problem.code))) { setAsked(message); return; }
      console.error("Claude Code update:", message); setAsked(""); setError(message);
    } finally { setStarting(false); }
  };
  return <>
    {running ? <p className="fine-print" role="status">{`Updating Claude Code${command ? ` with ${command}` : ""}. New Claude Agent turns wait until it has finished.`}</p> : <>
      {waiting && <p className="fine-print" role="status">{waiting.reason}</p>}
      {claudeUpdateWanted(installation) && (update.available ? (!waiting || waiting.automatic) && <div className="button-row">
        <button type="button" className={primary ? "primary" : undefined} disabled={disabled || starting} onClick={() => void start()}>{starting ? "Starting the update..." : "Update Claude Code"}</button>
        {command && <span className="fine-print">Runs <code>{command}</code></span>}</div> :
        <div className="claude-manual-update">{update.reason && <p className="fine-print">{update.reason}</p>}
          {command && <p className="fine-print">To update, run this in your own terminal: <code aria-label="Claude Code update command">{command}</code> <CopyButton label="Copy the update command" text={command} /></p>}</div>)}
      {last?.outcome === "failed" && <Alert as="p" className="inline-error" role="alert" dismissKey={last.at}>{`${last.automatic ? "The automatic update" : "The update"} of Claude Code failed, so Claude Code ${version} stays in use. ${last.error ?? ""}`.trim()}</Alert>}
    </>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {asked && <ModalDialog label="Update Claude Code" className="claude-update-confirm" busy={starting} close={() => setAsked("")}>
      <header><h2>Update Claude Code anyway?</h2></header>
      <p>{asked}</p>
      <footer><button type="button" disabled={starting} onClick={() => setAsked("")}>Cancel</button>
        <button type="button" className="primary" disabled={starting} onClick={() => void start(true)}>Update anyway</button></footer>
    </ModalDialog>}
  </>;
}
