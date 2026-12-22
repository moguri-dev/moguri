import { host } from "./host.ts";
import { useCallback, useEffect, useState } from "react";
import type { ApplicationConfiguration, InstructionsSource, InstructionsStatus, MoguriSdk, SettingsFilePreview, SettingsFileStatus } from "@moguri-dev/sdk";
import { Alert } from "./Alert.tsx";
import { SettingsHelp, SettingsInput } from "./SettingsFields.tsx";
import { dayTime } from "./times.tsx";

const reason = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

/** D102. The settings file in ~/.moguri: where it is, export, and import after a review. */
export function SettingsFileSettings({ sdk, revision, onBusy }: { sdk: MoguriSdk; revision: number; onBusy: (busy: boolean) => void }) {
  const [status, setStatus] = useState<SettingsFileStatus | null>(null), [preview, setPreview] = useState<SettingsFilePreview | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [output, setOutput] = useState("");
  useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);
  const read = useCallback(async () => setStatus((await sdk.application.settingsFile.status()).settings), [sdk]);
  useEffect(() => { void read().catch((error: unknown) => setError(reason(error, "The settings file status could not be read."))); }, [read, revision]);
  const run = async (work: () => Promise<string | null>) => {
    setBusy(true); setError(""); setOutput("");
    try { setOutput(await work() ?? ""); } catch (error) { setError(reason(error, "Nothing was changed.")); } finally { setBusy(false); }
  };
  const restoration = status?.restoration;
  return <section aria-label="Settings file">
    <SettingsHelp label="More about the settings file" target={<h3>Settings file</h3>}>Every setting of every profile is saved here as you change it. Copy the file to ~/.moguri on {host.newComputer} before you first open Moguri, or import it later. Keys and sign-ins are never in it.</SettingsHelp>
    <p className="path">{!status ? "Reading the settings file..." : status.path ?? "Off: this Moguri uses its own data folder."}</p>
    {status?.diagnostic && <Alert as="p" tone="warning" className="settings-warning">{status.diagnostic}</Alert>}
    <div className="button-row">
      <button type="button" disabled={busy} onClick={() => void run(async () => {
        const { export: file } = await sdk.application.settingsFile.export();
        const saved = await window.moguri.saveDocument(file); return saved ? `Exported to ${saved.path}.` : null;
      })} aria-label="Export settings">Export</button>
      <button type="button" disabled={busy} onClick={() => void run(async () => {
        const path = await window.moguri.choosePath({ kind: "file", title: "Choose a Moguri settings file", extensions: ["json"], ...(status?.path ? { defaultPath: status.path } : {}) });
        if (path) setPreview((await sdk.application.settingsFile.preview(path)).preview);
        return null;
      })} aria-label="Import settings">Import</button>
    </div>
    {preview && <section aria-label="Review settings import"><p className="path">{preview.path}</p>
      <ul>{preview.profiles.map((profile) => <li key={profile.name}>{profile.name}: {profile.exists ? "replaces this profile's settings" : "new profile"}, {profile.projects} project{profile.projects === 1 ? "" : "s"}</li>)}</ul>
      {preview.unreadable.length > 0 && <Alert as="p" tone="warning" className="settings-warning">This version can't read: {preview.unreadable.join(", ")}. These stay as they are.</Alert>}
      <div className="button-row">
        <button type="button" className="primary" disabled={busy} onClick={() => void run(async () => {
          await sdk.application.settingsFile.import(preview.digest, true, preview.path); setPreview(null); await read(); return "Settings imported.";
        })}>Replace settings</button>
        <button type="button" disabled={busy} onClick={() => setPreview(null)}>Cancel</button>
      </div></section>}
    {restoration && (restoration.attention.length > 0 || restoration.pendingProjects.length > 0) && <details><summary>Left to do after the {restoration.origin === "import" ? "import" : "restore"} on {dayTime(restoration.at)}</summary><ul>
      {restoration.attention.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}
      {restoration.pendingProjects.map(({ profileId, project }) => <li key={`${profileId}-${project.id}`}>Add {project.name} from {project.path} to get its settings back.</li>)}
    </ul></details>}
    {output && <p className="fine-print" role="status">{output}</p>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </section>;
}

const stateText = (status: InstructionsStatus) => {
  const copy = status.lastSync ? ` Copy from ${dayTime(status.lastSync.syncedAt)}, commit ${status.lastSync.commit.slice(0, 7)}.` : "";
  return `${{ off: "Off.", syncing: "Checking the repository...", current: "Up to date.", offline: "Using the saved copy.", missing: "No copy yet." }[status.state]}${copy}${status.edited ? " Edited here; the next update keeps your text as a backup file." : ""}`;
};
const sourceOf = (repository: string, ref: string, path: string): InstructionsSource | null => repository.trim() ?
  { repository: repository.trim(), ...(ref.trim() ? { ref: ref.trim() } : {}), ...(path.trim() ? { path: path.trim() } : {}) } : null;

/** D102. The Git repository ~/.moguri/AGENTS.md follows. */
export function InstructionsSourceSettings({ sdk, revision, onBusy }: { sdk: MoguriSdk; revision: number; onBusy: (busy: boolean) => void }) {
  const [configuration, setConfiguration] = useState<ApplicationConfiguration | null>(null), [status, setStatus] = useState<InstructionsStatus | null>(null);
  const [draft, setDraft] = useState<{ repository: string; ref: string; path: string } | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const saved = configuration?.values.instructionsSource;
  const value = draft ?? { repository: saved?.repository ?? "", ref: saved?.ref ?? "", path: saved?.path ?? "" };
  useEffect(() => { onBusy(busy || draft !== null); return () => onBusy(false); }, [busy, draft, onBusy]);
  const read = useCallback(async () => {
    const [application, { instructions }] = await Promise.all([sdk.application.status(), sdk.application.instructions.status()]);
    setConfiguration(application.configuration); setStatus(instructions);
  }, [sdk]);
  useEffect(() => { void read().catch((error: unknown) => setError(reason(error, "The instructions repository could not be read."))); }, [read, revision]);
  useEffect(() => {
    if (status?.state !== "syncing") return;
    const timer = setTimeout(() => void read().catch(() => undefined), 1000); return () => clearTimeout(timer);
  }, [status, read]);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await work(); } catch (error) { setError(reason(error, "Nothing was changed.")); }
    finally { await read().catch(() => undefined); setBusy(false); }
  };
  const save = (source: InstructionsSource | null) => run(async () => { await sdk.application.configure({ instructionsSource: source }, configuration!.revision); setDraft(null); });
  const field = (key: keyof typeof value, label: string, placeholder: string) => <label className="setting-field">{label}<SettingsInput aria-label={`Instructions ${label.toLowerCase()}`} value={value[key]}
    placeholder={placeholder} disabled={busy || !status?.path} onChange={(event) => setDraft({ ...value, [key]: event.target.value })} /></label>;
  return <section aria-label="Instructions from Git">
    <SettingsHelp label="More about instructions from Git" target={<h3>Instructions from Git</h3>}>Keeps ~/.moguri/AGENTS.md equal to a file in a Git repository, for every profile. Moguri checks at start and every 30 minutes with your own Git credentials. Offline, the last copy stays in use.</SettingsHelp>
    {field("repository", "Repository", "git@github.com:you/instructions.git")}{field("ref", "Branch or tag", "Default branch")}{field("path", "File", "AGENTS.md")}
    <div className="button-row">
      <button type="button" className="primary" disabled={busy || !draft || !configuration || !value.repository.trim()} onClick={() => void save(sourceOf(value.repository, value.ref, value.path))} aria-label="Save instructions repository">Save</button>
      {draft && <button type="button" disabled={busy} onClick={() => setDraft(null)} aria-label="Discard instructions repository changes">Discard</button>}
      {saved && !draft && <><button type="button" disabled={busy || status?.state === "syncing"} onClick={() => void run(() => sdk.application.instructions.sync())} aria-label="Check the instructions repository now">Check now</button>
        <button type="button" disabled={busy} onClick={() => void save(null)} aria-label="Stop following the instructions repository">Stop</button></>}
    </div>
    {status && <p className="fine-print" role="status">{status.path ? stateText(status) : "Off: this Moguri uses its own data folder."}</p>}
    {status?.diagnostic && <Alert as="p" tone="warning" className="settings-warning">{status.diagnostic}</Alert>}
    {error && error !== status?.diagnostic && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
  </section>;
}
