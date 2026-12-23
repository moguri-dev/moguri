import assert from "node:assert/strict";
import test from "node:test";
import { windowsIcon } from "../scripts/build-icons.mjs";

test("the Windows icon lists each PNG with its size and place", () => {
  const images = [{ size: 16, png: Buffer.from("generated-small") }, { size: 256, png: Buffer.from("generated-large-image") }];
  const icon = windowsIcon(images);
  assert.deepEqual([icon.readUInt16LE(0), icon.readUInt16LE(2), icon.readUInt16LE(4)], [0, 1, 2]);
  images.forEach(({ size, png }, index) => {
    const entry = 6 + 16 * index, length = icon.readUInt32LE(entry + 8), offset = icon.readUInt32LE(entry + 12);
    assert.equal(icon.readUInt8(entry), size === 256 ? 0 : size); assert.equal(icon.readUInt16LE(entry + 6), 32);
    assert.deepEqual(icon.subarray(offset, offset + length), png);
  });
  assert.equal(icon.length, 6 + 32 + images.reduce((total, { png }) => total + png.length, 0));
  assert.throws(() => windowsIcon([]), /1 to 256/); assert.throws(() => windowsIcon([{ size: 512, png: Buffer.from("x") }]), /1 to 256/);
});
