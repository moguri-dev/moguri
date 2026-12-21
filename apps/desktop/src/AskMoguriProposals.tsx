import { useContext, useState } from "react";
import { SettingsSchema, parse, type MoguriSdk, type Snapshot } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { appliedSettings, choiceLabel, type McpServerProposal, type ProposedValue, type SettingChangeProposal } from "./ask-moguri-proposals.ts";
import { SettingsLinkContext } from "./settings-focus.ts";
import { parseSettingsLink, sectionLabel, settingsAddress, settingsLinkTitle } from "./settings-links.ts";

function SettingsLinkButton({ href, children, onMcp }: { href: string; children: string; onMcp?: McpServerProposal }) {
  const open = useContext(SettingsLinkContext);
  return <button type="button" disabled={!open} title={open ? undefined : "Settings can't be opened from here."} onClick={() => open?.(href, onMcp)}>{children}</button>;
}

/**
 * A settings change Ask Moguri proposed (D94). The before value is read from the live settings, never from the model. Apply and
 * Undo are the user's clicks and save through `settings.update` with the snapshot's revision, so a concurrent change is refused
 * by the service and reported here instead of being overwritten.
 */
export function SettingChangeCard({ sdk, snapshot, proposal }: { sdk: MoguriSdk; snapshot: Snapshot; proposal: SettingChangeProposal }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [applied, setApplied] = useState<{ before: ProposedValue } | null>(null), [undone, setUndone] = useState(false);
  if (proposal.kind === "link-only") {
    const link = parseSettingsLink(proposal.link);
    return <section className="setting-proposal" aria-label="Settings suggestion">
      <header><strong>{link ? settingsLinkTitle(link) : proposal.title}</strong></header>
      <p>{proposal.reason}</p>
      <footer><SettingsLinkButton href={proposal.link}>Open in Settings</SettingsLinkButton></footer>
    </section>;
  }
  const { entry, to } = proposal, current = entry.read(snapshot.settings.values), where = `${sectionLabel(entry.section)} / ${entry.name}`;
  const save = async (value: ProposedValue, done: () => void) => {
    setBusy(true); setError("");
    try {
      const latest = sdk.getState().snapshot?.settings ?? snapshot.settings, next = appliedSettings(latest.values, entry, value);
      if (next) await sdk.settings.update(parse(SettingsSchema, next), latest.revision, false);
      done();
    } catch (failure) {
      console.error(`Saving the proposed change to ${where} failed:`, failure instanceof Error ? failure.message : failure);
      setError(`${failure instanceof Error ? failure.message : "The setting was not saved."} Nothing was changed. Try again, or open the setting.`);
    } finally { setBusy(false); }
  };
  const done = current === to;
  return <section className="setting-proposal" aria-label={`Proposed change to ${entry.name}`} aria-busy={busy || undefined}>
    <header><strong>Change {entry.name}?</strong><span className="fine-print">{where}</span></header>
    {!applied && done && !undone ? <p role="status">{entry.name} is already set to {choiceLabel(entry, to)}. Nothing to change.</p> :
      <dl className="setting-proposal-values"><dt>Now</dt><dd>{choiceLabel(entry, applied && !undone ? applied.before : current)}</dd><dt>After</dt><dd>{choiceLabel(entry, to)}</dd></dl>}
    {proposal.assumed !== undefined && proposal.assumed !== current && !applied && !done &&
      <p className="fine-print">Moguri assumed it was {choiceLabel(entry, proposal.assumed)}. The value shown under Now is the saved one.</p>}
    {applied && !undone && <p role="status">Applied. {entry.name} is now {choiceLabel(entry, current)}.</p>}
    {undone && <p role="status">Undone. {entry.name} is {choiceLabel(entry, current)} again.</p>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    <footer>
      {applied && !undone ? <button type="button" disabled={busy} onClick={() => void save(applied.before, () => setUndone(true))}>Undo</button> :
        !done && <button type="button" className="primary" disabled={busy} onClick={() => void save(to, () => { setApplied({ before: current }); setUndone(false); })}>Apply change</button>}
      <SettingsLinkButton href={settingsAddress(entry.section, entry.name)}>Open in Settings</SettingsLinkButton>
    </footer>
    <p className="fine-print">Nothing changes until you choose Apply change. It saves like the same choice in Settings.</p>
  </section>;
}

/** An MCP server Ask Moguri prepared (D94). The card saves nothing: it opens the Add a server form filled in, for the user to review and add. */
export function McpServerProposalCard({ proposal }: { proposal: McpServerProposal }) {
  const { transport } = proposal;
  return <section className="setting-proposal" aria-label={`Proposed MCP server ${proposal.name}`}>
    <header><strong>Proposed MCP server: {proposal.name}</strong><span className="fine-print">Integrations / MCP gateway</span></header>
    <dl className="setting-proposal-values">{transport.type === "stdio" ? <>
      <dt>Runs as</dt><dd>A command on this Mac (stdio)</dd><dt>Command</dt><dd><code>{transport.command}</code></dd>
      <dt>Arguments</dt><dd>{transport.args.length ? <code>{transport.args.join(" ")}</code> : "None"}</dd></> : <>
      <dt>Runs as</dt><dd>A remote URL (Streamable HTTP)</dd><dt>URL</dt><dd><code>{transport.url}</code></dd>
      <dt>Sign-in</dt><dd>{transport.auth === "oauth" ? "OAuth" : transport.auth === "bearer" ? "Bearer token" : "None"}</dd></>}</dl>
    <footer><SettingsLinkButton href={settingsAddress("mcpServers", "Add a server")} onMcp={proposal}>Review in Settings</SettingsLinkButton></footer>
    <p className="fine-print">Nothing is added yet. Review in Settings fills the Add a server form; you check it, add it and sign in yourself. Moguri never stores a token for you, and every tool call still needs your approval.</p>
  </section>;
}

export function InvalidProposalNote({ reason }: { reason: string }) {
  return <p className="setting-proposal-invalid fine-print" role="note">{reason}</p>;
}
