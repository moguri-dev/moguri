export type MarkupTool = "pen" | "arrow";
export type MarkupColor = "black" | "white";
export interface Point { x: number; y: number }
/** One mark in image pixels. An arrow runs from its first point to its last. */
export interface Mark { tool: MarkupTool; color: MarkupColor; points: Point[] }
export interface Size { width: number; height: number }

export const markWidth = ({ width, height }: Size): number => Math.max(3, Math.round(Math.min(width, height) / 150));
/** Where an image drawn with `object-fit: contain` sits inside its box. */
export function fitImage(box: Size, image: Size): { scale: number; left: number; top: number } {
  const scale = Math.min(box.width / image.width, box.height / image.height) || 1;
  return { scale, left: (box.width - image.width * scale) / 2, top: (box.height - image.height * scale) / 2 };
}
const clamp = (value: number, maximum: number) => Math.min(Math.max(value, 0), maximum);
export const keepInside = (point: Point, image: Size): Point => ({ x: clamp(point.x, image.width), y: clamp(point.y, image.height) });
export function toImagePoint(offset: Point, box: Size, image: Size): Point {
  const { scale, left, top } = fitImage(box, image);
  return keepInside({ x: (offset.x - left) / scale, y: (offset.y - top) / scale }, image);
}
/** The two ends of an arrow's head, or null when the arrow is too short to point anywhere. */
export function arrowHead(from: Point, to: Point, width: number): [Point, Point] | null {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length < width) return null;
  const angle = Math.atan2(to.y - from.y, to.x - from.x), size = Math.min(width * 6, length);
  const end = (turn: number): Point => ({ x: to.x - size * Math.cos(angle + turn), y: to.y - size * Math.sin(angle + turn) });
  return [end(Math.PI / 6), end(-Math.PI / 6)];
}
/** A mark worth keeping. A pen dot counts; an arrow needs a direction. */
export const visibleMark = (mark: Mark, image: Size): boolean => mark.points.length > 0 &&
  (mark.tool === "pen" || arrowHead(mark.points[0]!, mark.points.at(-1)!, markWidth(image)) !== null);

type Context = Pick<CanvasRenderingContext2D, "beginPath" | "moveTo" | "lineTo" | "stroke" | "save" | "restore" | "lineWidth" | "lineCap" | "lineJoin" | "strokeStyle">;
export function drawMark(context: Context, mark: Mark, image: Size): void {
  const [first] = mark.points, last = mark.points.at(-1);
  if (!first || !last) return;
  context.save();
  context.lineWidth = markWidth(image); context.lineCap = "round"; context.lineJoin = "round"; context.strokeStyle = mark.color;
  context.beginPath(); context.moveTo(first.x, first.y);
  if (mark.tool === "pen") { if (mark.points.length === 1) context.lineTo(first.x, first.y); for (const point of mark.points.slice(1)) context.lineTo(point.x, point.y); }
  else {
    context.lineTo(last.x, last.y);
    const head = arrowHead(first, last, markWidth(image));
    if (head) { context.moveTo(head[0].x, head[0].y); context.lineTo(last.x, last.y); context.lineTo(head[1].x, head[1].y); }
  }
  context.stroke(); context.restore();
}
