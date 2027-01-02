# Releasing Moguri

Releases publish a macOS arm64 DMG, an updater ZIP and its integrity manifest
to GitHub Releases. Every merge to `main` ships one on GitHub-hosted runners;
nothing runs on a personal machine
([D91](architecture/decisions.md#d91-releases-build-on-github-hosted-runners)).
`scripts/release.sh` stays the local fallback, the way to cut a minor, major or
exact version, and the only way to run real Sandbox VM tests:

```sh
scripts/release.sh 0.33.0          # or v0.33.0, 0.33.0-beta.1, 1.0.0-rc.1
scripts/release.sh --dry-run 0.33.0
```

`scripts/release.sh --help` lists every option.

## Every merge ships a release

Moguri is stable software from 0.32.0 on
([D85](architecture/decisions.md#d85-every-merge-ships-a-stable-release)).
Each merge to `main` starts the [Auto release](../.github/workflows/auto-release.yml)
workflow, serialized and never cancelled, so two quick merges ship two releases
in order. A merge that only changes Markdown releases nothing; it ships with the
next release. The workflow uses only the workflow token with per-job permissions:

1. **Plan** (`ubuntu-latest`, `scripts/release/hosted.mjs plan`). A merge that
   changed the version ships that version. Any other merge gets a
   `release: X.Y.Z` patch bump PR (with the newest stable `@moguri-dev/tui`
   pinned, as `release.sh` does), which the workflow opens and squash-merges. A
   version whose tag exists but whose release is still a draft is resumed from
   its tag, so a rerun never bumps, tags or drafts twice. It also looks for the
   branch CI run of the last day that passed on the release commit's files, or
   on its parent's when the bump changed nothing but the app's own version
   ([D91](architecture/decisions.md#d91-releases-build-on-github-hosted-runners)).
2. **Worker image** (`ubuntu-24.04-arm`). The pinned SDK's
   `prepare-worker-image.mjs --build --builder docker` builds the Sandbox worker
   image with docker buildx and exports `worker.oci.tar` and `image.json`
   (moguri-sdk D93). The digest is the job's output, never read back from the
   archive.
3. **Validate, package and attest** (`macos-15`, the release's only macOS
   job, because hosted macOS arm64 runners are scarce). `npm ci`, audit,
   typecheck, build, `npm test` and the whole hidden `npm run test:e2e` suite
   with two workers, on the release commit. Both suites are skipped when the
   plan found a CI run that covers the commit; the job links it. A bump that
   also pins a newer TUI changes a dependency, so it runs them. Nothing is
   packaged, drafted, tagged or published unless all of it passed. Then
   `node scripts/package.mjs --worker-archive ... --worker-receipt ... --worker-digest "$DIGEST"`,
   which assembles the bundled Sandbox distribution without Apple `container`,
   then `npm run verify:update` and `npm run verify:sandbox`. The second one
   fails the release when the app does not carry exactly the SendBox release and
   worker image that the pinned SDK reviewed. The image is downloaded outside the checkout,
   and the app takes only the root files listed in `scripts/package-files.mjs`.
   Packaging fails when the ZIP is larger than the 1 GiB that installed apps
   accept as an update. The tree must stay clean. Assets are staged
   with `scripts/release/assets.mjs` and the DMG, ZIP and manifest get
   [GitHub artifact attestations](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations).
4. **Draft, tag and publish** (`ubuntu-latest`). `hosted.mjs draft` creates
   or reuses the draft, uploads only missing assets and pushes the annotated
   tag; then `scripts/release/publish.mjs` runs the same source, checksum,
   digest and provenance checks as the Release workflow and publishes.
   Mounting the DMG and staging the update need a Mac, and step 3 did both
   before staging the files, so this job instead proves by SHA-256 that the
   draft holds exactly those files (`--verified-dir`). A tag pushed with the
   workflow token does not start `release.yml`, so nothing publishes twice.

To rerun after a failure, use **Run workflow** on Auto release; it resumes
from `main`. While `main` has not moved since the failed run, **Re-run failed
jobs** on that run is quicker: only the failed job reruns and publishing
then continues. Asset names are unchanged, so the Homebrew tap updater keeps
working. Verify a hosted release with
`gh attestation verify Moguri-X.Y.Z-macos-arm64.dmg --repo moguri-dev/moguri`.

**Latency budgets.** Hosted runners cannot meet the product latency budgets,
so hosted releases set `MOGURI_SKIP_LATENCY_BUDGETS=1` and report misses, like
CI. `scripts/release.sh` still enforces every budget; run it locally when a
change touches latency-sensitive code.

**Sandbox VM.** No GitHub-hosted runner can boot the worker VM, so tests that
start a real Sandbox stay local. Check that the first hosted release's DMG
starts a Sandbox session on a real Mac.

**Release watcher (optional).** `scripts/release-watch.mjs` (a launchd agent on
a Mac running `release.sh patch` every 15 minutes) is retired as the default.
Don't run it next to Auto release: both would release the same merge.

For a minor, major or exact version, run the script yourself:

```sh
scripts/release.sh minor          # or major, patch, or an exact 0.33.0
```

A prerelease's `patch` step releases it as stable, so `0.32.0-beta.3`
becomes `0.32.0`.

## Release contract

| Item | Decision |
| --- | --- |
| Destination | GitHub Releases of `moguri-dev/moguri` (formerly `mbianchidev/moguri`), which the in-app updater reads; see [Repository move](#repository-move) |
| Platform | macOS on Apple silicon (arm64). Linux x64 and arm64 packages are built by every release but attached only once the pinned SDK runs Local sessions on Linux; see [Linux packages](#linux-packages) |
| Signing | Ad-hoc signed; not Developer ID signed or notarized |
| Tags | Annotated `v<version>` on the squash-merged `release: <version>` commit on `main` |
| Versions | [SemVer 2.0.0](https://semver.org/spec/v2.0.0.html). Prerelease versions publish GitHub prereleases, which stable installs ignore. Build metadata (`+...`) is rejected because npm and the updater drop it |
| Build model | GitHub-hosted runners build, attest and publish every merge (D91, 2026-12-18); `scripts/release.sh` is the local fallback |
| Homebrew | The `moguri` cask and `moguri-tui` formula in `synctune-io/homebrew-tap`, which replaces `mbianchidev/homebrew-tap` (decided 2026-11-19), updated by the tap's own verified updater; see [Homebrew packages](#homebrew-packages) |

### Trust boundary

Hosted releases are built from the tagged commit by the Auto release workflow
and carry GitHub artifact attestations for the DMG, ZIP and manifest, so
"built from this commit by this workflow" is verifiable. The publish step
also proves the published files are exactly the uploaded ones: checksums,
GitHub asset digests and provenance agree, the update manifest matches the ZIP,
the DMG layout is correct, and the app's version and identity match the tagged
source. A local `release.sh` release has only the second guarantee: its
binaries come from the maintainer's Mac and the tag-triggered
[Release workflow](../.github/workflows/release.yml) re-verifies them. Neither
proves the binaries reproduce bit-for-bit. A draft stays editable by anyone
with write access until published, which is why publishing checks again
immediately before undrafting.

## Prerequisites

These apply to `scripts/release.sh`; hosted releases need none of them.

- macOS on Apple silicon with Node.js 26 (`.node-version`), npm, Git,
  Python 3.11+, Apple `container`, and the system `diskutil`, `codesign`,
  `ditto` and `shasum`.
- `gh` logged in to github.com with push access: `gh auth login --hostname github.com`.
- A classic token with `read:packages` in your user `~/.npmrc`
  (`//npm.pkg.github.com/:_authToken=...`), so `npm ci` can install
  `@moguri-dev/sdk` and `@moguri-dev/tui`: GitHub Packages needs a token even
  for public packages.
  The Release workflow reads it with its own `GITHUB_TOKEN`.
- The `origin` remote fetching and pushing `github.com/moguri-dev/moguri`, or
  the pre-transfer `github.com/mbianchidev/moguri` (SSH or HTTPS), with
  exactly one push URL. The verified origin selects the release repository and
  is passed to the Node helpers as `MOGURI_RELEASE_REPOSITORY`; the Release
  workflow uses `GITHUB_REPOSITORY`. Any other origin is refused.
- Working GitHub Actions. The script waits for main CI, and only the Release
  workflow can publish.
- Time and disk: the run executes the full CI-equivalent suite and builds a
  ~2 GB worker image and ~1.7 GB of release artifacts.

## What a local release does

1. **Preflight.** Checks the tools and GitHub auth, verifies `origin`, takes a
   per-repository lock, fetches `origin/main` and inspects the existing tag,
   release, `release/v<version>` branch and PR.
2. **Version policy.** Rejects invalid, backwards or already-published
   versions, and anything not greater than `main`'s current version. Warns
   (without stopping) when the version skips a component or prerelease counter.
3. **Bump.** In a temporary owned worktree at `origin/main`, runs
   `npm version <version> --no-git-tag-version`, which updates `package.json`
   and `package-lock.json`. It also pins the newest stable `@moguri-dev/tui`,
   never an older one, so every app ships the current `moguri` command and TUI.
   It commits `release: <version>` without signing or hooks. Your own checkout
   is never modified.
4. **Validate and package.** Runs `npm ci`, `npm audit --audit-level=moderate`,
   `npm run typecheck`, `npm run build`, `npm test`,
   hidden `npm run test:e2e`, `node scripts/package.mjs` and
   `npm run verify:update` and `npm run verify:sandbox`. Validation must leave the tree clean. This mirrors
   [CI](../.github/workflows/ci.yml), which skips `release/**` branches, but
   always enforces the product latency budgets that CI only reports
   (`MOGURI_SKIP_LATENCY_BUDGETS` is cleared for these runs).
5. **Pull request.** Pushes `release/v<version>` and opens a ready PR. It
   watches any PR checks; release branches have none by design. It then merges
   with `gh pr merge --squash --auto --match-head-commit`. GitHub merges
   immediately when nothing blocks. Rejection leaves the PR open; there is no
   admin merge or direct push to `main`.
6. **Main CI gate.** Verifies the merge commit is on `main` with the chosen
   version, then watches that commit's `CI` run with `gh run watch`. CI uses
   one concurrency group per commit, so a later push to `main` cannot cancel
   this gate. If `main` moved and the merged tree differs from the validated
   one, it validates and packages the merge commit again.
7. **Draft release.** Stages the DMG, ZIP, manifest,
   `Moguri-<version>-provenance.json` (source commit, tree and per-asset
   SHA-256) and `SHA256SUMS`. It generates notes from GitHub's change list
   plus install, upgrade and limitation sections, and uploads a draft targeting
   the merge commit.
8. **Tag.** Creates and pushes the annotated `v<version>` tag on the merge
   commit, which triggers the Release workflow.
9. **Release workflow.** Watches the exact run.
   [`scripts/release/publish.mjs`](../scripts/release/publish.mjs) checks that
   the tag is annotated, points to a `main` commit with that `package.json`
   version, and that the draft targets it with the right prerelease flag and
   exactly the five assets. It downloads them and checks GitHub's SHA-256
   digests, `SHA256SUMS`, provenance and the manifest. It runs
   `verify-update-package.mjs` on the real ZIP and DMG and audits dependencies.
   It rechecks that the draft and tag did not change, then publishes the
   release and marks stable versions latest.
10. **Verify publication.** Confirms the release is published and the tag
    points to the merge commit. It also checks that every published asset's
    digest equals the bytes this run uploaded, so a consistent but swapped
    draft cannot pass.

Failures print the stage, the failing job logs or URL, and the journal path.
Progress is recorded in `.git/moguri-release/v<version>/journal`. Validated
artifacts are kept beside it so a rerun can reuse them after checking their
checksums. If an end-to-end test fails, its Playwright traces are kept there too,
in `test-results`. Owned worktrees and the lock are removed on success, failure
and Ctrl+C.

## Network failures

GitHub calls (`gh` and the git fetches, `ls-remote` and pushes of the exact
release commit and tag) retry on their own when the network or GitHub fails
briefly: TLS handshake, read and SSH connection timeouts, dropped or refused
connections, and HTTP 500, 502, 503 and 504 answers. Each call is tried up to 5 times, waiting 5 s, then 10 s,
20 s and 40 s (at most 60 s). Any other error, such as a 404, missing auth or a
rejected merge, stops at once. `release.sh` and the Node helpers (including
`publish.mjs` in the Release workflow) share one list of transient errors in
`scripts/release/github.mjs`. Only calls that are safe to repeat are retried. A
write whose first attempt already landed fails its retry with a permanent
GitHub error, and a rerun then resumes from the state on GitHub. Creates that
could duplicate something run once: a failed `gh pr create` looks for the PR
GitHub may have opened anyway, a failed draft creation checks what GitHub
recorded, and asset uploads repeat in passes that send only the assets GitHub
does not list yet.

A `gh run watch` that loses the network also exits with an error. The script
then asks GitHub for the run's status and keeps watching until the run
completes or its timeout passes. A dropped connection therefore no longer
reads as a failed CI run. `gh pr checks --watch` works the same way: a failed
check stops the release, pending checks are watched again.

`MOGURI_RELEASE_GH_ATTEMPTS` (default 5) and `MOGURI_RELEASE_GH_RETRY_DELAY`
(first wait in seconds, default 5) tune this.

Apple `container` resolves names for its VMs through its own forwarder, which
can stop answering after a network or VPN change while the host still
resolves. The worker image's `apt-get` then fails with `Temporary failure
resolving 'deb.debian.org'`. Before validation and again right before
packaging, the script runs `nslookup deb.debian.org` in a pinned busybox
container. If that fails and only the BuildKit builder is running, it deletes
the builder, runs `container system stop && container system start` and checks
again. It never restarts Apple `container` while other containers run: it stops
and tells you to restart it yourself. `MOGURI_RELEASE_DNS_PROBE_IMAGE` overrides
the probe image.

## Rerunning after a failure

Rerun the same command. The script resumes from GitHub's live state and never
creates a second bump, PR, tag or release:

| State found | What a rerun does |
| --- | --- |
| Nothing pushed yet (local validation failed) | Starts over from fresh `origin/main` |
| `release/v<version>` branch, no PR | Verifies the branch is one `release: <version>` commit on `main`, revalidates unless matching artifacts exist, and opens the PR |
| Open PR | Verifies the head and version, revalidates if needed, then continues to merge |
| PR closed without merging | Stops. Reopen it or choose a new version |
| Merged, no tag | Continues from the recorded merge commit: CI gate, draft, tag, workflow |
| Draft exists | Reuses it if it targets the merge commit and every present asset matches. Uploads only missing assets; never replaces one |
| Tag pushed | Watches the Release workflow. If that run already failed, reruns its failed jobs once |
| Published | Only verifies the publication |

A rerun reruns the failed jobs of an already-failed main CI or Release run
once; it does not loop. Changed code under an existing remote tag needs a new
version. Never force-push a release tag or replace published assets.

## Local validation without publishing

```sh
scripts/release.sh --local-only 0.33.0
```

Runs steps 1 to 4 in an owned worktree and keeps the validated DMG, ZIP and
manifest under `.git/moguri-release/v0.33.0/build`. Nothing is pushed.
`MOGURI_RELEASE_STATE_DIR` moves the journal and artifacts elsewhere. Timeouts
can be raised with `MOGURI_RELEASE_CI_TIMEOUT`,
`MOGURI_RELEASE_WORKFLOW_TIMEOUT`, `MOGURI_RELEASE_MERGE_TIMEOUT`,
`MOGURI_RELEASE_DISCOVERY_TIMEOUT` and `MOGURI_RELEASE_CHECKS_TIMEOUT`
(seconds).

## Tests

`tests/release-version-policy.test.ts`, `tests/release-assets.test.ts`,
`tests/release-retry.test.ts`, `tests/release-script.test.ts` and
`tests/release-hosted.test.ts` cover version policy, the hosted release plan
(release, resume, bump, none), asset verification, dropped run and check watches, the release PR
lookup after a failed create,
dry-run state handling, `--local-only` cleanup and retries of transient
`gh` failures. They check that owned
worktrees, temporary directories and the lock are removed on success, on
failure and on SIGTERM. The script test uses a real
`git@github.com:mbianchidev/moguri.git` remote served through an SSH shim, a
fake `gh`, generated stand-ins for the slow npm checks and packaging, and a
disposable `HOME`. Lint the entrypoint and workflow with
`shellcheck scripts/release.sh` and `actionlint`.

## Linux packages

Part of [moguri-dev/moguri#161](https://github.com/moguri-dev/moguri/issues/161).
Both release workflows have a `linux` job that calls
[`linux-package.yml`](../.github/workflows/linux-package.yml): it builds
`Moguri-<version>-linux-<arch>.deb`, `.AppImage`, `.SHA256SUMS` and
`.manifest.json` for `x64` (`ubuntu-latest`) and `arm64` (`ubuntu-24.04-arm`) from the release commit,
installs each in a clean container and starts it.

A release must not ship a Linux build whose Local sessions cannot run, so the
`linux-assets` job runs only while `node scripts/local-ports.mjs` prints
`local-runtime=true`: the pinned `@moguri-dev/sdk` is at least `LOCAL_PORTS_SDK`
in `scripts/local-ports.mjs`. Then:

- the package check also waits for the app's service to connect;
- the `.deb` and AppImage get GitHub artifact attestations, and the signed
  bundle is kept as `Moguri-<version>-linux-<arch>.sigstore.json`;
- `linux-assets` runs **after** the macOS release is published and verifies the
  ten files (`scripts/release/linux-assets.mjs`): checksum files, manifests and
  attestations must match the packages, and `gh attestation verify` must accept
  the signer. It uploads the files the release does not have yet, the manifests
  last, never replaces an asset, and adds Linux to every part of the release
  notes: downloads, install, upgrade, limitations and files (`addPlatformNotes`
  in `scripts/release/notes.mjs`);
- `publish.mjs`'s final check accepts those ten names as optional assets.

## Windows installer

Both release workflows have a `windows` job that calls
[`windows-package.yml`](../.github/workflows/windows-package.yml), behind the
same `LOCAL_PORTS_SDK` switch as the Linux packages. It builds
`Moguri-<version>-windows-x64.exe` on `windows-2025` with Inno Setup 6, installs
it silently, runs a Local session in the installed app, installs over it,
uninstalls it, and attests the installer.

`windows-assets` then attaches the installer, its `.SHA256SUMS` and its
`.sigstore.json` after the macOS release is published
(`scripts/release/windows-assets.mjs`), with the same checks as on Linux, and
adds Windows to the same parts of the release notes. The two attach jobs share a
concurrency group, because both edit the notes.

- The installer is **unsigned**, so SmartScreen warns. No signing certificate
  exists.
- There is no updater manifest, because Moguri does not update itself on
  Windows.
- The app ID `dev.moguri.app`, the install folder and the toast activator CLSID
  in `apps/desktop/src/windows-app.ts` must not change: a newer installer finds
  the old version by them, and the terminal UI starts `Moguri.exe` from that
  folder.

## What the Linux updater reads

The updater in `@moguri-dev/sdk` looks for these files of its own architecture.
A release without the manifest is not offered on Linux, so a release that is
still uploading, or has no Linux packages, changes nothing for Linux users.

| Asset | Use |
| --- | --- |
| `.manifest.json` | Version, architecture, and the size and SHA-512 of both packages (`LinuxUpdateManifestSchema` in the SDK) |
| `.sigstore.json` | The attestation of both packages |
| `.AppImage` or `.deb` | The package that this install uses |

**No key to create or keep.** The attestation is a keyless Sigstore signature:
GitHub's runner gets a certificate that lives for minutes and names the workflow.
The app accepts only a certificate for
`.github/workflows/linux-package.yml` of `moguri-dev/moguri` (repository ID
1306091501), on a GitHub-hosted runner, from `main` or from the tag of that
version. **Renaming or moving that workflow file, building releases from another
branch, or recreating the repository stops updates for every installed Linux
app**: ship an SDK that accepts the new identity first. A release built by hand cannot
update Linux installs, because it has no attestation.

macOS updates are not attested yet: they still trust the release repository, the
manifest and the SHA-512.

The macOS release never waits for the Linux jobs and does not change: the
same five assets, the same draft, checks and publication. A failed Linux job
fails the workflow run but leaves the published macOS release as it is;
rerun the failed job to attach the packages. Linux packages have no publisher
signature besides the attestation. The Linux checksums are in their own per-architecture files, not in
`SHA256SUMS`, which the macOS updater and the Homebrew tap read.

Attaching after publication relies on releases being mutable, which they are
today. If the repository turns on immutable releases, the Linux packages have
to join the draft before publication instead, and `linux-assets` must become a
dependency of `publish`.

`tests/linux-package.test.ts` and `tests/release-linux-assets.test.ts` cover
the names, the control file, the menu entry, the AppImage launcher, the gate,
the manifest and the attach plan.

## Repository move

[#93](https://github.com/moguri-dev/moguri/issues/93) transferred this
repository to the moguri-dev organization. The owner kept the name
`moguri-dev/moguri` rather than the planned `moguri-dev/moguri-desktop`
([D75](architecture/decisions.md#d75-sdk-and-tui-split-repository-moves-and-homebrew-prerequisites)
revision, protocol 123). SendBox later moved to `sendbox-dev/sendbox`; packaging and
the SendBox updater read it there directly, while the pinned identity stays
`mbianchidev/sendbox` ([D80](architecture/decisions.md#d80-sendboxs-repository-move),
[D81](architecture/decisions.md#d81-reading-sendbox-at-its-new-name)).

- `scripts/release.sh` and its helpers accept only `moguri-dev/moguri` and
  the pre-transfer `mbianchidev/moguri`, and stamp the verified one into the
  update manifest. `moguri-dev/moguri-desktop` is refused.
- The in-app updater (protocol 123 and later) starts at
  `api.github.com/repos/moguri-dev/moguri`. It follows at most one same-origin
  301 to `api.github.com/repositories/<id>`, accepts either repository name
  and reads releases and assets through the ID path.
- Installs with protocol 121 or 122 start at `mbianchidev/moguri`, follow
  GitHub's redirect and then reject the `moguri-dev/moguri` name, so they stop
  updating and must be reinstalled by hand (accepted gap).
- Never create a new repository at `mbianchidev/moguri`; it would replace
  GitHub's redirect.
- GitHub redirects old repository, pull request, file and run URLs, but
  old issue URLs (`github.com/mbianchidev/moguri/issues/N`) return 404 to
  signed-out visitors. Link `moguri-dev/moguri` directly in docs.

<a id="homebrew-cask"></a>

## Homebrew packages

The owner chose on 2026-11-19 to publish Moguri through `mbianchidev/homebrew-tap`,
since moved to `synctune-io/homebrew-tap`
(first [#26](https://github.com/moguri-dev/moguri/issues/26), then part of
[#93](https://github.com/moguri-dev/moguri/issues/93)).
[mbianchidev/homebrew-tap#64](https://github.com/mbianchidev/homebrew-tap/pull/64)
(merged 2026-11-29) added two packages, with their guides in the tap's `docs/moguri.md` and
`docs/moguri-tui.md`:

- **`moguri` cask:** the release DMG, Apple silicon and macOS 13 or newer,
  `Moguri.app` and a `moguri` link to the bundled launcher, quarantine-preserving
  first-launch caveats, and a `zap` limited to
  `~/Library/Application Support/Moguri`.
- **`moguri-tui` formula:** the `@moguri-dev/tui` release tarball from
  `moguri-dev/moguri-tui` on Homebrew's Node.js, for terminal-only users.
  GitHub Packages needs a token even for public packages, so the formula
  installs the exact `@moguri-dev/sdk` tarball the TUI pins from the
  `moguri-dev/moguri-sdk` release instead.

Releases need no tap step. The tap's hourly updater picks up each published
prerelease, checks the DMG against its GitHub digest and `SHA256SUMS` (and the
npm tarballs against their digests and `SHA512SUMS`), and merges the version
bump after its own CI. Keep publishing the DMG as
`Moguri-<version>-macos-arm64.dmg` listed in `SHA256SUMS`; renaming it, or
publishing a stable (non-prerelease) version, needs a matching tap change.

The Moguri-side prerequisites are on `main` (protocol 121):

- The bundled launcher (`Moguri.app/Contents/Resources/app/dist/moguri`)
  follows its own symlink chain before locating the app, so a cask `binary`
  symlink works.
- The in-app updater treats an app from the cask like one from the DMG, and an
  AppImage from the cask like any AppImage
  ([D96](architecture/decisions.md#d96-homebrew-installs-update-themselves)).
  The cask therefore declares `auto_updates true`.
