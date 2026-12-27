import { useEffect, useRef, type ReactNode } from "react";

/** A modal `<dialog>` that opens when mounted. Escape closes it unless `busy`. */
export function ModalDialog({ label, className = "", busy = false, close, children }: { label: string; className?: string; busy?: boolean; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; if (dialog && !dialog.open) dialog.showModal(); return () => { if (dialog?.open) dialog.close(); }; }, []);
  return <dialog ref={ref} className={`workspace-dialog ${className}`.trim()} aria-label={label} onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>{children}</dialog>;
}
