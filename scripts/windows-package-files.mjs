// The names and values the Windows installer is made from. No file system or process access, so they are tested on any host.
import { APP_USER_MODEL_ID, TOAST_ACTIVATOR_CLSID } from "../apps/desktop/src/windows-app.ts";

/** Node's name for the only architecture Windows packages are built for. */
export const WINDOWS_ARCH = "x64";

export function windowsPackageNames(version) {
  const base = `Moguri-${version}-windows-${WINDOWS_ARCH}`;
  return { installer: `${base}.exe`, sums: `${base}.SHA256SUMS`, attestation: `${base}.sigstore.json` };
}
/** Every Windows file a release carries. There is no updater manifest, because Moguri does not update itself on Windows. */
export const windowsAssetNames = (version) => Object.values(windowsPackageNames(version));

/** Windows file versions are four numbers, so 1.2.3-beta.1 becomes 1.2.3.0. */
export function windowsFileVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-|$)/.exec(version);
  if (!match) throw new Error(`"${version}" is not a version Windows files can carry.`);
  return `${match[1]}.${match[2]}.${match[3]}.0`;
}

/**
 * The installer puts Moguri under C:\Users\<name>\AppData\Local\Programs\Moguri and Windows limits a path to 259 characters unless a policy
 * allows more, so no file may lie deeper than this inside the app. It leaves room for a user name of 20 characters, the longest Windows accepts.
 */
export const LONGEST_INSTALLED_PATH = 259 - "C:\\Users\\".length - 20 - "\\AppData\\Local\\Programs\\Moguri\\".length;

/** The values scripts/windows-installer.iss reads, as Inno Setup's /D options. */
export function installerDefinitions({ version, source, output, icon }) {
  const values = {
    AppVersion: version, FileVersion: windowsFileVersion(version), SourceFolder: source, OutputFolder: output, IconFile: icon,
    OutputName: windowsPackageNames(version).installer.replace(/\.exe$/, ""), AppUserModelID: APP_USER_MODEL_ID, ToastActivatorCLSID: TOAST_ACTIVATOR_CLSID.slice(1, -1),
  };
  return Object.entries(values).map(([name, value]) => `/D${name}=${value}`);
}
