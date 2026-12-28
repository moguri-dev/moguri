import { execFileSync, spawnSync } from "node:child_process";
import { constants } from "node:fs";
import { access, chmod, copyFile, cp, lstat, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { UpdateManifestSchema } from "@moguri-dev/sdk";
import { buildDmg } from "./dmg-layout.ts";
import { PACKAGE_IGNORE } from "./package-files.mjs";
import { REPOSITORY } from "./release/assets.mjs";
import "./plist-compat.mjs";

if (process.platform !== "darwin" || process.arch !== "arm64") throw new Error("Development packaging is validated for macOS arm64 only.");
const { values } = parseArgs({ options: { qualifier: { type: "string" }, "worker-archive": { type: "string" }, "worker-receipt": { type: "string" }, "worker-digest": { type: "string" } } });
// A worker image built elsewhere (docker buildx on a linux/arm64 runner, moguri-sdk D93) skips Apple container; without one it builds locally.
const prebuiltImage = { archive: values["worker-archive"], receipt: values["worker-receipt"], digest: values["worker-digest"] };
const prebuiltParts = Object.values(prebuiltImage).filter(Boolean).length;
if (prebuiltParts && prebuiltParts !== 3) throw new Error("A prebuilt worker image needs --worker-archive, --worker-receipt and --worker-digest together.");
if (prebuiltParts && !/^sha256:[0-9a-f]{64}$/.test(prebuiltImage.digest)) throw new Error("--worker-digest must be the sha256:<64 hex> digest the image build reported.");
if (values.qualifier !== undefined && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(values.qualifier)) throw new Error("Use a bounded lowercase build qualifier, without paths.");
const output = values.qualifier ? resolve("release/qualification-builds", values.qualifier) : resolve("release");
if (values.qualifier) {
  let present = false;
  try { await lstat(output); present = true; } catch (error) { if (error.code !== "ENOENT") throw error; }
  if (present) throw new Error("This qualified output already exists. Choose a new qualifier; previous artifacts were preserved.");
}
const require = createRequire(import.meta.url);
const { prepareSandboxDistribution } = await import("@moguri-dev/sdk/sandbox-distribution");
const native = await prepareSandboxDistribution(prebuiltParts ? { prebuiltImage: { ...prebuiltImage, archive: resolve(prebuiltImage.archive), receipt: resolve(prebuiltImage.receipt) } } : undefined);
const phoneClient = resolve(require.resolve("@moguri-dev/mobile-client/package.json"), "../dist");
await access(join(phoneClient, "index.html")).catch(() => { throw new Error(`The phone client build is missing at ${phoneClient}. Run npm ci to install @moguri-dev/mobile-client.`); });
const electronVersion = require("electron/package.json").version;
const version = require("../package.json").version;
await access("dist/desktop/renderer/index.html");
await access("dist/moguri", constants.X_OK);
await mkdir(output, { recursive: true });
// Loaded here, not at the top: plist-compat.mjs must run before @electron/packager resolves its imports.
const { packager } = await import("@electron/packager");
const paths = await packager({
  dir: ".", out: join(output, "builds.noindex", version), name: "Moguri", executableName: "Moguri", appBundleId: "dev.moguri.app",
  extendInfo: { NSMicrophoneUsageDescription: "Moguri records speech only when you start dictation. Audio is transcribed locally and is never sent to an ASR cloud." },
  platform: "darwin", arch: "arm64", electronVersion, overwrite: true, prune: true,
  asar: false,
  ignore: [...PACKAGE_IGNORE],
});
const app = resolve(paths[0], "Moguri.app");
// Packager's icon option always looks for an Icon Composer .icon too and warns without one, so replace the bundled icon directly.
const iconFile = execFileSync("plutil", ["-extract", "CFBundleIconFile", "raw", join(app, "Contents", "Info.plist")], { encoding: "utf8" }).trim();
const bundledIcon = join(app, "Contents", "Resources", iconFile);
await access(bundledIcon);
await copyFile("dist/branding/moguri.icns", bundledIcon);
await access(join(app, "Contents", "Resources", "app", "dist", "moguri"), constants.X_OK);
for (const path of ["LICENSE.md", "dist/THIRD_PARTY_NOTICES.md"]) await access(join(app, "Contents", "Resources", "app", path));
// Updaters before the SDK split (protocol 121 and older) require these files in a staged bundle; the service now ships in
// node_modules/@moguri-dev/sdk, so they only mark the bundle as complete and are never executed.
for (const name of ["service.mjs", "update-installer.mjs"]) {
  await writeFile(join(app, "Contents", "Resources", "app", "dist", name),
    'throw new Error("Moguri\'s service ships inside node_modules/@moguri-dev/sdk. This file only satisfies older updaters.");\n', { mode: 0o644 });
}
const nativeRoot = join(app, "Contents", "Resources", "moguri-native"); await mkdir(nativeRoot);
for (const path of ["manifest.json", native.distribution.vendor.installer.path, native.distribution.worker.archive.path, "SendBox.LICENSE", "AppleContainerization.LICENSE"]) {
  await cp(join(native.root, path), join(nativeRoot, path), { recursive: true });
}
// The worker image is a folder with one file per layer, so an update downloads only the layers that changed.
for (const entry of [".", ...await readdir(nativeRoot, { recursive: true })]) {
  const path = join(nativeRoot, entry); await chmod(path, (await lstat(path)).isDirectory() ? 0o755 : 0o644);
}
// D86: the phone gateway serves this static mobile client from Contents/Resources/moguri-phone.
const phoneRoot = join(app, "Contents", "Resources", "moguri-phone");
await cp(phoneClient, phoneRoot, { recursive: true, dereference: true });
await access(join(phoneRoot, "index.html"));
// D89: ask Moguri chats read the bundled docs and code from Contents/Resources/moguri-reference.
const referenceRoot = join(app, "Contents", "Resources", "moguri-reference");
await cp("dist/moguri-reference", referenceRoot, { recursive: true, dereference: true });
await access(join(referenceRoot, "VERSION"));
// Electron ships signed, so codesign always reports the replacement that --force asks for. Anything else it prints is kept.
const signing = spawnSync("codesign", ["--force", "--deep", "--sign", "-", "--entitlements", "scripts/entitlements.mac.plist", app], { encoding: "utf8" });
const signingOutput = `${signing.stdout ?? ""}${signing.stderr ?? ""}`.split("\n").filter((line) => line && line !== `${app}: replacing existing signature`).join("\n");
if (signingOutput) console.error(signingOutput);
if (signing.error || signing.status !== 0) throw new Error(`Signing ${app} failed (${signing.signal ?? `exit ${signing.status}`}).`, { cause: signing.error });
const archive = join(output, `Moguri-${version}-macos-arm64.zip`);
await rm(archive, { force: true });
execFileSync("ditto", ["-c", "-k", "--sequesterRsrc", "--keepParent", app, archive]);
const archiveBytes = (await lstat(archive)).size, archiveLimit = UpdateManifestSchema.properties.archive.properties.bytes.maximum;
if (archiveBytes > archiveLimit) throw new Error(`${archive} is ${archiveBytes} bytes. Installed apps refuse updates over ${archiveLimit} bytes, so this release could not be installed as an update.`);
const image = join(output, `Moguri-${version}-macos-arm64.dmg`);
await buildDmg(app, image, version);
const { bundleTreeSha512, fileSha512, verifyBundleIdentity, verifyStandaloneInstallerRuntime } = await import(new URL("dist/update-tools.mjs", import.meta.resolve("@moguri-dev/sdk/package.json")).href);
await verifyBundleIdentity(app, version, "arm64");
await verifyStandaloneInstallerRuntime(join(app, "Contents", "Resources", "app", "node_modules", "node", "bin", "node"));
const manifest = join(output, `Moguri-${version}-macos-arm64.manifest.json`);
await writeFile(manifest, JSON.stringify({ schemaVersion: 1, repository: REPOSITORY, version, arch: "arm64", bundleId: "dev.moguri.app",
  archive: { name: `Moguri-${version}-macos-arm64.zip`, bytes: archiveBytes, sha512: await fileSha512(archive) }, bundleSha512: await bundleTreeSha512(app) }, null, 2), { mode: 0o644 });
console.log(`Development app: ${app}\nDMG: ${image}\nZIP: ${archive}\nIntegrity manifest: ${manifest}\nAd-hoc signed only. Not notarized; integrity is not Apple signing or production release readiness.`);
