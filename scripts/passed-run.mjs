#!/usr/bin/env node
// Finds a branch run of a workflow that already passed on exactly the files of a commit, so main and releases do not test
// them again (.github/workflows/reuse.yml and scripts/release/hosted.mjs). Uses only Node built-ins: it runs before npm ci.
import { execFileSync } from "node:child_process";
import { appendFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const VERSION_FILES = ["package-lock.json", "package.json"];

/** Reads a path of this repository's GitHub API. */
export async function githubApi(path) {
  const { GH_TOKEN: token, GITHUB_REPOSITORY: repository, GITHUB_API_URL: base = "https://api.github.com" } = process.env;
  if (!token || !repository) throw new Error("GH_TOKEN and GITHUB_REPOSITORY are required.");
  const response = await fetch(`${base}/repos/${repository}/${path}`, {
    headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}.`);
  return response.json();
}

/** The URL of a branch run of `workflow` that passed in the last day on the exact tree of `commit`, or null. */
export async function passedRun(commit, workflow, { api = githubApi, now = Date.now() } = {}) {
  const treeOf = async (sha) => (await api(`git/commits/${sha}`)).tree.sha;
  const tree = await treeOf(commit);
  for (const head of new Set([commit, ...(await api(`commits/${commit}/pulls`)).map((pull) => pull.head.sha)])) {
    if (await treeOf(head) !== tree) continue;
    const { workflow_runs: runs } = await api(`actions/workflows/${workflow}/runs?head_sha=${head}&status=success&per_page=100`);
    // Runs on main may themselves have skipped the tests, so only a branch run is evidence.
    const run = runs.find((run) => run.conclusion === "success" && run.event === "push" && run.head_branch !== "main" &&
      now - Date.parse(run.updated_at) < MAX_AGE_MS);
    if (run) return run.html_url;
  }
  return null;
}

/** Whether two package.json and package-lock.json pairs differ in nothing but this package's own version. */
export function onlyVersionDiffers(before, after) {
  const withoutVersion = ({ manifest, lock }) => {
    const [parsedManifest, parsedLock] = [JSON.parse(manifest), JSON.parse(lock)];
    delete parsedManifest.version;
    delete parsedLock.version;
    delete parsedLock.packages[""].version;
    return JSON.stringify([parsedManifest, parsedLock]);
  };
  return withoutVersion(before) === withoutVersion(after);
}

const readGit = (args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/** The CI run that tested a release commit: its own files, or those of its parent when it only raises the version. */
export async function releaseTestedBy(commit, { api = githubApi, git = readGit, now = Date.now() } = {}) {
  const own = await passedRun(commit, "ci.yml", { api, now });
  if (own) return own;
  const parent = git(["rev-parse", `${commit}^`]).trim();
  const changed = git(["diff", "--name-only", parent, commit]).split("\n").filter(Boolean).sort();
  if (JSON.stringify(changed) !== JSON.stringify(VERSION_FILES)) return null;
  const files = (ref) => ({ manifest: git(["show", `${ref}:package.json`]), lock: git(["show", `${ref}:package-lock.json`]) });
  return onlyVersionDiffers(files(parent), files(commit)) ? passedRun(parent, "ci.yml", { api, now }) : null;
}

async function main() {
  const { values } = parseArgs({ options: { workflow: { type: "string" }, commit: { type: "string" } } });
  if (!values.workflow || !values.commit) throw new Error("Usage: passed-run.mjs --workflow FILE.yml --commit SHA");
  const run = await passedRun(values.commit, values.workflow);
  console.log(run ? `::notice::The same files already passed ${values.workflow} on a branch (${run}); they are not tested again on main.`
    : `No branch run of the last day passed ${values.workflow} on these files; running everything.`);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `verified=${Boolean(run)}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => { console.error(`::error::${error.message}`); process.exit(1); });
}
