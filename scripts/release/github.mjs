#!/usr/bin/env node
// GitHub release state shared by scripts/release.sh and scripts/release/publish.mjs. Uses the authenticated gh CLI.
import { execFile, spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { assetNames, fileDigest, REPOSITORY } from "./assets.mjs";
import { linuxAssetNames } from "../linux-package-files.mjs";
import { windowsAssetNames } from "../windows-package-files.mjs";
import { localPortsRuntime } from "../local-ports.mjs";
import { normalizeVersion } from "./version-policy.mjs";

const run = promisify(execFile);

// Network failures and GitHub 5xx answers that are worth retrying; anything else (auth, 404, validation) fails at once.
const TRANSIENT = /TLS handshake timeout|i\/o timeout|operation timed out|Client\.Timeout exceeded|connection reset|connection refused|broken pipe|unexpected EOF|\bEOF$|no such host|network is (?:down|unreachable)|error connecting to|HTTP 50[0234]\b|50[0234] (?:Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)|secondary rate limit|Connection timed out|Connection closed by|kex_exchange_identification|Could not resolve host|early EOF|RPC failed|remote end hung up unexpectedly/im;
export const isTransientGhError = (text) => TRANSIENT.test(String(text ?? ""));

const retryAttempts = () => Math.max(1, Number(process.env.MOGURI_RELEASE_GH_ATTEMPTS ?? 5) || 1);
const retryDelayMs = (attempt) => Math.min(60, Number(process.env.MOGURI_RELEASE_GH_RETRY_DELAY ?? 5) * 2 ** (attempt - 1)) * 1000;

// Runs a gh call that is safe to repeat, retrying transient network failures with exponential backoff.
export async function withGhRetry(label, call) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await call();
    } catch (error) {
      const detail = `${error?.stderr ?? ""}\n${error?.message ?? ""}`;
      if (attempt >= retryAttempts() || !isTransientGhError(detail)) {
        const reason = String(error?.stderr ?? "").trim();
        if (reason && error instanceof Error && !error.message.includes(reason)) error.message = `${error.message}\n${reason}`;
        throw error;
      }
      const delay = retryDelayMs(attempt), last = String(error?.stderr || error?.message || "").trim().split("\n").pop();
      process.stderr.write(`WARNING: ${label} failed (attempt ${attempt}/${retryAttempts()}): ${last}; retrying in ${delay / 1000}s.\n`);
      await new Promise((done) => setTimeout(done, delay));
    }
  }
}

export const gh = (...args) => withGhRetry(`gh ${args.slice(0, 2).join(" ")}`, async () => (await run("gh", args, { maxBuffer: 64 * 1024 * 1024 })).stdout);

export async function releaseFor(tag) {
  const pages = JSON.parse(await gh("api", "--paginate", "--slurp", `repos/${REPOSITORY}/releases?per_page=100`));
  const matches = pages.flat().filter((release) => release.tag_name === tag);
  if (matches.length > 1) throw new Error(`Found ${matches.length} releases for ${tag}; resolve the duplicates on GitHub first.`);
  return matches[0] ?? null;
}

export async function publishedVersions() {
  const pages = JSON.parse(await gh("api", "--paginate", "--slurp", `repos/${REPOSITORY}/releases?per_page=100`));
  return pages.flat().filter((release) => !release.draft).flatMap((release) => {
    try { return [normalizeVersion(release.tag_name).version]; } catch { return []; }
  });
}

export function downloadAsset(asset, path) {
  return withGhRetry(`Downloading ${asset.name}`, async () => {
    const child = spawn("gh", ["api", "-H", "Accept: application/octet-stream", `repos/${REPOSITORY}/releases/assets/${asset.id}`], { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    const exited = new Promise((done, reject) => child.on("error", reject).on("close", done));
    await pipeline(child.stdout, createWriteStream(path, { mode: 0o644 }));
    if (await exited !== 0) throw Object.assign(new Error(`Downloading ${asset.name} failed: ${stderr.trim()}`), { stderr });
  });
}

// Compares a release's assets with the expected names and local SHA-256 values. Missing assets may be uploaded; anything else blocks.
// optional: names a published release may also carry (the Linux and Windows packages, attached after publication by linux-assets.mjs and windows-assets.mjs).
export function compareAssets(release, version, local, optional = []) {
  const expected = Object.values(assetNames(version)), problems = [], missing = [];
  for (const asset of release.assets) {
    if (optional.includes(asset.name)) { if (asset.state !== "uploaded") problems.push(`${asset.name} is not a complete upload`); }
    else if (!expected.includes(asset.name)) problems.push(`unexpected asset ${asset.name}`);
    else if (asset.state !== "uploaded") problems.push(`${asset.name} is not a complete upload`);
    else if (local && asset.digest !== `sha256:${local[asset.name]}`) problems.push(`${asset.name} differs from the local release asset`);
  }
  for (const name of expected) if (!release.assets.some((asset) => asset.name === name)) missing.push(name);
  return { problems, missing };
}

// local: optional directory with this attempt's staged assets; the published bytes must then be exactly those.
export async function verifyPublished(tag, commit, local) {
  const { version, prerelease } = normalizeVersion(tag), names = assetNames(version);
  const release = await releaseFor(tag);
  if (!release) throw new Error(`No GitHub release exists for ${tag}.`);
  if (release.draft) throw new Error(`${tag} is still a draft.`);
  if (release.prerelease !== prerelease) throw new Error(`${tag} has prerelease=${release.prerelease}; expected ${prerelease}.`);
  const localDigests = local ? await localAssetDigests(version, local) : undefined;
  const { problems, missing } = compareAssets(release, version, localDigests, localPortsRuntime() ? [...linuxAssetNames(version), ...windowsAssetNames(version)] : []);
  if (problems.length || missing.length) throw new Error(`Published assets are wrong: ${[...problems, ...missing.map((name) => `missing ${name}`)].join("; ")}.`);
  const digests = Object.fromEntries(release.assets.map((asset) => [asset.name, asset.digest]));
  const directory = await mkdtemp(join(tmpdir(), "moguri-release-check-"));
  try {
    for (const name of [names.sums, names.provenance]) {
      const asset = release.assets.find((entry) => entry.name === name);
      await downloadAsset(asset, join(directory, name));
      if (`sha256:${await fileDigest(join(directory, name))}` !== digests[name]) throw new Error(`${name} does not match its GitHub digest.`);
    }
    const sums = (await readFile(join(directory, names.sums), "utf8")).trimEnd().split("\n");
    const expected = [names.dmg, names.zip, names.manifest, names.provenance].map((name) => `${digests[name].slice("sha256:".length)}  ${name}`);
    if (JSON.stringify(sums) !== JSON.stringify(expected)) throw new Error("SHA256SUMS does not match the digests GitHub reports.");
    const provenance = JSON.parse(await readFile(join(directory, names.provenance), "utf8"));
    if (provenance.sourceCommit !== commit || provenance.tag !== tag || provenance.version !== version) throw new Error(`Provenance does not record ${tag} at ${commit}.`);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  return release;
}

async function localAssetDigests(version, dir) {
  const digests = {};
  for (const name of Object.values(assetNames(version))) digests[name] = await fileDigest(join(resolve(dir), name));
  return digests;
}

async function main([command, ...args]) {
  if (command === "release") {
    const release = await releaseFor(args[0]);
    process.stdout.write(release ? `${release.id}\t${release.draft}\t${release.prerelease}\t${release.target_commitish}\t${release.html_url}\n` : "none\n");
  } else if (command === "published") {
    for (const version of await publishedVersions()) process.stdout.write(`${version}\n`);
  } else if (command === "assets") {
    // assets TAG DIR: prints missing asset names; fails when any existing asset is unexpected, incomplete or differs.
    const [tag, dir] = args, { version } = normalizeVersion(tag), release = await releaseFor(tag);
    if (!release) throw new Error(`No GitHub release exists for ${tag}.`);
    const { problems, missing } = compareAssets(release, version, await localAssetDigests(version, dir));
    if (problems.length) throw new Error(`The existing ${tag} release does not match this attempt: ${problems.join("; ")}. Review it on GitHub; nothing was replaced.`);
    for (const name of missing) process.stdout.write(`${name}\n`);
  } else if (command === "transient") {
    // transient < STDERR: exits 0 when a failed gh call's output is a transient network or GitHub 5xx error.
    let text = "";
    for await (const chunk of process.stdin) text += chunk;
    process.exit(isTransientGhError(text) ? 0 : 1);
  } else if (command === "verify-published") {
    const release = await verifyPublished(args[0], args[1], args[2]);
    process.stdout.write(`${release.html_url}\n`);
  } else {
    throw new Error("Usage: github.mjs release TAG | published | assets TAG DIR | verify-published TAG COMMIT [ASSET_DIR] | transient < STDERR");
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).catch((error) => { process.stderr.write(`ERROR: ${error.message}\n`); process.exit(1); });
}
