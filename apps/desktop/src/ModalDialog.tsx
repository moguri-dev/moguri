import { useEffect, useRef, type ReactNode } from "react";

/** A modal `<dialog>` that opens when mounted. Escape closes it unless `busy`, or when a dialog opened inside it is the one being closed. */
export function ModalDialog({ label, className = "", busy = false, close, children }: { label: string; className?: string; busy?: boolean; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; if (dialog && !dialog.open) dialog.showModal(); return () => { if (dialog?.open) dialog.close(); }; }, []);
  return <dialog ref={ref} className={`workspace-dialog ${className}`.trim()} aria-label={label} onCancel={(event) => { if (event.target !== event.currentTarget) return; event.preventDefault(); if (!busy) close(); }}>{children}</dialog>;
}
