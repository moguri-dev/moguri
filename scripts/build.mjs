import { build } from "esbuild";
import { build as viteBuild } from "vite";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { buildIcons } from "./build-icons.mjs";
import { bundledCliLauncher } from "../apps/desktop/src/cli-installation.ts";
import { gitBashLauncher, windowsCommandLauncher } from "../apps/desktop/src/windows-cli-installation.ts";
import { writeThirdPartyNotices } from "./third-party-notices.mjs";
import { writeMoguriReference } from "./moguri-reference.mjs";

await rm("dist", { recursive: true, force: true });
await mkdir("dist/desktop", { recursive: true });
await writeFile("dist/moguri", bundledCliLauncher(), { mode: 0o755 });
await chmod("dist/moguri", 0o755);
const windows = process.platform === "win32";
if (windows) {
  // The installer puts these two in their own folder beside the app, which is the one that can go on PATH.
  await mkdir("dist/windows-bin");
  await writeFile("dist/windows-bin/moguri.cmd", windowsCommandLauncher());
  await writeFile("dist/windows-bin/moguri", gitBashLauncher());
}
// The CLI and TUI ship in @moguri-dev/tui. The app's launcher and already installed moguri commands keep running dist/cli.mjs.
await writeFile("dist/cli.mjs", 'import { run } from "@moguri-dev/tui/cli";\nawait run(process.argv.slice(2));\n');
// About shows the exact desktop version and commit. Release builds set MOGURI_BUILD_COMMIT; a local build reads Git.
const buildCommit = (() => {
  if (process.env.MOGURI_BUILD_COMMIT) return process.env.MOGURI_BUILD_COMMIT;
  try { return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; }
})();
if (buildCommit && !/^[a-f0-9]{40}$/.test(buildCommit)) throw new Error("MOGURI_BUILD_COMMIT must be a full 40-character Git commit.");
await writeFile("dist/build-info.json", `${JSON.stringify({ name: "Moguri desktop", version: JSON.parse(await readFile("package.json", "utf8")).version, commit: buildCommit || null }, null, 2)}\n`);
const version = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version;
const define = { __MOGURI_BUILD_VERSION__: JSON.stringify(version) };
const bundle = (options) => build({ ...options, metafile: true });
// The service, runtime and workers ship inside the installed @moguri-dev/sdk package; the desktop bundles only its own code.
const nodeBuild = { bundle: true, platform: "node", format: "esm", target: "node26", packages: "external", define };
// D89: ask Moguri reads this copy of the docs and code; the commit keeps each local build's copy distinct.
await writeMoguriReference("dist/moguri-reference", buildCommit ? `${version}+${buildCommit.slice(0, 12)}` : version);
const bundled = await Promise.all([
  bundle({ ...nodeBuild, entryPoints: ["apps/desktop/src/main.ts"], outfile: "dist/desktop/main.mjs" }),
  bundle({ entryPoints: ["apps/desktop/src/preload.ts"], outfile: "dist/desktop/preload.cjs", bundle: true, platform: "node", format: "cjs", target: "node26", external: ["electron"] }),
  bundle({ entryPoints: ["apps/desktop/src/html-preload.ts"], outfile: "dist/desktop/html-preload.cjs", bundle: true, platform: "browser", format: "cjs", target: "es2024" }),
  ...(windows ? [bundle({ ...nodeBuild, entryPoints: ["apps/desktop/src/remove-from-path.ts"], outfile: "dist/remove-from-path.mjs" })] : []),
  viteBuild({ configFile: "apps/desktop/vite.config.ts" }),
  buildIcons(),
]);
const bundledIds = bundled.flatMap((result) => [
  ...Object.keys(result?.metafile?.inputs ?? {}),
  ...[result].flat().flatMap((output) => output?.output ?? []).flatMap((chunk) => chunk.moduleIds ?? Object.keys(chunk.modules ?? {})),
]);
const notices = await writeThirdPartyNotices(bundledIds, "dist/THIRD_PARTY_NOTICES.md");
console.log(`Third-party notices: ${notices.length} bundled packages in dist/THIRD_PARTY_NOTICES.md.`);
console.log("Built the desktop and CLI launcher against the installed @moguri-dev/sdk and @moguri-dev/tui.");
