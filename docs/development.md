# Development

This guide is for contributors working on Moguri itself. Users installing the
app should read [installation](installation.md). Coding agents also follow
[`AGENTS.md`](../AGENTS.md), which holds the repository's binding architecture
rules.

## Toolchain

- macOS on Apple silicon runs the full suite, the desktop app and packaging.
  Linux (x64 or arm64) runs typecheck, build, the Node suite, the desktop
  end-to-end suite under Xvfb and its own packaging; see [Linux](#linux).
  Windows 11 and Windows Server 2025 (x64) run the same suites and build the
  installer; see [Windows](#windows).
- Node.js 26, pinned in [`.node-version`](../.node-version). `package.json`
  enforces it with `engine-strict`.
- npm (bundled with Node). Dependencies are pinned exactly (`save-exact`).
- Git, and the GitHub CLI (`gh`) for GitHub workflows and releases.
- Python 3.11+ for DMG packaging. Packaging creates a private virtual
  environment under `.native/` and never changes system Python packages.
- Apple `container` only for Sandbox images, packaging and native
  qualification.

## Setup and running

The SDK, the local service and its workers come from the public
[`@moguri-dev/sdk`](https://github.com/moguri-dev/moguri-sdk) package on
GitHub Packages, which needs a token to install even public packages. The committed `.npmrc` maps the `@moguri-dev` scope to
`https://npm.pkg.github.com`; put a classic token with `read:packages` in your
user `~/.npmrc` (`//npm.pkg.github.com/:_authToken=...`) or `NODE_AUTH_TOKEN`
before `npm ci`. Never commit it.

```sh
npm ci
npm run build
npm start -- --project /absolute/path/to/project   # TUI
npm run desktop                                    # desktop app, same service and sessions
```

`npm start` runs the TUI from the installed `@moguri-dev/tui` package, and
`npx moguri` its CLI; their sources live in
[moguri-tui](https://github.com/moguri-dev/moguri-tui).
`npm run service` runs the installed SDK's service. State goes to
`~/Library/Application Support/Moguri` unless `MOGURI_STATE_DIR` points to a
private directory; use a separate one for development. The service writes
diagnostics to `service.log` in that directory; see
[state, policy and diagnostics](setup.md#state-policy-and-diagnostics).

### Linux

On Debian or Ubuntu, a development machine needs, besides the toolchain above:

```sh
sudo apt install xvfb dbus-x11 gnome-keyring ripgrep openssh-server squashfs-tools
npm exec -- playwright install --with-deps chromium   # also installs the libraries Electron needs
```

The end-to-end suite needs a display, a D-Bus session and an unlocked keyring.
On a desktop login you have all three. Headless, in a container or over SSH,
create them for the run; the keyring is new and its password is thrown away:

```sh
dbus-run-session -- bash -c '
  head -c 32 /dev/urandom | base64 | gnome-keyring-daemon --unlock --components=secrets > /dev/null
  xvfb-run -a --server-args="-screen 0 1920x1200x24" npm run test:e2e
'
```

An X11 or Wayland window that was never shown does not paint, so
`MOGURI_TEST_WINDOW=hidden` keeps the window out of the way only on macOS; on
Linux the test window is shown, which is why the suite runs under Xvfb.

**One switch gates everything that needs the SDK's Linux Local runtime:**
`LOCAL_PORTS_SDK` in [`scripts/local-ports.mjs`](../scripts/local-ports.mjs).
It names the first `@moguri-dev/sdk` that runs Local sessions on Linux and
Windows. With an older SDK pinned, on Linux:

- end-to-end tests that start a Local session are skipped with that reason
  (`localRuntime` in `tests/fixtures/desktop-host.ts`);
- spec files that attach documents run in a Playwright process of their own
  (`tests/fixtures/document-process.ts`). The released SDK counts part of the
  service's own memory as the document parser's on Linux, and refuses the
  document once that passes 384 MiB;
- `scripts/verify-linux-package.mjs` checks the window, the sandbox and the
  bundled `moguri` command, but not that the service connects;
- releases build the Linux packages and do not attach them.

`node scripts/local-ports.mjs`
prints the current answer. To try an unreleased SDK, install its tarball
without saving it (`npm install --no-save /path/to/moguri-dev-sdk-<version>.tgz`),
rebuild, and set `MOGURI_LOCAL_PORTS_RUNTIME=1` for that shell. Never commit a
`file:` dependency, a tarball or a changed pin; CI and releases never set the
variable.

Features that have no Linux port show the service's reason instead of hiding
or pretending: Sandbox, virtual disks and Stainless. Their
macOS specs are skipped on Linux by name (`MAC_ONLY_REASON`), and
`tests/e2e/linux-host.spec.ts` checks what Linux shows instead. Host-specific
words, keys and window chrome come from `apps/desktop/src/host-platform.ts`;
do not write "Mac", "menu bar", "Finder", "Keychain" or the Cmd glyph into
the renderer directly.

### Windows

A Windows 11 or Windows Server 2025 x64 machine needs Node.js 26,
[Git for Windows](https://gitforwindows.org), ripgrep, and
[Inno Setup 6](https://jrsoftware.org/isdl.php) for the installer. Use a normal
clone with `git config core.autocrlf false`; some tests assert exact bytes.

```powershell
npm ci
npm run build
npm test
npm run test:e2e
npm run package:windows        # release\Moguri-<version>-windows-x64.exe
```

- **The same switch** as on Linux, `LOCAL_PORTS_SDK`, decides whether
  [`windows.yml`](../.github/workflows/windows.yml) runs. With
  older SDK or TUI pins, `npm ci` fails there with `EBADPLATFORM`.
- Test windows are shown, as on Linux.
- `node scripts/verify-windows-package.mjs` installs the package for your own
  Windows user, uses it and uninstalls it. It refuses to start when Moguri is
  installed or has data, so run it on a throwaway machine.
- A test that cannot apply to Windows is skipped with a named reason from
  `tests/fixtures/windows.ts`. A test that merely fails there is a defect.
  `tests/e2e/windows-host.spec.ts` checks what Windows shows.
- A hidden test window keeps the `moguri` command under its own registry key
  (`MOGURI_TEST_CLI_REGISTRY_KEY`), never in your PATH.
- With `MOGURI_STATE_DIR`, use a folder inside your user profile. A folder that
  other accounts can read, such as one directly under `C:\`, is refused.
- `Moguri.exe --quit` closes a running app and its service. The installer uses it.

## Code layout

| Path | Contents |
| --- | --- |
| `apps/desktop` | The Electron main process and the React renderer |
| `node_modules/@moguri-dev/tui` | The `moguri` CLI and the OpenTUI terminal client, from [moguri-tui](https://github.com/moguri-dev/moguri-tui). The build's `dist/cli.mjs` shim runs its `./cli` entry for the app's `dist/moguri` launcher |
| `node_modules/@moguri-dev/sdk` | The SDK, protocol, local control plane and workers, from [moguri-sdk](https://github.com/moguri-dev/moguri-sdk). Clients import only `@moguri-dev/sdk`, `/node`, `/react`, `/mcp` and `/remote-bridge`; tests may also use the unstable `/testing` entry |
| `scripts` | Build, packaging, spikes, qualification and [release](releasing.md) tooling |
| `tests` | Node test runner suites; `tests/e2e` holds hidden Electron Playwright specs |
| `docs` | User, developer and architecture documentation; see the [index](README.md) |

The [architecture overview](architecture/overview.md), the
[implementation specification](implementation.md) and
[architecture decisions](architecture/decisions.md) explain how the pieces fit.
The [SDK reference](sdk.md) documents the public API and CLI.

## Checks

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | TypeScript for the desktop and tests |
| `npm run build` | Desktop bundles, the `dist/moguri` launcher with its `dist/cli.mjs` shim and `dist/THIRD_PARTY_NOTICES.md` |
| `npm test` | Full Node suite, including the covering-array milestone matrix. Run `npm run build` first: some tests execute `dist` bundles. TUI and CLI suites run in moguri-tui |
| `node --import tsx --test tests/<name>.test.ts` | One or more focused suites |
| `npm run test:e2e` | Hidden Electron end-to-end tests. Needs a build and `npm exec -- playwright install chromium` once |
| `MOGURI_E2E_WORKERS=4 npm run test:e2e` | The same suite with spec files side by side, for a faster local pass. Each test owns its state folder and app. The latency budgets assume an idle machine, so add `MOGURI_SKIP_LATENCY_BUDGETS=1` and rerun a budget failure alone before trusting it |
| `npm audit --audit-level=moderate` | Dependency audit |
| `npm run test:matrix` | Opt-in full 10,080-cell milestone matrix |

Documentation cites test evidence by file name. Since the
[D75](architecture/decisions.md#d75-sdk-and-tui-split-repository-moves-and-homebrew-prerequisites)
split, SDK, service and worker suites live in
[moguri-sdk](https://github.com/moguri-dev/moguri-sdk) and TUI and CLI suites
in [moguri-tui](https://github.com/moguri-dev/moguri-tui); a cited test that is
not in `tests/` here is in one of those repositories.

Tests use generated fixtures only: no real credentials, personal data,
microphones or live provider logins. Electron tests run hidden and never open
the real GitHub authorization page. Phase 0 and platform spikes
(`npm run spike`, `npm run spike:*`) are listed in `AGENTS.md`.

## Continuous integration

[`ci.yml`](../.github/workflows/ci.yml) runs on pushes to `main` and every
other branch except `release/**`. An Ubuntu job runs audit, typecheck, build
and `npm test`. One macOS job runs build, `npm test` and then the whole hidden
`test:e2e` suite with two workers (`MOGURI_E2E_WORKERS=2`), unsplit; a failed
unit test does not stop the end-to-end suite, so one run reports both. The `remote*.spec.ts` files, which run
real SSH, never run side by side. Electron downloads itself on first use, so the suite does that once before the workers start.
A `main` commit whose exact Git tree already passed on another branch in the
last day (a squash or fast-forward merge of an up-to-date pull request) is not
tested again by `ci.yml`, `linux.yml` or `windows.yml`: their first job,
[`reuse.yml`](../.github/workflows/reuse.yml), runs `scripts/passed-run.mjs` and
links the branch run. If it finds none, or fails, everything runs. All jobs set
up Node through
[`.github/actions/setup-node`](../.github/actions/setup-node/action.yml), which
saves npm's download cache only on `main`; a branch cannot read another
branch's copy, and those copies push `main`'s out of the 10 GB limit. CI uses one macOS runner per
push, because hosted macOS arm64 runners are scarce and every job waits for
its own. Keep it at one: when
GitHub is short of macOS runners it cancels a queued job with "The job was not
acquired by Runner of type hosted", which a rerun also fixes. Jobs install the public SDK
package with the workflow's own `GITHUB_TOKEN`. A new push to a branch cancels
that branch's superseded run; `main` keeps one run per commit. A push that only
changes Markdown starts no run. Pull request
events (including fork PRs) and tags do not trigger it, so still run the
relevant checks locally before pushing.

Shared macOS runners run the suites three to four times slower than a
developer Mac, so CI sets `MOGURI_TEST_TIME_SCALE=4`. It stretches harness
deadlines only: `waitFor`, per-test and polling timeouts, the milestone
runner's cell and setup timeouts and Playwright's waits, each wrapped in
`ciTime()` from `tests/fixtures/time-scale.ts`. Product latency budgets that
tests assert (for example the startup and input budgets) are never scaled, and
CI never retries failed tests. Wrap new harness timeouts in `ciTime()`. A
committed `test.only` fails the run on CI, and each failed test is listed in
the run summary.

In a spec, wait for what the user would see before sending input. A DOM fact
such as a loaded `<img>` can be true before React has rendered the state that
handles the input, and the keys or clicks are then dropped. Wait for the
control's own readiness instead, for example the markup canvas losing
`aria-busy`.

Those runners still miss the budgets in `tests/fixtures/latency-budgets.ts`, so
CI also sets `MOGURI_SKIP_LATENCY_BUDGETS=1`: a missed budget is logged as
"Latency budget not enforced on CI" instead of failing. Hosted releases (D91) report them the same way. Local runs and
`scripts/release.sh`, which clears the variable, always enforce them. Inline
budget checks in a spec follow the same switch through
`latencyBudgetsEnforced`. The end-to-end step also sets `DEBUG=pw:browser`, so the job
log includes each hidden app's stderr, such as a refused close or a browser
host report, for failures that only happen on the runner.

[`linux.yml`](../.github/workflows/linux.yml) runs on the same pushes and reuses
passed branch runs the same way. It runs
the desktop end-to-end suite on `ubuntu-latest` in four shards, each with its
own Xvfb display, D-Bus session and unlocked keyring, with the same time
scaling as the macOS suite. It also calls
[`linux-package.yml`](../.github/workflows/linux-package.yml), which builds the
`.deb` and the AppImage on `ubuntu-latest` (x64) and `ubuntu-24.04-arm`
(arm64), installs the `.deb` in a clean Debian 12 container and runs the
AppImage in a clean Ubuntu 24.04 container, and starts each one. It publishes
nothing.

The tag-triggered
[`release.yml`](../.github/workflows/release.yml) verifies and publishes
releases; see [releasing](releasing.md).

## Packaging

`npm run package:mac` builds an ad-hoc-signed development app, DMG, ZIP and
integrity manifest under `release/`. `npm run verify:update` checks the ZIP
through the production updater and the DMG layout without launching the app.
Packaging requires `LICENSE.md` and the generated third-party notices in the
app bundle; see [third-party components](third-party.md).

`npm run package:linux` builds the Linux packages for the architecture it
runs on, on Linux only: `release/Moguri-<version>-linux-<arch>.deb`, the
`.AppImage`, a `.SHA256SUMS` file and, when both packages are there, the
updater's `.manifest.json`. It needs `dpkg-deb` and `mksquashfs`
(`squashfs-tools`), and downloads the AppImage runtime, pinned by release and
SHA-256 in `scripts/linux-package-files.mjs`; pass
`--appimage-runtime <file>` to `scripts/package-linux.mjs` to use a copy you
already have, or `--formats deb` to skip the AppImage. The packages are not
signed. `node scripts/verify-linux-package.mjs --format deb` (or `appimage`)
installs the package in a clean container with Docker, starts it under Xvfb
with a D-Bus session and a new keyring, and checks the window, that the
Chromium sandbox is on and that the bundled `moguri about` answers.
`scripts/package.mjs` and the macOS packages are unchanged.

## Documentation

Put durable documentation under `docs/` and update the relevant setup,
settings, architecture or protocol page in the same change. Keep the
[README](../README.md) short and link here instead.

The website's screenshots come from `tests/e2e/website-captures.spec.ts`: the
desktop app, the terminal UI and the phone client, all showing the same invented
project. It needs tmux (`brew install tmux`) and runs only when it has an
absolute output directory:

```sh
MOGURI_WEBSITE_CAPTURE_DIR="$PWD/.moguri/website" npx playwright test tests/e2e/website-captures.spec.ts
```
