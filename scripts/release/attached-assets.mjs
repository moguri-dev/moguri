// What the Linux and Windows packages have in common: they are built beside the macOS release, verified, and attached to it after it is
// published. Kept apart from assets.mjs on purpose: the macOS asset set, its checks and the publish step do not change.
// Nothing is attached until the pinned SDK runs Local sessions on those systems (scripts/local-ports.mjs).
import { execFileSync } from "node:child_process";
import { lstat, readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { LOCAL_PORTS_SDK, localPortsRuntime } from "../local-ports.mjs";
import { fileDigest, REPOSITORY } from "./assets.mjs";
import { gh, releaseFor } from "./github.mjs";
import { addPlatformNotes } from "./notes.mjs";
import { normalizeVersion } from "./version-policy.mjs";

export async function readJson(path) {
  try { return JSON.parse(await readFile(path, "utf8")); }
  catch (error) { throw new Error(`${path} is not valid JSON: ${error.message}`, { cause: error }); }
}

/** The SHA-256 of each file in `dir`, which must hold exactly `names`, each a nonempty regular file. */
export async function exactFiles({ dir, names, platform }) {
  const expected = names.toSorted(), actual = (await readdir(dir)).sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${platform} release assets must be exactly ${expected.join(", ")}; found ${actual.join(", ") || "none"}.`);
  const sha256 = {};
  for (const name of expected) {
    const metadata = await lstat(join(dir, name));
    if (!metadata.isFile() || metadata.size === 0) throw new Error(`${join(dir, name)} must be a nonempty regular file.`);
    sha256[name] = await fileDigest(join(dir, name));
  }
  return sha256;
}

/** The checksum file must list exactly `packages`, and the build attestation must name their exact bytes. */
export async function verifyPackages({ dir, sums, attestation, packages, sha256 }) {
  const lines = (await readFile(join(dir, sums), "utf8")).trimEnd().split("\n");
  if (JSON.stringify(lines) !== JSON.stringify(packages.map((name) => `${sha256[name]}  ${name}`))) throw new Error(`${sums} does not list the exact SHA-256 of ${packages.join(" and ")}.`);
  const payload = (await readJson(join(dir, attestation))).dsseEnvelope?.payload;
  const subjects = typeof payload === "string" ? JSON.parse(Buffer.from(payload, "base64").toString("utf8")).subject : null;
  for (const name of packages) {
    if (!Array.isArray(subjects) || !subjects.some((subject) => subject.name === name && subject.digest?.sha256 === sha256[name])) throw new Error(`${attestation} does not attest the exact bytes of ${name}.`);
  }
}

/** Has the GitHub CLI check that this repository's own workflow signed the attestation. */
export function verifySigner({ dir, packages, attestation, workflow }) {
  for (const name of packages) {
    execFileSync("gh", ["attestation", "verify", join(dir, name), "--bundle", join(dir, attestation), "--repo", REPOSITORY,
      "--signer-workflow", `${REPOSITORY}/.github/workflows/${workflow}`, "--deny-self-hosted-runners"], { stdio: "inherit" });
  }
}

/** The next files to upload. Manifests go last, because an updater offers a version as soon as its manifest is there. */
export function uploadBatch(upload) {
  const packages = upload.filter((name) => !name.endsWith(".manifest.json"));
  return packages.length ? packages : upload;
}

/** What to upload to a published release. An asset already there with other bytes blocks: published assets are never replaced. */
export function planUpload(release, names, local) {
  const upload = [], problems = [];
  for (const name of names) {
    const asset = release.assets.find((entry) => entry.name === name);
    if (!asset) upload.push(name);
    else if (asset.state !== "uploaded") problems.push(`${name} is not a complete upload`);
    else if (asset.digest !== `sha256:${local[name]}`) problems.push(`${name} differs from the package built for this release`);
  }
  return { upload, problems };
}

/**
 * One platform's command line: `names`, `verify` and `attach`. `target` holds its name, its asset names, the checks of a folder with
 * them, the check of who signed them and its parts of the release notes (`addPlatformNotes`).
 */
async function attach({ tag, dir }, target) {
  const { version } = normalizeVersion(tag), { platform } = target;
  if (!localPortsRuntime()) {
    throw new Error(`${platform} packages are not published yet: the pinned @moguri-dev/sdk cannot run Local sessions on ${platform} (LOCAL_PORTS_SDK is ${LOCAL_PORTS_SDK ?? "unset"} in scripts/local-ports.mjs). Nothing was attached.`);
  }
  const local = await target.verify({ dir, version });
  target.verifySigners(dir, version);
  let release = await releaseFor(tag);
  if (!release) throw new Error(`No GitHub release exists for ${tag}. Nothing was attached.`);
  if (release.draft) throw new Error(`${tag} is still a draft. ${platform} packages are attached only after the release is published.`);
  for (let pass = 1; ; pass++) {
    const { upload, problems } = planUpload(release, target.names(version), local);
    if (problems.length) throw new Error(`The ${tag} release does not match these ${platform} packages: ${problems.join("; ")}. Review it on GitHub; nothing was replaced.`);
    if (!upload.length) break;
    if (pass > 8) throw new Error(`The ${tag} release is still missing ${upload.join(", ")}. Rerun the job to resume.`);
    const batch = uploadBatch(upload);
    process.stdout.write(`Uploading ${batch.join(", ")}\n`);
    try { execFileSync("gh", ["release", "upload", tag, "--repo", REPOSITORY, ...batch.map((name) => join(dir, name))], { stdio: "inherit" }); }
    catch (error) { process.stderr.write(`Uploading to ${tag} failed (pass ${pass}): ${error.message}. Checking what GitHub recorded.\n`); }
    release = await releaseFor(tag);
  }
  const body = String(release.body ?? ""), notes = addPlatformNotes(body, target.notes(version));
  if (notes.trimEnd() !== body.replaceAll("\r\n", "\n").trimEnd()) await gh("api", "--method", "PATCH", `repos/${REPOSITORY}/releases/${release.id}`, "-f", `body=${notes}`);
  process.stdout.write(`${tag} carries every ${platform} package.\n`);
}

async function main(target) {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { version: { type: "string" }, tag: { type: "string" }, dir: { type: "string" } } });
  const [command] = positionals, usage = `Usage: ${target.script} names --version V | verify --version V --dir DIR | attach --tag vV --dir DIR`;
  if (command === "names" && values.version) { process.stdout.write(`${target.names(normalizeVersion(values.version).version).join("\n")}\n`); return; }
  if (!values.dir) throw new Error(usage);
  const dir = resolve(values.dir);
  if (command === "verify" && values.version) {
    await target.verify({ dir, version: normalizeVersion(values.version).version });
    process.stdout.write(`Verified the ${target.platform} release assets in ${dir}.\n`);
  } else if (command === "attach" && values.tag) await attach({ tag: values.tag, dir }, target);
  else throw new Error(usage);
}

/** Runs the command line when `moduleUrl` is the script that was started. */
export function runAssetCommand(moduleUrl, target) {
  if (!process.argv[1] || fileURLToPath(moduleUrl) !== resolve(process.argv[1])) return;
  main(target).catch((error) => { process.stderr.write(`ERROR: ${error.message}\n`); process.exit(1); });
}
