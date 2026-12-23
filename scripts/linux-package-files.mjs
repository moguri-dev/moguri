// The text and names every Linux package is made from. No file system or process access, so they are tested on any host.

/** Node's architecture name, then what dpkg and the AppImage runtime call the same machine. */
export const LINUX_ARCHES = Object.freeze({ x64: { deb: "amd64", appImage: "x86_64" }, arm64: { deb: "arm64", appImage: "aarch64" } });

/** Where the .deb installs. apps/desktop/src/host-platform.ts recognizes a .deb install by this path. */
export const INSTALL_ROOT = "/opt/Moguri";

/**
 * The AppImage runtime (https://github.com/AppImage/type2-runtime), pinned by release and SHA-256. It is static and
 * mounts with its own FUSE 3 code, so an AppImage needs fusermount3 on the host but not libfuse2.
 */
export const APPIMAGE_RUNTIME = Object.freeze({
  release: "20251108",
  sha256: Object.freeze({
    x86_64: "2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d",
    aarch64: "00cbdfcf917cc6c0ff6d3347d59e0ca1f7f45a6df1a428a0d6d8a78664d87444",
  }),
});
export const appImageRuntimeUrl = (arch) => `https://github.com/AppImage/type2-runtime/releases/download/${APPIMAGE_RUNTIME.release}/runtime-${LINUX_ARCHES[arch].appImage}`;

export function linuxPackageNames(version, arch) {
  if (!LINUX_ARCHES[arch]) throw new Error(`Linux packages are built for ${Object.keys(LINUX_ARCHES).join(" and ")}, not ${arch}.`);
  const base = `Moguri-${version}-linux-${arch}`;
  return { deb: `${base}.deb`, appImage: `${base}.AppImage`, sums: `${base}.SHA256SUMS`, manifest: `${base}.manifest.json`, attestation: `${base}.sigstore.json` };
}

/**
 * What the updater reads for one architecture: the exact size and SHA-512 of its two packages. The shape is LinuxUpdateManifestSchema
 * in moguri-sdk's packages/protocol/src/application-updates.ts. `files` maps each package name to { bytes, sha512 }.
 */
export function linuxUpdateManifest({ version, arch, files }) {
  const names = linuxPackageNames(version, arch), entry = (name) => ({ name, bytes: files[name].bytes, sha512: files[name].sha512 });
  return { schemaVersion: 1, platform: "linux", repository: "moguri-dev/moguri", version, arch, appId: "dev.moguri.app", packages: { appimage: entry(names.appImage), deb: entry(names.deb) } };
}

/** Every Linux file a release carries: both architectures' packages, checksum files, updater manifests and build attestations. */
export const linuxAssetNames = (version) => Object.keys(LINUX_ARCHES).flatMap((arch) => Object.values(linuxPackageNames(version, arch)));

/** dpkg sorts "~" before everything, so 1.2.3-beta.1 becomes 1.2.3~beta.1 and stays older than 1.2.3. */
export const debVersion = (version) => version.replace("-", "~");

/**
 * Shared libraries Electron and the bundled Node load, by their Debian 12 names. Ubuntu 24.04's renamed t64 packages provide the same
 * names; libasound2 has other providers there too, so its real package comes first.
 */
export const DEB_DEPENDS = Object.freeze([
  "libasound2t64 | libasound2", "libatk-bridge2.0-0", "libatk1.0-0", "libatomic1", "libatspi2.0-0", "libc6", "libcairo2", "libcups2", "libdbus-1-3", "libdrm2", "libexpat1",
  "libgbm1", "libgcc-s1", "libglib2.0-0", "libgtk-3-0", "libnspr4", "libnss3", "libpango-1.0-0", "libstdc++6", "libudev1", "libx11-6", "libxcb1", "libxcomposite1", "libxdamage1",
  "libxext6", "libxfixes3", "libxkbcommon0", "libxrandr2", "xdg-utils",
]);
/** What Moguri needs to be useful but can start without: Git and rg for sessions, a Secret Service keyring, notifications, a tray. */
export const DEB_RECOMMENDS = Object.freeze(["git", "ripgrep", "gnome-keyring | kwalletmanager | keepassxc", "libnotify4", "libayatana-appindicator3-1", "openssh-client"]);
export const DEB_SUGGESTS = Object.freeze(["wl-clipboard | xclip | xsel"]);

export function debControl({ version, arch, installedKiB, description }) {
  if (!Number.isSafeInteger(installedKiB) || installedKiB <= 0) throw new Error("The .deb needs its installed size in KiB.");
  if (/[\r\n]/.test(description)) throw new Error("The .deb description must be one line.");
  return [
    "Package: moguri",
    `Version: ${debVersion(version)}`,
    `Architecture: ${LINUX_ARCHES[arch].deb}`,
    "Maintainer: Moguri maintainers <security@mb-consulting.dev>",
    `Installed-Size: ${installedKiB}`,
    `Depends: ${DEB_DEPENDS.join(", ")}`,
    `Recommends: ${DEB_RECOMMENDS.join(", ")}`,
    `Suggests: ${DEB_SUGGESTS.join(", ")}`,
    "Section: devel",
    "Priority: optional",
    "Homepage: https://github.com/moguri-dev/moguri",
    `Description: ${description}`,
    " Moguri runs AI coding agents in sessions on this computer. This package installs",
    " the desktop app, the moguri command for terminals and the Node.js runtime both use.",
    "",
  ].join("\n");
}

/** `exec` is the absolute program for the .deb and the bare name AppRun for the AppImage. */
export function desktopEntry({ exec, description }) {
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Moguri",
    "GenericName=AI coding workspace",
    `Comment=${description}`,
    `Exec=${exec}`,
    "Icon=moguri",
    "Terminal=false",
    "Categories=Development;IDE;",
    "StartupWMClass=moguri",
    "StartupNotify=true",
    "",
  ].join("\n");
}

/**
 * The AppImage entry point. Chromium's setuid helper cannot work from an AppImage mount, so its sandbox needs unprivileged
 * user namespaces. When the host forbids them the app would abort with an internal error; this says what to do instead and
 * never turns the sandbox off. `Moguri.AppImage moguri ...` runs the bundled command line.
 */
export function appRun() {
  return `#!/bin/sh
here=$(CDPATH= cd -P -- "$(dirname -- "$0")" && pwd -P) || exit 1
app=$here${INSTALL_ROOT}
if [ "\${1:-}" = "moguri" ]; then shift; exec "$app/resources/app/dist/moguri" "$@"; fi
if [ ! -u "$app/chrome-sandbox" ] && [ -z "\${MOGURI_SKIP_SANDBOX_CHECK:-}" ] && command -v unshare >/dev/null 2>&1 && ! unshare -Ur true >/dev/null 2>&1; then
  printf '%s\\n' "Moguri: this system does not let applications create user namespaces, which the browser sandbox of an AppImage needs." >&2
  printf '%s\\n' "Install the .deb package instead, or allow user namespaces for this file (Ubuntu 24.04 and later: an AppArmor profile)." >&2
  printf '%s\\n' "See https://github.com/moguri-dev/moguri/blob/main/docs/installation.md#linux. Moguri never runs without its sandbox." >&2
  exit 1
fi
exec "$app/Moguri" "$@"
`;
}

/** Sizes of the hicolor theme icons the packages install. */
export const ICON_SIZES = Object.freeze([16, 24, 32, 48, 64, 128, 256, 512]);
