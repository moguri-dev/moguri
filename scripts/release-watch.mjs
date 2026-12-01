#!/usr/bin/env node
// Every merge to main ships a desktop patch release (D85). GitHub-hosted runners cannot build the Sandbox worker
// image, so this watcher runs on the maintainer's Mac under launchd: each tick fetches origin/main and, when main has
// commits that no release tag covers, runs scripts/release.sh for the next version. release.sh does the rest with
// your GitHub login: bump PR, full checks, merge, main CI gate, draft, tag, Release workflow, publication check.
//
//   node scripts/release-watch.mjs install     # launchd agent, every 15 minutes, from this checkout
//   node scripts/release-watch.mjs status | tick | uninstall
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const LABEL = "dev.moguri.release-watch";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const plist = join(homedir(), "Library", "LaunchAgents", `${LABEL}.plist`);
const logs = join(homedir(), "Library", "Logs", "Moguri");
const git = (args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const log = (message) => console.log(`${new Date().toISOString()} ${message}`);
const notify = (message) => spawnSync("osascript", ["-e", `display notification ${JSON.stringify(message)} with title "Moguri release watcher"`]);

const STABLE = /^v?(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/;
export function compare(a, b) {
  const x = STABLE.exec(a), y = STABLE.exec(b);
  if (!x || !y) throw new Error(`Cannot compare ${a} and ${b}.`);
  for (let index = 1; index <= 3; index++) if (Number(x[index]) !== Number(y[index])) return Number(x[index]) - Number(y[index]);
  return x[4] === y[4] ? 0 : !x[4] ? 1 : !y[4] ? -1 : x[4].localeCompare(y[4], "en", { numeric: true });
}
/**
 * What to release for main: nothing when its tip is tagged, its own version when a merged bump is not tagged yet
 * (release.sh then resumes it), otherwise the next patch.
 */
export function plan({ mainVersion, latestTag, tipTagged, commitsSinceTag }) {
  if (tipTagged || commitsSinceTag === 0) return { action: "none" };
  if (!latestTag || compare(mainVersion, latestTag) > 0) return { action: "release", version: mainVersion.replace(/^v/, ""), resume: true };
  return { action: "release", version: "patch", resume: false };
}

function tick() {
  git(["fetch", "--quiet", "--tags", "--prune", "origin", "main"]);
  const tip = git(["rev-parse", "origin/main"]);
  const mainVersion = JSON.parse(git(["show", `${tip}:package.json`])).version;
  const tags = git(["tag", "--merged", tip, "--list", "v*"]).split("\n").filter((tag) => STABLE.test(tag)).sort(compare);
  const latestTag = tags.at(-1) ?? null, tipTagged = git(["tag", "--points-at", tip]).split("\n").some((tag) => STABLE.test(tag));
  const commitsSinceTag = latestTag ? Number(git(["rev-list", "--count", `${latestTag}..${tip}`])) : 1;
  const next = plan({ mainVersion, latestTag, tipTagged, commitsSinceTag });
  log(`main ${tip.slice(0, 12)} is ${mainVersion}; latest tag ${latestTag ?? "none"}; ${commitsSinceTag} commit(s) since. Plan: ${next.action}${next.version ? ` ${next.version}` : ""}.`);
  if (next.action === "none") return;
  const result = spawnSync(join(root, "scripts", "release.sh"), [next.version], { cwd: root, stdio: "inherit" });
  if (result.status === 0) { notify(`Released ${next.version === "patch" ? "the next patch" : next.version} from main.`); return; }
  notify(`Release of ${next.version} failed. See ~/Library/Logs/Moguri/release-watch.log.`);
  process.exitCode = result.status ?? 1;
}

function install() {
  mkdirSync(dirname(plist), { recursive: true }); mkdirSync(logs, { recursive: true });
  const output = join(logs, "release-watch.log");
  const value = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${value(process.execPath)}</string><string>${value(fileURLToPath(import.meta.url))}</string><string>tick</string></array>
  <key>WorkingDirectory</key><string>${value(root)}</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${value(process.env.PATH ?? "/usr/bin:/bin")}</string><key>HOME</key><string>${value(homedir())}</string></dict>
  <key>StartInterval</key><integer>900</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>${value(output)}</string>
  <key>StandardErrorPath</key><string>${value(output)}</string>
</dict></plist>
`, { mode: 0o644 });
  const domain = `gui/${process.getuid()}`;
  spawnSync("launchctl", ["bootout", `${domain}/${LABEL}`], { stdio: "ignore" });
  const loaded = spawnSync("launchctl", ["bootstrap", domain, plist], { stdio: "inherit" });
  if (loaded.status !== 0) throw new Error(`launchctl bootstrap failed (${loaded.status}). The agent file stays at ${plist}.`);
  console.log(`Installed ${LABEL}: every 15 minutes it releases new commits on main from ${root}. Log: ${output}`);
}
function uninstall() {
  spawnSync("launchctl", ["bootout", `gui/${process.getuid()}/${LABEL}`], { stdio: "ignore" });
  rmSync(plist, { force: true });
  console.log(`Removed ${LABEL}. Logs remain in ${logs}.`);
}
function status() {
  if (!existsSync(plist)) { console.log(`${LABEL} is not installed. Run: node scripts/release-watch.mjs install`); return; }
  const printed = spawnSync("launchctl", ["print", `gui/${process.getuid()}/${LABEL}`], { encoding: "utf8" });
  console.log(printed.status === 0 ? printed.stdout.split("\n").filter((line) => /state|last exit|runs|path/i.test(line)).join("\n") : `${LABEL} is installed but not loaded.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const command = process.argv[2] ?? "status";
  if (process.platform !== "darwin") throw new Error("The release watcher runs on macOS only, where releases are built.");
  if (command === "tick") {
    // One tick at a time: launchd may start the next interval while a release is still building.
    const lock = join(git(["rev-parse", "--path-format=absolute", "--git-common-dir"]), "moguri-release", "watch.lock");
    mkdirSync(dirname(lock), { recursive: true });
    let held = false;
    try { held = existsSync(lock) && (() => { try { process.kill(Number(readFileSync(lock, "utf8")), 0); return true; } catch { return false; } })(); } catch {}
    if (held) { log("A release from an earlier tick is still running."); process.exit(0); }
    writeFileSync(lock, String(process.pid));
    try { tick(); } catch (error) { log(`Tick failed: ${error.message}`); notify(`Release watcher failed: ${error.message}`); process.exitCode = 1; }
    finally { rmSync(lock, { force: true }); }
  } else if (command === "install") install();
  else if (command === "uninstall") uninstall();
  else if (command === "status") status();
  else { console.error("Usage: node scripts/release-watch.mjs install|status|tick|uninstall"); process.exit(2); }
}
