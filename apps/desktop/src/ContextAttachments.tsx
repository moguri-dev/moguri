import { host } from "./host.ts";
import { Fragment, useEffect, useRef, useState } from "react";
import { envLabel, sessionTitle, type Attachment, type AttachmentAccess, type AttachmentTrigger, type ContextPreview, type MoguriSdk, type Project, type Session, type Snapshot } from "@moguri-dev/sdk";
import { Icon } from "./Icon.tsx";
import { SettingsAction } from "./SettingsFields.tsx";
import { ContextDocument } from "./DocumentAttachment.tsx";
import { Alert } from "./Alert.tsx";
import { ImageViewer } from "./ImageViewer.tsx";
import type { Attach } from "./use-attach.tsx";
import { attachmentShortcut, attachmentSourceOptions, type AttachmentPage, type AttachmentSource } from "./ComposerMentions.tsx";

type Run = (work: () => Promise<unknown>) => Promise<void>;
export const SESSION_DRAG_TYPE = "application/x-moguri-session";
export const matchingContextSessions = (snapshot: Snapshot, destinationId: string, query: string) => snapshot.sessions.filter((source) => source.id !== destinationId &&
  (source.status !== "archived" || source.id === query) && (!query || source.id.toLowerCase().startsWith(query.toLowerCase()) ||
    sessionTitle(source).toLowerCase().includes(query.toLowerCase()) || sessionTitle(source).toLowerCase().replace(/\s+/g, "-").includes(query.toLowerCase())));
export function AttachmentMenu({ sdk, session, project, snapshot, run, attach, close, initial }: {
  sdk: MoguriSdk; session: Session; project?: Project; snapshot: Snapshot; run: Run; attach: Attach; close: () => void;
  initial?: Pick<AttachmentTrigger, "prefix" | "query"> | null;
}) {
  const shortcut = attachmentShortcut(initial, snapshot.projects);
  const [page, setPage] = useState<AttachmentPage>(shortcut.page);
  const [url, setUrl] = useState(shortcut.url);
  const [access, setAccess] = useState<AttachmentAccess>("auto");
  const [query, setQuery] = useState(initial?.prefix === ":" ? initial.query : "");
  const [projectId, setProjectId] = useState(shortcut.projectId ?? project?.id ?? snapshot.projects[0]?.id ?? "");
  const [path, setPath] = useState(shortcut.path);
  const previewGithub = (reference = url) => { void attach.source({ kind: "github", url: reference, access }); close(); };
  const chooseSource = (source: AttachmentSource) => {
    if (source === "file" || source === "folder") { close(); void run(() => attach.choose(source)); }
    else setPage(source);
  };
  if (page === "menu") return <div className="attachment-menu" aria-label="Attachment sources">
    {attachmentSourceOptions().map((option) => <Fragment key={option.source}>{option.source === "file" && <hr />}<button className="composer-menu-option" type="button" title={option.source === "file" ? "Attach any file" : undefined} onClick={() => chooseSource(option.source)}>
      <Icon name={option.source === "github" ? "PR" : option.source === "session" ? "Side chat" : option.source === "file" ? "File" : "Files"} /><span>{option.label}...</span><kbd>{option.key}</kbd></button></Fragment>)}
  </div>;
  return <div className="attachment-picker"><header><button className="icon-button" type="button" aria-label="Back to attachment sources" onClick={() => setPage("menu")}><Icon name="Back" /></button><h2>{page === "project" ? "Project file or folder" : page === "github" ? "GitHub context" : "Session context"}</h2></header>
    {page === "project" && <>
      <label className="setting-field">Local project<select aria-label="Attachment project" value={projectId} onChange={(event) => { setProjectId(event.target.value); setPath("."); }}>{snapshot.projects.map((value) => <option key={value.id} value={value.id}>{value.name}</option>)}</select></label>
      <label className="setting-field">File or folder<input aria-label="Project attachment path" autoFocus value={path} placeholder="docs/README.md or docs/" onChange={(event) => setPath(event.target.value)} /></label>
      <button type="button" disabled={!projectId || !path} onClick={() => void run(async () => { const selected = await sdk.attachments.projectPath(session.id, projectId, path); close(); await attach.path(selected.path); })}>Attach project file or folder</button>
      {initial?.prefix === "&" && /^[^/]+\/[^/]+\/.+/.test(initial.query) && <button type="button" className="quiet" onClick={() => previewGithub(`&${initial.query}`)}>Preview GitHub file {initial.query}</button>}
      <p>Explicit Local source snapshot. A named project's files do not change this chat's execution root.</p>
    </>}
    {page === "github" && <>
      <label className="setting-field">Issue, pull request or file<input aria-label="GitHub attachment reference" autoFocus value={url} onChange={(event) => setUrl(event.target.value)} placeholder={project ? "#137 or &owner/repo/README.md" : "owner/repo#137 or &owner/repo/README.md"} /></label>
      <label className="setting-field">Access<select aria-label="GitHub attachment access" value={access} onChange={(event) => setAccess(event.target.value === "gh-cli" ? "gh-cli" : event.target.value === "public" ? "public" : "auto")}><option value="auto">GitHub CLI, or public access</option><option value="public">Public GitHub</option><option value="gh-cli">My GitHub CLI account</option></select></label>
      <button type="button" disabled={!url} onClick={() => previewGithub()}>Preview reference</button>
      <p>Read-only snapshot. Access uses {host.thisComputer}'s chosen GitHub CLI account or the public API, never an SSH host's account.</p>
    </>}
    {page === "session" && <>
      <label className="setting-field">Find session<input aria-label="Find context session" autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Session name or exact ID" /></label>
      <div className="context-session-options">{matchingContextSessions(snapshot, session.id, query).map((source) => <button className="composer-menu-option" type="button" key={source.id} onClick={() => { void attach.session(source.id); close(); }}><Icon name="Side chat" /><span>{sessionTitle(source)}<small>{source.id} / {snapshot.projects.find((value) => value.id === source.projectId)?.name ?? "No project"}</small></span></button>)}</div>
      {!matchingContextSessions(snapshot, session.id, query).length && <p>No matching active sessions.</p>}
    </>}
  </div>;
}
export function AttachmentReview({ preview, sdk, settle }: { preview: ContextPreview; sdk: MoguriSdk; settle: (approved: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null), [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [remember, setRemember] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const attach = async () => {
    setBusy(true); setError("");
    try {
      if (preview.kind === "session" && remember) {
        const settings = sdk.settings.get();
        if (!settings) throw new Error("Reconnect before saving the session-attachment preference.");
        await sdk.settings.update({ ...settings.values, interactions: { ...settings.values.interactions, confirmSessionAttachments: false } }, settings.revision);
      }
      settle(true);
    } catch (error) { setBusy(false); setError(error instanceof Error ? error.message : "The preference could not be saved. Your draft was preserved."); }
  };
  return <dialog ref={dialog} className="workspace-dialog attachment-review" aria-label="Review attachment" onCancel={(event) => { if (busy) event.preventDefault(); }} onClose={() => settle(false)}><header><h2>Review context snapshot</h2><button className="icon-button" type="button" aria-label="Close attachment review" disabled={busy} onClick={() => settle(false)}><Icon name="Close" /></button></header>
    <p><strong>{preview.label}</strong></p><p className="fine-print path">{preview.source.location}</p>
    <p>{preview.kind} / {new Intl.NumberFormat().format(preview.bytes)} bytes. Destination: {envLabel(preview.destination.env)} / {preview.destination.target}. Model: {preview.destination.modelId ?? "not selected yet"}.</p>
    <p className="fine-print">Only this destination session receives the captured content. No source session is resumed, repository checked out or host folder mounted.</p>
    {preview.files.length > 0 && <details open><summary>{preview.files.length} approved files</summary>{preview.files.map((file) => <p className="fine-print path" key={file.path}>{file.path} / {file.bytes} bytes</p>)}</details>}
    {preview.excluded.length > 0 && <details><summary>{preview.excluded.length} exclusions</summary>{preview.excluded.map((entry) => <p className="fine-print path" key={entry.path}>{entry.path}: {entry.reason}</p>)}</details>}
    {preview.text && <pre>{preview.text}</pre>}
    <label className="check-setting"><input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />I reviewed this source snapshot and destination.</label>
    {preview.kind === "session" && <label className="check-setting"><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />Do not ask me again when attaching content from a session</label>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}<footer><button type="button" disabled={busy} onClick={() => settle(false)}>Cancel</button><button className="primary" type="button" disabled={!checked || busy} onClick={() => void attach()}>Attach</button></footer>
  </dialog>;
}
/** `replace` takes a marked-up image's place in an unsent message and resolves to the new attachment. */
export function AttachmentChip({ sdk, sessionId, attachment, remove, replace, onOpenChange }: {
  sdk: MoguriSdk; sessionId: string; attachment: Attachment; remove?: () => Promise<void>; replace?: (data: string) => Promise<Attachment | undefined>; onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false), [error, setError] = useState(""), [imageError, setImageError] = useState("");
  useEffect(() => { if (open) onOpenChange?.(true); return () => { if (open) onOpenChange?.(false); }; }, [open, onOpenChange]);
  return <span className={`attachment-chip${attachment.kind === "image" ? " attachment-chip-image" : ""}`} title={`${attachment.kind} / ${attachment.bytes} bytes / SHA-256 ${attachment.digest}`}>
    {attachment.kind === "document" ? <ContextDocument sdk={sdk} sessionId={sessionId} attachment={attachment} remove={remove} onOpenChange={onOpenChange} /> :
      <button className="attachment-preview-button" type="button" data-attachment-id={attachment.id} aria-label={`Preview attachment ${attachment.path}`} onClick={() => setOpen(true)}>
        {attachment.kind === "image" ? <ContextImage sdk={sdk} sessionId={sessionId} attachment={attachment} onError={setImageError} /> : <Icon name={attachment.kind === "session" ? "Side chat" : attachment.kind === "skill" ? "Skill" : attachment.kind.startsWith("github") ? "PR" : "File"} />}<span>{attachment.path}</span>
      </button>}
    {remove && <button type="button" aria-label={`Remove attachment ${attachment.path}`} onClick={() => void remove().catch((error: unknown) => setError(error instanceof Error ? error.message : "The attachment could not be removed."))}><Icon name="Close" /></button>}
    {error && <Alert as="span" className="inline-error" role="alert">{error}</Alert>}
    {imageError && <Alert as="span" className="inline-error" role="alert">{imageError}</Alert>}
    {open && <AttachmentPreview sdk={sdk} sessionId={sessionId} attachment={attachment} remove={remove} replace={replace} close={() => setOpen(false)} />}
  </span>;
}
interface PreviewProps { sdk: MoguriSdk; sessionId: string; attachment: Attachment; remove?: () => Promise<void>; close: () => void }
export function AttachmentPreview({ replace, ...props }: PreviewProps & { replace?: (data: string) => Promise<Attachment | undefined> }) {
  return props.attachment.kind === "image" ? <ImagePreview {...props} replace={replace} /> : <TextPreview {...props} />;
}
function ImagePreview({ sdk, sessionId, attachment, remove, replace, close }: PreviewProps & { replace?: (data: string) => Promise<Attachment | undefined> }) {
  const { source, error } = useImageSource(sdk, sessionId, attachment);
  return <ImageViewer name={attachment.path} label={`Attachment preview ${attachment.path}`} source={source} error={error} remove={remove} close={close}
    replace={replace && (async (data) => {
      const next = await replace(data);
      close();
      // The original's chip, which would get focus back, is gone; its replacement takes it.
      if (next) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-attachment-id="${CSS.escape(next.id)}"]`)?.focus());
    })}>
    <p className="fine-print">{attachment.bytes} bytes{remove ? "" : ". Sent images can be copied but not changed"}.</p>
    {"source" in attachment && <p className="fine-print path">{attachment.source.location}</p>}
  </ImageViewer>;
}
function TextPreview({ sdk, sessionId, attachment, remove, close }: PreviewProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState<string | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    let current = true;
    void sdk.attachments.read(sessionId, attachment.id).then((result) => {
      if (result.content.kind !== "text" && result.content.kind !== "html") throw new Error("The retained attachment type differs from this text preview. No substitute content was shown.");
      if (current) setText(result.content.kind === "html" ? result.content.html : result.content.text);
    })
      .catch((error: unknown) => { if (current) setError(error instanceof Error ? error.message : "The retained attachment could not be read."); });
    return () => { current = false; };
  }, [sdk, sessionId, attachment.id]);
  return <dialog ref={dialog} className="workspace-dialog attachment-preview" aria-label={`Attachment preview ${attachment.path}`} onClose={close} onCancel={(event) => { if (busy) event.preventDefault(); }}>
    <header><h2>{attachment.path}</h2><button className="icon-button" type="button" aria-label="Close attachment preview" disabled={busy} onClick={close}><Icon name="Close" /></button></header>
    <p className="fine-print">Retained snapshot / {attachment.bytes} bytes. Viewing this content does not send a prompt.</p>
    {"source" in attachment && <p className="fine-print path">{attachment.source.location}</p>}
    {text === null && !error ? <p role="status">Loading retained content...</p> : <pre aria-label="Attached content">{text}</pre>}
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    <footer>{remove && <SettingsAction label="Remove attachment" icon="Trash" className="danger" disabled={busy} onClick={() => { setBusy(true); void remove().then(close).catch((error: unknown) => setError(error instanceof Error ? error.message : "The attachment could not be removed.")).finally(() => setBusy(false)); }} />}<button type="button" disabled={busy} onClick={close}>Close preview</button></footer>
  </dialog>;
}
function useImageSource(sdk: MoguriSdk, sessionId: string, attachment: Attachment): { source: string; error: string } {
  const [loaded, setLoaded] = useState({ source: "", error: "" });
  useEffect(() => {
    let current = true; setLoaded({ source: "", error: "" });
    void sdk.attachments.read(sessionId, attachment.id).then((result) => {
      if (result.content.kind !== "image") throw new Error("The retained attachment is not an image. No substitute content was shown.");
      if (current) setLoaded({ source: `data:${result.content.mimeType};base64,${result.content.data}`, error: "" });
    }).catch((error: unknown) => { if (current) setLoaded({ source: "", error: error instanceof Error ? error.message : "Image preview unavailable." }); });
    return () => { current = false; };
  }, [sdk, sessionId, attachment.id, attachment.digest]);
  return loaded;
}
export function ContextImage({ sdk, sessionId, attachment, onError }: { sdk: MoguriSdk; sessionId: string; attachment: Attachment; onError?: (message: string) => void }) {
  const { source, error } = useImageSource(sdk, sessionId, attachment);
  useEffect(() => { onError?.(error); }, [error, onError]);
  return source ? <img className="context-image" src={source} alt={attachment.path} /> : error ? onError ? <span className="image-preview-unavailable">Image unavailable</span> : <Alert as="span" className="inline-error" role="alert">{error}</Alert> : <span role="status">Loading image...</span>;
}
