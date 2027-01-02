import { useId, useRef, useState } from "react";
import type { ExternalSession } from "@moguri-dev/sdk";
import { DEFAULT_EXTERNAL_FILTER, EXTERNAL_ORDERS, EXTERNAL_PROVIDERS, EXTERNAL_STATUSES, EXTERNAL_UPDATED, externalFilterChanged, type ExternalFilter } from "./external-filters.ts";
import { Icon } from "./Icon.tsx";
import { MenuSeparator, WorkspaceContextMenu, type WorkspaceMenuPoint } from "./WorkspaceContextMenu.tsx";

const toggled = <T,>(values: readonly T[], value: T): T[] => values.includes(value) ? values.filter((entry) => entry !== value) : [...values, value];

/** Search, filter and order for external sessions, with the same buttons and menus as the chat list. */
export function ExternalSessionControls({ filter, change }: { filter: ExternalFilter; change: (filter: ExternalFilter) => void }) {
  const [searchOpen, setSearchOpen] = useState(false), input = useRef<HTMLInputElement>(null), trigger = useRef<HTMLButtonElement>(null), id = useId();
  const [menu, setMenu] = useState<(WorkspaceMenuPoint & { kind: "filter" | "order" }) | null>(null);
  const filtered = externalFilterChanged(filter), set = (part: Partial<ExternalFilter>) => change({ ...filter, ...part });
  const close = (restore = true) => { const anchor = menu?.anchor; setMenu(null); if (restore) queueMicrotask(() => { if (anchor?.isConnected) anchor.focus(); }); };
  const open = (kind: "filter" | "order", anchor: HTMLButtonElement) => {
    if (menu?.kind === kind) { close(); return; }
    const bounds = anchor.getBoundingClientRect(); setMenu({ kind, x: bounds.left, y: bounds.bottom, anchor, trigger: anchor });
  };
  const option = (role: "menuitemcheckbox" | "menuitemradio", label: string, checked: boolean, choose: () => void) =>
    <button key={label} type="button" role={role} aria-checked={checked} onClick={choose}><Icon name={checked ? "Check" : "Circle"} />{label}</button>;
  return <>
    <div className="workspace-navigation-tools">
      <button ref={trigger} type="button" className="icon-button" aria-label="Search external sessions" title="Search external sessions" aria-expanded={searchOpen} aria-controls={searchOpen ? id : undefined} aria-pressed={Boolean(filter.search)}
        onClick={() => { if (searchOpen) set({ search: "" }); setSearchOpen(!searchOpen); }}><Icon name="Search" /></button>
      <button type="button" className="icon-button" aria-label="Filter external sessions" title="Filter by provider, status and last update" aria-haspopup="menu"
        aria-expanded={menu?.kind === "filter"} aria-pressed={filtered} onClick={(event) => open("filter", event.currentTarget)}><Icon name="Filter" /></button>
      <button type="button" className="icon-button external-order" aria-label="Order external sessions" title="Order external sessions" aria-haspopup="menu"
        aria-expanded={menu?.kind === "order"} aria-pressed={filter.order !== "default"} onClick={(event) => open("order", event.currentTarget)}><Icon name="Sort" /></button>
      {(filtered || filter.order !== "default") && <button type="button" className="quiet nav-reset" aria-label="Reset external session filters and ordering"
        onClick={() => change({ ...DEFAULT_EXTERNAL_FILTER, search: filter.search })}>Reset</button>}
    </div>
    {searchOpen && <search id={id} className="workspace-session-search" aria-label="External sessions"><input ref={input} autoFocus type="search" aria-label="Find external sessions" placeholder="Find external sessions" value={filter.search}
      onChange={(event) => set({ search: event.target.value })} onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault(); event.stopPropagation();
        if (filter.search) set({ search: "" }); else { setSearchOpen(false); trigger.current?.focus(); }
      }} />
      {filter.search && <button type="button" className="icon-button" aria-label="Clear external session search" title="Clear search (Escape)" onClick={() => { set({ search: "" }); input.current?.focus(); }}><Icon name="Close" /></button>}
    </search>}
    {menu && <WorkspaceContextMenu label={menu.kind === "filter" ? "External session filters" : "External session ordering"} point={menu} close={close}>
      {menu.kind === "order" ? EXTERNAL_ORDERS.map(({ value, label }) => option("menuitemradio", label, filter.order === value, () => set({ order: value }))) : <>
        <div role="group" aria-label="Provider"><p className="pr-menu-heading" aria-hidden="true">Provider</p>
          {(Object.entries(EXTERNAL_PROVIDERS) as [ExternalSession["agent"], string][]).map(([value, label]) => option("menuitemcheckbox", label, filter.providers.includes(value), () => set({ providers: toggled(filter.providers, value) })))}</div>
        <MenuSeparator />
        <div role="group" aria-label="Status"><p className="pr-menu-heading" aria-hidden="true">Status</p>
          {EXTERNAL_STATUSES.map(({ value, label }) => option("menuitemcheckbox", label, filter.statuses.includes(value), () => set({ statuses: toggled(filter.statuses, value) })))}</div>
        <MenuSeparator />
        <div role="group" aria-label="Last updated"><p className="pr-menu-heading" aria-hidden="true">Last updated</p>
          {EXTERNAL_UPDATED.map(({ value, label }) => option("menuitemradio", label, filter.updated === value, () => set({ updated: value })))}</div></>}
    </WorkspaceContextMenu>}
  </>;
}
