import { useEffect, useRef, useState } from "react";
import type { Session, Snapshot } from "@moguri-dev/sdk";
import mascot from "../../../assets/moguri.svg";
import { Icon } from "./Icon.tsx";
import { Tooltip } from "./Tooltip.tsx";
import { useAutoClose } from "./use-auto-close.ts";
import { nextHint, saveGuide, type GuideState, type Hint, type HintAction } from "./guide.ts";

const CHECK_MS = 30_000;

/** One short, dismissible hint at a time, picked from what is happening in the workspace. */
export function GuideHints({ profileId, guide, snapshot, session, keys, open }: {
  profileId: string; guide: GuideState; snapshot: Snapshot; session: Session | undefined; keys: { commands: string; hold: string }; open: (action: HintAction) => void;
}) {
  const [hint, setHint] = useState<Hint | null>(null), [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), CHECK_MS); return () => clearInterval(timer); }, []);
  // A shown hint stays until it is answered, even when the moment that raised it has passed.
  useEffect(() => { if (!hint) setHint(nextHint({ snapshot, session, guide, keys }, Date.now())); }, [hint, snapshot, session, guide, keys.commands, keys.hold, now]);
  const banner = useRef<HTMLElement>(null), shown = hint && guide.hints && guide.tour?.status !== "active" ? hint : null;
  const close = () => { if (hint) saveGuide(profileId, { seen: [...new Set([...guide.seen, hint.id])], lastHintAt: Date.now() }); setHint(null); };
  const leaving = useAutoClose(banner, shown?.id ?? null, close);
  if (!shown) return null;
  return <section ref={banner} className="guide-hint banner-row app-banner" role="status" aria-label="Hint" data-hint={shown.id} data-leaving={leaving || undefined}>
    <img src={mascot} alt="" />
    <p><strong>{shown.title}</strong> {shown.text}</p>
    <div className="banner-actions">{shown.action && <button type="button" className="primary" onClick={() => { close(); open(shown.action!.open); }}>{shown.action.label}</button>}
      <button type="button" onClick={() => { saveGuide(profileId, { hints: false }); setHint(null); }}>Turn off hints</button>
      <Tooltip content="Dismiss hint"><button type="button" className="icon-button" aria-label="Dismiss hint" onClick={close}><Icon name="Close" /></button></Tooltip></div>
  </section>;
}
