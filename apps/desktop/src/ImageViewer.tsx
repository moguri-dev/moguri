import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert } from "./Alert.tsx";
import { useCopyFeedback } from "./CopyButton.tsx";
import { Icon } from "./Icon.tsx";
import { SettingsAction } from "./SettingsFields.tsx";
import { imagePng } from "./image-data.ts";
import { ImageMarkup, type LeaveMarkup } from "./ImageMarkup.tsx";

/** An image at full size with Copy. `replace` is passed only for an unsent attachment and adds markup. */
export function ImageViewer({ name, label, source, error, remove, replace, close, children }: {
  name: string; label: string; source: string; error?: string; remove?: () => Promise<void>; replace?: (data: string) => Promise<void>; close: () => void; children?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null), mark = useRef<HTMLButtonElement>(null), leave = useRef<LeaveMarkup | null>(null);
  const [marking, setMarking] = useState(false), [busy, setBusy] = useState(false), [failure, setFailure] = useState("");
  const copy = useCopyFeedback(source, async () => window.moguri.copyImage(await imagePng(source)));
  useEffect(() => { dialog.current?.showModal(); }, []);
  // Closing the dialog itself, instead of only unmounting it, returns focus to the image that opened it.
  const dismiss = () => dialog.current?.close();
  const back = () => { setMarking(false); requestAnimationFrame(() => mark.current?.focus()); };
  return <dialog ref={dialog} className="workspace-dialog attachment-preview attachment-preview-image" aria-label={label} onClose={close}
    onCancel={(event) => { if (event.target === event.currentTarget && (busy || marking)) event.preventDefault(); }}
    onKeyDown={(event) => { if (event.key === "Escape" && marking) { event.preventDefault(); event.stopPropagation(); leave.current?.(back); } }}>
    <header><h2>{name}</h2><button className="icon-button" type="button" aria-label="Close attachment preview" disabled={busy} onClick={() => marking ? leave.current?.(dismiss) : dismiss()}><Icon name="Close" /></button></header>
    {marking && replace ? <ImageMarkup name={name} source={source} save={replace} done={back} leave={leave} /> : <>
      {children}
      <div className="attachment-image-stage">{source ? <img className="context-image" src={source} alt={name} /> : !error && <span role="status">Loading image...</span>}</div>
      {(error || failure || copy.error) && <Alert as="p" className="inline-error" role="alert">{error || failure || copy.error}</Alert>}
      <span className="sr-only" role="status">{copy.copied ? "Image copied." : ""}</span>
      <footer>
        {remove && <SettingsAction label="Remove attachment" icon="Trash" className="danger" disabled={busy} onClick={() => { setBusy(true); setFailure(""); void remove().then(dismiss).catch((error: unknown) => setFailure(error instanceof Error ? error.message : "The attachment could not be removed.")).finally(() => setBusy(false)); }} />}
        {replace && <button ref={mark} type="button" disabled={!source || busy} onClick={() => setMarking(true)}><Icon name="Edit" />Mark up</button>}
        <button type="button" disabled={!source || busy || copy.pending} onClick={() => void copy.copy()}><Icon name={copy.copied ? "Check" : "Copy"} />{copy.copied ? "Copied" : "Copy image"}</button>
        <button type="button" disabled={busy} onClick={dismiss}>Close preview</button>
      </footer></>}
  </dialog>;
}
