#!/usr/bin/env node
// Verifies the Linux packages built for a release and attaches them to that release after it is published.
// Kept apart from assets.mjs on purpose: the macOS asset set, its checks and the publish step do not change.
// Nothing is attached until the pinned SDK runs Local sessions on Linux (scripts/linux-support.mjs).
import { execFileSync } from "node:child_process";
import { lstat, readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { LINUX_ARCHES, linuxAssetNames, linuxPackageNames, linuxUpdateManifest } from "../linux-package-files.mjs";
import { LINUX_LOCAL_SDK, linuxLocalRuntime } from "../linux-support.mjs";
import { fileDigest, REPOSITORY } from "./assets.mjs";
import { gh, releaseFor } from "./github.mjs";
import { normalizeVersion } from "./version-policy.mjs";

const NOTES_HEADING = "## Linux";
async function json(path) {
  try { return JSON.parse(await readFile(path, "utf8")); }
  catch (error) { throw new Error(`${path} is not valid JSON: ${error.message}`, { cause: error }); }
}

/**
 * The folder must hold exactly both architectures' files. Each checksum file, updater manifest and build attestation must name its two
 * packages' exact bytes. `attach` also has the GitHub CLI check who signed the attestation.
 */
export async function verifyLinuxAssets({ dir, version }) {
  const expected = linuxAssetNames(version).sort(), actual = (await readdir(dir)).sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Linux release assets must be exactly ${expected.join(", ")}; found ${actual.join(", ") || "none"}.`);
  const sha256 = {};
  for (const name of expected) {
    const metadata = await lstat(join(dir, name));
    if (!metadata.isFile() || metadata.size === 0) throw new Error(`${join(dir, name)} must be a nonempty regular file.`);
    sha256[name] = await fileDigest(join(dir, name));
  }
  for (const arch of Object.keys(LINUX_ARCHES)) {
    const names = linuxPackageNames(version, arch);
    const sums = (await readFile(join(dir, names.sums), "utf8")).trimEnd().split("\n");
    const wanted = [names.deb, names.appImage].map((name) => `${sha256[name]}  ${name}`);
    if (JSON.stringify(sums) !== JSON.stringify(wanted)) throw new Error(`${names.sums} does not list the exact SHA-256 of ${names.deb} and ${names.appImage}.`);
    const files = {};
    for (const name of [names.deb, names.appImage]) files[name] = { bytes: (await lstat(join(dir, name))).size, sha512: await fileDigest(join(dir, name), "sha512") };
    if (!isDeepStrictEqual(await json(join(dir, names.manifest)), linuxUpdateManifest({ version, arch, files }))) throw new Error(`${names.manifest} does not describe the exact bytes of ${names.deb} and ${names.appImage}.`);
    const payload = (await json(join(dir, names.attestation))).dsseEnvelope?.payload;
    const subjects = typeof payload === "string" ? JSON.parse(Buffer.from(payload, "base64").toString("utf8")).subject : null;
    for (const name of [names.deb, names.appImage]) {
      if (!Array.isArray(subjects) || !subjects.some((subject) => subject.name === name && subject.digest?.sha256 === sha256[name])) throw new Error(`${names.attestation} does not attest the exact bytes of ${name}.`);
    }
  }
  return sha256;
}

/** The next files to upload. Manifests go last, because an updater offers a version as soon as its manifest is there. */
export function uploadBatch(upload) {
  const packages = upload.filter((name) => !name.endsWith(".manifest.json"));
  return packages.length ? packages : upload;
}

/** The same signer the updater accepts (verifyPackageAttestation in moguri-sdk's apps/service/src/update-attestation.ts). */
function verifySigner(dir, version) {
  for (const arch of Object.keys(LINUX_ARCHES)) {
    const names = linuxPackageNames(version, arch);
    for (const name of [names.deb, names.appImage]) {
      execFileSync("gh", ["attestation", "verify", join(dir, name), "--bundle", join(dir, names.attestation), "--repo", REPOSITORY,
        "--signer-workflow", `${REPOSITORY}/.github/workflows/linux-package.yml`, "--deny-self-hosted-runners"], { stdio: "inherit" });
    }
  }
}

/** What to upload to a published release. An asset already there with other bytes blocks: published assets are never replaced. */
export function attachPlan(release, version, local) {
  const upload = [], problems = [];
  for (const name of linuxAssetNames(version)) {
    const asset = release.assets.find((entry) => entry.name === name);
    if (!asset) upload.push(name);
    else if (asset.state !== "uploaded") problems.push(`${name} is not a complete upload`);
    else if (asset.digest !== `sha256:${local[name]}`) problems.push(`${name} differs from the package built for this release`);
  }
  return { upload, problems };
}

export function linuxNotes(version) {
  const x64 = linuxPackageNames(version, "x64"), arm64 = linuxPackageNames(version, "arm64");
  const { tag } = normalizeVersion(version);
  return [
    NOTES_HEADING,
    "",
    `Moguri ${version} for Linux on x86-64 and arm64, as a \`.deb\` for Debian 12 and Ubuntu 22.04 or newer and as an AppImage.`,
    "",
    "| Asset | Purpose |",
    "| --- | --- |",
    `| \`${x64.deb}\`, \`${arm64.deb}\` | Debian and Ubuntu package: the app, a menu entry and the \`moguri\` command |`,
    `| \`${x64.appImage}\`, \`${arm64.appImage}\` | AppImage for other distributions |`,
    `| \`${x64.sums}\`, \`${arm64.sums}\` | SHA-256 of that architecture's two packages |`,
    `| \`${x64.manifest}\`, \`${arm64.manifest}\` | Updater integrity manifest (SHA-512 of the two packages) |`,
    `| \`${x64.attestation}\`, \`${arm64.attestation}\` | Signed build attestation the updater checks |`,
    "",
    `Verify with \`sha256sum --check ${x64.sums}\`, then \`sudo apt install ./${x64.deb}\` or \`chmod +x ${x64.appImage}\`.`,
    "An AppImage in a folder you can write updates itself. For a `.deb` or any other AppImage, Moguri downloads and verifies the update, then shows the command that installs it.",
    `The [installation guide](https://github.com/${REPOSITORY}/blob/${tag}/docs/installation.md#linux) lists what Linux needs and what is unsupported there.`,
    `The packages have no publisher signature. A build attestation proves this repository's release workflow made them: \`gh attestation verify ${x64.deb} --repo ${REPOSITORY}\`.`,
  ].join("\n");
}

async function attach({ tag, dir }) {
  const { version } = normalizeVersion(tag);
  if (!linuxLocalRuntime()) {
    throw new Error(`Linux packages are not published yet: the pinned @moguri-dev/sdk cannot run Local sessions on Linux (LINUX_LOCAL_SDK is ${LINUX_LOCAL_SDK ?? "unset"} in scripts/linux-support.mjs). Nothing was attached.`);
  }
  const local = await verifyLinuxAssets({ dir, version });
  verifySigner(dir, version);
  let release = await releaseFor(tag);
  if (!release) throw new Error(`No GitHub release exists for ${tag}. Nothing was attached.`);
  if (release.draft) throw new Error(`${tag} is still a draft. Linux packages are attached only after the release is published.`);
  for (let pass = 1; ; pass++) {
    const { upload, problems } = attachPlan(release, version, local);
    if (problems.length) throw new Error(`The ${tag} release does not match these Linux packages: ${problems.join("; ")}. Review it on GitHub; nothing was replaced.`);
    if (!upload.length) break;
    if (pass > 8) throw new Error(`The ${tag} release is still missing ${upload.join(", ")}. Rerun the job to resume.`);
    const batch = uploadBatch(upload);
    process.stdout.write(`Uploading ${batch.join(", ")}\n`);
    try { execFileSync("gh", ["release", "upload", tag, "--repo", REPOSITORY, ...batch.map((name) => join(dir, name))], { stdio: "inherit" }); }
    catch (error) { process.stderr.write(`Uploading to ${tag} failed (pass ${pass}): ${error.message}. Checking what GitHub recorded.\n`); }
    release = await releaseFor(tag);
  }
  if (!String(release.body ?? "").includes(NOTES_HEADING)) {
    await gh("api", "--method", "PATCH", `repos/${REPOSITORY}/releases/${release.id}`, "-f", `body=${String(release.body ?? "").trimEnd()}\n\n${linuxNotes(version)}\n`);
  }
  process.stdout.write(`${tag} carries every Linux package.\n`);
}

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { version: { type: "string" }, tag: { type: "string" }, dir: { type: "string" } } });
  const [command] = positionals;
  if (command === "names" && values.version) { process.stdout.write(`${linuxAssetNames(normalizeVersion(values.version).version).join("\n")}\n`); return; }
  if (!values.dir) throw new Error("Usage: linux-assets.mjs names --version V | verify --version V --dir DIR | attach --tag vV --dir DIR");
  const dir = resolve(values.dir);
  if (command === "verify" && values.version) {
    await verifyLinuxAssets({ dir, version: normalizeVersion(values.version).version });
    process.stdout.write(`Verified the Linux release assets in ${dir}.\n`);
  } else if (command === "attach" && values.tag) await attach({ tag: values.tag, dir });
  else throw new Error("Usage: linux-assets.mjs names --version V | verify --version V --dir DIR | attach --tag vV --dir DIR");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => { process.stderr.write(`ERROR: ${error.message}\n`); process.exit(1); });
}
