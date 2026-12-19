import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { clipboardPng } from "../apps/desktop/src/clipboard-image.ts";
import { arrowHead, drawMark, fitImage, toImagePoint, visibleMark, type Mark } from "../apps/desktop/src/image-markup.ts";

const image = { width: 1000, height: 500 };

test("pointer positions map to image pixels whatever the window shape, and stay inside the image", () => {
  assert.deepEqual(fitImage({ width: 500, height: 500 }, image), { scale: 0.5, left: 0, top: 125 });
  assert.deepEqual(toImagePoint({ x: 250, y: 250 }, { width: 500, height: 500 }, image), { x: 500, y: 250 });
  assert.deepEqual(toImagePoint({ x: -40, y: 499 }, { width: 500, height: 500 }, image), { x: 0, y: 500 });
});

test("a pen dot is a mark, and an arrow needs a direction", () => {
  const mark = (tool: Mark["tool"], ...points: Mark["points"]): Mark => ({ tool, color: "black", points });
  assert.equal(visibleMark(mark("pen", { x: 5, y: 5 }), image), true);
  assert.equal(visibleMark(mark("arrow", { x: 5, y: 5 }), image), false);
  assert.equal(visibleMark(mark("arrow", { x: 5, y: 5 }, { x: 200, y: 5 }), image), true);
  const [above, below] = arrowHead({ x: 0, y: 100 }, { x: 200, y: 100 }, 5)!;
  assert.ok(above.x < 200 && below.x < 200 && Math.abs(above.y + below.y - 200) < 1e-9 && above.y !== below.y);
});

test("marks are drawn in their own color from the first point to the last", () => {
  const calls: [string, number, number][] = [];
  const context = { lineWidth: 0, lineCap: "butt" as CanvasLineCap, lineJoin: "miter" as CanvasLineJoin, strokeStyle: "" as string | CanvasGradient | CanvasPattern,
    save() {}, restore() {}, beginPath() {}, stroke() {}, moveTo: (x: number, y: number) => { calls.push(["move", x, y]); }, lineTo: (x: number, y: number) => { calls.push(["line", x, y]); } };
  drawMark(context, { tool: "pen", color: "white", points: [{ x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: 6 }] }, image);
  assert.equal(context.strokeStyle, "white");
  assert.deepEqual(calls, [["move", 1, 2], ["line", 3, 4], ["line", 5, 6]]);
});

test("only a whole PNG of a sensible size is accepted for the clipboard", async () => {
  const png = await sharp({ create: { width: 8, height: 6, channels: 3, background: "#204060" } }).png().toBuffer();
  assert.deepEqual(clipboardPng(png.toString("base64")), png);
  const jpeg = await sharp(png).jpeg().toBuffer(), huge = Buffer.from(png); huge.writeUInt32BE(60_000, 16);
  for (const refused of [undefined, null, 7, "", {}, "not base64", `data:image/png;base64,${png.toString("base64")}`, jpeg.toString("base64"), png.subarray(0, 20).toString("base64"), huge.toString("base64")]) {
    assert.throws(() => clipboardPng(refused), /cop/);
  }
});
