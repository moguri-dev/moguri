<p align="center">
  <img src="assets/moguri.svg" alt="Moguri mascot: a round purple face with bat wings and a red antenna pom-pom" width="140">
</p>

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE.md)
![Platform: macOS arm64](https://img.shields.io/badge/platform-macOS%20arm64-lightgrey.svg)
![Status: beta](https://img.shields.io/badge/status-beta-blue.svg)

# Moguri

Moguri is a model-agnostic AI harness for serious engineering work. It runs
coding agents on your terms: you pick the model, where it executes, how much
it may do without asking, and how much it may spend. The same sessions are
available from a terminal UI, a desktop app, a CLI and an importable SDK. One
local service on your machine is the single source of truth.

It is for developers who want an agent they can inspect and stop, with
approvals, budgets and execution boundaries that are enforced by the service
rather than promised by a prompt. Moguri is original code built on maintained
open-source libraries. It is not a fork of another agent.

> [!NOTE]
> Moguri is **beta** for macOS on Apple silicon. Builds are ad-hoc signed
> and not notarized. See [what is not available yet](docs/remaining-milestone-gaps.md).

[Documentation](docs/README.md) · [Installation](docs/installation.md) · [Roadmap](docs/remaining-milestone-gaps.md) · [Issues](https://github.com/moguri-dev/moguri/issues) · [Releases](https://github.com/moguri-dev/moguri/releases)

![Moguri desktop: the session list on the left, a conversation with a formatted reply in the center, and the Insights panel showing the session's environment, model, autonomy level, budget and usage on the right](docs/assets/design/after-conversation-1280.png)

## Contents

- [Quickstart](#quickstart)
- [Why Moguri](#why-moguri)
- [How it works](#how-it-works)
- [Get started](#get-started)
- [Features](#features)
- [Documentation](#documentation)
- [Repositories](#repositories)
- [AI policy](#ai-policy)
- [Contributing](#contributing)
- [Security](#security)
- [License](#license)

## Quickstart

**From a release.** Download the DMG and `SHA256SUMS` from
[Releases](https://github.com/moguri-dev/moguri/releases), verify the
checksum, and drag Moguri onto Applications. The build is not notarized, so
the first launch needs **System Settings > Privacy & Security > Open Anyway**.
Follow the [installation guide](docs/installation.md) for the exact steps.

**With Homebrew.** `brew install --cask mbianchidev/tap/moguri` installs the
same DMG and the `moguri` command; the first launch still needs **Open Anyway**.

**On Linux.** [Releases](https://github.com/moguri-dev/moguri/releases) have a
`.deb` and an AppImage, for x64 and arm64. See
[installation](docs/installation.md#linux).

**On Windows.** [Releases](https://github.com/moguri-dev/moguri/releases) have an
installer for Windows 11 on x64. It is not signed, so Windows warns. Local
sessions need Git for Windows. See [installation](docs/installation.md#windows).

**From source** (macOS on Apple silicon, Node.js 26, and a classic GitHub
token with `read:packages` in `~/.npmrc`, which GitHub Packages needs even for the public `@moguri-dev/sdk` and `@moguri-dev/tui`;
see [development](docs/development.md#setup-and-running)):

```sh
git clone https://github.com/moguri-dev/moguri.git
cd moguri
npm ci
npm run build
npm start -- --project /absolute/path/to/project
```

The terminal UI opens on that project. Press **Ctrl+L** to sign in to GitHub
Copilot, **Ctrl+M** to choose a model and **Ctrl+K** for commands, then send a
prompt. Run `npm run desktop` in another terminal to open the same sessions in
the desktop app. You complete each provider's sign-in yourself; Moguri does not
read IDE login files.

## Why Moguri

- **Any model, one workflow.** GitHub Copilot, OpenRouter, the Anthropic API,
  the OpenAI API, a ChatGPT account, Gemini, Vertex AI, Amazon Bedrock, Azure
  OpenAI, xAI, Mistral, Groq, DeepSeek, OpenAI-compatible endpoints and local
  models. **Kupo** can route a task across the models you configured.
- **Autonomy you choose per session.** Manual (the default) asks before shell
  commands and external tools, and edits project files without asking. Guided
  recommends, and you confirm. Autonomous and Autopilot approve tools
  automatically within hard policy, which always wins.
- **Explicit execution boundaries.** Run on your own computer (Local), in a SendBox VM
  (Sandbox) or on your own SSH machine (Remote host). Moguri never silently falls
  back to Local.
- **Budgets and honest accounting.** Optional token and USD caps cover every
  model call. Unknown usage is shown as unknown, never as zero cost.
- **Nothing is lost.** Drafts, queues, sessions and artifacts survive
  restarts and crashes. Stopping work records exactly what was cancelled.
- **Tradeoffs.** Releases for macOS on Apple silicon only so far, beta quality, and many
  advanced workflows are not built yet (see the [roadmap record](docs/remaining-milestone-gaps.md)).

## How it works

```mermaid
flowchart LR
  TUI[Terminal UI] --> SDK
  Desktop[Desktop app] --> SDK
  CLI[CLI] --> SDK
  SDK[Moguri SDK] --> Service[Local service]
  Service --> Store[(Encrypted event store)]
  Service --> Workers[Model and tool workers]
  Workers --> Providers[Model providers]
  Workers --> Envs[Local / Sandbox / Remote host]
```

Every client talks to one local service through the same typed SDK, so a
session started in the terminal continues in the desktop app. The service
records everything as an append-only, versioned event stream in an encrypted
SQLite store, and migrates it forward on upgrade. Model calls and tools run in
supervised workers that the service can cancel. See the
[architecture overview](docs/architecture/overview.md).

## Get started

- **Composer controls:** every session has **Env**, **Model**,
  **Autonomy level** and **Budget**. Defaults are Local, no model until you
  sign in, Manual and Unlimited. Override them globally, per profile, per
  project or per session.
- **Providers and models:** connect them under **Settings > Models >
  Providers**, or configure [local models](docs/settings/local-models.md).
- **Projects:** add a repository and Moguri works in managed Git worktrees,
  normally finishing with a draft PR you review.
- **Command line:** install the `moguri` command from **Settings > General**
  ([details](docs/installation.md#command-line-tool)).

The [setup guide](docs/setup.md) covers every workflow, and the
[Settings reference](docs/settings/README.md) covers every option.

## Features

- Terminal UI and Electron desktop app sharing one local service, plus a CLI
  and an importable SDK
- Streamed conversations with queue, steer and interrupt delivery, persistent
  drafts and held prompts, scheduled prompts and automations
- Taggable `@` personas in linked subsessions and read-only dependency update
  roundups
- Native file, terminal and browser tools with reviewed approvals and a
  website allowlist
- Local, SendBox Sandbox and SSH Remote host environments with visible boundaries
- Kupo automatic routing, cascade and critique workflows, context compaction
  and per-call accounting
- Local Git, GitHub (issues, PRs, reviews, CI watching, releases) and Linear
  workflows
- Skills, plugins, an MCP gateway, repository memory and optional OpenTelemetry
  export, all off by default where they affect privacy
- Dashboard, Inbox, session analytics, profiles, themes and voice dictation

[Implemented capabilities](docs/features.md) records the full detail per
checkpoint, and [product vision](docs/vision.md) lists planned work, which is
not implemented yet.

## Documentation

The [documentation index](docs/README.md) links everything:
[installation](docs/installation.md) and [setup](docs/setup.md) for users,
[development](docs/development.md) and [releasing](docs/releasing.md) for
contributors, and the [architecture](docs/architecture/overview.md) and
[SDK](docs/sdk.md) references.

## Repositories

Moguri is split across the repositories of the
[moguri-dev](https://github.com/moguri-dev) organization. This repository is the
product hub: start cross-repository work here, then change each repository in
dependency order.

```mermaid
flowchart LR
  SDK[moguri-sdk] --> TUI[moguri-tui]
  SDK --> Mobile[moguri-mobile-client]
  SDK --> Desktop[moguri]
  TUI --> Desktop
  Mobile --> Desktop
  Mobile -. loaded from the phone gateway .-> Android[moguri-android]
  Desktop -. docs and screenshots synced .-> Site[moguri.synctune.it]
```

| Repository | What it holds | Status | Ships as |
| --- | --- | --- | --- |
| [moguri-sdk](https://github.com/moguri-dev/moguri-sdk) | `@moguri-dev/sdk`: typed client, protocol, local control-plane service, workers and the phone gateway | Beta | npm package on GitHub Packages, a patch release on every merge |
| [moguri-tui](https://github.com/moguri-dev/moguri-tui) | `@moguri-dev/tui`: OpenTUI terminal UI and the `moguri` CLI, pins the SDK | Beta | npm package on GitHub Packages, a patch release on every merge |
| [moguri-mobile-client](https://github.com/moguri-dev/moguri-mobile-client) | `@moguri-dev/mobile-client`: the phone web app (PWA) served by the phone gateway, pins the SDK | Alpha | npm package on GitHub Packages, released when a merged PR bumps its version |
| [moguri](https://github.com/moguri-dev/moguri) (this repository) | Electron desktop app, product docs, end-to-end tests and packaging; pins the SDK, TUI and mobile client | Beta | DMG and Homebrew cask, released on every merge by the Auto release workflow (`scripts/release.sh` is the local fallback) |
| [moguri-android](https://github.com/moguri-dev/moguri-android) | Android app: loads the mobile client from each paired computer and shows its notifications | Alpha | Signed APK on GitHub releases, when a merged PR bumps its version; installable with Obtainium |
| [moguri.synctune.it](https://github.com/moguri-dev/moguri.synctune.it) | The [website](https://moguri.synctune.it): landing page, downloads, user guide and developer docs, with this repository's docs synced into `vendor/moguri/` | Live | GitHub Pages on every merge to `main` |
| [.github](https://github.com/moguri-dev/.github) | Organization profile and project directory | Live | Organization profile |
| [moguri-ios](https://github.com/moguri-dev/moguri-ios) | iOS app | Placeholder | Nothing yet |
| [moguri-vsx-extension](https://github.com/moguri-dev/moguri-vsx-extension) | Extension for VS Code compatible IDEs | Placeholder | Nothing yet |
| [moguri-ssh](https://github.com/moguri-dev/moguri-ssh) | SSH integration for remote development | Placeholder | Nothing yet |
| [moguri-server](https://github.com/moguri-dev/moguri-server) | Moguri in the cloud on a VM, built on moguri-ssh | Placeholder | Nothing yet |
| [moguri-slack](https://github.com/moguri-dev/moguri-slack) | Moguri taggable on Slack, needs moguri-server | Placeholder | Nothing yet |
| [moguri-docs](https://github.com/moguri-dev/moguri-docs) | Standalone documentation | Placeholder | Nothing yet; docs live in this repository and on the website |
| [moguri-ide](https://github.com/moguri-dev/moguri-ide) | Experimental AI-assisted IDE with local model loading | Placeholder | Nothing yet |
| [moguri-decision](https://github.com/moguri-dev/moguri-decision) | Experimental provider-agnostic decision model | Placeholder | Nothing yet |
| [moguri-assistant](https://github.com/moguri-dev/moguri-assistant) | Experimental personal assistant built on the SDK | Placeholder | Nothing yet |

**Working across repositories.** Clone the repositories you need side by side
in one workspace folder (for example `~/workspace/moguri`,
`~/workspace/moguri-sdk`). A change flows in dependency order:

1. **moguri-sdk**: add the capability, protocol or service change. Merging
   releases a new SDK version.
2. **moguri-tui** and **moguri-mobile-client**: pin the new SDK exactly and
   use it. They can change in parallel. A protocol bump needs a mobile client
   release too, because phone pairing fails when the client and desktop
   protocol versions differ.
3. **moguri** (this repository): pin the new SDK, TUI and mobile client
   versions, build the desktop side and update `docs/`.
4. **moguri-android**: only when the native shell itself changes; it always
   loads the mobile client the desktop bundles.
5. **moguri.synctune.it**: after a desktop release, sync the docs and
   screenshots and add the release to the download page. See
   [`AGENTS.md`](AGENTS.md#website).

## AI policy

You are responsible for everything you contribute, including AI-assisted code,
documentation and assets. Review and test your contribution. You must be able
to explain what the code does and why it is needed.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first.
Coding agents must also follow [AGENTS.md](AGENTS.md). Everyone follows the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md),
never in a public issue.

## License

Moguri is licensed under the [MIT License](LICENSE.md). Third-party components
keep their own licenses; see [third-party components](docs/third-party.md).
