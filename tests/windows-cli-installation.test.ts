import assert from "node:assert/strict";
import test from "node:test";
import { changeUserPath, pathHas, pathWith, pathWithout, type UserPathStore, type UserPathValue } from "../apps/desktop/src/user-path.ts";
import { gitBashLauncher, windowsCommandLauncher } from "../apps/desktop/src/windows-cli-installation.ts";

const folder = "C:\\Users\\generated\\AppData\\Local\\Programs\\Moguri\\bin";
const env = { LocalAppData: "C:\\Users\\generated\\AppData\\Local" };

function memoryPath(value: UserPathValue | null): UserPathStore & { value: UserPathValue | null; writes: number } {
  return { value, writes: 0, read() { return this.value; }, async write(next) { this.value = next; this.writes++; } };
}

test("adding the command's folder keeps every existing character of PATH", () => {
  const existing = "%USERPROFILE%\\bin;C:\\Generated Tools;;\"C:\\Quoted; no\"";
  assert.equal(pathWith(existing, folder, env), `${existing};${folder}`);
  assert.equal(pathWith(`${existing};`, folder, env), `${existing};${folder}`);
  assert.equal(pathWith("", folder, env), folder);
  assert.equal(pathWithout(pathWith(existing, folder, env), folder, env), existing);
});

test("an entry counts as the same folder whatever its case, quotes, trailing separator or variables", () => {
  for (const entry of [folder, folder.toUpperCase(), `${folder}\\`, `"${folder}"`, folder.replaceAll("\\", "/"), "%LOCALAPPDATA%\\Programs\\Moguri\\bin"]) {
    const text = `C:\\first;${entry};C:\\last`;
    assert.equal(pathHas(text, folder, env), true, entry);
    assert.equal(pathWith(text, folder, env), text, entry);
    assert.equal(pathWithout(text, folder, env), "C:\\first;C:\\last", entry);
  }
  for (const other of [`${folder}2`, "C:\\Users\\generated\\AppData\\Local\\Programs\\Moguri", "%UNKNOWN%\\bin", ""]) assert.equal(pathHas(`C:\\first;${other}`, folder, env), false, other);
  assert.equal(pathHas("C:\\", "C:\\", env), true);
});

test("PATH is refused rather than cut off, and a folder PATH cannot hold is refused", () => {
  const long = "C:\\x;".repeat(6_550);
  assert.throws(() => pathWith(long, folder, env), /was not changed/);
  assert.equal(pathWith(long.slice(0, 32_000), folder, env).startsWith(long.slice(0, 32_000)), true);
  for (const name of ["C:\\a;b", "C:\\100%\\bin", "C:\\a\"b"]) assert.throws(() => pathWith("", name, env), /was not changed/);
});

test("a change keeps the registry type, writes once and never over an edit made meanwhile", async () => {
  for (const kind of ["string", "expandable"] as const) {
    const store = memoryPath({ text: "C:\\first", kind });
    await changeUserPath(store, (text) => pathWith(text, folder, env));
    assert.deepEqual(store.value, { text: `C:\\first;${folder}`, kind });
    await changeUserPath(store, (text) => pathWith(text, folder, env));
    assert.equal(store.writes, 1);
  }
  const absent = memoryPath(null);
  await changeUserPath(absent, (text) => pathWith(text, folder, env));
  assert.deepEqual(absent.value, { text: folder, kind: "expandable" });
  const edited = memoryPath({ text: "C:\\newer", kind: "expandable" });
  await assert.rejects(() => changeUserPath(edited, (text) => pathWithout(text, folder, env), { text: "C:\\older", kind: "expandable" }), /changed since/);
  assert.equal(edited.writes, 0);
});

test("both Windows launchers run the bundled Node, pass every argument on and fail clearly without it", () => {
  const batch = windowsCommandLauncher(), shell = gitBashLauncher();
  assert.equal(batch.replaceAll("\r\n", "").includes("\n"), false, "cmd.exe needs CRLF lines");
  assert.match(batch, /node\\bin\\node\.exe/); assert.match(batch, /%\*\r\n/); assert.match(batch, /exit \/b 127/);
  assert.equal(shell.includes("\r"), false); assert.match(shell, /^#!\/bin\/sh\n/); assert.match(shell, /"\$@"\n/); assert.match(shell, /exit 127/);
});
