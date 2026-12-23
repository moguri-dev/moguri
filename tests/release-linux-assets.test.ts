import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LinuxUpdateManifestSchema } from "@moguri-dev/sdk";
import { Check } from "typebox/value";
import { linuxAssetNames, linuxPackageNames, linuxUpdateManifest } from "../scripts/linux-package-files.mjs";
import { assetNames } from "../scripts/release/assets.mjs";
import { compareAssets } from "../scripts/release/github.mjs";
import { attachPlan, linuxNotes, uploadBatch, verifyLinuxAssets } from "../scripts/release/linux-assets.mjs";

const version = "0.36.0";

async function generatedPackages(dir: string) {
  await mkdir(dir, { recursive: true });
  for (const arch of ["x64", "arm64"] as const) {
    const names = linuxPackageNames(version, arch), lines: string[] = [], files: Record<string, { bytes: number; sha512: string }> = {}, subject: object[] = [];
    for (const name of [names.deb, names.appImage]) {
      const bytes = randomBytes(2048); await writeFile(join(dir, name), bytes);
      lines.push(`${createHash("sha256").update(bytes).digest("hex")}  ${name}`);
      files[name] = { bytes: bytes.length, sha512: createHash("sha512").update(bytes).digest("hex") }; subject.push({ name, digest: { sha256: createHash("sha256").update(bytes).digest("hex") } });
    }
    await writeFile(join(dir, names.sums), `${lines.join("\n")}\n`);
    await writeFile(join(dir, names.manifest), JSON.stringify(linuxUpdateManifest({ version, arch, files })));
    await writeFile(join(dir, names.attestation), JSON.stringify({ dsseEnvelope: { payload: Buffer.from(JSON.stringify({ subject })).toString("base64") } }));
  }
}

test("Linux release assets verify only as the complete set with matching checksum files", async () => {
  const root = await mkdtemp(join(tmpdir(), "moguri-linux-assets-"));
  try {
    const staged = join(root, "staged"); await generatedPackages(staged);
    const digests = await verifyLinuxAssets({ dir: staged, version });
    assert.deepEqual(Object.keys(digests).sort(), linuxAssetNames(version).sort());
    const variant = async (label: string, change: (dir: string) => Promise<void>) => { const dir = join(root, label); await cp(staged, dir, { recursive: true }); await change(dir); return dir; };
    const x64 = linuxPackageNames(version, "x64"), arm64 = linuxPackageNames(version, "arm64");
    await assert.rejects(verifyLinuxAssets({ dir: await variant("missing", (dir) => rm(join(dir, arm64.appImage))), version }), /must be exactly/);
    await assert.rejects(verifyLinuxAssets({ dir: await variant("extra", (dir) => writeFile(join(dir, "generated.txt"), "generated")), version }), /must be exactly/);
    await assert.rejects(verifyLinuxAssets({ dir: await variant("altered", (dir) => writeFile(join(dir, x64.deb), randomBytes(2048))), version }), /does not list the exact SHA-256/);
    await assert.rejects(verifyLinuxAssets({ dir: await variant("empty", (dir) => writeFile(join(dir, arm64.deb), "")), version }), /nonempty regular file/);
    await assert.rejects(verifyLinuxAssets({ dir: await variant("manifest", (dir) => cp(join(dir, arm64.manifest), join(dir, x64.manifest))), version }), /does not describe the exact bytes/);
    await assert.rejects(verifyLinuxAssets({ dir: await variant("attestation", (dir) => cp(join(dir, arm64.attestation), join(dir, x64.attestation))), version }), /does not attest the exact bytes/);
    await assert.rejects(verifyLinuxAssets({ dir: await variant("text", (dir) => writeFile(join(dir, x64.manifest), "generated")), version }), /not valid JSON/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("attaching uploads only missing Linux packages and never replaces a published one", () => {
  const names = linuxAssetNames(version), local = Object.fromEntries(names.map((name, index) => [name, String(index).repeat(64)]));
  const uploaded = (name: string, digest = `sha256:${local[name]}`) => ({ name, state: "uploaded", digest });
  assert.deepEqual(attachPlan({ assets: [] }, version, local), { upload: names, problems: [] });
  assert.deepEqual(attachPlan({ assets: names.slice(0, 2).map((name) => uploaded(name)) }, version, local), { upload: names.slice(2), problems: [] });
  assert.deepEqual(attachPlan({ assets: names.map((name) => uploaded(name)) }, version, local), { upload: [], problems: [] });
  const changed = attachPlan({ assets: [uploaded(names[0]!, `sha256:${"f".repeat(64)}`), { ...uploaded(names[1]!), state: "starter" }] }, version, local);
  assert.equal(changed.problems.length, 2); assert.match(changed.problems[0]!, /differs from the package built/); assert.match(changed.problems[1]!, /not a complete upload/);
});

test("the updater manifest has the shape the service accepts and is uploaded after the packages it names", () => {
  const names = linuxPackageNames(version, "x64"), entry = { bytes: 1, sha512: "a".repeat(128) };
  assert.ok(Check(LinuxUpdateManifestSchema, linuxUpdateManifest({ version, arch: "x64", files: { [names.deb]: entry, [names.appImage]: entry } })));
  const all = linuxAssetNames(version), manifests = all.filter((name) => name.endsWith(".manifest.json")), first = uploadBatch(all);
  assert.equal(manifests.length, 2); assert.deepEqual([...first, ...manifests].sort(), [...all].sort()); assert.ok(first.every((name) => !manifests.includes(name)));
  assert.deepEqual(uploadBatch(manifests), manifests);
});

test("Linux assets take none of the names the macOS updater and the Homebrew tap read", () => {
  const mac = Object.values(assetNames(version)); assert.ok(mac.includes("SHA256SUMS"));
  for (const name of linuxAssetNames(version)) assert.ok(name.includes("-linux-") && !mac.includes(name), name);
});

test("a release may carry Linux packages only where they are named as optional", () => {
  const mac = Object.values(assetNames(version)).map((name) => ({ name, state: "uploaded", digest: `sha256:${"a".repeat(64)}` }));
  const linux = linuxAssetNames(version).map((name) => ({ name, state: "uploaded", digest: `sha256:${"b".repeat(64)}` }));
  assert.deepEqual(compareAssets({ assets: mac }, version), { problems: [], missing: [] });
  assert.equal(compareAssets({ assets: [...mac, ...linux] }, version).problems.length, linux.length);
  assert.deepEqual(compareAssets({ assets: [...mac, ...linux] }, version, undefined, linuxAssetNames(version)), { problems: [], missing: [] });
  assert.deepEqual(compareAssets({ assets: mac }, version, undefined, linuxAssetNames(version)), { problems: [], missing: [] });
  assert.match(compareAssets({ assets: [...mac, { ...linux[0]!, state: "starter" }] }, version, undefined, linuxAssetNames(version)).problems[0]!, /not a complete upload/);
});

test("the Linux release notes name every package and say how each one updates", () => {
  const notes = linuxNotes(version);
  for (const name of linuxAssetNames(version)) assert.ok(notes.includes(name), name);
  assert.match(notes, /^## Linux\n/); assert.match(notes, /AppImage in a folder you can write updates itself/); assert.match(notes, /gh attestation verify/); assert.match(notes, /blob\/v0\.36\.0\/docs\/installation\.md#linux/);
});
