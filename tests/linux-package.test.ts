import assert from "node:assert/strict";
import test from "node:test";
import { linuxPackage } from "../apps/desktop/src/host-platform.ts";
import { LINUX_LOCAL_SDK, linuxLocalRuntime } from "../scripts/linux-support.mjs";
import { APPIMAGE_RUNTIME, appImageRuntimeUrl, appRun, DEB_DEPENDS, debControl, debVersion, desktopEntry, INSTALL_ROOT, linuxPackageNames } from "../scripts/linux-package-files.mjs";

test("Linux package names carry the version and Node's architecture name, and other architectures are refused", () => {
  assert.deepEqual(linuxPackageNames("1.2.3", "x64"), { deb: "Moguri-1.2.3-linux-x64.deb", appImage: "Moguri-1.2.3-linux-x64.AppImage", sums: "Moguri-1.2.3-linux-x64.SHA256SUMS",
    manifest: "Moguri-1.2.3-linux-x64.manifest.json", attestation: "Moguri-1.2.3-linux-x64.sigstore.json" });
  assert.equal(linuxPackageNames("1.2.3-beta.1", "arm64").deb, "Moguri-1.2.3-beta.1-linux-arm64.deb");
  assert.throws(() => linuxPackageNames("1.2.3", "ia32"), /x64 and arm64/);
});

test("the .deb control file orders prereleases before their release and names real dependencies", () => {
  assert.equal(debVersion("1.2.3"), "1.2.3"); assert.equal(debVersion("1.2.3-beta.1"), "1.2.3~beta.1");
  const control = debControl({ version: "1.2.3-beta.1", arch: "x64", installedKiB: 512_000, description: "A generated description" });
  assert.match(control, /^Package: moguri\nVersion: 1\.2\.3~beta\.1\nArchitecture: amd64\n/);
  assert.match(control, /\nInstalled-Size: 512000\n/); assert.match(control, /\nDescription: A generated description\n /);
  assert.match(control, /\nDepends: .*libgtk-3-0.*libnss3.*xdg-utils\n/);
  // Ubuntu 24.04 has several providers of the name libasound2, and apt may pick one that plays nothing.
  assert.match(control, /\nDepends: libasound2t64 \| libasound2, /);
  for (const library of ["libatomic1", "libgcc-s1", "libstdc++6", "libudev1"]) assert.ok(DEB_DEPENDS.includes(library), library);
  assert.match(control, /\nRecommends: git, ripgrep, gnome-keyring \| kwalletmanager \| keepassxc/);
  assert.ok(control.endsWith("\n")); assert.doesNotMatch(control, /\n\n/);
  assert.match(debControl({ version: "1.2.3", arch: "arm64", installedKiB: 1, description: "Generated" }), /\nArchitecture: arm64\n/);
  assert.throws(() => debControl({ version: "1.2.3", arch: "x64", installedKiB: 0, description: "Generated" }), /installed size/);
  assert.throws(() => debControl({ version: "1.2.3", arch: "x64", installedKiB: 1, description: "Two\nlines" }), /one line/);
});

test("the menu entry starts the installed app and the app recognizes the .deb install path", () => {
  const entry = desktopEntry({ exec: `${INSTALL_ROOT}/Moguri`, description: "A generated description" });
  assert.match(entry, /^\[Desktop Entry\]\nType=Application\nName=Moguri\n/);
  assert.match(entry, /\nExec=\/opt\/Moguri\/Moguri\n/); assert.match(entry, /\nIcon=moguri\n/); assert.match(entry, /\nStartupWMClass=moguri\n/);
  assert.equal(linuxPackage(`${INSTALL_ROOT}/resources/app`, {}), "deb");
});

test("the AppImage entry point never turns the sandbox off and its runtime is pinned by digest", () => {
  const script = appRun();
  assert.doesNotMatch(script, /no-sandbox/);
  assert.match(script, /unshare -Ur true/); assert.match(script, /Install the \.deb package instead/);
  assert.match(script, /exec "\$app\/resources\/app\/dist\/moguri" "\$@"/); assert.match(script, /exec "\$app\/Moguri" "\$@"\n$/);
  assert.equal(appImageRuntimeUrl("arm64"), `https://github.com/AppImage/type2-runtime/releases/download/${APPIMAGE_RUNTIME.release}/runtime-aarch64`);
  for (const digest of Object.values(APPIMAGE_RUNTIME.sha256)) assert.match(digest, /^[0-9a-f]{64}$/);
});

test("one switch decides what needs the SDK's Linux Local runtime", () => {
  assert.equal(linuxLocalRuntime({ required: null, installed: "9.9.9", env: {} }), false);
  assert.equal(linuxLocalRuntime({ required: "0.36.0", installed: "0.35.1", env: {} }), false);
  assert.equal(linuxLocalRuntime({ required: "0.36.0", installed: "0.36.0", env: {} }), true);
  assert.equal(linuxLocalRuntime({ required: "0.36.0", installed: "0.37.2", env: {} }), true);
  assert.equal(linuxLocalRuntime({ required: null, installed: "0.35.1", env: { MOGURI_LINUX_LOCAL_RUNTIME: "1" } }), true);
  assert.equal(linuxLocalRuntime({ required: null, installed: "0.35.1", env: { MOGURI_LINUX_LOCAL_RUNTIME: "0" } }), false);
  assert.ok(LINUX_LOCAL_SDK === null || /^\d+\.\d+\.\d+/.test(LINUX_LOCAL_SDK));
});
