import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { nodeRuntimeModule, withoutNpmPrograms } from "../apps/desktop/src/node-runtime.ts";
import { APP_USER_MODEL_ID, QUIT_ARGUMENT, TOAST_ACTIVATOR_CLSID } from "../apps/desktop/src/windows-app.ts";
import { windowsIcon } from "../scripts/build-icons.mjs";
import { linuxAssetNames } from "../scripts/linux-package-files.mjs";
import { assetNames } from "../scripts/release/assets.mjs";
import { verifyWindowsAssets, windowsNotes } from "../scripts/release/windows-assets.mjs";
import { installerDefinitions, LONGEST_INSTALLED_PATH, windowsAssetNames, windowsFileVersion, windowsPackageNames } from "../scripts/windows-package-files.mjs";

const version = "1.2.3-beta.1";

test("a Windows service started through npm gets PATH without npm's own program folders, where node is a placeholder", () => {
  assert.equal(nodeRuntimeModule("win32"), "node/bin/node.exe"); assert.equal(nodeRuntimeModule("linux"), "node/bin/node");
  const path = String.raw`C:\generated\node_modules\.bin;C:\node_modules\.bin\;D:/generated/NODE_MODULES/.bin;C:\Program Files\nodejs;;C:\generated.bin;C:\generated\node_modules\.bin\tools`;
  assert.equal(withoutNpmPrograms(path, "win32"), String.raw`C:\Program Files\nodejs;;C:\generated.bin;C:\generated\node_modules\.bin\tools`);
  for (const platform of ["darwin", "linux"]) assert.equal(withoutNpmPrograms("/generated/node_modules/.bin:/usr/bin", platform), "/generated/node_modules/.bin:/usr/bin");
});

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

test("Windows package names follow the Linux ones and take none of the other platforms' names", () => {
  assert.deepEqual(windowsPackageNames("1.2.3"), { installer: "Moguri-1.2.3-windows-x64.exe", sums: "Moguri-1.2.3-windows-x64.SHA256SUMS", attestation: "Moguri-1.2.3-windows-x64.sigstore.json" });
  const others = [...Object.values(assetNames(version)), ...linuxAssetNames(version)];
  for (const name of windowsAssetNames(version)) assert.ok(!others.includes(name), name);
  assert.equal(windowsFileVersion("1.2.3"), "1.2.3.0"); assert.equal(windowsFileVersion(version), "1.2.3.0"); assert.throws(() => windowsFileVersion("1.2"), /not a version/);
  assert.ok(LONGEST_INSTALLED_PATH > 150 && LONGEST_INSTALLED_PATH < 259);
});

test("the installer script gets every value it reads, and shares its names with the app", async () => {
  const script = await readFile("scripts/windows-installer.iss", "utf8");
  const defined = installerDefinitions({ version, source: "C:\\generated source", output: "C:\\generated", icon: "C:\\generated\\moguri.ico" });
  const names = defined.map((entry) => entry.slice(2, entry.indexOf("=")));
  const read = new Set([...script.matchAll(/\{#(\w+)\}/g)].map((match) => match[1]!));
  assert.deepEqual([...read].sort(), names.toSorted());
  assert.ok(defined.includes(`/DAppUserModelID=${APP_USER_MODEL_ID}`)); assert.ok(defined.includes(`/DToastActivatorCLSID=${TOAST_ACTIVATOR_CLSID.replace(/[{}]/g, "")}`));
  assert.ok(defined.includes("/DOutputName=Moguri-1.2.3-beta.1-windows-x64"));
  // No administrator rights, one fixed folder the terminal UI looks in, and a quit before files are touched.
  assert.match(script, /^PrivilegesRequired=lowest$/m); assert.match(script, /^DefaultDirName=\{localappdata\}\\Programs\\Moguri$/m); assert.match(script, /^DisableDirPage=yes$/m);
  assert.ok(script.includes(`'${QUIT_ARGUMENT}'`));
  assert.doesNotMatch(script, /setx/i);
});

test("Windows release assets verify only as the complete set that names the installer's exact bytes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "moguri-windows-assets-")), names = windowsPackageNames(version);
  try {
    const bytes = randomBytes(2048), sha256 = createHash("sha256").update(bytes).digest("hex");
    const attest = (digest: string) => writeFile(join(dir, names.attestation), JSON.stringify({ dsseEnvelope: { payload: Buffer.from(JSON.stringify({ subject: [{ name: names.installer, digest: { sha256: digest } }] })).toString("base64") } }));
    await writeFile(join(dir, names.installer), bytes); await writeFile(join(dir, names.sums), `${sha256}  ${names.installer}\n`); await attest(sha256);
    assert.deepEqual(Object.keys(await verifyWindowsAssets({ dir, version })).sort(), windowsAssetNames(version).sort());
    await attest("0".repeat(64)); await assert.rejects(verifyWindowsAssets({ dir, version }), /does not attest the exact bytes/);
    await attest(sha256); await writeFile(join(dir, names.sums), `${"0".repeat(64)}  ${names.installer}\n`);
    await assert.rejects(verifyWindowsAssets({ dir, version }), /does not list the exact SHA-256/);
    await rm(join(dir, names.sums)); await assert.rejects(verifyWindowsAssets({ dir, version }), /must be exactly/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("the Windows release notes name every asset, warn about SmartScreen and never promise an update", () => {
  const notes = windowsNotes(version);
  for (const name of windowsAssetNames(version)) assert.ok(notes.includes(name), name);
  assert.match(notes, /^## Windows\n/); assert.match(notes, /SmartScreen/); assert.match(notes, /does not update itself on Windows/); assert.match(notes, /Git for Windows/);
  assert.match(notes, /gh attestation verify/); assert.match(notes, /blob\/v1\.2\.3-beta\.1\/docs\/installation\.md#windows/);
});
