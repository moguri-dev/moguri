import { useState, type ReactNode } from "react";
import { CLAUDE_AGENT_PROVIDER_ID, agentHarnessOf, claudeSignInNotice, type ClaudeInstallation, type MoguriSdk, type Session, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { Icon } from "./Icon.tsx";
import { Tooltip } from "./Tooltip.tsx";

/** Why the user has to sign in to Claude Code again, or null while it works or Claude Agent is off. */
export function claudeSignInWanted(snapshot: Pick<Snapshot, "provider">, session?: Pick<Session, "controls" | "lastError" | "updatedAt"> | null): string | null {
  const provider = snapshot.provider.catalogue?.providers.find((entry) => entry.id === CLAUDE_AGENT_PROVIDER_ID);
  if (!provider?.enabled) return null;
  const failed = session?.lastError && agentHarnessOf(session.controls.modelId) === "claude-agent" ? { text: session.lastError, at: session.updatedAt } : null;
  return claudeSignInNotice(provider.installation, failed);
}

function useSignIn(sdk: Pick<MoguriSdk, "models">) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const send = async (command: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await command(); }
    catch (problem) { const message = problem instanceof Error ? problem.message : "The sign-in was not started."; console.error("Claude Code sign-in:", message); setError(message); }
    finally { setBusy(false); }
  };
  return { busy, error, start: () => void send(() => sdk.models.signInClaude()), cancel: () => void send(() => sdk.models.cancelClaudeSignIn()) };
}

/** Starts Claude Code's own sign-in (D114): the button, the wait for the browser and why it failed. */
export function ClaudeSignIn({ sdk, installation, disabled = false, primary = false, children }: {
  sdk: Pick<MoguriSdk, "models">; installation: ClaudeInstallation; disabled?: boolean; primary?: boolean; children?: ReactNode;
}): ReactNode {
  const { busy, error, start, cancel } = useSignIn(sdk), { running, available, reason, last } = installation.signIn;
  const failed = error || (!running && last?.outcome === "failed" ? `The sign-in did not finish. ${last.error ?? ""}`.trim() : "");
  return <>
    <div className="banner-actions">
      {running ? <button type="button" disabled={busy} onClick={cancel}>Cancel sign-in</button> :
        available && <button type="button" className={primary ? "primary" : undefined} disabled={disabled || busy} onClick={start}>Sign in to Claude Code</button>}
      {children}
    </div>
    {running ? <p className="fine-print" role="status">Finish the sign-in in your browser. If no page opened, cancel and run <code>claude auth login</code> in a terminal.</p> :
      !available && <p className="fine-print">{reason} Run <code>claude auth login</code> in a terminal instead.</p>}
    {failed && <Alert as="p" className="inline-error" role="alert" dismissKey={error || last?.at}>{failed}</Alert>}
  </>;
}

/** The banner above every page while Claude Code needs a sign-in. Another computer opens its own browser, so there it only says where to go. */
export function ClaudeSignInBanner({ sdk, snapshot, session, elsewhere }: { sdk: MoguriSdk; snapshot: Snapshot; session: Session | null | undefined; elsewhere: string | null }) {
  const [dismissed, setDismissed] = useState<string | null>(null);
  const wanted = claudeSignInWanted(snapshot, session), installation = snapshot.provider.catalogue?.providers.find((entry) => entry.id === CLAUDE_AGENT_PROVIDER_ID)?.installation;
  if (!wanted || !installation || (dismissed === wanted && !installation.signIn.running)) return null;
  const close = <Tooltip content="Dismiss"><button type="button" className="icon-button" aria-label="Dismiss the Claude Code sign-in" onClick={() => setDismissed(wanted)}><Icon name="Close" /></button></Tooltip>;
  return <section className="banner-row app-banner claude-sign-in" role="region" aria-label="Claude Code sign-in">
    <p><strong>Sign in to Claude Code</strong> {wanted} {elsewhere ? `Sign in on ${elsewhere}.` : "You sign in on Anthropic's own page; Moguri never sees your credentials."}</p>
    {elsewhere ? <div className="banner-actions">{close}</div> : <ClaudeSignIn sdk={sdk} installation={installation} primary>{close}</ClaudeSignIn>}
  </section>;
}
