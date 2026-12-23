import { Resvg } from "@resvg/resvg-js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";

/** An .ico file holding one PNG per size, smallest first. Windows reads PNG entries of every size since Vista. */
export function windowsIcon(images) {
  if (!images.length || images.some(({ size, png }) => !Number.isInteger(size) || size < 1 || size > 256 || !png.length)) throw new Error("A Windows icon needs images from 1 to 256 pixels.");
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, index) => {
    const entry = 6 + 16 * index;
    // A side of 256 pixels is written as 0.
    header.writeUInt8(size % 256, entry); header.writeUInt8(size % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4); header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8); header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}

export async function buildIcons() {
  const source = await readFile("assets/moguri.svg", "utf8");
  const inner = source.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><rect x="0" y="0" width="1024" height="1024" rx="220" fill="#141922"/><g transform="translate(48 140) scale(5.8)">${inner}</g></svg>`;
  await mkdir("dist/branding", { recursive: true });
  await writeFile("dist/branding/moguri.svg", source);
  await writeFile("dist/branding/moguri.png", new Resvg(icon, { fitTo: { mode: "width", value: 1024 } }).render().asPng());
  const tray = await readFile("assets/moguri-tray.svg", "utf8");
  for (const scale of [1, 2]) {
    await writeFile(`dist/branding/moguri-tray${scale === 2 ? "@2x" : ""}.png`,
      new Resvg(tray, { fitTo: { mode: "height", value: 18 * scale } }).render().asPng());
  }
  if (process.platform === "win32") {
    await writeFile("dist/branding/moguri.ico", windowsIcon([16, 20, 24, 32, 40, 48, 64, 128, 256].map((size) =>
      ({ size, png: new Resvg(icon, { fitTo: { mode: "width", value: size } }).render().asPng() }))));
  }
  if (process.platform === "darwin") {
    const directory = "dist/branding/moguri.iconset";
    await mkdir(directory);
    for (const size of [16, 32, 128, 256, 512]) for (const scale of [1, 2]) {
      await writeFile(`${directory}/icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`, new Resvg(icon, { fitTo: { mode: "width", value: size * scale } }).render().asPng());
    }
    execFileSync("iconutil", ["-c", "icns", "-o", "dist/branding/moguri.icns", directory]);
  }
}
