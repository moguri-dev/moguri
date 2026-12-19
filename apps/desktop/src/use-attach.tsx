import { useEffect, useRef, useState, type ReactNode } from "react";
import { sessionTitle, type Attachment, type AttachmentOptions, type AttachmentSource, type ContextPreview, type MoguriSdk, type PendingAttachment } from "@moguri-dev/sdk";
import { AttachmentReview } from "./ContextAttachments.tsx";
import { Icon } from "./Icon.tsx";
import { blobBase64 } from "./image-data.ts";

export interface Attach {
  /** Resolves to what was attached: nothing when the user declined or cancelled, null when it failed and the error is shown. */
  source(source: AttachmentSource, label?: string): Promise<Attachment[] | null>;
  /** An absolute path the user typed or chose: a document, image, video, text file or folder. */
  path(path: string): Promise<void>;
  session(id: string): Promise<Attachment[] | null>;
  image(files: File[]): void;
  choose(kind: "file" | "folder"): Promise<void>;
}
/**
 * The attach actions of a composer or a queued prompt's editor. `start` lists the attachment at once and captures it in the
 * background; nothing here waits for a capture before the user can go on.
 */
export function useAttach({ sdk, sessionId, start, fail, claim, resolving }: {
  sdk: MoguriSdk; sessionId: string; start: (source: AttachmentSource, options: AttachmentOptions) => Promise<Attachment[]>; fail: (error: unknown) => void;
  /** Returns what removes the shortcut text (such as `:name`) that asked for this attachment, which in turn returns what puts it back. */
  claim?: () => () => (() => void) | undefined;
  /** Follows a chosen path from before it is looked up until its attachment is listed, for an editor that must not save or close past it. */
  resolving?: (work: () => Promise<void>) => Promise<void>;
}): { attach: Attach; reviewing: boolean; review: ReactNode } {
  type Review = { preview: ContextPreview; settle: (approved: boolean) => void };
  const [reviews, setReviews] = useState<Review[]>([]), open = useRef<Review[]>([]), mounted = useRef(false);
  const update = (next: Review[]) => { open.current = next; setReviews(next); };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; for (const review of open.current) review.settle(false); open.current = []; };
  }, []);
  const ask = (preview: ContextPreview) => new Promise<boolean>((resolve) => {
    // Nobody can answer a review that is ready only after the user left this chat.
    if (!mounted.current) { resolve(false); return; }
    const review: Review = { preview, settle: (approved) => { update(open.current.filter((entry) => entry !== review)); resolve(approved); } };
    update([...open.current, review]);
  });
  const source: Attach["source"] = async (source, label) => {
    const reviewed = source.kind === "folder" || source.kind === "github" || source.kind === "session" && sdk.settings.get()?.values.interactions.confirmSessionAttachments !== false;
    const accept = claim?.();
    // The shortcut leaves the text at once, so a message sent meanwhile doesn't carry it, and comes back if nothing was attached.
    let restore = reviewed ? undefined : accept?.();
    try {
      const attached = await start(source, { ...(label ? { label } : {}), ...(reviewed ? { review: async (preview: ContextPreview) => {
        const approved = await ask(preview);
        if (approved) restore = accept?.();
        return approved;
      } } : {}) });
      if (!attached.length) restore?.();
      return attached;
    } catch (error) { restore?.(); fail(error); return null; }
  };
  const path: Attach["path"] = (path) => {
    const work = async () => {
      const selected = await sdk.attachments.localPath(sessionId, path);
      void source(selected.kind === "folder" ? { kind: "folder", path: selected.path } : { kind: "file", path: selected.path });
    };
    return resolving ? resolving(work) : work();
  };
  const attach: Attach = {
    source, path,
    session: (id) => {
      const chosen = sdk.getState().snapshot?.sessions.find((entry) => entry.id === id);
      if (!chosen || id === sessionId) { fail(new Error("Choose another session from this profile. Nothing was attached.")); return Promise.resolve(null); }
      return source({ kind: "session", sourceSessionId: id }, sessionTitle(chosen));
    },
    image: (files) => {
      try {
        if (files.length !== 1) throw new Error("Paste one image at a time. Nothing was attached.");
        const file = files[0]!; assertImage(file);
        const data = blobBase64(file); data.catch(() => {});
        void source({ kind: "image", data, name: (file.name || "Clipboard image").slice(0, 100) });
      } catch (error) { fail(error); }
    },
    choose: async (kind) => { const chosen = await window.moguri.chooseAttachment(kind); if (chosen) await path(chosen); },
  };
  const review = reviews[0];
  return { attach, reviewing: review !== undefined, review: review && <AttachmentReview key={review.preview.digest} preview={review.preview} sdk={sdk} settle={review.settle} /> };
}
function assertImage(file: File): void {
  const image = ["image/png", "image/jpeg", "image/webp"].includes(file.type);
  if (!image && /\.(pdf|docx|xlsx)$/i.test(file.name)) throw new Error("Use Attach > Local file for PDF, Word or Excel files. Your draft was preserved.");
  if (!image || file.size > 8 * 1024 * 1024) throw new Error("Paste a PNG, JPEG or WebP image up to 8 MiB. Nothing was attached.");
}

export function PendingAttachments({ pending, cancel }: { pending: readonly PendingAttachment[]; cancel: (id: string) => void }) {
  return pending.map(({ id, label, status }) => <span key={id} className="attachment-chip attachment-chip-pending">
    <span className="activity-spinner"><Icon name="Progress" /></span><span className="attachment-pending-label" role="status"><span className="sr-only">{status === "review" ? "Waiting for your review: " : "Attaching "}</span>{label}</span>
    <button type="button" aria-label={`Cancel attaching ${label}`} onClick={() => cancel(id)}><Icon name="Close" /></button></span>);
}
