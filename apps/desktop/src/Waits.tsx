import { useRef, useState } from "react";
import { sessionTitle, watchActive, watchStatus, watchTitle, watchUrl, type MoguriSdk, type SessionWatch, type Snapshot } from "@moguri-dev/sdk";
import { Icon } from "./Icon.tsx";
import { StatusBadge } from "./StatusBadge.tsx";
import { dayTime, upcomingTime } from "./times.tsx";

type Run = (operation: () => Promise<unknown>) => Promise<void>;
const RECENT = 5;

function WaitDetails({ sdk, watch, run }: { sdk: MoguriSdk; watch: SessionWatch; run: Run }) {
  const [busy, setBusy] = useState(false), pending = useRef(false);
  const active = watchActive(watch), title = watchTitle(watch.target), url = watchUrl(watch);
  const at = !active ? watch.updatedAt : watch.target.kind === "timer" ? watch.target.at : watch.deadline;
  const cancel = () => {
    if (pending.current) return;
    pending.current = true; setBusy(true);
    void run(async () => { try { await sdk.watches.cancel(watch.id, watch.revision); } finally { pending.current = false; setBusy(false); } });
  };
  return <>
    <header><Icon name="Clock" /><strong>{title}</strong><StatusBadge status={watchStatus(watch)} />
      {at && <time dateTime={at}>{!active ? `Ended ${dayTime(at)}` : watch.target.kind === "timer" ? `Due ${upcomingTime(at)}` : `Gives up ${upcomingTime(at)}`}</time>}</header>
    {watch.note && <p className="wait-note">{watch.note}</p>}
    {active && Boolean(watch.observation?.failing.length) && <p className="wait-diagnostic">Failed so far: {watch.observation!.failing.join(", ")}</p>}
    {(watch.diagnostic ?? (active ? watch.observation?.diagnostic : null)) && <p className="wait-diagnostic">{watch.diagnostic ?? watch.observation!.diagnostic}</p>}
    {(url || active) && <div className="wait-actions">
      {url && <button type="button" aria-label={`Open on GitHub: ${title}`} onClick={() => void run(() => window.moguri.openExternal(url))}>Open on GitHub</button>}
      {active && <button type="button" className="quiet" aria-label={`Cancel wait: ${title}`} disabled={busy} onClick={cancel}>Cancel</button>}
    </div>}
  </>;
}
/** What this chat waits for, above its composer. */
export function SessionWaits({ sdk, sessionId, snapshot, run }: { sdk: MoguriSdk; sessionId: string; snapshot: Snapshot; run: Run }) {
  return <>{(snapshot.watches ?? []).filter((watch) => watch.sessionId === sessionId && watchActive(watch)).map((watch) =>
    <article className="wait" aria-label={`Waiting: ${watchTitle(watch.target)}`} key={watch.id} data-wait-id={watch.id}><WaitDetails sdk={sdk} watch={watch} run={run} /></article>)}</>;
}
/** Every chat's waits in Automations, with the last few that ended. */
export function WaitsPanel({ sdk, snapshot, run, openSession }: { sdk: MoguriSdk; snapshot: Snapshot; run: Run; openSession: (id: string) => void }) {
  const watches = snapshot.watches ?? [], rows = [...watches.filter(watchActive), ...watches.filter((watch) => !watchActive(watch)).slice(0, RECENT)];
  return <section className="waits-panel" aria-label="Waiting"><header><h2>Waiting</h2></header>
    {!rows.length && <p>No chat is waiting for CI, a release or a time.</p>}
    {rows.map((watch) => {
      const session = snapshot.sessions.find((value) => value.id === watch.sessionId);
      return <article className="wait" aria-label={watchTitle(watch.target)} key={watch.id} data-wait-id={watch.id}>
        {session && <button type="button" className="quiet wait-chat" aria-label={`Open chat: ${sessionTitle(session)}`} onClick={() => openSession(session.id)}>{sessionTitle(session)}</button>}
        <WaitDetails sdk={sdk} watch={watch} run={run} /></article>;
    })}
  </section>;
}
