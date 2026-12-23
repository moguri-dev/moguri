import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { ciTime } from "./fixtures/time-scale.ts";
import { releaseMachine } from "./fixtures/windows.ts";

const run = promisify(execFile);

// Loads release.sh's functions without running main, with a generated gh that fails like a flaky network
// for the first FAKE_FAILURES calls of each kind.
async function harness(script: string, gh: string) {
  const root = await mkdtemp(join(tmpdir(), "moguri-release-retry-")), bin = join(root, "bin");
  await mkdir(bin);
  await writeFile(join(bin, "gh"), `#!/bin/bash\nprintf '%s\\n' "$*" >> "$FAKE_GH_LOG"\n${gh}`);
  await chmod(join(bin, "gh"), 0o755);
  const env = {
    ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_GH_LOG: join(root, "gh.log"), FAKE_STATE: root,
    MOGURI_RELEASE_GH_RETRY_DELAY: "0", MOGURI_RELEASE_POLL_INTERVAL: "0",
  };
  const functions = join(root, "release-functions.sh");
  await writeFile(functions, (await readFile(resolve("scripts/release.sh"), "utf8")).replace(/\nmain "\$@"\n$/, "\n"));
  const body = `source ${JSON.stringify(functions)}\nREPOSITORY=moguri-dev/moguri\nHELPERS=${JSON.stringify(resolve("scripts/release"))}\n${script}`;
  try {
    const result = await run("/bin/bash", ["-c", body], { env, timeout: ciTime(30_000) });
    return { code: 0, ...result, calls: (await readFile(env.FAKE_GH_LOG, "utf8")).trim().split("\n"), root };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr, calls: (await readFile(env.FAKE_GH_LOG, "utf8").catch(() => "")).trim().split("\n"), root };
  }
}

// Counts calls per key in FAKE_STATE and fails the first $2 of them with a transient network error.
const flaky = `flaky() { local f="$FAKE_STATE/$1" n=0; [ -f "$f" ] && n=$(cat "$f"); echo $((n + 1)) > "$f"
  if [ "$n" -lt "$2" ]; then echo 'Post "https://api.github.com/graphql": net/http: TLS handshake timeout' >&2; exit 1; fi; }
`;

test("watching a run survives a dropped connection while the run is still going", { ...releaseMachine, timeout: ciTime(60_000) }, async () => {
  const result = await harness(`watch_run 42 "main CI" 60 && echo watched`, `${flaky}case "$1 $2" in
  "run watch") flaky watch 1 ;;
  "run view") case "$*" in
    *"--json status "*) if [ -f "$FAKE_STATE/watch" ] && [ "$(cat "$FAKE_STATE/watch")" -ge 2 ]; then echo completed; else echo in_progress; fi ;;
    *"--json conclusion "*) flaky conclusion 1; echo success ;;
    *"--json url "*) echo https://github.com/moguri-dev/moguri/actions/runs/42 ;;
    *"--json jobs "*) ;;
  esac ;;
esac
`);
  try {
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /watched/);
    assert.match(result.stderr, /Stopped watching main CI run 42 while it is in_progress; resuming the watch/);
    assert.equal(result.calls.filter((call) => call.startsWith("run watch 42")).length, 2);
  } finally {
    await rm(result.root, { recursive: true, force: true });
  }
});

test("a run that really failed still stops the release after its watch ends", { ...releaseMachine, timeout: ciTime(60_000) }, async () => {
  const result = await harness(`watch_run 42 "main CI" 60`, `case "$1 $2" in
  "run watch") touch "$FAKE_STATE/watched"; exit 1 ;;
  "run view") case "$*" in
    *"--json status "*) if [ -f "$FAKE_STATE/watched" ]; then echo completed; else echo in_progress; fi ;;
    *"--json conclusion "*) echo failure ;;
    *"--json url "*) echo https://github.com/moguri-dev/moguri/actions/runs/42 ;;
    *"--json jobs "*) echo "  test: failure" ;;
  esac ;;
esac
`);
  try {
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /main CI run 42 concluded failure/);
    assert.equal(result.calls.filter((call) => call.startsWith("run watch 42")).length, 1);
  } finally {
    await rm(result.root, { recursive: true, force: true });
  }
});

const checks = (state: string) => `${flaky}case "$1 $2" in
  "pr checks") case "$*" in *--watch*) flaky watch 1; exit 0 ;; *) echo "" ;; esac ;;
  "pr view") case "$*" in
    *PENDING*) ${state === "pending" ? `if [ -f "$FAKE_STATE/watch" ] && [ "$(cat "$FAKE_STATE/watch")" -ge 2 ]; then echo 0; else echo 1; fi` : "echo 0"} ;;
    *FAILURE*) echo ${state === "failed" ? 1 : 0} ;;
    *length*) echo 2 ;;
  esac ;;
esac
`;

test("watching PR checks survives a dropped connection while checks are pending", { ...releaseMachine, timeout: ciTime(60_000) }, async () => {
  const result = await harness(`PR_URL=https://github.com/moguri-dev/moguri/pull/900; gate_pr_checks && echo gated`, checks("pending"));
  try {
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /gated/);
    assert.match(result.stderr, /Lost the watch on the PR checks \(1 pending\); watching them again/);
    assert.equal(result.calls.filter((call) => call.includes("--watch")).length, 2);
  } finally {
    await rm(result.root, { recursive: true, force: true });
  }
});

test("a failed PR check still stops the release when its watch ends", { ...releaseMachine, timeout: ciTime(60_000) }, async () => {
  const result = await harness(`PR_URL=https://github.com/moguri-dev/moguri/pull/900; gate_pr_checks`, checks("failed"));
  try {
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /PR checks failed for https:\/\/github.com\/moguri-dev\/moguri\/pull\/900/);
    assert.equal(result.calls.filter((call) => call.includes("--watch")).length, 1);
  } finally {
    await rm(result.root, { recursive: true, force: true });
  }
});

// A generated Apple container whose probe fails the first $1 times and whose list prints $2; calls share the gh log.
const fakeContainer = (failures: number, running: string) => `cat > "$FAKE_STATE/bin/container" <<'EOF'
#!/bin/bash
printf 'container %s\\n' "$*" >> "$FAKE_GH_LOG"
case "$1" in
  run) n=0; [ -f "$FAKE_STATE/probes" ] && n=$(cat "$FAKE_STATE/probes"); echo $((n + 1)) > "$FAKE_STATE/probes"; [ "$n" -ge ${failures} ] ;;
  list) printf '${running}' ;;
esac
EOF
chmod +x "$FAKE_STATE/bin/container"
`;

test("a dead Apple container DNS forwarder is restarted when only the builder runs", { ...releaseMachine, timeout: ciTime(60_000) }, async () => {
  const result = await harness(`${fakeContainer(1, "buildkit\\n")}check_container_dns && echo resolved`, "");
  try {
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /resolved/);
    assert.match(result.stderr, /restarting Apple container/);
    assert.deepEqual(result.calls.filter((call) => /^container (builder|system)/.test(call)),
      ["container builder stop", "container builder delete", "container system stop", "container system start"]);
    assert.equal(result.calls.filter((call) => call.startsWith("container run")).length, 2);
  } finally {
    await rm(result.root, { recursive: true, force: true });
  }
});

test("Apple container is not restarted under other running containers", { ...releaseMachine, timeout: ciTime(60_000) }, async () => {
  const result = await harness(`${fakeContainer(1, "buildkit\\nmy-db\\n")}check_container_dns`, "");
  try {
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /Other containers are running \(my-db \)/);
    assert.equal(result.calls.filter((call) => call.startsWith("container system")).length, 0);
  } finally {
    await rm(result.root, { recursive: true, force: true });
  }
});

test("DNS that still fails after the restart stops the release", { ...releaseMachine, timeout: ciTime(60_000) }, async () => {
  const result = await harness(`${fakeContainer(2, "")}check_container_dns`, "");
  try {
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /still cannot resolve deb\.debian\.org after restarting/);
  } finally {
    await rm(result.root, { recursive: true, force: true });
  }
});

test("opening the release PR is not repeated, and a PR GitHub created despite an error is found", { ...releaseMachine, timeout: ciTime(60_000) }, async () => {
  const result = await harness(`JOURNAL="$FAKE_STATE/journal"; VERSION=0.33.0; TAG=v0.33.0; BRANCH=release/v0.33.0; open_pr && echo "url=$PR_URL"`,
    `${flaky}case "$1 $2" in
  "pr create") flaky create 1 ;;
  "pr list") flaky list 1; echo https://github.com/moguri-dev/moguri/pull/901 ;;
esac
`);
  try {
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /url=https:\/\/github.com\/moguri-dev\/moguri\/pull\/901/);
    assert.equal(result.calls.filter((call) => call.startsWith("pr create")).length, 1);
    assert.equal(result.calls.filter((call) => call.startsWith("pr list")).length, 2);
  } finally {
    await rm(result.root, { recursive: true, force: true });
  }
});
