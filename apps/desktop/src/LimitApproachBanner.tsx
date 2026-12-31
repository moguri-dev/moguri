import { useEffect, useState } from "react";
import { describeLimitApproach, limitApproaching, type MoguriSdk, type Session, type Snapshot } from "@moguri-dev/sdk";
import { Icon } from "./Icon.tsx";
import { limitContinuation } from "./limit-reset.ts";

const dismissed = new Set<string>();
/** Before a plan limit stops this chat: says when, and lets the chat continue by itself at the reset (D144). Dismissing hides it for this limit window. */
export function LimitApproachBanner({ sdk, snapshot, session, run }: { sdk: MoguriSdk; snapshot: Snapshot; session: Session; run: (operation: () => Promise<unknown>) => Promise<void> }) {
  const [now, setNow] = useState(Date.now), [busy, setBusy] = useState(false), [, redraw] = useState(0);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(timer); }, []);
  const interactions = snapshot.settings.values.interactions, approach = session.status === "archived" ? null : limitApproaching(snapshot, session, now, interactions.planWarningPercent);
  const key = approach && JSON.stringify([sdk.profileId, session.id, approach.label, approach.resetsAt]);
  if (!approach || !key || dismissed.has(key)) return null;
  const automatic = limitContinuation(session, interactions);
  return <section className="continuation-status limit-approach has-dismiss" role="status" aria-label="Usage limit is close">
    <div><strong>Usage limit is close</strong><p>{describeLimitApproach(approach, automatic)}</p>
      <label className="check-setting"><input type="checkbox" role="switch" checked={automatic} disabled={busy} onChange={(event) => {
        const on = event.target.checked; setBusy(true);
        void run(() => sdk.sessions.setContinueAtReset(session.id, on)).finally(() => setBusy(false));
      }} />Continue work when the limit resets</label></div>
    <button type="button" className="icon-button banner-dismiss" aria-label="Dismiss" title="Dismiss" onClick={() => { dismissed.add(key); redraw((value) => value + 1); }}><Icon name="Close" /></button>
  </section>;
}
