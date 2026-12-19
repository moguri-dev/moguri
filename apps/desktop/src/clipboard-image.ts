const MAX_BYTES = 32 * 1024 * 1024, MAX_EDGE = 16_000, MAX_PIXELS = 64_000_000;
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Checks an image a window asks to copy before the main process decodes it: one base64 PNG within the size limits. */
export function clipboardPng(data: unknown): Buffer {
  if (typeof data !== "string" || !data || data.length > Math.ceil(MAX_BYTES / 3) * 4) throw new Error("Images up to 32 MiB can be copied.");
  const bytes = Buffer.from(data, "base64");
  if (bytes.toString("base64") !== data || bytes.length < 33 || !bytes.subarray(0, 8).equals(SIGNATURE) || bytes.toString("latin1", 12, 16) !== "IHDR") throw new Error("Only a PNG image can be copied.");
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  if (!width || !height || width > MAX_EDGE || height > MAX_EDGE || width * height > MAX_PIXELS) throw new Error("This image is too large to copy.");
  return bytes;
}
