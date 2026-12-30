import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Session, Snapshot } from "@moguri-dev/sdk";
import { saveGuide, taskResults, tourIndex, tourMoment, tourSteps, type GuideLevel, type TourStep } from "./guide.ts";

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
export function GuideTour({ profileId, level, stepId, projectId, snapshot, session, covered, prepare, draftPrompt, importProject, askMoguri }: {
  profileId: string; level: GuideLevel; stepId: string; projectId?: string; snapshot: Snapshot; session: Session | undefined;
  /** A dialog is open over the app, so nothing behind it is outlined. */
  covered: boolean;
  prepare: (step: TourStep) => void; askMoguri: () => void; importProject: () => void;
  /** Writes a first prompt into this chat's empty message box. Nothing is sent. */
  draftPrompt: (sessionId: string, text: string) => void;
}) {
  const steps = tourSteps(level), index = tourIndex(steps, stepId), step = steps[index]!, last = index === steps.length - 1;
  const moment = tourMoment(step, snapshot, session, projectId), targets = moment.target.join("\n"), { button, clear, draft } = moment;
  const results = step.task ? taskResults(step.task, snapshot) : [], done = !step.task || results.length > 0;
  const before = useRef({ step: step.id, results }), reached = useRef(""), write = useRef(draftPrompt); write.current = draftPrompt;
  const card = useRef<HTMLElement>(null), heading = useRef<HTMLHeadingElement>(null), prepared = useRef(prepare); prepared.current = prepare;
  const [target, setTarget] = useState<Box | null>(null), [inner, setInner] = useState<Box | null>(null), [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => { prepared.current(step); heading.current?.focus(); }, [level, step.id]);
  // Doing what a step asks moves the tour on. A step the user had done before waits for Next, so Back never bounces.
  useEffect(() => {
    if (before.current.step !== step.id) { before.current = { step: step.id, results }; return; }
    const added = results.find((id) => !before.current.results.includes(id));
    before.current.results = results;
    if (added) go(index + 1, step.task === "project" ? added : projectId);
  }, [step.id, results.join("\n")]);
  useEffect(() => { if (draft && session) write.current(session.id, draft); }, [draft, session?.id]);
  useLayoutEffect(() => {
    const follow = () => {
      const selectors = covered || !targets ? [] : targets.split("\n");
      if (selectors[0] && reached.current !== selectors[0]) {
        const element = document.querySelector(selectors[0]);
        if (element) { reached.current = selectors[0]; element.scrollIntoView({ block: "nearest" }); }
      }
      const box = findTarget(selectors), within = box && button ? findTarget([button]) : null, size = card.current?.getBoundingClientRect();
      const same = <T extends object>(next: T) => (previous: T | null) => JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
      setTarget((previous) => box ? same(box)(previous) : null);
      setInner((previous) => within ? same(within)(previous) : null);
      if (size) setPosition(same(placeCard(box && clear ? findTarget([clear]) ?? box : box, size, { width: window.innerWidth, height: window.innerHeight })));
    };
    follow();
    // The interface moves while the user works through a step: panels open, lists grow and Settings scrolls.
    const timer = setInterval(follow, FOLLOW_MS);
    window.addEventListener("resize", follow); window.addEventListener("scroll", follow, true);
    return () => { clearInterval(timer); window.removeEventListener("resize", follow); window.removeEventListener("scroll", follow, true); };
  }, [targets, button, clear, step.id, covered, done]);
  const go = (next: number, project = projectId) => saveGuide(profileId, { tour: { status: "active", step: steps[next]!.id, ...(project ? { projectId: project } : {}) } });
  const leave = () => saveGuide(profileId, { tour: { status: "left", step: step.id, ...(projectId ? { projectId } : {}) }, lastHintAt: Date.now() });
  const finish = () => saveGuide(profileId, { tour: { status: "finished", step: step.id }, lastHintAt: Date.now() });
  const around = (box: Box, gap: number): CSSProperties => ({ top: box.top - gap, left: box.left - gap, width: box.width + gap * 2, height: box.height + gap * 2 });
  const adding = step.task === "project";
  return <>
    {target && <div className="guide-ring" style={around(target, 3)} aria-hidden="true" />}
    {inner && <div className="guide-ring guide-ring-button" style={around(inner, 0)} aria-hidden="true" />}
    <section ref={card} className="guide-card" role="dialog" aria-modal="false" aria-labelledby="guide-title" aria-describedby="guide-body" data-guide-step={step.id}
      style={position ?? { opacity: 0 }} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); leave(); } }}>
      <header><span>Tour, step {index + 1} of {steps.length}</span><button type="button" className="quiet" onClick={leave}>Leave tour</button></header>
      <h2 id="guide-title" ref={heading} tabIndex={-1}>{moment.title}</h2>
      {step.known && <p className="guide-known">You know it as: <strong>{step.known}</strong></p>}
      <p id="guide-body">{moment.body}</p>
      {step.task && <p className="guide-task" role="status" data-done={done}>{done ? "You've done this before. Do it again or continue." : "The tour continues when you've done this."}</p>}
      <footer>{index > 0 && <button type="button" onClick={() => go(index - 1)}>Back</button>}
        {step.id === "end" && <button type="button" onClick={() => { finish(); askMoguri(); }}>Ask Moguri</button>}
        {adding && <button type="button" onClick={() => go(steps.length - 1)}>I'll import one later</button>}
        {adding && !done ? <button type="button" className="primary" onClick={importProject}>Import a folder</button> :
          <button type="button" className={done ? "primary" : undefined} onClick={() => last ? finish() : go(index + 1)}>{last ? "Finish" : done ? "Next" : "Skip this step"}</button>}</footer>
    </section>
  </>;
}
