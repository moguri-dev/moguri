// Starts a packaged Linux build and checks what a person would see first: the window, the bundled moguri command and the
// Chromium sandbox. Without --inside it installs the package in a clean container first; that container is removed when
// the check ends. With --inside it checks the build on this machine and uses only Node's own modules, because the
// bundled Node runtime of the build under test runs it.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** Clean images the packages are installed in, pinned by digest. Debian 12 is the oldest distribution the packages are checked on. */
const IMAGES = Object.freeze({
  deb: "docker.io/library/debian:12@sha256:b67460dbc208490b4a9bc304fbf64bdbba683ac535343686e2fe5639eeffd9e6",
  appimage: "docker.io/library/ubuntu:24.04@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09",
});
const SESSION_TOOLS = "xvfb xauth xdotool x11-utils dbus dbus-x11 gnome-keyring ca-certificates procps";

const { values } = parseArgs({ options: {
  format: { type: "string" }, image: { type: "string" }, "local-runtime": { type: "boolean", default: false }, inside: { type: "boolean", default: false },
  app: { type: "string" }, cli: { type: "string" }, version: { type: "string" }, package: { type: "string" },
} });

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(label, seconds, probe) {
  const deadline = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < deadline) {
    try { const value = await probe(); if (value) return value; } catch (error) { last = error; }
    await sleep(250);
  }
  throw new Error(`${label} did not happen within ${seconds} s.${last ? ` Last error: ${last.message}` : ""}`);
}

/**
 * Processes started from the build under test, except this check, which its Node runs. Chromium's children rewrite their
 * arguments as one string with spaces, and the kernel hides the program path of a sandboxed one, so its arguments name it.
 */
function processesUnder(root) {
  const found = [];
  for (const entry of readdirSync("/proc")) {
    if (!/^\d+$/.test(entry) || Number(entry) === process.pid) continue;
    try {
      const args = readFileSync(`/proc/${entry}/cmdline`, "utf8").split(/[\0 ]+/).filter(Boolean);
      let program = args[0] ?? "";
      try { program = readlinkSync(`/proc/${entry}/exe`); } catch { /* A sandboxed process, or another user's. */ }
      if (program.startsWith(`${root}/`)) found.push({ pid: Number(entry), args });
    } catch { /* The process ended while it was read. */ }
  }
  return found;
}

const isRenderer = (entry) => entry.args.includes("--type=renderer");

async function evaluate(target, expression) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  try {
    await new Promise((done, fail) => { socket.addEventListener("open", done, { once: true }); socket.addEventListener("error", () => fail(new Error("The DevTools socket did not open.")), { once: true }); });
    const answer = new Promise((done, fail) => {
      socket.addEventListener("message", (event) => {
        const message = JSON.parse(String(event.data));
        if (message.id !== 1) return;
        if (message.error || message.result?.exceptionDetails) fail(new Error(JSON.stringify(message.error ?? message.result.exceptionDetails)));
        else done(message.result.result.value);
      });
      setTimeout(() => fail(new Error("The window did not answer within 15 s.")), 15_000).unref();
    });
    socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } }));
    return await answer;
  } finally { socket.close(); }
}

async function inside() {
  for (const option of ["app", "cli", "version", "package"]) if (!values[option]) throw new Error(`--inside needs --${option}.`);
  const about = execFileSync(values.cli, ["about"], { encoding: "utf8", env: { ...process.env, PATH: "/usr/bin:/bin" } }).trim();
  assert.ok(about.split(/\s+/).join(" ").includes(` @moguri-dev/tui ${values.version} `), `The bundled moguri command reported "${about}", not @moguri-dev/tui ${values.version}.`);
  console.log(about);

  // xvfb-run starts its command after a few seconds even when the display server is not up yet.
  await until("The display server", 60, () => { execFileSync("xdpyinfo", { stdio: ["ignore", "ignore", "pipe"] }); return true; });
  const local = values["local-runtime"];
  let output = "";
  const child = spawn(values.app, local ? ["--remote-debugging-port=0"] : [], { stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (chunk) => { output += chunk; }); child.stderr.on("data", (chunk) => { output += chunk; });
  const exited = new Promise((done) => child.once("exit", (code, signal) => done({ code, signal })));
  let ended = false; void exited.then(() => { ended = true; });
  const alive = () => { if (ended) throw new Error("The app exited before it opened a window."); };
  try {
    // The window as the display server has it: mapped, titled Moguri, with the class the menu entry's StartupWMClass names.
    const windowId = await until("The mapped Moguri window", 60, () => {
      alive();
      return execFileSync("xdotool", ["search", "--onlyvisible", "--name", "^Moguri$"], { encoding: "utf8" }).trim().split("\n")[0];
    });
    const windowClass = execFileSync("xprop", ["-id", windowId, "WM_CLASS"], { encoding: "utf8" }).trim();
    assert.match(windowClass, /"moguri", "moguri"$/, `The window class is ${windowClass}; the menu entry expects moguri.`);
    console.log(`Window: ${windowClass}`);
    const root = realpathSync(dirname(readlinkSync(`/proc/${child.pid}/exe`)));
    const running = await until("The app's renderer process", 60, () => {
      alive();
      const found = processesUnder(root);
      if (!found.some(isRenderer)) throw new Error(`Only these run: ${found.map((entry) => entry.args.slice(0, 2).join(" ")).join("; ") || "none"}`);
      return found;
    });
    const unsandboxed = running.filter((entry) => entry.args.some((argument) => argument === "--no-sandbox" || argument === "--disable-setuid-sandbox"));
    assert.equal(unsandboxed.length, 0, `The packaged app runs without the Chromium sandbox: ${JSON.stringify(unsandboxed)}`);
    const renderer = running.find(isRenderer);
    // Chromium turns the filter on while the renderer starts, shortly after the process appears.
    await until("The renderer's system call filter", 15, () => {
      alive();
      assert.match(readFileSync(`/proc/${renderer.pid}/status`, "utf8"), /^Seccomp:\s+2$/m, "The renderer runs without the Chromium sandbox's system call filter.");
      return true;
    });
    console.log(`Sandbox: ${running.length} processes from ${root}, none with the sandbox turned off, and the renderer's system calls are filtered.`);
    if (!local) {
      // The pinned SDK cannot start its service on Linux yet, so the app stops at its start error. Its dialog blocks a quiet quit.
      console.log("Local runtime: not checked. The pinned @moguri-dev/sdk does not run Local sessions on Linux (scripts/local-ports.mjs).");
      child.kill("SIGKILL"); await exited;
      for (const entry of processesUnder(root)) process.kill(entry.pid, "SIGKILL");
      return;
    }
    const port = await until("The app's DevTools port", 60, () => { alive(); return output.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//)?.[1]; });
    const target = await until("The Moguri page", 60, async () => {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      return targets.find((entry) => entry.type === "page" && entry.url.startsWith("moguri://app"));
    });
    const seen = await until("The Local service connection", 120, async () => {
      const state = await evaluate(target, `(() => ({ host: document.documentElement.dataset.host, platform: window.moguri?.platform, package: window.moguri?.linuxPackage ?? null,
        service: document.querySelector(".app-shell")?.dataset.serviceStatus ?? null }))()`);
      return state.service === "connected" ? state : null;
    });
    console.log(`Page: ${JSON.stringify(seen)}`);
    assert.deepEqual(seen, { host: "linux", platform: "linux", package: values.package, service: "connected" });
    child.kill("SIGTERM");
    assert.ok(await Promise.race([exited, sleep(60_000).then(() => null)]), "The app did not quit within 60 s of SIGTERM.");
    await until("The end of every process of the packaged app", 30, () => processesUnder(root).length === 0);
    console.log("Quit: the app and the service it started ended.");
  } catch (error) {
    console.error(output.split("\n").slice(-40).join("\n"));
    throw error;
  } finally {
    if (!ended) child.kill("SIGKILL");
  }
}

function container() {
  const format = values.format;
  if (!IMAGES[format]) throw new Error("Usage: verify-linux-package.mjs --format deb|appimage [--image IMAGE] [--local-runtime]");
  const here = dirname(fileURLToPath(import.meta.url)), release = resolve("release");
  const { version } = JSON.parse(readFileSync(join(here, "..", "package.json"), "utf8"));
  // The moguri command reports the version of the terminal client it comes from.
  const cliVersion = JSON.parse(readFileSync(join(here, "..", "node_modules", "@moguri-dev", "tui", "package.json"), "utf8")).version;
  const name = `Moguri-${version}-linux-${process.arch}.${format === "deb" ? "deb" : "AppImage"}`;
  if (!existsSync(join(release, name))) throw new Error(`${join(release, name)} is missing. Run npm run package:linux first.`);
  const gate = values["local-runtime"] ? "--local-runtime" : "";
  const check = (app, cli, kind) => `"$NODE" /verify/verify-linux-package.mjs --inside --app ${app} --cli ${cli} --version ${cliVersion} --package ${kind} ${gate}`;
  // The keyring is new and empty; its password is random and never leaves the container.
  const session = (commands) => `runuser -u tester -- dbus-run-session -- bash -euc 'cd ~
    head -c 32 /dev/urandom | base64 | tr -d "\\n" | gnome-keyring-daemon --unlock --components=secrets >/dev/null
    ${commands}'`;
  const steps = format === "deb" ? `
    apt-get install -y -qq --no-install-recommends /packages/${name} >/dev/null
    test "$(readlink -f /usr/bin/moguri)" = /opt/Moguri/resources/app/dist/moguri
    test -u /opt/Moguri/chrome-sandbox
    test -f /usr/share/applications/moguri.desktop && test -f /usr/share/icons/hicolor/256x256/apps/moguri.png
    export NODE=/opt/Moguri/resources/app/node_modules/node/bin/node
    ${session(`xvfb-run -a ${check("/opt/Moguri/Moguri", "/usr/bin/moguri", "deb")}`)}
    apt-get remove -y -qq moguri >/dev/null
    test ! -e /opt/Moguri/Moguri && test ! -e /usr/bin/moguri` : `
    apt-get install -y -qq --no-install-recommends fuse3 util-linux >/dev/null
    apt-get satisfy -y -qq --no-install-recommends "$DEPENDS" >/dev/null
    install -o tester -g tester -m 0755 /packages/${name} /home/tester/Moguri.AppImage
    export NODE=/home/tester/squashfs-root/opt/Moguri/resources/app/node_modules/node/bin/node
    ${session(`./Moguri.AppImage --appimage-extract >/dev/null
      test "$(./Moguri.AppImage moguri --version)" = "$(squashfs-root/opt/Moguri/resources/app/dist/moguri --version)"
      xvfb-run -a ${check("/home/tester/Moguri.AppImage", "/home/tester/squashfs-root/opt/Moguri/resources/app/dist/moguri", "appimage")}`)}`;
  const script = `set -euo pipefail
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y -qq --no-install-recommends ${SESSION_TOOLS} >/dev/null
    useradd -m tester
    ${steps}`;
  const depends = format === "deb" ? "" : execFileSync(process.execPath, ["-e", 'import("./linux-package-files.mjs").then((files) => console.log(files.DEB_DEPENDS.join(", ")))'], { cwd: here, encoding: "utf8" }).trim();
  // As on a desktop, the unconfined profiles and SYS_ADMIN let the sandbox create its namespaces, and the setuid fusermount3 that
  // mounts an AppImage may use any capability. The app itself runs as an ordinary user without any.
  execFileSync("docker", ["run", "--rm", "--init", "--shm-size=1g", "--cap-add", format === "appimage" ? "ALL" : "SYS_ADMIN", "--security-opt", "seccomp=unconfined", "--security-opt", "apparmor=unconfined",
    ...(format === "appimage" ? ["--device", "/dev/fuse"] : []), "-e", `DEPENDS=${depends}`,
    "-v", `${release}:/packages:ro`, "-v", `${here}:/verify:ro`, values.image ?? IMAGES[format], "bash", "-c", script], { stdio: "inherit" });
  console.log(`Verified ${name} in a clean ${values.image ?? IMAGES[format]} container.`);
}

try { if (values.inside) await inside(); else container(); }
catch (error) { console.error(`ERROR: ${error instanceof Error ? error.message : error}`); process.exit(1); }
