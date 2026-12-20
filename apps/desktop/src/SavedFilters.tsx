import { Alert } from "./Alert.tsx";
import { useEffect, useId, useRef, useState } from "react";
import type { MoguriSdk } from "@moguri-dev/sdk";
import { Icon } from "./Icon.tsx";
import { changeSavedFilter, decodeFilter, describeFilter, encodeFilter, isEmptyFilter, matchingSavedFilters, restoreSavedFilter, withSavedFilter, type SavedFilter, type SessionFilter } from "./saved-filters.ts";
import { WorkspaceContextMenu, type WorkspaceMenuPoint } from "./WorkspaceContextMenu.tsx";

/**
 * The saved session filters as a searchable dropdown: type to narrow, Enter or click to apply, and save the current search,
 * status filters and order under a name. Stored in the profile's settings (SDK D99), so every client of the profile shares them.
 */
export function SavedFilters({ sdk, current, apply }: { sdk: MoguriSdk; current: SessionFilter; apply: (filter: SessionFilter) => void }) {
  const [open, setOpen] = useState(false), [typed, setTyped] = useState(""), [name, setName] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [menu, setMenu] = useState<(WorkspaceMenuPoint & { entry: SavedFilter }) | null>(null), [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [editing, setEditing] = useState<SavedFilter | null>(null), [removed, setRemoved] = useState<{ entry: SavedFilter; index: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null), undo = useRef<HTMLButtonElement>(null), id = useId();
  const saved = sdk.settings.get()?.values.savedFilters ?? [], shown = matchingSavedFilters(saved, typed), active = encodeFilter(current);
  const close = (restore = true) => {
    setOpen(false); setTyped(""); setName(""); setError(""); setMenu(null); setRenaming(null); setEditing(null); setRemoved(null);
    if (restore) trigger.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    // The actions menu is rendered outside the panel, and editing needs the sidebar's search and filter buttons.
    const inMenu = (target: EventTarget | null) => target instanceof Element && target.closest('[role="menu"]') !== null;
    const outside = (event: PointerEvent) => {
      if (!editing && event.target instanceof Node && !inMenu(event.target) && !panel.current?.contains(event.target) && !trigger.current?.contains(event.target)) close(false);
    };
    // Escape closes the panel wherever the focus went, such as after Save disables its own button.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || inMenu(event.target)) return;
      if (editing && event.target instanceof Element && event.target.closest("search")) return;
      event.preventDefault(); event.stopPropagation();
      if (renaming) setRenaming(null); else if (editing) { setEditing(null); setName(""); } else close();
    };
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape, true);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape, true); };
  }, [open, editing, renaming]);
  useEffect(() => { if (removed && !busy) undo.current?.focus(); }, [removed, busy]);
  const write = async (change: (saved: readonly SavedFilter[]) => SavedFilter[]) => {
    const settings = sdk.settings.get();
    if (!settings) throw new Error("Settings aren't loaded yet. Try again in a moment.");
    const { savedFilters = [], ...values } = settings.values, next = change(savedFilters);
    await sdk.settings.update(next.length ? { ...values, savedFilters: next } : values, settings.revision);
  };
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await action(); } catch (failure) { setError(failure instanceof Error ? failure.message : "The saved filters couldn't be changed. Nothing was saved."); }
    finally { setBusy(false); }
  };
  const choose = (entry: SavedFilter) => { apply(decodeFilter(entry.query)); close(); };
  const remove = (entry: SavedFilter) => void run(async () => {
    const index = saved.findIndex((other) => other.id === entry.id);
    await write((saved) => saved.filter((other) => other.id !== entry.id)); setRemoved({ entry, index });
  });
  const save = () => void run(async () => {
    if (editing) await write((saved) => changeSavedFilter(saved, editing.id, name, current)); else await write((saved) => withSavedFilter(saved, name, current));
    setEditing(null); setName("");
  });
  return <>
    <button ref={trigger} type="button" className="icon-button" aria-label="Saved filters" title="Saved filters" aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? id : undefined} aria-pressed={saved.some((entry) => entry.query === active)} onClick={() => open ? close() : setOpen(true)}><Icon name="Bookmark" /></button>
    {open && <div ref={panel} id={id} className="saved-filters" role="dialog" aria-label="Saved filters">
      {saved.length > 0 && !editing && <input autoFocus type="search" aria-label="Search saved filters" placeholder="Find a saved filter" value={typed}
        onChange={(event) => setTyped(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && shown[0]) { event.preventDefault(); choose(shown[0]); } }} />}
      {editing ? null : saved.length === 0 ? !removed && <p>Search or filter the sessions, then save that here.</p> :
        shown.length === 0 ? <p role="status">No saved filter matches.</p> :
        <ul aria-label="Saved filters">{shown.map((entry) => <li key={entry.id}>
          {renaming?.id === entry.id ? <form onSubmit={(event) => { event.preventDefault(); void run(async () => { await write((saved) => changeSavedFilter(saved, entry.id, renaming.name)); setRenaming(null); }); }}>
            <input autoFocus aria-label={`New name for ${entry.name}`} maxLength={80} value={renaming.name} onFocus={(event) => event.target.select()} onChange={(event) => setRenaming({ id: entry.id, name: event.target.value })} />
            <button type="submit" disabled={busy || !renaming.name.trim()}>Rename</button></form> : <>
            <button type="button" className="saved-filter" aria-current={entry.query === active ? "true" : undefined} title={describeFilter(decodeFilter(entry.query))} onClick={() => choose(entry)}>
              <span>{entry.name}</span><small>{describeFilter(decodeFilter(entry.query))}</small></button>
            <button type="button" className="icon-button" aria-label={`Actions for saved filter ${entry.name}`} title="Actions" aria-haspopup="menu" aria-expanded={menu?.entry.id === entry.id} disabled={busy}
              onClick={(event) => {
                if (menu?.entry.id === entry.id) { setMenu(null); return; }
                const bounds = event.currentTarget.getBoundingClientRect(); setMenu({ entry, x: bounds.left, y: bounds.bottom, anchor: event.currentTarget, trigger: event.currentTarget });
              }}><Icon name="More" /></button></>}
        </li>)}</ul>}
      {removed && <p className="saved-filter-removed" role="status"><span>Removed {removed.entry.name}</span>
        <button ref={undo} type="button" className="quiet" disabled={busy} onClick={() => void run(async () => { await write((saved) => restoreSavedFilter(saved, removed.entry, removed.index)); setRemoved(null); })}>Undo</button></p>}
      {(editing || !isEmptyFilter(current)) && <form key={editing?.id ?? "new"} aria-label={editing ? `Edit ${editing.name}` : "Save current filter"} onSubmit={(event) => { event.preventDefault(); save(); }}>
        <input autoFocus={saved.length === 0 || Boolean(editing)} aria-label={editing ? "Filter name" : "Name for the current filter"} placeholder="Save current filter as…" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        <button type="submit" disabled={busy || !name.trim() || isEmptyFilter(current)}>Save</button>
        {editing && <button type="button" className="quiet" onClick={() => { setEditing(null); setName(""); setError(""); }}>Cancel</button>}
      </form>}
      {editing && <p>Change the search, filters or order above, then save.</p>}
      {!isEmptyFilter(current) && <p>Current: {describeFilter(current)}</p>}
      {error && <Alert as="p" role="alert" className="inline-error">{error}</Alert>}
    </div>}
    {menu && <WorkspaceContextMenu label={`Actions for saved filter ${menu.entry.name}`} point={menu} close={(restore = true) => { const { anchor } = menu; setMenu(null); if (restore) anchor.focus(); }}>
      <button type="button" role="menuitem" onClick={() => { setRemoved(null); setRenaming({ id: menu.entry.id, name: menu.entry.name }); }}><Icon name="Edit" />Rename</button>
      <button type="button" role="menuitem" onClick={() => { setRemoved(null); setRenaming(null); apply(decodeFilter(menu.entry.query)); setName(menu.entry.name); setEditing(menu.entry); }}><Icon name="Filter" />Edit</button>
      <button type="button" role="menuitem" className="danger" onClick={() => remove(menu.entry)}><Icon name="Close" />Remove</button>
    </WorkspaceContextMenu>}
  </>;
}
