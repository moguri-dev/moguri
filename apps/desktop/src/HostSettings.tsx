import { useCallback, useEffect, useState } from "react";
import type { HostAccessStatus, HostStatus, MoguriSdk } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { CopyButton } from "./CopyButton.tsx";
import { host, hostIs } from "./host.ts";
import { hostsChanged } from "./HostSessions.tsx";
import { SettingsHelp, SettingsInput } from "./SettingsFields.tsx";
import { dayTime } from "./times.tsx";

const STATE: Record<HostStatus["state"], string> = { unknown: "Not checked yet", online: "Online", unreachable: "Cannot be reached", revoked: "It ended this computer's access", update_needed: "Needs an update" };
const defaultName = hostIs === "windows" ? "Windows PC" : hostIs === "linux" ? "Linux computer" : "Mac";

/** Settings / Integrations / Other computers (D150): work with Moguri on another computer, or let one work with this one. */
export function HostSettings({ sdk }: { sdk: MoguriSdk }) {
  const [hosts, setHosts] = useState<HostStatus[] | null>(null), [access, setAccess] = useState<HostAccessStatus | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [address, setAddress] = useState(""), [code, setCode] = useState(""), [name, setName] = useState(""), [clientName, setClientName] = useState(defaultName), [port, setPort] = useState<string | null>(null);
  const [pairing, setPairing] = useState<{ code: string; expiresAt: string } | null>(null), [confirming, setConfirming] = useState<string | null>(null), [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null), [now, setNow] = useState(Date.now);
  const refresh = useCallback(async (check = false) => {
    try { const [found, status] = await Promise.all([sdk.hosts.list(check), sdk.application.hostAccess.status()]); setHosts(found); setAccess(status); }
    catch (problem) { setError(problem instanceof Error ? problem.message : "The paired computers could not be read."); }
  }, [sdk]);
  useEffect(() => { void refresh(true); }, [refresh]);
  useEffect(() => {
    if (!pairing) return;
    // The other computer uses the code outside this window, so the list is read again while the code lives.
    const timer = setInterval(() => { setNow(Date.now()); void refresh(); }, 2000);
    return () => clearInterval(timer);
  }, [pairing, refresh]);
  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true); setError("");
    try { await action(); return true; } catch (problem) { console.error("Other computers:", problem instanceof Error ? problem.message : "failed"); setError(problem instanceof Error ? problem.message : "Nothing was changed."); return false; }
    finally { await refresh(); hostsChanged(); setBusy(false); }
  };
  const configure = (changes: { enabled?: boolean; port?: number }) => run(() => sdk.application.hostAccess.configure(changes, access!.revision));
  const portValue = port ?? String(access?.settings.port ?? ""), portNumber = Number(portValue), portValid = /^\d{4,5}$/.test(portValue) && portNumber >= 1024 && portNumber <= 65_535;
  const remaining = pairing ? Math.max(0, Math.round((Date.parse(pairing.expiresAt) - now) / 1000)) : 0, clients = access?.clients.filter((client) => !client.revokedAt) ?? [];
  return <section>
    <SettingsHelp label="More about this setting" target={<h2>Other computers</h2>}>Pair this Moguri with one on another computer to see its chats here and work on them. The agents, files and accounts stay on that computer.</SettingsHelp>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    <h3>Work on another computer</h3>
    {hosts?.length ? <ul className="setting-list" aria-label="Paired computers">{hosts.map((entry) => <li key={entry.id}>
      {renaming?.id === entry.id ? <form className="button-row" onSubmit={(event) => { event.preventDefault(); void run(() => sdk.hosts.rename(entry.id, renaming.name.trim())).then((saved) => { if (saved) setRenaming(null); }); }}>
        <SettingsInput aria-label="Computer name" value={renaming.name} maxLength={64} onChange={(event) => setRenaming({ id: entry.id, name: event.target.value })} /><button type="submit" disabled={busy || !renaming.name.trim()}>Save</button><button type="button" onClick={() => setRenaming(null)}>Cancel</button></form> :
        <span><strong>{entry.name}</strong> <span className="fine-print">{STATE[entry.state]}, {entry.address}{entry.reason ? `. ${entry.reason}` : ""}</span></span>}
      {confirming === entry.id ? <span className="button-row"><button type="button" className="danger" disabled={busy} onClick={() => void run(() => sdk.hosts.remove(entry.id)).then(() => setConfirming(null))}>Remove now</button><button type="button" disabled={busy} onClick={() => setConfirming(null)}>Cancel</button></span> :
        renaming?.id !== entry.id && <span className="button-row"><button type="button" disabled={busy} onClick={() => setRenaming({ id: entry.id, name: entry.name })}>Rename</button><button type="button" disabled={busy} onClick={() => setConfirming(entry.id)}>Remove</button></span>}</li>)}</ul> :
      <p className="fine-print">{hosts ? "No other computer is paired." : "Reading the paired computers..."}</p>}
    {Boolean(hosts?.length) && <div className="button-row"><button type="button" disabled={busy} onClick={() => void run(() => refresh(true))}>Check again</button></div>}
    <form className="host-pairing" aria-label="Pair with another computer" onSubmit={(event) => { event.preventDefault(); void run(() => sdk.hosts.pair(address.trim(), code.trim(), { clientName: clientName.trim(), ...(name.trim() ? { name: name.trim() } : {}) })).then((paired) => { if (paired) { setAddress(""); setCode(""); setName(""); } }); }}>
      <label className="setting-field">Address<SettingsInput aria-label="Address of the other computer" value={address} maxLength={512} placeholder="https://computer.example.ts.net:8446" onChange={(event) => setAddress(event.target.value)} /></label>
      <label className="setting-field">Pairing code<SettingsInput aria-label="Pairing code from the other computer" value={code} maxLength={16} autoComplete="off" onChange={(event) => setCode(event.target.value)} /></label>
      <label className="setting-field">What to call it here<SettingsInput aria-label="Name for the other computer" value={name} maxLength={64} placeholder="Optional" onChange={(event) => setName(event.target.value)} /></label>
      <label className="setting-field">What it calls this one<SettingsInput aria-label="Name of this computer there" value={clientName} maxLength={64} onChange={(event) => setClientName(event.target.value)} /></label>
      <button type="submit" className="primary" disabled={busy || address.trim().length < 8 || code.trim().length < 8 || !clientName.trim()}>Pair</button>
    </form>
    <p className="fine-print">Get the code on the other computer: here in its settings, or with <code>/hosts access pair</code> in its terminal client.</p>

    <h3>Let another computer work on this one</h3>
    {access && <>
      <label className="check-setting"><SettingsInput type="checkbox" aria-label="Let paired computers use Moguri here" checked={access.settings.enabled} disabled={busy} onChange={(event) => void configure({ enabled: event.target.checked })} />Let paired computers use Moguri here</label>
      <Alert as="p" tone="warning" className="settings-warning">A paired computer can start agents and commands on {host.thisComputer} as you. Pair only computers you trust like your keyboard. It cannot change accounts, keys or access.</Alert>
      <p className="fine-print" role="status">{!access.settings.enabled ? "Off. No other computer can connect." : access.listening ? `On, listening on ${access.listening.host}:${access.listening.port}.` : "On, but not listening."}</p>
      {access.diagnostic && <Alert as="p" tone="warning" className="settings-warning">{access.diagnostic}</Alert>}
      <p className="fine-print">Run this once in {host.terminal} to put it on your tailnet. Moguri never runs it for you.</p>
      <div className="button-row"><code className="setting-command">{access.serveCommand}</code><CopyButton label="Copy command" text={access.serveCommand} /></div>
      <label className="setting-field">Local port<SettingsInput aria-label="Host access port" inputMode="numeric" value={portValue} onChange={(event) => setPort(event.target.value)} /></label>
      <div className="button-row"><button type="button" disabled={busy || !portValid || portNumber === access.settings.port} onClick={() => void configure({ port: portNumber }).then((saved) => { if (saved) setPort(null); })}>Save</button>
        <button type="button" className="primary" disabled={busy || !access.settings.enabled} onClick={() => void run(async () => { setPairing(await sdk.application.hostAccess.pair()); setNow(Date.now()); })}>Create a pairing code</button></div>
      {!portValid && <p className="fine-print">Use a port from 1024 to 65535.</p>}
      {pairing && (remaining > 0 ? <div className="phone-pairing" role="status" aria-live="polite"><p>Type this on the other computer:</p><p className="phone-pairing-code" aria-label={`Pairing code ${pairing.code.split("").join(" ")}`}>{pairing.code}</p>
        <p className="fine-print">Works once. Expires in {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}.</p></div> : <p className="fine-print">That code expired. Create a new one.</p>)}
      {clients.length > 0 && <ul className="setting-list" aria-label="Computers with access">{clients.map((client) => <li key={client.id}><span><strong>{client.name}</strong> <span className="fine-print">{client.connected ? "Connected" : "Not connected"}, paired {dayTime(client.pairedAt)}{client.login ? `, ${client.login}` : ""}</span></span>
        {confirming === client.id ? <span className="button-row"><button type="button" className="danger" disabled={busy} onClick={() => void run(() => sdk.application.hostAccess.revoke(client.id)).then(() => setConfirming(null))}>End access now</button><button type="button" disabled={busy} onClick={() => setConfirming(null)}>Cancel</button></span> :
          <button type="button" disabled={busy} onClick={() => setConfirming(client.id)}>End access</button>}</li>)}</ul>}
    </>}
  </section>;
}
