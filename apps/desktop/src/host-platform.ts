import { shortcutLabel } from "@moguri-dev/sdk";

/** The operating systems the desktop app is built for. Anything else gets the generic wording and no native extras. */
export type HostKind = "mac" | "linux" | "windows" | "other";
const KINDS: Readonly<Record<string, HostKind>> = { darwin: "mac", linux: "linux", win32: "windows" };
export const hostKind = (platform: string): HostKind => KINDS[platform] ?? "other";

/** How a Linux build was installed, which decides how it updates and whether its files stay in place. */
export type LinuxPackage = "deb" | "appimage" | "directory";

/** Words that name the machine and its desktop. The macOS column is the original wording and must not change. */
export interface HostWords {
  thisComputer: string; ThisComputer: string; yourComputer: string; newComputer: string;
  tray: string; trayAdjective: string;
  fileManager: string; showInFileManager: string;
  /** A made-up folder that shows how full paths are written here. */
  exampleFolder: string;
  trash: string;
  keychain: string;
  terminal: string;
  primaryKey: string; primaryKeys: string; sendKeys: string;
  matchSystem: string; osUser: string; shellProfile: string;
}
const MAC: HostWords = {
  thisComputer: "this Mac", ThisComputer: "This Mac", yourComputer: "your Mac", newComputer: "a new Mac",
  tray: "menu bar", trayAdjective: "menu-bar",
  fileManager: "Finder", showInFileManager: "Show in Finder",
  exampleFolder: "/path/to",
  trash: "Trash",
  keychain: "keychain",
  terminal: "Terminal",
  primaryKey: "Cmd/Ctrl", primaryKeys: "Cmd or Ctrl", sendKeys: "⌘↵",
  matchSystem: "Match macOS", osUser: "your macOS user", shellProfile: "~/.zshrc",
};
const GENERIC: HostWords = {
  thisComputer: "this computer", ThisComputer: "This computer", yourComputer: "your computer", newComputer: "a new computer",
  tray: "system tray", trayAdjective: "tray",
  fileManager: "your file manager", showInFileManager: "Show in file manager",
  exampleFolder: "/path/to",
  trash: "Trash",
  keychain: "keyring",
  terminal: "a terminal",
  primaryKey: "Ctrl", primaryKeys: "Ctrl", sendKeys: "Ctrl+↵",
  matchSystem: "Match system", osUser: "your user", shellProfile: "your shell's startup file, such as ~/.bashrc",
};
const WINDOWS: HostWords = {
  thisComputer: "this PC", ThisComputer: "This PC", yourComputer: "your PC", newComputer: "a new PC",
  tray: "notification area", trayAdjective: "notification-area",
  fileManager: "File Explorer", showInFileManager: "Show in File Explorer",
  exampleFolder: "C:\\path\\to",
  trash: "Recycle Bin",
  keychain: "Credential Manager",
  terminal: "PowerShell",
  primaryKey: "Ctrl", primaryKeys: "Ctrl", sendKeys: "Ctrl+↵",
  matchSystem: "Match Windows", osUser: "your Windows user", shellProfile: "your user PATH",
};
const WORDS: Readonly<Record<HostKind, HostWords>> = { mac: MAC, linux: GENERIC, windows: WINDOWS, other: GENERIC };
export const hostWords = (platform: string): HostWords => WORDS[hostKind(platform)];

/** Settings are listed and addressed by their macOS name on every host, so one settings link works everywhere (D94). */
export const listedSettingName = (shown: string, platform: string): string => shown.replaceAll(hostWords(platform).tray, MAC.tray);
/** The name this host shows for a listed setting. */
export const shownSettingName = (listed: string, platform: string): string => listed.replaceAll(MAC.tray, hostWords(platform).tray);

/** The SDK names the primary modifier "Cmd/Ctrl" for every client. Off macOS only Ctrl exists, and the Command key is Super or the Windows key. */
export function hostShortcutLabel(value: string, platform: string): string {
  const label = shortcutLabel(value);
  const kind = hostKind(platform);
  if (kind === "mac") return label;
  return label.split("+").map((part) => part === "Cmd/Ctrl" ? "Ctrl" : part === "Cmd" ? kind === "windows" ? "Win" : "Super" : part).join("+");
}

/**
 * Which Linux package this app runs from. An AppImage sets APPIMAGE and runs from APPDIR, a mount that goes away when the app
 * exits. APPIMAGE alone can come from the terminal that started this app. The .deb installs under /opt/Moguri; anything else is
 * an unpacked folder.
 */
export function linuxPackage(appPath: string, env: NodeJS.ProcessEnv): LinuxPackage {
  if (env.APPIMAGE && env.APPDIR && appPath.startsWith(`${env.APPDIR}/`)) return "appimage";
  return appPath.startsWith("/opt/Moguri/") ? "deb" : "directory";
}

/** Electron window chrome. macOS keeps its inset traffic lights; other systems use the window manager's own frame. */
export function windowChrome(platform: string): { titleBarStyle?: "hiddenInset"; autoHideMenuBar?: true; useContentSize?: true } {
  const kind = hostKind(platform);
  if (kind === "mac") return { titleBarStyle: "hiddenInset" };
  // Window sizes are the page's sizes, as on macOS, where no frame takes part of them.
  return kind === "windows" ? { autoHideMenuBar: true, useContentSize: true } : { autoHideMenuBar: true };
}

/**
 * Whether a window that is never shown still paints. An unmapped X11 or Wayland window does not, so hidden test windows
 * are shown on Linux and the suite runs under a virtual display such as Xvfb.
 */
export const paintsWhileHidden = (platform: string): boolean => hostKind(platform) === "mac";
