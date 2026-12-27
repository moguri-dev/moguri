#!/usr/bin/env node
// GitHub-hosted side of desktop releases (.github/workflows/auto-release.yml, moguri-dev/moguri#154). Every merge to main ships:
//   plan   decides what this merge ships. A merge that changed the version is released as it is; any other merge gets a
//          "release: X.Y.Z" patch bump PR, which this script opens and squash-merges. A version whose tag exists but whose
//          release is not published yet is resumed from its tag. Writes release, version, tag, commit, tree and tested (the CI run that covers it, if any) to $GITHUB_OUTPUT.
//   draft  creates (or reuses) the draft release for the built commit, uploads the staged assets that are still missing,
//          then pushes the annotated tag. scripts/release/publish.mjs verifies and publishes afterwards.
// Requires GH_TOKEN (the workflow token). Never uses a personal token. See docs/releasing.md.
import { execFileSync } from "node:child_process";
import { appendFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import semver from "semver";
import { assetNames, REPOSITORY } from "./assets.mjs";
import { releaseTestedBy } from "../passed-run.mjs";
import { compareAssets, gh, publishedVersions, releaseFor } from "./github.mjs";
import { normalizeVersion } from "./version-policy.mjs";
import { releaseNotes } from "./notes.mjs";

const BRANCH = "main";
const run = (command, args, options = {}) => execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], ...options }).trim();
const git = (args, options) => run("git", args, options);
const versionAt = (ref) => JSON.parse(git(["show", `${ref}:package.json`])).version;
const remoteTag = (tag) => git(["ls-remote", "--tags", "origin", `refs/tags/${tag}^{}`]).split("\t")[0] || null;
const say = (message) => console.log(`==> ${message}`);

async function output(values) {
  const lines = Object.entries(values).map(([key, value]) => `${key}=${value}`).join("\n");
  console.log(lines);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `${lines}\n`);
}

/** What the tip of main ships: nothing, its own version (`release`), a resumed tagged version, or a patch bump first. */
export function planHosted({ version, previousVersion, tagCommit, published }) {
  if (tagCommit && published) return previousVersion === version ? { action: "bump", version: semver.inc(version, "patch") } : { action: "none", version };
  if (tagCommit) return { action: "resume", version };
  return { action: "release", version };
}

async function plan() {
  git(["config", "user.name", "github-actions[bot]"]);
  git(["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
  git(["fetch", "--quiet", "--tags", "origin", BRANCH]);
  const tip = git(["rev-parse", `origin/${BRANCH}`]), version = versionAt(tip), previousVersion = versionAt(`${tip}^`);
  const tag = `v${version}`, tagCommit = remoteTag(tag), release = tagCommit ? await releaseFor(tag) : null;
  const decision = planHosted({ version, previousVersion, tagCommit, published: Boolean(release && !release.draft) });
  say(`main ${tip.slice(0, 12)}: version ${version}, previous ${previousVersion}, ${tag} ${tagCommit ? `at ${tagCommit.slice(0, 12)}` : "not tagged"}. Plan: ${decision.action} ${decision.version}.`);
  if (decision.action === "none") return output({ release: false });
  let target = decision.action === "resume" ? tagCommit : tip;
  if (decision.action === "bump") target = await bump(tip, decision.version);
  const { tag: next, prerelease } = normalizeVersion(decision.version);
  // Without an answer, the release runs every test itself.
  const tested = await releaseTestedBy(target).catch((error) => { console.error(`WARNING: Looking for a passed CI run failed: ${error.message}`); return null; });
  say(tested ? `The tests already passed on these files in ${tested}.` : "No passed CI run covers these files; the release runs every test.");
  return output({ release: true, version: decision.version, tag: next, prerelease, commit: target, tree: git(["rev-parse", `${target}^{tree}`]), tested: tested ?? "" });
}

/** Opens and squash-merges the "release: X.Y.Z" bump PR, pinning the newest stable TUI like scripts/release.sh. Returns the merged commit. */
async function bump(tip, version) {
  const branch = `release/v${version}`, title = `release: ${version}`;
  if (remoteTag(`v${version}`)) throw new Error(`v${version} already exists but main is still at ${versionAt(tip)}. Inspect the tags; nothing was released.`);
  const open = await gh("pr", "list", "--repo", REPOSITORY, "--head", branch, "--state", "open", "--json", "number", "--jq", ".[0].number // empty");
  if (open.trim()) throw new Error(`Bump PR #${open.trim()} for ${version} is already open. Merge or close it; no second bump was made.`);
  const directory = await mkdtemp(join(tmpdir(), "moguri-hosted-release-"));
  try {
    git(["worktree", "add", "--quiet", "-B", branch, directory, tip]);
    run("npm", ["version", version, "--no-git-tag-version", "--ignore-scripts"], { cwd: directory });
    const manifest = JSON.parse(git(["-C", directory, "show", "HEAD:package.json"]));
    const pinned = manifest.dependencies["@moguri-dev/tui"], latest = run("npm", ["view", "@moguri-dev/tui@latest", "version"], { cwd: directory });
    if (semver.gt(latest, pinned)) {
      run("npm", ["install", "--package-lock-only", "--ignore-scripts", "--save-exact", "--no-fund", "--no-audit", `@moguri-dev/tui@${latest}`], { cwd: directory });
      say(`Bundled TUI: ${pinned} -> ${latest}`);
    }
    const changed = [git(["-C", directory, "diff", "--name-only", "HEAD"]), git(["-C", directory, "ls-files", "--others", "--exclude-standard"])].join("\n").split("\n").filter(Boolean).sort();
    if (JSON.stringify(changed) !== JSON.stringify(["package-lock.json", "package.json"])) throw new Error(`The version bump changed unexpected files: ${changed.join(", ")}.`);
    git(["-C", directory, "commit", "--quiet", "--no-verify", "--no-gpg-sign", "-am", title]);
    const head = git(["-C", directory, "rev-parse", "HEAD"]);
    git(["-C", directory, "push", "--quiet", "--force-with-lease", "origin", `HEAD:refs/heads/${branch}`]);
    const url = (await gh("pr", "create", "--repo", REPOSITORY, "--base", BRANCH, "--head", branch, "--title", title,
      "--body", `Automatic patch release after ${tip.slice(0, 12)}. Merged by the Auto release workflow, which builds, tags and publishes it on GitHub-hosted runners.`)).trim();
    await gh("pr", "merge", url, "--squash", "--delete-branch", "--match-head-commit", head, "--subject", title, "--body", "");
    git(["fetch", "--quiet", "origin", BRANCH]);
    const merged = git(["rev-parse", `origin/${BRANCH}`]);
    if (versionAt(merged) !== version || git(["log", "-1", "--format=%s", merged]) !== title) {
      throw new Error(`main moved after the bump merged; ${merged.slice(0, 12)} is not "${title}". Rerun the workflow to resume from main.`);
    }
    return merged;
  } finally {
    try { git(["worktree", "remove", "--force", directory]); } catch (error) { console.error(`Bump worktree cleanup failed: ${error.message}`); }
    await rm(directory, { recursive: true, force: true });
  }
}

/** GitHub's release list can lag a few seconds behind a new draft, so one empty answer does not mean it is missing. */
export async function waitForRelease(tag, { read = releaseFor, attempts = 10, delayMs = 3000 } = {}) {
  for (let attempt = 1; ; attempt++) {
    const release = await read(tag);
    if (release || attempt >= attempts) return release;
    await new Promise((done) => setTimeout(done, delayMs));
  }
}

async function draft({ version, commit, dir }) {
  const { tag, prerelease } = normalizeVersion(version), names = Object.values(assetNames(version));
  if (!/^[0-9a-f]{40}$/.test(commit ?? "")) throw new Error("--commit must be a full 40-character SHA.");
  let release = await releaseFor(tag);
  if (release && !release.draft) throw new Error(`${tag} is already published.`);
  if (release && release.target_commitish !== commit) throw new Error(`The existing ${tag} draft targets ${release.target_commitish}, not ${commit}. Review it on GitHub; it was not replaced.`);
  if (!release) {
    const previous = (await publishedVersions()).filter((value) => semver.lt(value, version)).sort(semver.rcompare)[0] ?? null;
    const changes = JSON.parse(await gh("api", `repos/${REPOSITORY}/releases/generate-notes`, "-f", `tag_name=${tag}`, "-f", `target_commitish=${commit}`,
      ...(previous ? ["-f", `previous_tag_name=v${previous}`] : []))).body ?? "";
    const notes = releaseNotes({ version, previous: previous ? `v${previous}` : null, commit, changes, hosted: true });
    // Not retried: a dropped answer after GitHub created the draft would make a second one, so the state is read back instead.
    try {
      execFileSync("gh", ["api", `repos/${REPOSITORY}/releases`, "-f", `tag_name=${tag}`, "-f", `target_commitish=${commit}`, "-f", `name=Moguri ${version}`,
        "-f", `body=${notes}`, "-F", "draft=true", "-F", `prerelease=${prerelease}`], { stdio: ["ignore", "ignore", "inherit"] });
    } catch { console.error("Creating the draft reported an error; checking what GitHub recorded."); }
    release = await waitForRelease(tag);
    if (!release?.draft) throw new Error(`No ${tag} draft exists after creating it. Rerun the workflow.`);
  }
  for (let pass = 1; ; pass++) {
    const { problems, missing } = compareAssets(release, version);
    if (problems.length) throw new Error(`The ${tag} draft does not match the staged assets: ${problems.join("; ")}.`);
    if (!missing.length) break;
    if (pass > 5) throw new Error(`The ${tag} draft is still missing ${missing.join(", ")}. Rerun the workflow to resume.`);
    say(`Uploading ${missing.join(", ")}`);
    try { execFileSync("gh", ["release", "upload", tag, "--repo", REPOSITORY, ...missing.map((name) => join(resolve(dir), name))], { stdio: "inherit" }); }
    catch { console.error(`Uploading to the ${tag} draft failed (pass ${pass}); checking what GitHub recorded.`); }
    release = await releaseFor(tag);
  }
  if (!names.every((name) => release.assets.some((asset) => asset.name === name))) throw new Error(`The ${tag} draft is incomplete.`);
  const tagged = remoteTag(tag);
  if (tagged && tagged !== commit) throw new Error(`${tag} already points to ${tagged}, not ${commit}. Inspect it; it was not replaced.`);
  if (!tagged) {
    git(["config", "user.name", "github-actions[bot]"]);
    git(["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
    git(["-c", "tag.gpgSign=false", "tag", "-f", "-a", tag, commit, "-m", `Moguri ${version}`]);
    git(["push", "--quiet", "origin", `refs/tags/${tag}:refs/tags/${tag}`]);
  }
  say(`Draft ${tag} has every asset and the tag points to ${commit.slice(0, 12)}.`);
}

const [command, ...rest] = process.argv.slice(2);
if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    if (!process.env.GH_TOKEN) throw new Error("hosted.mjs runs in GitHub Actions with GH_TOKEN set to the workflow token.");
    if (command === "plan") await plan();
    else if (command === "draft") {
      const { values } = parseArgs({ args: rest, options: { version: { type: "string" }, commit: { type: "string" }, dir: { type: "string" } } });
      if (!values.version || !values.dir) throw new Error("Usage: hosted.mjs draft --version V --commit SHA --dir ASSETS");
      await draft({ version: values.version, commit: values.commit, dir: values.dir });
    } else throw new Error("Usage: hosted.mjs plan | draft --version V --commit SHA --dir ASSETS");
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    process.exit(1);
  }
}
