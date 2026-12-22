import assert from "node:assert/strict";
import test from "node:test";
import { hostKind, hostShortcutLabel, hostWords, linuxPackage, linuxUpdateAdvice, paintsWhileHidden, windowChrome, listedSettingName, shownSettingName } from "../apps/desktop/src/host-platform.ts";

test("macOS keeps its original words and other hosts never name a Mac, Finder, the menu bar or a keychain", () => {
  const mac = hostWords("darwin");
  assert.deepEqual([mac.thisComputer, mac.tray, mac.fileManager, mac.keychain, mac.primaryKey, mac.sendKeys, mac.matchSystem, mac.shellProfile],
    ["this Mac", "menu bar", "Finder", "keychain", "Cmd/Ctrl", "⌘↵", "Match macOS", "~/.zshrc"]);
  for (const platform of ["linux", "win32"]) {
    const text = Object.values(hostWords(platform)).join("\n");
    assert.doesNotMatch(text, /Mac|Finder|menu.bar|keychain|Cmd|⌘|zshrc/);
  }
  assert.deepEqual([hostKind("darwin"), hostKind("linux"), hostKind("win32")], ["mac", "linux", "other"]);
});

test("shortcut labels show Ctrl and Super on Linux and stay unchanged on macOS", () => {
  assert.equal(hostShortcutLabel("Primary+Shift+KeyO", "darwin"), "Cmd/Ctrl+Shift+O");
  assert.equal(hostShortcutLabel("Primary+Shift+KeyO", "linux"), "Ctrl+Shift+O");
  assert.equal(hostShortcutLabel("Meta+Alt+KeyK", "linux"), "Super+Alt+K");
  assert.equal(hostShortcutLabel("Control+Space", "linux"), "Ctrl+Space");
  assert.equal(hostShortcutLabel("none", "linux"), "Not assigned");
});

test("a Linux build knows its package and says how that package is updated", () => {
  assert.equal(linuxPackage("/opt/Moguri/resources/app", {}), "deb");
  assert.equal(linuxPackage("/tmp/.mount_MoguriAbC/resources/app", { APPIMAGE: "/home/generated/Moguri.AppImage" }), "appimage");
  assert.equal(linuxPackage("/home/generated/Moguri-linux-x64/resources/app", {}), "directory");
  assert.match(linuxUpdateAdvice("deb"), /\.deb.*apt install/);
  assert.match(linuxUpdateAdvice("appimage"), /newer AppImage/);
  for (const kind of ["deb", "appimage", "directory"] as const) assert.match(linuxUpdateAdvice(kind), /does not update itself/);
});

test("only macOS hides the title bar behind inset traffic lights", () => {
  assert.deepEqual(windowChrome("darwin"), { titleBarStyle: "hiddenInset" });
  assert.deepEqual(windowChrome("linux"), { autoHideMenuBar: true });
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
});
