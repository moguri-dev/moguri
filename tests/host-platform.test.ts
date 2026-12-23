import assert from "node:assert/strict";
import test from "node:test";
import { joinHostPath, localPath } from "../apps/desktop/src/local-path.ts";
import { hostKind, hostShortcutLabel, hostWords, linuxPackage, paintsWhileHidden, windowChrome, listedSettingName, shownSettingName } from "../apps/desktop/src/host-platform.ts";

test("macOS keeps its original words and other hosts never name a Mac, Finder, the menu bar or a keychain", () => {
  const mac = hostWords("darwin");
  assert.deepEqual([mac.thisComputer, mac.tray, mac.fileManager, mac.keychain, mac.primaryKey, mac.sendKeys, mac.matchSystem, mac.shellProfile],
    ["this Mac", "menu bar", "Finder", "keychain", "Cmd/Ctrl", "⌘↵", "Match macOS", "~/.zshrc"]);
  for (const platform of ["linux", "win32"]) {
    const text = Object.values(hostWords(platform)).join("\n");
    assert.doesNotMatch(text, /Mac|Finder|menu.bar|keychain|Cmd|⌘|zshrc/);
  }
  assert.deepEqual([hostKind("darwin"), hostKind("linux"), hostKind("win32"), hostKind("freebsd")], ["mac", "linux", "windows", "other"]);
});

test("Windows uses its own names and never Linux's keyring, file manager or Trash", () => {
  const windows = hostWords("win32");
  assert.deepEqual([windows.thisComputer, windows.tray, windows.fileManager, windows.trash, windows.keychain, windows.terminal, windows.primaryKey],
    ["this PC", "notification area", "File Explorer", "Recycle Bin", "Credential Manager", "PowerShell", "Ctrl"]);
  assert.doesNotMatch(Object.values(windows).join("\n"), /keyring|system tray|file manager|Trash|bashrc/);
  assert.equal(hostWords("linux").trash, "Trash"); assert.equal(hostWords("freebsd"), hostWords("linux"));
});

test("typed paths expand and join the way the computer they belong to writes them", () => {
  assert.equal(localPath("~/work/app", "/Users/generated"), "/Users/generated/work/app");
  assert.equal(localPath("~\\work", "/Users/generated"), "~\\work", "a backslash is an ordinary character on macOS and Linux");
  assert.equal(localPath("~/work/app", "C:\\Users\\generated"), "C:\\Users\\generated\\work\\app");
  assert.equal(localPath("~\\work", "C:\\Users\\generated\\"), "C:\\Users\\generated\\work");
  assert.equal(localPath('"D:\\Generated folder\\app"', "C:\\Users\\generated"), "D:\\Generated folder\\app");
  assert.equal(joinHostPath("/srv/repo/", "docs/plan.md"), "/srv/repo/docs/plan.md");
  assert.equal(joinHostPath("C:\\repo", "docs/plan.md"), "C:\\repo\\docs\\plan.md");
});

test("shortcut labels show Ctrl, and Super or Win, off macOS and stay unchanged on macOS", () => {
  assert.equal(hostShortcutLabel("Primary+Shift+KeyO", "win32"), "Ctrl+Shift+O");
  assert.equal(hostShortcutLabel("Meta+Alt+KeyK", "win32"), "Win+Alt+K");
  assert.equal(hostShortcutLabel("Primary+Shift+KeyO", "darwin"), "Cmd/Ctrl+Shift+O");
  assert.equal(hostShortcutLabel("Primary+Shift+KeyO", "linux"), "Ctrl+Shift+O");
  assert.equal(hostShortcutLabel("Meta+Alt+KeyK", "linux"), "Super+Alt+K");
  assert.equal(hostShortcutLabel("Control+Space", "linux"), "Ctrl+Space");
  assert.equal(hostShortcutLabel("none", "linux"), "Not assigned");
});

test("a Linux build knows its package, and another app's APPIMAGE does not count", () => {
  const env = { APPIMAGE: "/home/generated/Moguri.AppImage", APPDIR: "/tmp/.mount_MoguriAbC" };
  assert.equal(linuxPackage("/opt/Moguri/resources/app", {}), "deb");
  assert.equal(linuxPackage("/tmp/.mount_MoguriAbC/opt/Moguri/resources/app", env), "appimage");
  assert.equal(linuxPackage("/opt/Moguri/resources/app", env), "deb", "a .deb started from a terminal inside an AppImage");
  assert.equal(linuxPackage("/home/generated/Moguri-linux-x64/resources/app", {}), "directory");
});

test("only macOS hides the title bar behind inset traffic lights", () => {
  assert.deepEqual(windowChrome("darwin"), { titleBarStyle: "hiddenInset" });
  assert.deepEqual(windowChrome("linux"), { autoHideMenuBar: true });
  assert.deepEqual(windowChrome("win32"), { autoHideMenuBar: true, useContentSize: true });
});

test("a hidden test window stays unmapped only where it still paints", () => {
  assert.equal(paintsWhileHidden("darwin"), true);
  assert.equal(paintsWhileHidden("linux"), false); assert.equal(paintsWhileHidden("win32"), false);
});

test("a setting keeps one address on every host while its shown name follows the host", () => {
  const listed = "Show Moguri in the menu bar", linux = "Show Moguri in the system tray";
  assert.equal(shownSettingName(listed, "darwin"), listed); assert.equal(listedSettingName(listed, "darwin"), listed);
  assert.equal(shownSettingName(listed, "linux"), linux); assert.equal(listedSettingName(linux, "linux"), listed);
  assert.equal(listedSettingName("Color palette", "linux"), "Color palette");
  assert.equal(shownSettingName(listed, "win32"), "Show Moguri in the notification area"); assert.equal(listedSettingName("Show Moguri in the notification area", "win32"), listed);
});
