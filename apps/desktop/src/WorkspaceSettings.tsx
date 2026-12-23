import { host } from "./host.ts";
import { Alert } from "./Alert.tsx";
import { useEffect, useState } from "react";
import { DEFAULT_STALE_WORKTREE_DAYS, DEFAULT_VIDEO_FPS, DEFAULT_VIDEO_MAX_FRAMES, isHostPath, REPOSITORY_WORKTREES, type UserSettings } from "@moguri-dev/sdk";
import { joinHostPath, localPath, PathField } from "./PathField.tsx";
import { SettingsCommitInput, SettingsHelp, SettingsInput } from "./SettingsFields.tsx";

type Workspace = NonNullable<UserSettings["workspace"]>;
type Video = NonNullable<UserSettings["video"]>;
type Mode = NonNullable<Workspace["mode"]>;

const MODES: ReadonlyArray<{ id: Mode; label: string; detail: string }> = [
  { id: "home", label: "Worktrees in your Moguri folder", detail: "Each session works in its own worktree under the folder below. Your checkouts stay untouched." },
  { id: "repository", label: "Worktrees inside the repository", detail: `Each session works in ${REPOSITORY_WORKTREES}/ inside the repository. The first pull request adds that folder to .gitignore.` },
  { id: "direct", label: "Work directly in the repository", detail: "No worktrees: sessions switch local branches in your own checkout, so only one can work there at a time." },
];
/** A whole number in range, or null when the text is anything else. */
const bounded = (text: string, min: number, max: number, integer = true): number | null => {
  const value = Number(text);
  return text.trim() !== "" && Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value)) ? value : null;
};
/** Drops keys that hold the default, so an untouched section stays absent from the saved settings. */
const compact = <T extends object>(value: T): T | undefined => {
  const kept = Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T;
  return Object.keys(kept).length ? kept : undefined;
};

/** Settings / Sessions / Worktrees (SDK D99): where session worktrees live, when unused ones are removed, and the per-session temporary folder. */
export function WorktreeSettings({ value, disabled, commit }: { value: Workspace | undefined; disabled: boolean; commit: (value: Workspace | undefined) => void }) {
  const mode = value?.mode ?? "home", home = window.moguri?.homeDirectory ?? "", fallback = home ? joinHostPath(home, ".moguri/worktrees") : "~/.moguri/worktrees";
  const [folder, setFolder] = useState(value?.worktreesFolder ?? ""), [error, setError] = useState("");
  useEffect(() => { setFolder(value?.worktreesFolder ?? ""); }, [value?.worktreesFolder]);
  const change = (patch: Partial<Workspace>) => { setError(""); commit(compact({ ...value, ...patch })); };
  const saveFolder = (text: string) => {
    const path = localPath(text.trim());
    if (path && !isHostPath(path)) { setError("Enter an absolute folder, or one starting with ~/."); return; }
    change({ worktreesFolder: path || undefined });
  };
  const days = value?.staleWorktreeDays ?? DEFAULT_STALE_WORKTREE_DAYS;
  return <>
    <SettingsHelp label="More about this setting" target={<h2>Worktrees</h2>}>Applies to new sessions. A project's own worktree setting wins over this one.
      Worktrees an agent tries to create anywhere else are refused.</SettingsHelp>
    <fieldset className="choice-list" aria-label="Where sessions work">{MODES.map((entry) => <label key={entry.id} className="check-setting">
      <SettingsInput type="radio" name="workspace-mode" checked={mode === entry.id} disabled={disabled} onChange={() => change({ mode: entry.id === "home" ? undefined : entry.id })} />
      <span>{entry.label}<span className="fine-print"> {entry.detail}</span></span></label>)}</fieldset>
    {mode === "home" && <PathField label="Worktrees folder" ariaLabel="Worktrees folder" kind="folder" title="Choose the worktrees folder" value={folder} placeholder={fallback}
      disabled={disabled} onChange={setFolder} onChosen={saveFolder}>
      <button type="button" disabled={disabled || folder === (value?.worktreesFolder ?? "")} onClick={() => saveFolder(folder)}>Save folder</button></PathField>}
    {mode === "home" && <p className="fine-print">Worktrees go to {joinHostPath(value?.worktreesFolder ?? fallback, "<repository>/wt-<topic>")}. Leave empty for the default.</p>}
    {mode !== "direct" && <label className="setting-field">Remove unused worktrees after (days)
      <SettingsCommitInput type="number" min={0} max={3650} step={1} aria-label="Remove unused worktrees after this many days" defaultValue={days} key={days} disabled={disabled}
        onCommit={(text) => { const parsed = bounded(text, 0, 3650); if (parsed === null) setError("Enter a whole number of days from 0 to 3650."); else change({ staleWorktreeDays: parsed === DEFAULT_STALE_WORKTREE_DAYS ? undefined : parsed }); }} /></label>}
    {mode !== "direct" && <p className="fine-print">{days === 0 ? "Unused worktrees are never removed automatically." :
      `A worktree nothing touched for ${days} day${days === 1 ? "" : "s"} is removed when it has no uncommitted work. One with changes is always kept.`}</p>}
    <label className="check-setting"><SettingsInput type="checkbox" checked={value?.scratch !== false} disabled={disabled}
      onChange={(event) => change({ scratch: event.target.checked ? undefined : false })} />Give each session a temporary folder</label>
    <p className="fine-print">Sessions may write throwaway files to their own folder under the system temporary directory. It is deleted when the session is archived or deleted.</p>
    {error && <Alert as="p" role="alert" className="inline-error">{error}</Alert>}
  </>;
}

/** Settings / Sessions / Video attachments (SDK D99): how an attached video is sampled into frames for any model. */
export function VideoSettings({ value, disabled, commit }: { value: Video | undefined; disabled: boolean; commit: (value: Video | undefined) => void }) {
  const [error, setError] = useState("");
  const change = (patch: Partial<Video>) => { setError(""); commit(compact({ ...value, ...patch })); };
  const fps = value?.fps ?? DEFAULT_VIDEO_FPS, maxFrames = value?.maxFrames ?? DEFAULT_VIDEO_MAX_FRAMES;
  return <>
    <SettingsHelp label="More about this setting" target={<h2>Video attachments</h2>}>An attached video reaches every model as sampled frames, laid out on contact sheets,
      plus a transcript of its audio. Needs ffmpeg on {host.thisComputer}.</SettingsHelp>
    <label className="setting-field">Frames sampled per second
      <SettingsCommitInput type="number" min={0.1} max={30} step={0.1} aria-label="Frames sampled per second of video" defaultValue={fps} key={`fps-${fps}`} disabled={disabled}
        onCommit={(text) => { const parsed = bounded(text, 0.1, 30, false); if (parsed === null) setError("Enter a rate from 0.1 to 30 frames per second."); else change({ fps: parsed === DEFAULT_VIDEO_FPS ? undefined : parsed }); }} /></label>
    <label className="setting-field">Most frames per video
      <SettingsCommitInput type="number" min={1} max={600} step={1} aria-label="Most frames sampled from one video" defaultValue={maxFrames} key={`frames-${maxFrames}`} disabled={disabled}
        onCommit={(text) => { const parsed = bounded(text, 1, 600); if (parsed === null) setError("Enter a whole number of frames from 1 to 600."); else change({ maxFrames: parsed === DEFAULT_VIDEO_MAX_FRAMES ? undefined : parsed }); }} /></label>
    <p className="fine-print">A longer video is sampled more sparsely so it never exceeds this many frames.</p>
    <label className="check-setting"><SettingsInput type="checkbox" checked={value?.transcribeAudio !== false} disabled={disabled}
      onChange={(event) => change({ transcribeAudio: event.target.checked ? undefined : false })} />Transcribe the video's audio</label>
    <p className="fine-print">Uses the voice dictation model on {host.thisComputer}. The audio is never sent to the chat model.</p>
    {error && <Alert as="p" role="alert" className="inline-error">{error}</Alert>}
  </>;
}
