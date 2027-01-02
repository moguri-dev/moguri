# MCP OAuth, project-free chats and reviewed metachat

This user-requested slice extends the same SDK, service and append-only event
authority. It does not activate unattended self-modification, grant model
authority over settings or replace the existing execution boundaries.

## Guided advice and actual answers

Protocol/migration 15 adds optional offered-choice recommendations to the
existing `ask_user` call. The current solver can supply one zero-based
`recommendation.choiceIndex` and a bounded `reason` in Guided mode. The service
validates actual option membership and stamps actor/model/provider/step/call
from the already committed solver result, never from model-supplied identity.
An open-ended question cannot manufacture a recommended user-only fact.

There is no auxiliary model call or second agent loop. The same solver call
already reserves/reconciles its budget. Advice never answers the question:
the user may choose another option, queue text without answering, or stop.
Guided approval text must belong to that exact model step and tool call;
historical narration is not a current recommendation.

SDK/CLI preserve typed advice. Desktop and native TUI label it untrusted model
advice, without preselecting or automatically accepting the recommended
answer. The normal actual-user endpoint remains authoritative and records the
real user actor. Model advice cannot lift hard denial or Git policy.
Retained answer artifacts separately label recommendation and actual answer;
their model/user source digests remain distinct.

Migration 15 adds a transactional schema marker without rewriting ciphertext,
scoped receipts, wrapped keys or existing profile identities. Old questions
project null advice; restart cancels interrupted waits without an invented
answer or replay. Generated tests cover two-profile legacy recovery, injected
migration failure, cancellation, source attribution, actual native TUI choices
and no additional paid request. This is a Guided slice, not Jev, Autopilot
or automated question/approval/steering delegation.

## Reuse and Phase 0

Use the installed official MCP SDK (MIT) for protected-resource/issuer
discovery, client registration, OAuth authorization code/PKCE and refresh.
Node HTTP/crypto owns a temporary loopback callback; the explicit keychain
backend stores issuer/resource-bound client/token bundles. No extra auth
library, provider credentials, personal browser automation or token files.
`node scripts/engagement-spikes.mjs` qualifies the real helper using generated
loopback endpoints before feature work.
The real helper passed protected-resource/issuer discovery, dynamic client
registration, S256 PKCE, issuer/resource-bound exchange and refresh against
generated endpoints in approximately 16.5 ms. No real account was authorized.

Project-free sessions use a real null project association, never a synthetic
folder/project. Protocol 72 adds the user-selected
[Home execution binding](project-free-execution.md) for ordinary **Local**
chats: approved filesystem/command tools, Agent output and configured global
MCPs do not require a project. Capture canonical Home/device/inode once and
never substitute a previous checkout, state directory, replacement Home or
another Env. This is host execution, not filesystem containment or a tool grant.
Repository memory, plans and project publication still require a real project.
Browser control retains its actual native host lease and explicit user toggle.
Git/GitHub commands need explicit repository/checkout targets, not a guessed
association or silent login. Model-only conversations remain independent;
actual Home writes use independently retained exact-root ownership rather than
a fake shared project. Private tool-less owners remain root-less.

## OAuth boundary

OAuth starts only through a user-only SDK/client action. Authorization URLs
are presented for an explicit browser action; a model cannot begin login,
answer consent or obtain credentials. Code verifiers/state stay in bounded
memory, callbacks are exact/single-use and no authorization code/token is
written to command receipts, conversation or event payloads.

Retain the SDK's issuer metadata and RFC 8707 resource binding. Refresh uses
only an existing grant; failure requires login rather than anonymous or
bearer fallback. Never retry a tool invocation to conceal an auth failure.
Cancel/expiry/shutdown/project removal settle the owned callback and prevent
late secret writes. Tests inject generated vaults and OAuth servers.
Newly exchanged grants carry their authorization ID and are unusable without
the matching durable connected event. Cancellation during a native secret write
awaits and scrubs it; an uncertain cleanup is explicitly failed/blocked, not
reported as cancelled successfully. Global accounts survive origin-session or
project removal; historical project-owned resource keys are explicitly removed.

Servers without dynamic registration can use a user-supplied public or
confidential client, including an exact registered
`http://127.0.0.1:PORT/oauth/callback` URI. An occupied fixed port fails without
falling back to a new registration. No confidential secret enters settings,
shell arguments, events or the model.

## Past prompts and metachat

Protocol 59's `/suggestions` and the desktop's **Review my past prompts** dialog
start from a preview of deterministic usage gaps and bounded prior user prompts.
Opening it creates no hidden session, downloads no source and makes no model
call. Choosing a project, or `/suggestions session`, narrows the scope;
explicit non-null SDK session previews retain project/project-free scoping.
Cross-project model analysis still requires exact source/model preview and
consent, not automatic sending or configuration changes. Generation uses the shared
worker/provider/accounting/cancellation path, never hidden model calls.
Preview includes at most 12 prior agent/side sessions and the last eight user
prompts from each, at most 4,000 Unicode characters per prompt and 32 KiB of
actual UTF-8 content in total. Control/model-subagent conversations are excluded.
The analysis chat retains only those exact approved excerpts as evidence, not
unreviewed tails of a truncated source. Cross-project hints require the reviewed
analysis path before becoming proposals. Its digest also binds observed gaps
and the selected model/environment; changed settings or sources require review
again. Gap checks inspect only this profile's actual saved configuration and
accounting, never claim a quality score, and do not enable optional features.

### Where the Suggestions page went (D108)

| On the old page | Now |
| --- | --- |
| Proposed skills, memory and hooks | Capabilities / Skills, with a dot on Capabilities while some wait |
| Proposed scripts, repeated tasks | Capabilities / Tools |
| Usage gaps | Ask Moguri, **Review my setup** (the `setup` diagnostics), and the setup notes in the past prompts dialog |
| Repeated guidance, **Propose instruction** | Past prompts dialog |
| Source prompts, consent, **Generate suggestions** | Past prompts dialog, **Start review** |
| Pending configuration review | Past prompts dialog, and the settings chat that proposed it |
| Scope select, all-projects switch | **Prompts from** in the past prompts dialog |

The `suggestions.preview` and `suggestions.generate` queries, the CLI and the TUI
command are unchanged, and stored proposals stay readable. A saved sidebar
layout that still names the page opens the default panel.

### Ask Moguri diagnostics and reports (D108)

The service redacts everything before a model or the desktop sees it; the
contract is in moguri-sdk's `docs/architecture/engagement.md`. The bundled
reference holds this version's docs, the desktop source and the SDK, protocol and
service source that the SDK package ships, so answers match what is installed and
work offline. Reading and searching it, and the `moguri_github` tool for Moguri's own
repositories, follow moguri-sdk D155. `scripts/moguri-reference.mjs` copies it, and the app package
leaves out the SDK's own copy. The desktop turns a `moguri_report` result into an
editable card. Only a click opens GitHub's new-issue page, with the text in the
URL. A text too long for a URL can only be copied.

### Ask Moguri settings links and proposals (D94)

Desktop only; no SDK or protocol change. The build writes `SETTINGS.md` into the
bundled reference from the Settings catalog (`settings-catalog.ts`, the same
data the rail and search use) and the per-section names in `settings-map.ts`. The
role instructions tell the model to link with `#settings/<section>/<setting>`
and how to propose.

| Output | Form | What the desktop does |
| --- | --- | --- |
| Link | `[Theme](#settings/appearance/theme)` | Opens Settings there ([Settings links](../design.md#settings-links)). |
| Setting change | A closed fenced block, indented or not, `moguri-setting-change` with `setting`, one of `to`, `add`, `remove` or `edit` with `to`, and optionally `project`, `item` and `from` | Checks it against the registry and shows a confirmation card. |
| MCP server | A closed fenced block `moguri-mcp-server` with `{ "name", "transport" }` | Shows a card whose only action fills the reviewed **Add a server** form. |

- **Untrusted advice.** Blocks are parsed only from a finished assistant message
  of an Ask Moguri chat (`isAskMoguriSession`). User prompts, tool results,
  reasoning and other chats never produce a card.
- **One registry.** `ASK_MOGURI_SETTINGS` in `ask-moguri-registry.ts` holds every
  setting: kind, scope, read, write, check, wording and, where needed, the
  warning. `ask-moguri-scopes.ts` has one scope per saved document (profile
  settings, application, project, board, policy, budgets, phone gateway and so
  on) with the command and revision Settings uses. `ask-moguri-setting.ts` plans
  a change and an Undo from those. `askMoguriSettingsMap()` writes the same list
  into `SETTINGS.md`.
- **Nothing falls through.** `ask-moguri-link-only.ts` names every other entry of
  `settings-map.ts` with its reason, and the secret fields. A test fails for an
  entry on no list or on two. An unknown address is link-only, and an unknown
  shape or an extra field (for example an acknowledgement) is refused.
- **Confirmation.** The card reads the value before from the live document, not
  from the model. **Apply change** reads it again, stops if it differs from what
  Now showed, and saves with that revision. For script trust that includes the
  listed scripts and their digests. **Undo** restores only the fields
  that change touched. A revision conflict or validation error is shown on the
  card and nothing is saved.
- **Protected settings.** An entry's `protect` returns the warning a change
  needs, by direction. A card with a warning asks a second time, and so does an
  Undo that needs one.
- **Secrets.** A secret address keeps no value: its card opens the field, on the
  row `item` names. Elsewhere `carriesCredential` drops a value that looks like a
  token, key or password before anything shows it.
- **MCP.** The proposal has no id, enabled flag, header, environment or
  credential field. The form saves through the existing settings path only when
  the user chooses **Add server**; sign-in and tool approval are unchanged.

`/meta` and `/metachat` create a settings-focused conversation for the chosen
scope. It always opens a new top-level chat in the current project (or project-free), never a child of the chat
that was open. Its tools read non-secret configuration or create exact reviewed
proposals. They cannot edit files, execute commands, authenticate MCPs or
approve/apply their own proposals. Normal optional evolution stays off.

Proposals support global/project settings, global user guidance, local repo
instructions and disabled skills. Every proposal retains source evidence,
target scope, exact content digest and base revision/digest. A user-only apply
checks the current base, shows risk, and records the actual user actor. Repo
instruction writes do not commit or push. Skills are installed disabled.
Concurrent decisions recheck both pending status and the live target revision.
An instruction file written before a storage/removal failure is explicitly
reported partial, with inspection/fresh-proposal guidance, not called success.
Credentials and connection secrets are neither readable nor editable by the
model. Advisory text and detected prompt patterns never become user approval.

## Attention and notifications

Atomically derive durable question/bell/done attention from actual approvals/failures/
completion, with conservative nonblocking question-text detection. Heuristic
questions are not structured user answers or permission decisions. Read
acknowledgement is distinct from responding/resolving the work.
Already-admitted runnable follow-up prompts suppress a premature done/waiting
indicator. Notification delivery follows the sequenced snapshot watermark and
does not replay old events on startup or when enabling banners.

Both clients expose per-session indicators and an attention list. Desktop can
show OS banners when the user enables them; banner content is generic by
default and foreground activity suppresses unnecessary OS banners. Native
notification tests never show an actual personal OS banner. TUI shares the
service state; OS banners require the desktop to be running.

Protocol99's [session Inbox](session-inbox.md) places that list after Dashboard
and adds exact actual-user notification deletion. Deletion retains an inactive
replay witness and cannot answer, approve, cancel or refund work. Session
deletion removes its notifications. The independently configured GitHub My work
inbox keeps its own observation/source contracts.

Protocol/database migration 6 must preserve schema-1 through schema-5 state,
encrypted grants, event identities and restart recovery. Profile-owned guidance,
proposals and skills survive individual session deletion. Project removal still
never deletes repository files or external PRs. CI remains main-push-only.

## Protocol-15 Guided qualification

The new source gate passes **247** local checks in **159,335.30 ms**,
including nine new advice/migration checks, the actual TUI, existing profile/
budget/SSH/recovery behavior and eight isolated System One prerequisites.
The packed external consumer exercises the actual compiled solver asking a
recommended question, the user choosing a different answer and an independently
retained model/user artifact. No extra recommendation request is counted.
Consumer install/rebuild/audit passes with zero findings.

The first full gate failed on a generated SSH-fixture teardown race: the test
closed its daemon/removed state before observing actual owned transport exit.
The fixture now closes the authority before its daemon and the workspace-change
regression awaits actual connection closure/worker cleanup. All seven focused
SSH cases and the full corrected gate pass. This is test ownership ordering,
not new proof of arbitrary remote descendant containment.

The hidden Guided flow verifies queue-only shortcuts, a different actual user
answer, untrusted solver provenance and real human tool denial. Compact
geometry checks require both choice buttons **and** the persistent composer
action fully inside the viewport. Text/advice scroll independently of those
actions. Package qualification is recorded separately in setup.
The actual **0.9.0-alpha.1** app passes all **20** hidden workflows in
**45.3 s**, plus strict signature/runtime/assets and DMG integrity. The exact
delivered SDK archive independently passes a fresh approved install/rebuild/
audit and actual compiled-worker Guided exchange, with no extra request and
zero audit findings. No personal account, microphone, model weights or live
decision provider is involved. This does not qualify automated delegation.

## Historical local qualification

The 0.6 source checkpoint passes 115 generated unit/integration/native-TUI
checks and eight hidden Electron workflows, including project-free chat,
explicit generated OAuth, exact configuration review and compact attention.
The clean locked install and external packed consumer audit report zero
vulnerabilities. The consumer independently imports/types all four entrypoints,
exercises project-free/metachat/configuration APIs and real macOS PTY I/O.
The final OAuth primitive rerun passed in 17.27 ms.

One external-consumer run concurrent with the other suites reported `EPERM`
during existing native PTY cleanup and correctly remained unconfirmed. Its
complete isolated rerun passed; no process-containment improvement is claimed
from that rerun. Known upstream FFI/deprecation and lazy Ghostty chunk notices
remain visible. No live account, browser authorization, OS banner, microphone
or model weights were used.

The actual 0.6 app passes all eight hidden Electron workflows. Independent
bundle checks verify the ad-hoc signature, declared mascot icon, bundled
Node 26.12, native PTY input/close, Ghostty assets and speech readiness without
weights. The compiled service also completes generated OAuth and an exactly
approved HTTP tool call from a project-free session; echoed credentials remain
redacted. No source-runtime substitution is used for that backend check.

`release/` contains the app, the checksum-verified 348,589,491-byte DMG,
270,153,686-byte ZIP and independently packed SDK tarball for `0.6.0-alpha.1`.
These are ad-hoc development artifacts, not notarized releases.
