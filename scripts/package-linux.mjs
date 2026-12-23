// Packages the built desktop app for Linux: an unpacked folder, a .deb and an AppImage with their SHA-256 sums.
// It builds for the architecture it runs on, because the bundled Node runtime and native modules are that machine's.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { access, chmod, copyFile, cp, lstat, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { PACKAGE_IGNORE } from "./package-files.mjs";
import {
  APPIMAGE_RUNTIME, appImageRuntimeUrl, appRun, debControl, desktopEntry, ICON_SIZES, INSTALL_ROOT, LINUX_ARCHES, linuxPackageNames, linuxUpdateManifest,
} from "./linux-package-files.mjs";
import "./plist-compat.mjs";

if (process.platform !== "linux" || !LINUX_ARCHES[process.arch]) throw new Error(`Linux packages are built on Linux ${Object.keys(LINUX_ARCHES).join(" or ")}, not on ${process.platform} ${process.arch}.`);
const { values } = parseArgs({ options: { formats: { type: "string", default: "deb,appimage" }, "appimage-runtime": { type: "string" } } });
const formats = values.formats.split(",").filter(Boolean);
if (!formats.length || formats.some((format) => !["deb", "appimage"].includes(format))) throw new Error("--formats takes deb, appimage or both, separated by a comma.");

const require = createRequire(import.meta.url);
const arch = process.arch, { version, description } = require("../package.json");
const names = linuxPackageNames(version, arch), output = resolve("release"), work = join(output, "builds.noindex", version);
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: ["ignore", "inherit", "inherit"], ...options });
const digest = async (path, algorithm) => {
  const hash = createHash(algorithm);
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
};
const tool = (command, flag, packageName) => {
  try { execFileSync(command, [flag], { stdio: "ignore" }); }
  catch (error) { throw new Error(`${command} is missing. Install the ${packageName} package and run this again.`, { cause: error }); }
};
if (formats.includes("deb")) tool("dpkg-deb", "--version", "dpkg");
if (formats.includes("appimage")) tool("mksquashfs", "-version", "squashfs-tools");

const phoneClient = resolve(require.resolve("@moguri-dev/mobile-client/package.json"), "../dist");
await access(join(phoneClient, "index.html")).catch(() => { throw new Error(`The phone client build is missing at ${phoneClient}. Run npm ci to install @moguri-dev/mobile-client.`); });
await access("dist/desktop/renderer/index.html").catch(() => { throw new Error("dist is missing. Run npm run build first."); });
await access("dist/moguri", constants.X_OK);
await mkdir(work, { recursive: true });

// Loaded here, not at the top: plist-compat.mjs must run before @electron/packager resolves its imports.
const { packager } = await import("@electron/packager");
const [packaged] = await packager({
  dir: ".", out: work, name: "Moguri", executableName: "Moguri",
  platform: "linux", arch, electronVersion: require("electron/package.json").version, overwrite: true, prune: true,
  asar: false,
  ignore: [...PACKAGE_IGNORE],
});
const app = resolve(packaged), resources = join(app, "resources"), root = join(resources, "app");
for (const path of ["LICENSE.md", "dist/THIRD_PARTY_NOTICES.md", "dist/cli.mjs"]) await access(join(root, path));
await access(join(root, "dist", "moguri"), constants.X_OK);
const node = join(root, "node_modules", "node", "bin", "node"), pinnedNode = `v${(await readFile(".node-version", "utf8")).trim()}`;
const bundledNode = execFileSync(node, ["--version"], { encoding: "utf8" }).trim();
if (bundledNode !== pinnedNode) throw new Error(`The bundled Node runtime is ${bundledNode}, not the pinned ${pinnedNode}.`);
// The app names these two folders to the service itself (apps/desktop/src/main.ts): D86 phone client and D89 ask Moguri reference.
await cp(phoneClient, join(resources, "moguri-phone"), { recursive: true, dereference: true });
await access(join(resources, "moguri-phone", "index.html"));
await cp("dist/moguri-reference", join(resources, "moguri-reference"), { recursive: true, dereference: true });
await access(join(resources, "moguri-reference", "VERSION"));
const cli = execFileSync(join(root, "dist", "moguri"), ["about"], { encoding: "utf8", env: { PATH: "/usr/bin:/bin" } }).trim();
const tui = require("@moguri-dev/tui/package.json").version;
if (!cli.split(/\s+/).join(" ").includes(` @moguri-dev/tui ${tui} `)) throw new Error(`The packaged moguri command reported "${cli}", not the pinned @moguri-dev/tui ${tui}.`);

const { default: sharp } = await import("sharp");
const icons = join(work, `icons-${arch}`);
await rm(icons, { recursive: true, force: true });
for (const size of ICON_SIZES) {
  const directory = join(icons, "hicolor", `${size}x${size}`, "apps");
  await mkdir(directory, { recursive: true });
  await sharp("dist/branding/moguri.png").resize(size, size).png().toFile(join(directory, "moguri.png"));
}

/** A package root with the app under its install path, plus the menu entry and icons under usr/share. */
async function stage(name, exec) {
  const staging = join(work, name);
  await rm(staging, { recursive: true, force: true });
  await mkdir(join(staging, dirname(INSTALL_ROOT)), { recursive: true });
  run("cp", ["-a", app, join(staging, INSTALL_ROOT)]);
  await mkdir(join(staging, "usr", "share", "applications"), { recursive: true });
  await writeFile(join(staging, "usr", "share", "applications", "moguri.desktop"), desktopEntry({ exec, description }), { mode: 0o644 });
  await cp(icons, join(staging, "usr", "share", "icons"), { recursive: true });
  return staging;
}

// The packager's folder is private to the builder and the build user's umask may allow group writes; an installed app is neither.
const publicModes = (staging) => run("chmod", ["-R", "u+rwX,go+rX,go-w", staging]);

const built = [];
if (formats.includes("deb")) {
  const staging = await stage(`deb-${arch}`, `${INSTALL_ROOT}/Moguri`);
  await mkdir(join(staging, "usr", "bin"), { recursive: true });
  await symlink(`${INSTALL_ROOT}/resources/app/dist/moguri`, join(staging, "usr", "bin", "moguri"));
  await symlink(`${INSTALL_ROOT}/Moguri`, join(staging, "usr", "bin", "moguri-desktop"));
  await mkdir(join(staging, "usr", "share", "doc", "moguri"), { recursive: true });
  await copyFile("LICENSE.md", join(staging, "usr", "share", "doc", "moguri", "copyright"));
  const installedKiB = Number(execFileSync("du", ["-sk", staging], { encoding: "utf8" }).split("\t")[0]);
  await mkdir(join(staging, "DEBIAN"), { mode: 0o755 });
  await writeFile(join(staging, "DEBIAN", "control"), debControl({ version, arch, installedKiB, description }), { mode: 0o644 });
  publicModes(staging);
  // dpkg-deb --root-owner-group records root as the owner, which makes this the setuid sandbox helper Chromium expects.
  await chmod(join(staging, INSTALL_ROOT, "chrome-sandbox"), 0o4755);
  const deb = join(output, names.deb);
  await rm(deb, { force: true });
  run("dpkg-deb", ["--root-owner-group", "-Zxz", "--build", staging, deb]);
  await rm(staging, { recursive: true, force: true });
  built.push(deb);
}
if (formats.includes("appimage")) {
  const target = LINUX_ARCHES[arch].appImage, expected = APPIMAGE_RUNTIME.sha256[target];
  const runtime = values["appimage-runtime"] ? resolve(values["appimage-runtime"]) : join(work, `appimage-runtime-${target}`);
  if (!values["appimage-runtime"]) {
    const url = appImageRuntimeUrl(arch);
    const response = await fetch(url).catch((error) => { throw new Error(`Downloading the AppImage runtime from ${url} failed: ${error.cause?.message ?? error.message}. Run this again, or pass --appimage-runtime with a local copy.`, { cause: error }); });
    if (!response.ok) throw new Error(`Downloading the AppImage runtime failed: ${response.status} ${response.statusText} from ${response.url}. Pass --appimage-runtime with a local copy.`);
    await writeFile(runtime, Buffer.from(await response.arrayBuffer()), { mode: 0o644 });
  }
  const actual = await digest(runtime, "sha256");
  if (actual !== expected) throw new Error(`The AppImage runtime at ${runtime} has SHA-256 ${actual}, not the pinned ${expected}. Nothing was packaged from it.`);
  const staging = await stage(`Moguri-${arch}.AppDir`, "AppRun");
  await writeFile(join(staging, "AppRun"), appRun(), { mode: 0o755 });
  await copyFile(join(staging, "usr", "share", "applications", "moguri.desktop"), join(staging, "moguri.desktop"));
  await copyFile(join(icons, "hicolor", "256x256", "apps", "moguri.png"), join(staging, "moguri.png"));
  await symlink("moguri.png", join(staging, ".DirIcon"));
  publicModes(staging);
  const squashfs = join(work, `Moguri-${arch}.squashfs`), appImage = join(output, names.appImage);
  await rm(squashfs, { force: true }); await rm(appImage, { force: true });
  run("mksquashfs", [staging, squashfs, "-root-owned", "-noappend", "-comp", "zstd", "-no-progress"], { stdio: ["ignore", "ignore", "inherit"] });
  // An AppImage is the runtime followed by the file system image.
  run("sh", ["-c", 'cat -- "$1" "$2" > "$3"', "sh", runtime, squashfs, appImage]);
  await chmod(appImage, 0o755);
  await rm(squashfs, { force: true }); await rm(staging, { recursive: true, force: true });
  built.push(appImage);
}

// Every package of this version and architecture, so building one format later keeps the other one listed.
const sums = [], files = {};
for (const name of [names.deb, names.appImage]) {
  const path = join(output, name), size = await lstat(path).then((metadata) => metadata.size, () => null);
  if (size === 0) throw new Error(`${path} is empty.`);
  if (size === null) continue;
  sums.push(`${await digest(path, "sha256")}  ${name}`); files[name] = { bytes: size, sha512: await digest(path, "sha512") };
}
await writeFile(join(output, names.sums), `${sums.join("\n")}\n`, { mode: 0o644 });
// The updater needs both packages in one manifest, so a build of a single format leaves none rather than an old one.
await rm(join(output, names.manifest), { force: true });
if (Object.keys(files).length === 2) await writeFile(join(output, names.manifest), `${JSON.stringify(linuxUpdateManifest({ version, arch, files }), null, 2)}\n`, { mode: 0o644 });
console.log(`Linux app folder: ${app}\n${built.join("\n")}\nSHA-256 sums: ${join(output, names.sums)}\nUnsigned packages. The checksums show integrity, not who built them.`);
