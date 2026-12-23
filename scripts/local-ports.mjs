// The one switch for everything that needs the SDK's Local runtime on Linux and Windows (moguri-dev/moguri#161), which land in
// the same SDK release: the end-to-end specs that run a Local session there, the packaged Local session check, and publishing
// the Linux and Windows release assets.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import semver from "semver";

/**
 * First @moguri-dev/sdk version whose Local runtime is qualified on Linux and Windows. null until that SDK is released.
 * Set it in the same change that bumps the @moguri-dev/sdk pin in package.json to that version or a later one.
 * That version must also measure document and data workers by their own memory: on Linux, ru_maxrss includes memory of
 * the service that spawned them, so a busy service refuses every document (tests/fixtures/document-process.ts).
 */
export const LOCAL_PORTS_SDK = null;

export function installedSdkVersion() {
  return createRequire(import.meta.url)("@moguri-dev/sdk/package.json").version;
}

/** MOGURI_LOCAL_PORTS_RUNTIME=1 is for development with an unreleased SDK tarball installed; CI and releases never set it. */
export function localPortsRuntime({ required = LOCAL_PORTS_SDK, installed, env = process.env } = {}) {
  if (env.MOGURI_LOCAL_PORTS_RUNTIME === "1") return true;
  return required !== null && semver.gte(installed ?? installedSdkVersion(), required);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.stdout.write(`local-runtime=${localPortsRuntime()}\n`);
}
