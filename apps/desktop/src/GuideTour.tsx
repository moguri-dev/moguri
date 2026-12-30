import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Session, Snapshot } from "@moguri-dev/sdk";
import { saveGuide, stepTarget, taskDone, tourIndex, tourSteps, type GuideLevel, type TourStep } from "./guide.ts";

const GAP = 12, EDGE = 12, FOLLOW_MS = 200;

interface Box { top: number; left: number; width: number; height: number }
function findTarget(selectors: readonly string[]): Box | null {
  for (const selector of selectors) {
    const rect = document.querySelector(selector)?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) continue;
    const top = Math.max(0, rect.top), left = Math.max(0, rect.left);
    const width = Math.min(window.innerWidth, rect.right) - left, height = Math.min(window.innerHeight, rect.bottom) - top;
    if (width > 0 && height > 0) return { top, left, width, height };
  }
  return null;
}

/** Beside the target where the card fits, otherwise the bottom right corner, so it never covers what it explains. */
export function placeCard(target: Box | null, card: { width: number; height: number }, view: { width: number; height: number }): { top: number; left: number } {
  const corner = { top: Math.max(EDGE, view.height - card.height - EDGE), left: Math.max(EDGE, view.width - card.width - EDGE) };
  if (!target) return corner;
  const within = (value: number, size: number, limit: number) => Math.max(EDGE, Math.min(limit - size - EDGE, value));
  const top = within(target.top, card.height, view.height), left = within(target.left, card.width, view.width);
  const right = target.left + target.width + GAP, before = target.left - card.width - GAP, above = target.top - card.height - GAP, below = target.top + target.height + GAP;
  if (right + card.width + EDGE <= view.width) return { top, left: right };
  if (before >= EDGE) return { top, left: before };
  if (above >= EDGE) return { top: above, left };
  if (below + card.height + EDGE <= view.height) return { top: below, left };
  return corner;
}

/** The guided tour. It points at the real interface and never blocks it: the last steps are done there by the user. */
export function GuideTour({ profileId, level, stepId, snapshot, session, covered, prepare, askMoguri }: {
  profileId: string; level: GuideLevel; stepId: string; snapshot: Snapshot; session: Session | undefined;
  /** A dialog is open over the app, so nothing behind it is outlined. */
  covered: boolean;
  prepare: (step: TourStep) => void; askMoguri: () => void;
}) {
  const steps = tourSteps(level), index = tourIndex(steps, stepId), step = steps[index]!, last = index === steps.length - 1;
  const targets = stepTarget(step, session).join("\n"), done = step.task ? taskDone(step.task, snapshot) : true;
  const card = useRef<HTMLElement>(null), heading = useRef<HTMLHeadingElement>(null), prepared = useRef(prepare); prepared.current = prepare;
  const [target, setTarget] = useState<Box | null>(null), [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => { prepared.current(step); heading.current?.focus(); }, [level, step.id]);
  useLayoutEffect(() => {
    const follow = () => {
      const box = covered ? null : findTarget(targets ? targets.split("\n") : []), size = card.current?.getBoundingClientRect();
      const same = <T extends object>(next: T) => (previous: T | null) => JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
      setTarget((previous) => box ? same(box)(previous) : null);
      if (size) setPosition(same(placeCard(box, size, { width: window.innerWidth, height: window.innerHeight })));
    };
    follow();
    // The interface moves while the user works through a step: panels open, lists grow and Settings scrolls.
    const timer = setInterval(follow, FOLLOW_MS);
    window.addEventListener("resize", follow); window.addEventListener("scroll", follow, true);
    return () => { clearInterval(timer); window.removeEventListener("resize", follow); window.removeEventListener("scroll", follow, true); };
  }, [targets, step.id, covered, done]);
  const go = (next: number) => saveGuide(profileId, { tour: { status: "active", step: steps[next]!.id } });
  const leave = () => saveGuide(profileId, { tour: { status: "left", step: step.id }, lastHintAt: Date.now() });
  const finish = () => saveGuide(profileId, { tour: { status: "finished", step: step.id }, lastHintAt: Date.now() });
  const ring: CSSProperties | undefined = target ? { top: target.top - 3, left: target.left - 3, width: target.width + 6, height: target.height + 6 } : undefined;
  return <>
    {ring && <div className="guide-ring" style={ring} aria-hidden="true" />}
    <section ref={card} className="guide-card" role="dialog" aria-modal="false" aria-labelledby="guide-title" aria-describedby="guide-body" data-guide-step={step.id}
      style={position ?? { opacity: 0 }} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); leave(); } }}>
      <header><span>Tour, step {index + 1} of {steps.length}</span><button type="button" className="quiet" onClick={leave}>Leave tour</button></header>
      <h2 id="guide-title" ref={heading} tabIndex={-1}>{step.title}</h2>
      {step.known && <p className="guide-known">You know it as: <strong>{step.known}</strong></p>}
      <p id="guide-body">{step.body}</p>
      {step.task && <p className="guide-task" role="status" data-done={done}>{done ? "Done. You can continue." : "Waiting for you to do this."}</p>}
      <footer>{index > 0 && <button type="button" onClick={() => go(index - 1)}>Back</button>}
        {step.id === "end" && <button type="button" onClick={() => { finish(); askMoguri(); }}>Ask Moguri</button>}
        <button type="button" className="primary" disabled={!done} onClick={() => last ? finish() : go(index + 1)}>{last ? "Finish" : "Next"}</button></footer>
    </section>
  </>;
}
