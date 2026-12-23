// Installs the Windows installer for this user, runs the installed app with a Local session against a generated model, checks the moguri
// command and the user's PATH, installs again over the running service, uninstalls, and checks that the data stayed. It uses the real
// profile of the user who runs it, so it refuses to start where Moguri is installed or has data. Meant for a throwaway machine such as a CI runner.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { tsImport } from "tsx/esm/api";
// This checkout's SDK, not the installed copy: a native module this process loaded from the app folder would block the second installation.
import { MoguriSdk } from "@moguri-dev/sdk";
import { readConnection } from "@moguri-dev/sdk/node";
import { pathHas, pathWith, registryUserPath } from "../apps/desktop/src/user-path.ts";
import { APP_USER_MODEL_ID } from "../apps/desktop/src/windows-app.ts";
import { windowsPackageNames } from "./windows-package-files.mjs";

const { fixtureProvider } = await tsImport("../tests/fixture.ts", import.meta.url);
const run = promisify(execFile), sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const { version } = JSON.parse(await readFile("package.json", "utf8")), require = createRequire(import.meta.url), tui = require("@moguri-dev/tui/package.json").version;
if (process.platform !== "win32") throw new Error("This check runs on Windows only.");
const local = process.env.LOCALAPPDATA, installer = resolve("release", windowsPackageNames(version).installer);
const app = join(local, "Programs", "Moguri"), exe = join(app, "Moguri.exe"), bin = join(app, "bin"), state = join(local, "Moguri"), profile = join(process.env.APPDATA, "Moguri");
const uninstallKey = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${APP_USER_MODEL_ID}_is1`;
if (!existsSync(installer)) throw new Error(`${installer} is missing. Run npm run package:windows first.`);
for (const path of [app, state, profile]) if (existsSync(path)) throw new Error(`${path} exists. This check only runs for a user who never used Moguri, so it cannot touch real data.`);

const say = (text) => console.log(`- ${text}`);
async function eventually(what, seconds, probe) {
  const deadline = Date.now() + seconds * 1000;
  for (let last; ;) {
    try { const value = await probe(); if (value) return value; } catch (error) { last = error; }
    if (Date.now() >= deadline) throw new Error(`${what} did not happen within ${seconds} s.${last ? ` Last error: ${last.message}` : ""}`);
    await sleep(250);
  }
}
/** Processes whose program or command line contains `text`, except the query and this process. */
async function processesWith(text) {
  const query = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | Where-Object { ($_.CommandLine + ' ' + $_.ExecutablePath).Contains($env:GENERATED_TEXT) -and $_.ProcessId -ne $PID } | ForEach-Object { \"$($_.ProcessId) $($_.CommandLine)\" }";
  const { stdout } = await powershell(query, { GENERATED_TEXT: text });
  return stdout.split(/\r?\n/).filter(Boolean).map((line) => ({ pid: Number(line.split(" ", 1)[0]), command: line })).filter(({ pid }) => pid !== process.pid);
}
const powershell = (command, env = {}) => run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { env: { ...process.env, ...env }, windowsHide: true, timeout: 120_000 });
async function silently(program, args, what) {
  const log = join(temporary, `${what.replace(/\W+/g, "-")}.log`);
  try { await run(program, [...args, "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", `/LOG=${log}`], { timeout: 600_000 }); }
  catch (error) {
    const lines = existsSync(log) ? (await readFile(log, "utf8")).split(/\r?\n/).filter(Boolean) : ["It wrote no log."];
    const running = (await processesWith(app)).map(({ command }) => command);
    // Setup undoes a failed installation, which ends its log with thousands of deletions. The reason stands before them.
    const undoing = lines.findIndex((line) => /rolling back|Got EAbort/i.test(line)), until = undoing < 0 ? lines.length : undoing + 1;
    throw new Error([`${what} failed with ${error.code}.`, ...lines.filter((line) => line.includes("--quit")), ...lines.slice(Math.max(0, until - 30), until), "Still running from the app folder:", ...running].join("\n"), { cause: error });
  }
}

let child, output = "";
/** Starts the installed app and waits until its window shows a connected Local service. Returns a function that reads the page. */
async function start() {
  output = "";
  child = spawn(exe, ["--remote-debugging-port=0"], { stdio: ["ignore", "pipe", "pipe"], env: appEnvironment });
  child.stdout.on("data", (chunk) => { output += chunk; }); child.stderr.on("data", (chunk) => { output += chunk; });
  const started = child;
  const alive = () => { if (started.exitCode !== null) throw new Error(`The app exited with ${started.exitCode}.`); };
  const port = await eventually("The app's DevTools port", 90, () => { alive(); return output.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)?.[1]; });
  const target = await eventually("The Moguri page", 60, async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((entry) => entry.type === "page" && entry.url.startsWith("moguri://app")));
  const read = (expression) => evaluate(target, expression);
  await eventually("The Local service connection", 120, async () => { alive(); return await read(`document.querySelector(".app-shell")?.dataset.serviceStatus`) === "connected"; });
  return read;
}
async function evaluate(target, expression) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  try {
    await new Promise((done, fail) => { socket.addEventListener("open", done, { once: true }); socket.addEventListener("error", () => fail(new Error("The DevTools socket did not open.")), { once: true }); });
    return await new Promise((done, fail) => {
      socket.addEventListener("message", (event) => {
        const { result, error } = JSON.parse(String(event.data));
        if (error || result.exceptionDetails) fail(new Error(JSON.stringify(error ?? result.exceptionDetails))); else done(result.result.value);
      }, { once: true });
      setTimeout(() => fail(new Error("The window did not answer within 15 s.")), 15_000).unref();
      socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } }));
    });
  } finally { socket.close(); }
}
const quit = async () => {
  await run(exe, ["--quit"], { timeout: 120_000 });
  await eventually("The end of the app and its service", 30, async () => !(await processesWith(app)).length);
};

const temporary = await realpath(await mkdtemp(join(tmpdir(), "moguri-windows-package-"))), project = join(temporary, "project"), programs = join(temporary, "programs");
await mkdir(project); await mkdir(programs);
// Programs of Git for Windows do not show their arguments to Windows, so the waiting one is a copy with the ID in its name.
const wait = `generated-${randomUUID()}`, tree = `(${wait} 9999 &); (nohup ${wait} 9999 >/dev/null 2>&1 &); ${wait} 9999 & ${wait} 9999`;
const git = (await powershell("(Get-ItemProperty 'HKLM:\\SOFTWARE\\GitForWindows').InstallPath")).stdout.trim();
await copyFile(join(git, "usr", "bin", "sleep.exe"), join(programs, `${wait}.exe`));
const appEnvironment = { ...process.env, PATH: `${process.env.PATH};${programs}` };
const model = await fixtureProvider({ exposeModels: true, respond: (request) => {
  const index = request.messages.findLastIndex((message) => message.role === "user");
  const prompt = JSON.stringify(request.messages[index]?.content ?? ""), tools = request.messages.slice(index + 1).filter((message) => message.role === "tool").length;
  if (prompt.includes("generated edit") && tools === 0) return { tool: { name: "write_file", args: { path: "generated.txt", text: "Generated Windows edit.\n", expectedDigest: "absent" } } };
  if (prompt.includes("generated edit") && tools === 1) return { tool: { name: "run_command", args: { command: "cat generated.txt > generated-copy.txt && printf %s \"$PATH\" > generated-path.txt && node --version > generated-node.txt", timeoutMs: 20_000 } } };
  if (prompt.includes("generated long command") && tools === 0) return { tool: { name: "run_command", args: { command: tree, timeoutMs: 300_000 } } };
  return { text: "Generated reply from the scripted model." };
} });
const store = registryUserPath(), originalPath = store.read();
// Removing the last entry also removes the separator in front of it.
const entries = (value) => (value?.text ?? "").replace(/;$/, "");
let sdk, finished = false;
try {
  await silently(installer, [], "Installing");
  for (const path of [exe, join(bin, "moguri.cmd"), join(bin, "moguri"), join(app, "unins000.exe")]) assert.ok(existsSync(path), `${path} was installed`);
  assert.match((await run("reg.exe", ["query", uninstallKey, "/v", "DisplayVersion"])).stdout, new RegExp(`DisplayVersion\\s+REG_SZ\\s+${version.replaceAll(".", "\\.")}\\s`));
  const shortcut = join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs");
  assert.equal((await powershell("(New-Object -ComObject Shell.Application).NameSpace($env:FOLDER).ParseName('Moguri.lnk').ExtendedProperty('System.AppUserModel.ID')", { FOLDER: shortcut })).stdout.trim(), APP_USER_MODEL_ID);
  assert.ok(!pathHas(store.read()?.text ?? "", bin), "the installer leaves PATH alone; Settings adds the command");
  say(`Installed ${version} for this user in ${app}, with a Start menu entry and an uninstaller.`);

  let read = await start();
  const page = await read(`({ host: document.documentElement.dataset.host, platform: window.moguri.platform, text: document.body.innerText })`);
  assert.equal(page.host, "windows"); assert.equal(page.platform, "win32"); assert.doesNotMatch(page.text, /macOS|Linux|this Mac/);
  const running = await processesWith(app);
  assert.ok(running.some(({ command }) => command.includes("--type=renderer")), "a renderer runs"); assert.ok(!running.some(({ command }) => command.includes("--no-sandbox")), "no process runs without the Chromium sandbox");

  // The command: added through the app's own bridge, as the Install button does.
  const before = store.read();
  const added = await read(`window.moguri.cliInstallation({ action: "install" })`);
  assert.equal(added.state, "installed"); assert.equal(store.read().text, pathWith(before?.text ?? "", bin)); assert.equal(store.read().kind, before?.kind ?? "expandable");
  const freshPath = (await powershell("[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')")).stdout.trim();
  const shell = { env: { ...process.env, PATH: freshPath, Path: freshPath }, windowsHide: true, timeout: 60_000 };
  for (const [name, program, args] of [["cmd", "cmd.exe", ["/d", "/c", "moguri about"]], ["PowerShell", "powershell.exe", ["-NoProfile", "-Command", "moguri about"]], ["Git Bash", join(git, "bin", "bash.exe"), ["-c", "moguri about"]]]) {
    const { stdout } = await run(program, args, shell);
    const about = stdout.split(/\s+/).join(" ");
    for (const build of [`Moguri desktop ${version}`, `@moguri-dev/tui ${tui}`]) assert.ok(about.includes(` ${build} `), `moguri about in ${name} printed ${JSON.stringify(stdout)}, without ${build}`);
    await assert.rejects(run(program, args.with(-1, args.at(-1).replace("about", "generated-unknown-command")), shell), (error) => typeof error.code === "number" && error.code !== 0, `${name} passes the exit code on`);
  }
  const removed = await read(`window.moguri.cliInstallation({ action: "remove", expectedDigest: ${JSON.stringify(added.digest)} })`);
  assert.equal(removed.state, "absent"); assert.equal(entries(store.read()), entries(before)); assert.equal(store.read().kind, before?.kind ?? "expandable");
  await read(`window.moguri.cliInstallation({ action: "install" })`);
  say("moguri runs from cmd, PowerShell and Git Bash after Settings added it to PATH, and removing it restored PATH exactly.");

  const connect = async () => { sdk = await new MoguriSdk(await readConnection(state)).ready(); };
  const current = (id) => sdk.sessions.get(id), approved = new Set();
  const approve = async (id) => {
    const approval = current(id).pendingApproval;
    if (!approval || approved.has(approval.id)) return;
    approved.add(approval.id);
    await sdk.command({ type: "approval.respond", sessionId: id, approvalId: approval.id, allow: true });
  };
  const settled = (id) => eventually("The end of the turn", 120, async () => { await approve(id); const value = current(id); return !value.turnId && ["completed", "stopped", "partial", "failed"].includes(value.status) && value; });
  const send = async (id, text) => {
    await sdk.command({ type: "draft.save", sessionId: id, expectedRevision: current(id).draft.revision, text, attachments: [] });
    await eventually("The saved draft", 20, () => current(id).draft.text === text);
    await sdk.command({ type: "message.send", sessionId: id, expectedRevision: current(id).draft.revision, delivery: "queue" });
  };
  await connect();
  const settings = sdk.settings.get();
  await sdk.settings.update({ ...settings.values, localModels: [{ id: "generated-windows", name: "Generated scripted model", enabled: true, baseUrl: `${model.baseUrl}/v1`, auth: "none",
    models: [{ id: model.modelId, name: "Generated scripted model", contextWindow: model.contextWindow, maxTokens: 4096, imageInput: false }] }] }, settings.revision);
  const scripted = await eventually("The scripted model", 30, () => sdk.getState().snapshot.provider.models.find((candidate) => candidate.source === "local"));
  const { id: projectId } = await sdk.projects.add(project), { id } = await sdk.sessions.create(projectId, "Generated Windows session");
  await sdk.sessions.configure(id, { ...current(id).controls, env: "Local", modelId: scripted.id, autonomy: "Manual" });
  await send(id, "Please make the generated edit.");
  assert.equal((await settled(id)).status, "completed"); assert.equal(approved.size, 1, "the command waited for an approval");
  assert.equal(await readFile(join(project, "generated.txt"), "utf8"), "Generated Windows edit.\n"); assert.equal(await readFile(join(project, "generated-copy.txt"), "utf8"), "Generated Windows edit.\n");
  assert.doesNotMatch(await readFile(join(project, "generated-path.txt"), "utf8"), /node_modules/, "the app adds none of its own program folders to a command's PATH");
  assert.match(await readFile(join(project, "generated-node.txt"), "utf8"), /^v\d+\./);
  await eventually("The session in the window", 30, () => read(`document.body.innerText.includes("Generated Windows session")`));
  say("The installed app ran a Local session: it edited a file and ran an approved command, which found the user's own Node.");

  // Windows would run project.bat for a folder named without its separator.
  const ran = join(temporary, "generated-ran.txt"), { path } = sdk.getState().snapshot.projects.find((value) => value.id === projectId);
  await writeFile(`${project}.bat`, `@echo ran> "${ran}"\r\n`);
  assert.equal((await read(`window.moguri.projectLocation(${JSON.stringify(sdk.profileId)}, ${JSON.stringify(projectId)}, ${JSON.stringify(path)}, "show-folder")`)).opened, true);
  const windows = "(New-Object -ComObject Shell.Application).Windows() | Where-Object { $_.LocationURL -like '*/project' }";
  await eventually("The project folder in File Explorer", 60, async () => (await powershell(`@(${windows}).Count`)).stdout.trim() !== "0");
  assert.ok(!existsSync(ran), "opening the folder ran a program of the same name"); await powershell(`${windows} | ForEach-Object { $_.Quit() }`);
  say("Showing the project folder opened File Explorer and did not run the project.bat beside it.");

  await send(id, "Please run the generated long command.");
  await eventually("The generated command tree", 90, async () => { await approve(id); return (await processesWith(wait)).filter(({ command }) => command.includes(`${wait}.exe`) || command.includes(wait)).length >= 4; });
  await sdk.command({ type: "session.stop", sessionId: id });
  assert.notEqual((await settled(id)).status, "completed");
  await eventually("The end of the stopped command's processes", 10, async () => !(await processesWith(wait)).length);
  say("Stopping a turn ended every process its command had started.");

  sdk.disconnect(); sdk = undefined;
  await quit(); read = await start(); await connect();
  assert.equal(current(id).title, "Generated Windows session");
  await eventually("The scripted model after the restart", 30, () => sdk.getState().snapshot.provider.models.some((candidate) => candidate.id === scripted.id));
  await sdk.command({ type: "session.resume", sessionId: id });
  await send(id, "Please continue after the generated restart.");
  assert.equal((await settled(id)).status, "completed"); assert.ok(JSON.stringify(model.requests.at(-1)).includes("generated edit"), "the resumed turn carries the earlier conversation");
  sdk.disconnect(); sdk = undefined;
  say("After Moguri.exe --quit and a new start, the session was there and continued.");

  // Installing again while the app and its service run closes both first and keeps the command on PATH.
  await silently(installer, [], "Installing again");
  assert.equal(child.exitCode, 0, "the installer closed the running app"); assert.deepEqual(await processesWith(app), []); assert.ok(pathHas(store.read().text, bin));
  await start();
  say("Installing over the running app closed it first, and the new copy starts.");

  await silently(join(app, "unins000.exe"), [], "Uninstalling");
  // The uninstaller finishes in a copy of itself after the first process has ended.
  await eventually("The removal of the app", 60, () => !existsSync(app));
  assert.ok(!pathHas(store.read()?.text ?? "", bin), "the uninstaller took the command off PATH"); assert.equal(entries(store.read()), entries(originalPath));
  assert.ok(!existsSync(join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", "Moguri.lnk"))); await assert.rejects(run("reg.exe", ["query", uninstallKey]));
  assert.deepEqual(await processesWith(app), []);
  assert.ok(existsSync(join(state, "service.log")) && existsSync(profile), "the app's own data stayed");
  say("Uninstalling closed Moguri, removed the app, its Start menu entry and the command, and kept the data.");
  finished = true;
} finally {
  if (!finished) {
    console.error(output.split("\n").slice(-60).join("\n"));
    if (existsSync(join(state, "service.log"))) console.error((await readFile(join(state, "service.log"), "utf8")).split("\n").slice(-40).join("\n"));
  }
  sdk?.disconnect();
  for (const text of [app, wait]) for (const { pid } of await processesWith(text)) try { process.kill(pid, "SIGKILL"); } catch (error) { if (error.code !== "ESRCH") console.error(error.message); }
  await model.close();
  await rm(temporary, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
console.log(`Verified ${installer}.`);
