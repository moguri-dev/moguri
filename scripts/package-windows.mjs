// Packages the built desktop app for Windows x64: an unpacked folder and one installer with its SHA-256 sum. The installer is made by
// Inno Setup 6, which GitHub's Windows runners have; elsewhere install it from https://jrsoftware.org/isdl.php.
import { execFileSync } from "node:child_process";
import { access, cp, lstat, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { nodeRuntimeModule } from "../apps/desktop/src/node-runtime.ts";
import { PACKAGE_IGNORE } from "./package-files.mjs";
import { fileDigest } from "./release/assets.mjs";
import { installerDefinitions, LONGEST_INSTALLED_PATH, WINDOWS_ARCH, windowsPackageNames } from "./windows-package-files.mjs";
import "./plist-compat.mjs";

if (process.platform !== "win32" || process.arch !== WINDOWS_ARCH) throw new Error(`Windows packages are built on Windows ${WINDOWS_ARCH}, not on ${process.platform} ${process.arch}.`);
const { values } = parseArgs({ options: { "inno-setup": { type: "string" } } });
const require = createRequire(import.meta.url);
const { version, description } = require("../package.json"), names = windowsPackageNames(version);
const output = resolve("release"), work = join(output, "builds.noindex", version), icon = resolve("dist/branding/moguri.ico");

const compiler = values["inno-setup"] ? resolve(values["inno-setup"]) :
  [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Programs")].filter(Boolean).map((base) => join(base, "Inno Setup 6", "ISCC.exe"))
    .find((path) => { try { execFileSync(path, ["/?"], { stdio: "ignore", windowsHide: true }); return true; } catch (error) { return error.code !== "ENOENT"; } });
if (!compiler) throw new Error("Inno Setup 6 is missing. Install it from https://jrsoftware.org/isdl.php, or pass --inno-setup with the path of ISCC.exe.");

const phoneClient = resolve(require.resolve("@moguri-dev/mobile-client/package.json"), "../dist");
await access(join(phoneClient, "index.html")).catch(() => { throw new Error(`The phone client build is missing at ${phoneClient}. Run npm ci to install @moguri-dev/mobile-client.`); });
for (const path of ["dist/desktop/renderer/index.html", "dist/windows-bin/moguri.cmd", "dist/remove-from-path.mjs", icon]) await access(path).catch(() => { throw new Error(`${path} is missing. Run npm run build first.`); });
await mkdir(work, { recursive: true });

// Loaded here, not at the top: plist-compat.mjs must run before @electron/packager resolves its imports.
const { packager } = await import("@electron/packager");
const [packaged] = await packager({
  dir: ".", out: work, name: "Moguri", executableName: "Moguri",
  platform: "win32", arch: WINDOWS_ARCH, electronVersion: require("electron/package.json").version, overwrite: true, prune: true,
  asar: false, icon, ignore: [...PACKAGE_IGNORE],
  win32metadata: { CompanyName: "Moguri maintainers", FileDescription: "Moguri", ProductName: "Moguri", InternalName: "Moguri", OriginalFilename: "Moguri.exe", Comments: description },
});
const app = resolve(packaged), resources = join(app, "resources"), root = join(resources, "app");
for (const path of ["LICENSE.md", "dist/THIRD_PARTY_NOTICES.md", "dist/cli.mjs"]) await access(join(root, path));
const bundledNode = execFileSync(join(root, "node_modules", nodeRuntimeModule("win32")), ["--version"], { encoding: "utf8" }).trim(), pinnedNode = `v${(await readFile(".node-version", "utf8")).trim()}`;
if (bundledNode !== pinnedNode) throw new Error(`The bundled Node runtime is ${bundledNode}, not the pinned ${pinnedNode}.`);
// The service puts this folder on PATH for dependency installs, and Git Bash would start the package's placeholder instead of node.exe.
await rm(join(root, "node_modules", "node", "bin", "node"), { force: true });
// The app names these two folders to the service itself (apps/desktop/src/main.ts): D86 phone client and D89 ask Moguri reference.
await cp(phoneClient, join(resources, "moguri-phone"), { recursive: true, dereference: true });
await access(join(resources, "moguri-phone", "index.html"));
await cp("dist/moguri-reference", join(resources, "moguri-reference"), { recursive: true, dereference: true });
await access(join(resources, "moguri-reference", "VERSION"));
await cp("dist/windows-bin", join(app, "bin"), { recursive: true });
const cli = execFileSync(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", `"${join(app, "bin", "moguri.cmd")}" about`], { encoding: "utf8", windowsVerbatimArguments: true }).trim();
const tui = require("@moguri-dev/tui/package.json").version;
if (!cli.split(/\s+/).join(" ").includes(` @moguri-dev/tui ${tui} `)) throw new Error(`The packaged moguri command reported "${cli}", not the pinned @moguri-dev/tui ${tui}.`);

const files = (await readdir(app, { recursive: true, withFileTypes: true })).filter((entry) => !entry.isDirectory()).map((entry) => relative(app, join(entry.parentPath, entry.name)));
const npmPrograms = files.filter((path) => /(?:^|[\\/])node_modules[\\/]\.bin[\\/]/.test(path));
if (npmPrograms.length) throw new Error(`The package must not carry npm's command folder: ${npmPrograms.slice(0, 5).join(", ")}`);
const longest = files.reduce((left, right) => right.length > left.length ? right : left);
if (longest.length > LONGEST_INSTALLED_PATH) throw new Error(`${longest} is ${longest.length} characters long. Windows could not install it for every user name; the most is ${LONGEST_INSTALLED_PATH}.`);

const installer = join(output, names.installer);
await rm(installer, { force: true });
execFileSync(compiler, ["/Qp", ...installerDefinitions({ version, source: app, output, icon }), resolve("scripts/windows-installer.iss")], { stdio: ["ignore", "inherit", "inherit"] });
if ((await lstat(installer)).size === 0) throw new Error(`${installer} is empty.`);
await writeFile(join(output, names.sums), `${await fileDigest(installer, "sha256")}  ${names.installer}\n`);
console.log(`Windows app folder: ${app}\nLongest path in it: ${longest.length} of ${LONGEST_INSTALLED_PATH} characters\n${installer}\nSHA-256 sum: ${join(output, names.sums)}\nUnsigned installer. The checksum shows integrity, not who built it.`);
