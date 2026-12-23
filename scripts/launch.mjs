import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { nodeRuntimeModule, withoutNpmPrograms } from "../apps/desktop/src/node-runtime.ts";

const require = createRequire(import.meta.url);
const [target = "tui", ...args] = process.argv.slice(2);
if (!["tui", "desktop", "service"].includes(target)) throw new Error("Choose tui, desktop, or service.");
if (target === "desktop") await access(resolve("dist/desktop/main.mjs")).catch(() => { throw new Error("Build Moguri first with npm run build."); });
const runtime = target === "desktop" ? (await import("electron")).default : require.resolve(nodeRuntimeModule(process.platform));
const profile = target === "desktop" ? parseArgs({ args, strict: false, allowPositionals: true, options: { profile: { type: "string" } } }).values.profile : undefined;
// The local service ships inside the installed @moguri-dev/sdk package and the TUI inside @moguri-dev/tui.
const entry = target === "desktop" ? "." : target === "service" ? resolve(require.resolve("@moguri-dev/sdk/package.json"), "../dist/service.mjs") : resolve(require.resolve("@moguri-dev/tui/package.json"), "../dist/tui.mjs");
// D86: in development the phone gateway serves the installed mobile client build, like Contents/Resources/moguri-phone in the app.
const phoneClientDir = (() => {
  if (process.env.MOGURI_PHONE_CLIENT_DIR) return undefined;
  try { return resolve(require.resolve("@moguri-dev/mobile-client/package.json"), "../dist"); }
  catch { console.warn("@moguri-dev/mobile-client is not installed; the phone gateway will have no client to serve. Run npm ci."); return undefined; }
})();
if (process.env.PATH) process.env.PATH = withoutNpmPrograms(process.env.PATH, process.platform);
const child = spawn(runtime, [entry, ...args], { stdio: "inherit", env: { ...process.env, ...(profile ? { MOGURI_PROFILE_ID: profile } : {}), ...(phoneClientDir ? { MOGURI_PHONE_CLIENT_DIR: phoneClientDir } : {}) } });
child.on("error", (error) => { console.error(`Moguri ${target} could not start: ${error.message}`); process.exitCode = 1; });
child.on("exit", (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
process.on("SIGTERM", () => child.kill("SIGTERM"));
