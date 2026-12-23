import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { isTransientGhError, withGhRetry } from "../scripts/release/github.mjs";
import { ciTime } from "./fixtures/time-scale.ts";
import { MAC_ONLY_REASON } from "./fixtures/desktop-host.ts";

const run = promisify(execFile);
const releaseHost = { skip: !(process.platform === "darwin" && process.arch === "arm64") && MAC_ONLY_REASON.release };

// A generated checkout whose origin keeps its real production form, served by an SSH shim from a local bare repository.
async function generatedRelease(repository = "moguri-dev/moguri") {
  const root = await mkdtemp(join(tmpdir(), "moguri-release-script-")), bare = join(root, "origin.git"), work = join(root, "work"), bin = join(root, "bin");
  const git = (cwd: string, ...args: string[]) => run("git", args, { cwd, env });
  const env: NodeJS.ProcessEnv = {
    PATH: `${bin}:${process.env.PATH}`, HOME: join(root, "home"), XDG_CONFIG_HOME: join(root, "config"), TMPDIR: join(root, "tmp"),
    GIT_CONFIG_GLOBAL: join(root, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1", GIT_SSH_VARIANT: "ssh", GIT_SSH_COMMAND: join(bin, "ssh-shim"),
    FAKE_BARE: bare, FAKE_GH_LOG: join(root, "gh.log"), FAKE_GH_RELEASES: join(root, "releases.json"), FAKE_GH_PRS: join(root, "prs.tsv"),
    MOGURI_RELEASE_GH_RETRY_DELAY: "0", FAKE_GH_FLAKY_DIR: join(root, "flaky"),
    REAL_NPM: execFileSync("/bin/sh", ["-c", "command -v npm"], { encoding: "utf8" }).trim(), FAKE_NPM_LOG: join(root, "npm.log"),
  };
  for (const directory of [bin, env.HOME!, env.XDG_CONFIG_HOME!, env.TMPDIR!, work]) await mkdir(directory, { recursive: true });
  await writeFile(env.GIT_CONFIG_GLOBAL!, "[user]\n\tname = Generated Maintainer\n\temail = generated@example.invalid\n[init]\n\tdefaultBranch = main\n");
  await writeFile(join(bin, "ssh-shim"), `#!/bin/bash
cmd="\${@: -1}"
case "$cmd" in
  "git-upload-pack '${repository}.git'") exec git upload-pack "$FAKE_BARE" ;;
  "git-receive-pack '${repository}.git'") exec git receive-pack "$FAKE_BARE" ;;
  *) echo "unexpected ssh command: $cmd" >&2; exit 1 ;;
esac
`);
  // Answers only the read-only queries a dry run needs; anything else is logged and fails.
  await writeFile(join(bin, "gh"), `#!/bin/bash
printf '%s\\n' "$*" >> "$FAKE_GH_LOG"
# FAKE_GH_FLAKY: each distinct call first fails with a network error. FAKE_GH_FAIL: the releases query always fails with it.
if [ -n "\${FAKE_GH_FLAKY:-}" ]; then
  mkdir -p "$FAKE_GH_FLAKY_DIR"; marker="$FAKE_GH_FLAKY_DIR/$(printf '%s' "$*" | shasum | cut -c1-40)"
  if [ ! -e "$marker" ]; then : > "$marker"; echo 'Post "https://api.github.com/graphql": net/http: TLS handshake timeout' >&2; exit 1; fi
fi
if [ -n "\${FAKE_GH_FAIL:-}" ] && [[ "$*" == "api --paginate --slurp "* ]]; then echo "$FAKE_GH_FAIL" >&2; exit 1; fi
case "$*" in
  "auth status --hostname github.com") exit 0 ;;
  "api --paginate --slurp repos/${repository}/releases?per_page=100") if [ -f "$FAKE_GH_RELEASES" ]; then cat "$FAKE_GH_RELEASES"; else echo '[[]]'; fi ;;
  "pr list "*) if [ -f "$FAKE_GH_PRS" ]; then cat "$FAKE_GH_PRS"; fi ;;
  *) echo "fake gh: unexpected call: $*" >&2; exit 99 ;;
esac
`);
  await writeFile(join(bin, "container"), "#!/bin/bash\nexit 0\n");
  // Real npm version; the expensive CI-equivalent commands are generated stand-ins controlled by FAKE_NPM_TEST.
  await writeFile(join(bin, "npm"), `#!/bin/bash
printf '%s\\n' "$*" >> "$FAKE_NPM_LOG"
case "$1" in
  version) exec "$REAL_NPM" "$@" ;;
  view) [ "$2" = "@moguri-dev/tui@latest" ] || exit 98; echo "\${FAKE_TUI_LATEST:-0.32.7}" ;;
  install) version="\${@: -1}"; version="\${version##*@}"
    exec node -e 'const fs = require("node:fs"), [version] = process.argv.slice(1);
      for (const file of ["package.json", "package-lock.json"]) {
        const value = JSON.parse(fs.readFileSync(file, "utf8")); (value.packages?.[""] ?? value).dependencies["@moguri-dev/tui"] = version;
        fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\\n");
      }' "$version" ;;
  test) case "\${FAKE_NPM_TEST:-pass}" in
    fail) echo "generated test failure" >&2; exit 1 ;;
    sleep) exec sleep 300 ;;
  esac ;;
  run) if [ "$2" = test:e2e ] && [ "\${FAKE_NPM_TEST:-pass}" = e2e-fail ]; then
    mkdir -p test-results/generated-failure; echo "generated trace" > test-results/generated-failure/trace.zip; exit 1
  fi ;;
esac
exit 0
`);
  for (const name of ["ssh-shim", "gh", "container", "npm"]) await chmod(join(bin, name), 0o755);

  await run("git", ["init", "--quiet", "--bare", bare], { env });
  await git(root, "init", "--quiet", work);
  await mkdir(join(work, "scripts"), { recursive: true });
  await cp(resolve("scripts/release.sh"), join(work, "scripts/release.sh"));
  await cp(resolve("scripts/release"), join(work, "scripts/release"), { recursive: true });
  for (const name of ["linux-package-files.mjs", "local-ports.mjs", "windows-package-files.mjs"]) await cp(resolve("scripts", name), join(work, "scripts", name));
  await cp(resolve("apps/desktop/src/windows-app.ts"), join(work, "apps/desktop/src/windows-app.ts"));
  await symlink(resolve("node_modules"), join(work, "node_modules"));
  await writeFile(join(work, ".gitignore"), "node_modules\n/release/\n");
  await writeFile(join(work, "scripts/package.mjs"), `import { mkdir, readFile, writeFile } from "node:fs/promises";
const { version } = JSON.parse(await readFile("package.json", "utf8"));
await mkdir("release", { recursive: true });
for (const suffix of ["dmg", "zip", "manifest.json"]) await writeFile(\`release/Moguri-\${version}-macos-arm64.\${suffix}\`, \`generated \${suffix}\`);
`);
  await writeFile(join(work, "package.json"), `${JSON.stringify({ name: "moguri", version: "0.32.0-alpha.1", private: true, dependencies: { "@moguri-dev/tui": "0.32.7" } }, null, 2)}\n`);
  await writeFile(join(work, "package-lock.json"), `${JSON.stringify({ name: "moguri", version: "0.32.0-alpha.1", lockfileVersion: 3, requires: true,
    packages: { "": { name: "moguri", version: "0.32.0-alpha.1", dependencies: { "@moguri-dev/tui": "0.32.7" } } } }, null, 2)}\n`);
  await git(work, "add", ".");
  await git(work, "commit", "--quiet", "--no-gpg-sign", "-m", "generated base");
  await git(work, "remote", "add", "origin", `git@github.com:${repository}.git`);
  await git(work, "push", "--quiet", "origin", "HEAD:refs/heads/main");

  const release = async (...args: string[]) => {
    try {
      const result = await run("/bin/bash", [join(work, "scripts/release.sh"), ...args], { cwd: work, env, timeout: 60_000 });
      return { code: 0, ...result };
    } catch (error) {
      const failed = error as { code: number; stdout: string; stderr: string };
      return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
    }
  };
  const snapshot = async () => ({
    remote: (await git(bare, "for-each-ref")).stdout,
    local: (await git(work, "for-each-ref")).stdout,
    worktrees: (await git(work, "worktree", "list", "--porcelain")).stdout,
    manifest: await readFile(join(work, "package.json"), "utf8"),
    lock: await readFile(join(work, "package-lock.json"), "utf8"),
  });
  const owned = async () => (await readdir(env.TMPDIR!)).filter((name) => name.startsWith("moguri-release."));
  const ghCalls = async () => (await readFile(env.FAKE_GH_LOG!, "utf8").catch(() => "")).trim().split("\n").filter(Boolean);
  return { root, bare, work, env, git, release, snapshot, ghCalls, owned };
}

test("transient gh failures are told apart from permanent ones", () => {
  for (const transient of [
    'Post "https://api.github.com/graphql": net/http: TLS handshake timeout',
    "read tcp 192.168.0.3:55503->140.82.121.6:443: read: operation timed out",
    "HTTP 502: Bad Gateway (https://api.github.com/graphql)",
    "error connecting to api.github.com",
    "ssh: connect to host github.com port 22: Connection timed out",
    "fatal: the remote end hung up unexpectedly",
  ]) assert.equal(isTransientGhError(transient), true, transient);
  for (const permanent of ["HTTP 404: Not Found", "HTTP 401: Bad credentials", "a pull request for branch already exists", "! [rejected] main -> main (non-fast-forward)", ""]) {
    assert.equal(isTransientGhError(permanent), false, permanent);
  }
});

test("gh helper calls retry transient failures and stop at once on permanent ones", async () => {
  const previous = process.env.MOGURI_RELEASE_GH_RETRY_DELAY;
  process.env.MOGURI_RELEASE_GH_RETRY_DELAY = "0";
  try {
    let calls = 0;
    const flaky = await withGhRetry("generated", async () => {
      calls += 1;
      if (calls < 3) throw Object.assign(new Error("Command failed"), { stderr: "net/http: TLS handshake timeout" });
      return "ok";
    });
    assert.deepEqual([flaky, calls], ["ok", 3]);
    calls = 0;
    await assert.rejects(withGhRetry("generated", async () => {
      calls += 1;
      throw Object.assign(new Error("Command failed"), { stderr: "HTTP 404: Not Found" });
    }), /Command failed\nHTTP 404: Not Found/);
    assert.equal(calls, 1);
  } finally {
    if (previous === undefined) delete process.env.MOGURI_RELEASE_GH_RETRY_DELAY;
    else process.env.MOGURI_RELEASE_GH_RETRY_DELAY = previous;
  }
});

test("a dry run retries transient GitHub failures in the script and its helpers, but not permanent ones", { ...releaseHost, timeout: ciTime(120_000) }, async () => {
  const fixture = await generatedRelease();
  try {
    fixture.env.FAKE_GH_FLAKY = "1";
    const flaky = await fixture.release("--dry-run", "v0.33.0");
    assert.equal(flaky.code, 0, flaky.stderr);
    assert.match(flaky.stdout, /Dry run: nothing was changed/);
    assert.match(flaky.stderr, /WARNING: gh pr list failed \(attempt 1\/5\): .*TLS handshake timeout; retrying/);
    assert.match(flaky.stderr, /WARNING: gh api --paginate failed \(attempt 1\/5\)/);
    const calls = await fixture.ghCalls();
    for (const call of ["auth status --hostname github.com", "api --paginate --slurp repos/moguri-dev/moguri/releases?per_page=100"]) {
      assert.equal(calls.filter((entry) => entry === call).length >= 2, true, call);
    }
    assert.deepEqual((await readdir(fixture.env.TMPDIR!)).filter((name) => name.startsWith("moguri-gh.")), []);

    delete fixture.env.FAKE_GH_FLAKY;
    await writeFile(fixture.env.FAKE_GH_LOG!, "");
    fixture.env.FAKE_GH_FAIL = "HTTP 404: Not Found";
    const permanent = await fixture.release("--dry-run", "v0.33.0");
    assert.notEqual(permanent.code, 0);
    assert.match(permanent.stderr, /HTTP 404: Not Found/);
    assert.doesNotMatch(permanent.stderr, /retrying/);
    assert.equal((await fixture.ghCalls()).filter((call) => call.startsWith("api --paginate")).length, 1);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("a dry run previews a first release without commits, refs, worktrees, journals or GitHub writes", { ...releaseHost, timeout: ciTime(120_000) }, async () => {
  const fixture = await generatedRelease();
  try {
    const before = await fixture.snapshot();
    const result = await fixture.release("--dry-run", "v0.33.0");
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Plan for v0\.33\.0 \(state: fresh\)/);
    assert.match(result.stdout, /No published release yet: v0\.33\.0 will be the first/);
    assert.match(result.stdout, /Dry run: nothing was changed/);
    assert.deepEqual(await fixture.snapshot(), before);
    await assert.rejects(readFile(join(fixture.work, ".git/moguri-release.lock/pid")), { code: "ENOENT" });
    await assert.rejects(readFile(join(fixture.work, ".git/moguri-release/v0.33.0/journal")), { code: "ENOENT" });
    assert.deepEqual((await fixture.ghCalls()).filter((call) => !/^(?:auth status|api --paginate --slurp repos\/moguri-dev\/moguri\/releases|pr list )/.test(call)), []);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("dry runs reject invalid, backwards and misrouted releases and warn about skipped versions", { ...releaseHost, timeout: ciTime(120_000) }, async () => {
  const fixture = await generatedRelease();
  try {
    const invalid = await fixture.release("--dry-run", "1.0");
    assert.equal(invalid.code, 2);
    assert.match(invalid.stderr, /not a SemVer 2\.0\.0 version/);
    const lower = await fixture.release("--dry-run", "0.31.0");
    assert.notEqual(lower.code, 0);
    assert.match(lower.stderr, /must be greater than main's current version 0\.32\.0-alpha\.1/);
    const skipped = await fixture.release("--dry-run", "0.34.0");
    assert.equal(skipped.code, 0, skipped.stderr);
    assert.match(skipped.stderr, /WARNING: 0\.34\.0 skips minor versions after 0\.32\.0-alpha\.1/);
    await writeFile(fixture.env.FAKE_GH_RELEASES!, JSON.stringify([[{ id: 7, tag_name: "v0.33.0", draft: false, prerelease: false, target_commitish: "main", html_url: "https://github.com/moguri-dev/moguri/releases/tag/v0.33.0", assets: [] }]]));
    const backwards = await fixture.release("--dry-run", "0.32.5");
    assert.notEqual(backwards.code, 0);
    assert.match(backwards.stderr, /lower than the latest published release 0\.33\.0/);
    const published = await fixture.release("--dry-run", "0.33.0");
    assert.equal(published.code, 0, published.stderr);
    assert.match(published.stdout, /state: published[\s\S]*Only verify the release/);
    await fixture.git(fixture.work, "remote", "set-url", "--push", "origin", "git@github.com:generated/fork.git");
    const misrouted = await fixture.release("--dry-run", "0.34.0");
    assert.equal(misrouted.code, 1);
    assert.match(misrouted.stderr, /pushes to git@github\.com:generated\/fork\.git, not github\.com\/moguri-dev\/moguri/);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("dry runs follow a pre-transfer mbianchidev/moguri origin and reject any other origin", { ...releaseHost, timeout: ciTime(120_000) }, async () => {
  const fixture = await generatedRelease("mbianchidev/moguri");
  try {
    const moved = await fixture.release("--dry-run", "v0.33.0");
    assert.equal(moved.code, 0, moved.stderr);
    assert.match(moved.stdout, /Repository: mbianchidev\/moguri/);
    assert.ok((await fixture.ghCalls()).some((call) => call === "api --paginate --slurp repos/mbianchidev/moguri/releases?per_page=100"));
    assert.equal((await fixture.ghCalls()).some((call) => call.includes("moguri-dev/")), false);
    await fixture.git(fixture.work, "remote", "set-url", "origin", "git@github.com:generated/fork.git");
    const foreign = await fixture.release("--dry-run", "v0.33.0");
    assert.equal(foreign.code, 1);
    assert.match(foreign.stderr, /fetches from git@github\.com:generated\/fork\.git, not a Moguri release repository \(github\.com\/moguri-dev\/moguri or github\.com\/mbianchidev\/moguri\)/);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("a dry run resumes an existing open release PR instead of creating another bump", { ...releaseHost, timeout: ciTime(120_000) }, async () => {
  const fixture = await generatedRelease();
  try {
    const head = (await fixture.git(fixture.work, "rev-parse", "HEAD")).stdout.trim();
    await fixture.git(fixture.work, "push", "--quiet", "origin", `${head}:refs/heads/release/v0.33.0`);
    await writeFile(fixture.env.FAKE_GH_PRS!, `OPEN\thttps://github.com/moguri-dev/moguri/pull/900\t${head}\tnone\tfalse\n`);
    const result = await fixture.release("--dry-run", "0.33.0");
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, new RegExp(`state: pr-open[\\s\\S]*Resume https://github\\.com/moguri-dev/moguri/pull/900 at ${head}`));
    await writeFile(fixture.env.FAKE_GH_PRS!, `CLOSED\thttps://github.com/moguri-dev/moguri/pull/900\t${head}\tnone\tfalse\n`);
    const closed = await fixture.release("--dry-run", "0.33.0");
    assert.equal(closed.code, 1);
    assert.match(closed.stderr, /closed without merging/);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("local-only validation keeps its artifacts and removes its owned worktree, temporary directory and lock", { ...releaseHost, timeout: ciTime(120_000) }, async () => {
  const fixture = await generatedRelease();
  try {
    const remote = (await fixture.snapshot()).remote;
    const result = await fixture.release("--local-only", "0.33.0");
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Running the test suite[\s\S]*Validated and packaged tree [0-9a-f]{40}[\s\S]*Local-only release validation passed/);
    const build = join(fixture.work, ".git/moguri-release/v0.33.0/build");
    assert.equal(await readFile(join(build, "Moguri-0.33.0-macos-arm64.dmg"), "utf8"), "generated dmg");
    execFileSync("shasum", ["-a", "256", "--check", "--status", "SHA256.build"], { cwd: build });
    assert.deepEqual(await fixture.owned(), []);
    assert.equal((await fixture.git(fixture.work, "worktree", "list", "--porcelain")).stdout.match(/^worktree /gm)?.length, 1);
    await assert.rejects(readFile(join(fixture.work, ".git/moguri-release.lock/pid")), { code: "ENOENT" });
    assert.equal((await fixture.snapshot()).remote, remote);
    assert.equal(JSON.parse(await readFile(join(fixture.work, "package.json"), "utf8")).version, "0.32.0-alpha.1");
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("a release bundles the newest stable TUI and never goes back to an older one", { ...releaseHost, timeout: ciTime(120_000) }, async () => {
  const fixture = await generatedRelease();
  try {
    const bumped = async (latest: string) => {
      fixture.env.FAKE_TUI_LATEST = latest;
      const result = await fixture.release("--local-only", "0.33.0");
      assert.equal(result.code, 0, result.stderr);
      const commit = /^bump_sha=([0-9a-f]{40})$/m.exec(await readFile(join(fixture.work, ".git/moguri-release/v0.33.0/journal"), "utf8"))![1]!;
      const at = async (file: string) => JSON.parse((await fixture.git(fixture.work, "show", `${commit}:${file}`)).stdout);
      return { stdout: result.stdout, manifest: (await at("package.json")).dependencies["@moguri-dev/tui"], lock: (await at("package-lock.json")).packages[""].dependencies["@moguri-dev/tui"] };
    };
    const newer = await bumped("0.32.10");
    assert.deepEqual([newer.manifest, newer.lock], ["0.32.10", "0.32.10"]); assert.match(newer.stdout, /Bundled TUI: 0\.32\.7 -> 0\.32\.10/);
    const older = await bumped("0.32.6");
    assert.deepEqual([older.manifest, older.lock], ["0.32.7", "0.32.7"]); assert.match(older.stdout, /Bundled TUI: 0\.32\.7 \(newest\)/);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("a failed or terminated validation leaves no owned worktree, temporary directory, lock or remote change", { ...releaseHost, timeout: ciTime(120_000) }, async () => {
  const fixture = await generatedRelease();
  try {
    const remote = (await fixture.snapshot()).remote;
    fixture.env.FAKE_NPM_TEST = "fail";
    const failed = await fixture.release("--local-only", "0.33.0");
    assert.equal(failed.code, 1);
    assert.match(failed.stderr, /Running the test suite failed[\s\S]*Release stopped during: validating the release bump/);
    await assert.rejects(readFile(join(fixture.work, ".git/moguri-release/v0.33.0/build/tree")), { code: "ENOENT" });

    fixture.env.FAKE_NPM_TEST = "e2e-fail";
    const traced = await fixture.release("--local-only", "0.33.0"), traces = join(fixture.work, ".git/moguri-release/v0.33.0/test-results");
    assert.equal(traced.code, 1);
    assert.match(traced.stderr, /Running hidden desktop end-to-end tests failed[\s\S]*Failed test traces: .*\/v0\.33\.0\/test-results/);
    assert.equal(await readFile(join(traces, "generated-failure/trace.zip"), "utf8"), "generated trace\n");

    fixture.env.FAKE_NPM_TEST = "sleep";
    const child = spawn("/bin/bash", [join(fixture.work, "scripts/release.sh"), "--local-only", "0.33.0"], { cwd: fixture.work, env: fixture.env });
    let output = "";
    const exited = new Promise<number | null>((done) => child.on("exit", (code) => done(code)));
    await new Promise<void>((started) => child.stdout.on("data", (chunk: Buffer) => { output += chunk; if (output.includes("Running the test suite")) started(); }));
    await new Promise((settle) => setTimeout(settle, 500));
    child.kill("SIGTERM");
    assert.equal(await exited, 143);

    assert.deepEqual(await fixture.owned(), []);
    assert.equal((await fixture.git(fixture.work, "worktree", "list", "--porcelain")).stdout.match(/^worktree /gm)?.length, 1);
    await assert.rejects(readFile(join(fixture.work, ".git/moguri-release.lock/pid")), { code: "ENOENT" });
    assert.equal((await fixture.snapshot()).remote, remote);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});
