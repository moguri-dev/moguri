import { Alert } from "./Alert.tsx";
import { useEffect, useId, useRef, useState } from "react";
import type { MoguriSdk } from "@moguri-dev/sdk";
import { Icon } from "./Icon.tsx";
import { decodeFilter, encodeFilter, isEmptyFilter, matchingSavedFilters, withSavedFilter, type SavedFilter, type SessionFilter } from "./saved-filters.ts";

/**
 * The saved session filters as a searchable dropdown: type to narrow, Enter or click to apply, and save the current search,
 * status filters and order under a name. Stored in the profile's settings (SDK D99), so every client of the profile shares them.
 */
export function SavedFilters({ sdk, current, apply }: { sdk: MoguriSdk; current: SessionFilter; apply: (filter: SessionFilter) => void }) {
  const [open, setOpen] = useState(false), [typed, setTyped] = useState(""), [name, setName] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null), id = useId();
  const saved = sdk.settings.get()?.values.savedFilters ?? [], shown = matchingSavedFilters(saved, typed), active = encodeFilter(current);
  const close = (restore = true) => { setOpen(false); setTyped(""); setName(""); setError(""); if (restore) trigger.current?.focus(); };
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !panel.current?.contains(event.target) && !trigger.current?.contains(event.target)) close(false); };
    // Escape closes the panel wherever the focus went, such as after Save disables its own button.
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.isComposing) { event.preventDefault(); event.stopPropagation(); close(); } };
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape, true);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape, true); };
  }, [open]);
  const write = async (next: SavedFilter[]) => {
    const settings = sdk.settings.get();
    if (!settings) throw new Error("Settings aren't loaded yet. Try again in a moment.");
    const { savedFilters: _previous, ...values } = settings.values;
    await sdk.settings.update(next.length ? { ...values, savedFilters: next } : values, settings.revision);
  };
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await action(); } catch (failure) { setError(failure instanceof Error ? failure.message : "The saved filters couldn't be changed. Nothing was saved."); }
    finally { setBusy(false); }
  };
  const choose = (entry: SavedFilter) => { apply(decodeFilter(entry.query)); close(); };
  return <>
    <button ref={trigger} type="button" className="icon-button" aria-label="Saved filters" title="Saved filters" aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? id : undefined} aria-pressed={saved.some((entry) => entry.query === active)} onClick={() => open ? close() : setOpen(true)}><Icon name="Bookmark" /></button>
    {open && <div ref={panel} id={id} className="saved-filters" role="dialog" aria-label="Saved filters">
      {saved.length > 0 && <input autoFocus type="search" aria-label="Search saved filters" placeholder="Find a saved filter" value={typed}
        onChange={(event) => setTyped(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && shown[0]) { event.preventDefault(); choose(shown[0]); } }} />}
      {saved.length === 0 ? <p className="fine-print">No saved filters yet. Search or filter the sessions, then save that here.</p> :
        shown.length === 0 ? <p className="fine-print" role="status">No saved filter matches.</p> :
        <ul aria-label="Saved filters">{shown.map((entry) => <li key={entry.id}>
          <button type="button" className="saved-filter" aria-current={entry.query === active ? "true" : undefined} title={entry.query} onClick={() => choose(entry)}>
            <span>{entry.name}</span><small>{entry.query}</small></button>
          <button type="button" className="icon-button" aria-label={`Delete saved filter ${entry.name}`} title="Delete" disabled={busy}
            onClick={() => void run(() => write(saved.filter((candidate) => candidate.id !== entry.id)))}><Icon name="Trash" /></button>
        </li>)}</ul>}
      {!isEmptyFilter(current) && <form onSubmit={(event) => { event.preventDefault(); void run(async () => { await write(withSavedFilter(saved, name, current)); setName(""); }); }}>
        <input autoFocus={saved.length === 0} aria-label="Name for the current filter" placeholder="Save current filter as…" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        <button type="submit" disabled={busy || !name.trim()}>Save</button>
      </form>}
      {!isEmptyFilter(current) && <p className="fine-print">Current: {active}</p>}
      {error && <Alert as="p" role="alert" className="inline-error">{error}</Alert>}
    </div>}
  </>;
}
