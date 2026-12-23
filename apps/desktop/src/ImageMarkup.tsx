import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { Alert } from "./Alert.tsx";
import { Icon } from "./Icon.tsx";
import { SettingsAction } from "./SettingsFields.tsx";
import { imagePng } from "./image-data.ts";
import { drawMark, fitImage, keepInside, toImagePoint, visibleMark, type Mark, type MarkupColor, type MarkupTool, type Point, type Size } from "./image-markup.ts";
import { registerUnsavedWork } from "./unsaved-work.ts";

const arrows: Record<string, Point> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };
/** Asks to leave the drawing. It runs `then` at once when nothing is drawn, and otherwise only after the user discards the marks. */
export type LeaveMarkup = (then: () => void) => void;

/** Draws over an unsent image. The marks stay separate until Save, which hands over one flattened PNG. */
export function ImageMarkup({ name, source, save, done, leave }: {
  name: string; source: string; save: (data: string) => Promise<void>; done: () => void; leave: RefObject<LeaveMarkup | null>;
}) {
  const stage = useRef<HTMLDivElement>(null), overlay = useRef<HTMLCanvasElement>(null), keep = useRef<HTMLButtonElement>(null), hint = useId();
  const [image, setImage] = useState<Size | null>(null), [tool, setTool] = useState<MarkupTool>("pen"), [color, setColor] = useState<MarkupColor>("black");
  const [marks, setMarks] = useState<Mark[]>([]), [discard, setDiscard] = useState<(() => void) | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const active = useRef<Mark | null>(null), cursor = useRef<Point | null>(null), typing = useRef(false), saving = useRef<Promise<void> | null>(null), frame = useRef(0);
  const latest = useRef({ marks, image }); latest.current = { marks, image };

  const paint = () => {
    const canvas = overlay.current, context = canvas?.getContext("2d"), { marks, image } = latest.current;
    if (!canvas || !context || !image) return;
    const ratio = window.devicePixelRatio || 1, box = { width: canvas.clientWidth, height: canvas.clientHeight };
    canvas.width = Math.round(box.width * ratio); canvas.height = Math.round(box.height * ratio);
    const { scale, left, top } = fitImage(box, image);
    context.setTransform(scale * ratio, 0, 0, scale * ratio, left * ratio, top * ratio);
    for (const mark of active.current ? [...marks, active.current] : marks) drawMark(context, mark, image);
    if (!cursor.current) return;
    // The keyboard's position: a ring that shows on any image.
    for (const [style, width] of [["black", 4], ["white", 2]] as const) {
      context.beginPath(); context.arc(cursor.current.x, cursor.current.y, 8 / scale, 0, Math.PI * 2);
      context.lineWidth = width / scale; context.strokeStyle = style; context.stroke();
    }
  };
  const repaint = () => { cancelAnimationFrame(frame.current); frame.current = requestAnimationFrame(paint); };
  useEffect(paint, [marks, image]);
  useEffect(() => {
    const observer = new ResizeObserver(repaint);
    if (stage.current) observer.observe(stage.current);
    overlay.current?.focus();
    return () => { observer.disconnect(); cancelAnimationFrame(frame.current); };
  }, []);
  useEffect(() => { if (discard) keep.current?.focus(); }, [discard]);

  const finish = () => {
    const mark = active.current; active.current = null; typing.current = false;
    if (mark && image && visibleMark(mark, image)) setMarks((current) => [...current, mark]); else repaint();
  };
  const finishSave = (): Promise<void> => saving.current ??= flatten().finally(() => { saving.current = null; });
  const flatten = async () => {
    if (!latest.current.marks.length) return;
    setBusy(true); setError("");
    const drawn = latest.current.marks;
    try { await save(await imagePng(source, (context, size) => { for (const mark of drawn) drawMark(context, mark, size); })); }
    catch (error) { setError(error instanceof Error ? error.message : "The marked image couldn't be saved. Your drawing is still here."); throw error; }
    finally { setBusy(false); }
  };
  const saver = useRef(finishSave); saver.current = finishSave;
  useEffect(() => registerUnsavedWork({ attachment: true, dirty: () => latest.current.marks.length > 0, save: () => saver.current() }), []);
  useEffect(() => {
    leave.current = (then) => {
      if (saving.current) return;
      if (active.current) { active.current = null; typing.current = false; repaint(); return; }
      if (latest.current.marks.length) setDiscard(() => then); else then();
    };
    return () => { leave.current = null; };
  }, [leave]);
  const stay = () => { setDiscard(null); overlay.current?.focus(); };
  const undo = () => { if (active.current) { active.current = null; typing.current = false; repaint(); } else setMarks((current) => current.slice(0, -1)); };

  const point = (event: { clientX: number; clientY: number }): Point | null => {
    const canvas = overlay.current;
    if (!canvas || !image) return null;
    const box = canvas.getBoundingClientRect();
    return toImagePoint({ x: event.clientX - box.left, y: event.clientY - box.top }, box, image);
  };
  const start = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const from = point(event);
    if (event.button !== 0 || busy || discard || !from) return;
    event.currentTarget.setPointerCapture(event.pointerId); cursor.current = null; typing.current = false;
    active.current = { tool, color, points: [from] }; repaint();
  };
  const move = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!active.current || typing.current) return;
    for (const entry of event.nativeEvent.getCoalescedEvents?.() ?? [event.nativeEvent]) { const next = point(entry); if (next) active.current.points.push(next); }
    repaint();
  };
  const keys = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (!image || busy || discard) return;
    const step = arrows[event.key];
    if (step && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      const size = Math.max(image.width, image.height) / 100 * (event.shiftKey ? 5 : 1), from = cursor.current ?? { x: image.width / 2, y: image.height / 2 };
      cursor.current = keepInside({ x: from.x + step.x * size, y: from.y + step.y * size }, image);
      if (typing.current) active.current?.points.push(cursor.current);
      repaint();
    } else if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      if (typing.current) { finish(); return; }
      cursor.current ??= { x: image.width / 2, y: image.height / 2 };
      typing.current = true; active.current = { tool, color, points: [cursor.current] }; repaint();
    }
  };
  const choice = (label: string, selected: boolean, choose: () => void, content: string) =>
    <SettingsAction label={label} icon={content} aria-pressed={selected} disabled={busy} onClick={choose} />;
  return <div className="image-markup" onKeyDown={(event) => {
    if (event.key === "Escape" && discard) { event.preventDefault(); event.stopPropagation(); stay(); return; }
    if (event.key.toLowerCase() === "z" && (event.metaKey || event.ctrlKey) && !event.shiftKey && !discard && !busy) { event.preventDefault(); undo(); }
  }}>
    <div ref={stage} className="image-markup-stage">
      <img src={source} alt={name} draggable={false} onLoad={(event) => setImage({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} />
      <canvas ref={overlay} tabIndex={0} role="application" aria-label={`Draw on ${name}`} aria-describedby={hint} aria-busy={!image || undefined} onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onKeyDown={keys}
        onBlur={() => { if (typing.current) finish(); cursor.current = null; repaint(); }} />
    </div>
    <p id={hint} className="sr-only">Drag to draw. With the keyboard, move with the arrow keys, press Space to start and Space again to finish the mark. Shift moves further.</p>
    <span className="sr-only" role="status">{marks.length === 1 ? "1 mark" : `${marks.length} marks`}</span>
    {error && <Alert as="p" className="inline-error" role="alert">{error}</Alert>}
    {discard ? <div className="image-markup-tools" role="alertdialog" aria-label="Discard your drawing?"><span>Discard your drawing?</span>
      <button ref={keep} type="button" onClick={stay}>Keep drawing</button><button type="button" className="danger" onClick={discard}>Discard</button></div> :
      <div className="image-markup-tools" role="toolbar" aria-label="Mark up image">
        <div role="group" aria-label="Tool">{choice("Pen", tool === "pen", () => setTool("pen"), "Edit")}{choice("Arrow", tool === "arrow", () => setTool("arrow"), "ArrowUpRight")}</div>
        <div role="group" aria-label="Color">{(["black", "white"] as const).map((value) => <button key={value} type="button" className="icon-button" aria-label={value === "black" ? "Black" : "White"} title={value === "black" ? "Black" : "White"}
          aria-pressed={color === value} disabled={busy} onClick={() => setColor(value)}><span className={`image-markup-color ${value}`} /></button>)}</div>
        <SettingsAction label="Undo" icon="Undo" disabled={busy || !marks.length} onClick={undo} />
        <span className="image-markup-space" />
        <button type="button" disabled={busy} onClick={() => leave.current?.(done)}>Cancel</button>
        <button type="button" className="primary" disabled={busy || !marks.length} aria-busy={busy || undefined} onClick={() => void finishSave().catch(() => {})}>{busy ? <Icon name="Progress" /> : null}Save</button>
      </div>}
  </div>;
}
