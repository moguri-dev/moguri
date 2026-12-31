# Settings from Ask Moguri

Ask Moguri can change every setting for you on a card you confirm
([D94](../architecture/decisions.md#d94-ask-moguri-settings-links-confirmed-changes-and-experimental-features)).
[Settings from Ask Moguri](../setup.md#settings-from-ask-moguri) describes the card. This page lists the
exceptions: what asks twice, which fields are secrets, and which entries of Settings it only explains
and links to. A test compares these tables with the app.

For a project setting, name the project in the chat when you have more than one. For a list, ask for one
entry at a time.

## Settings that ask twice

A change here can let agents do more without asking you, send data somewhere, run a program, remove a
safeguard, cost money or give every chat new instructions. The card says what it allows, and you confirm it a second time. Many of these
warn in one direction only: turning a safeguard back on, or clearing the value, needs one click.

| Section | Settings |
| --- | --- |
| General | Check for and download updates automatically; Enable metadata-only OTLP export; OTLP collector origin; OTLP trace sampling ratio; OTLP encoding; OTLP credential header names; Also send diagnostic logs; Add GenAI semantic conventions |
| Repositories | Automatically remove projects whose folder is gone |
| Project | Default project workspace; Installer when session work is done; Installer command; GitHub read access; Read-only folders; Denied folders; Remote workspace path; Play button script; Cleanup script; Project instruction override; Porto executable; Fix broken CI; Automatic conflict resolution; Project Documentation style; Project When solving merge conflicts; Project When fixing CI; Project When planning a feature; Project When debugging; Project startup control overrides; Project SendBox configuration (null inherits global); Project scripts; Reviewed project MCP servers; Import open issues and keep linked cards updated; Linked-PR GitHub read access; Repository script trust |
| Providers | Enable Claude Agent; Claude Code executable; Enable Codex Agent; Codex executable; Enable Antigravity Agent; Antigravity CLI executable; Enable Gemini CLI Agent; Gemini CLI executable; Update Claude Code automatically |
| Local models | Local model endpoints |
| Kupo routing | Allow hosted or network routing data; Enable Critique; Enable Council; Council size; Advanced automatic routing policy; Complete compound routing policy |
| Decision providers | Decision provider policy |
| Experimental features | One chat |
| GitHub | Wrap up when a request finishes; Follow up on new reviews and failed CI; Fix broken CI; Automatic conflict resolution |
| MCP gateway | Configured MCP servers |
| sql-not-so-lite | Use this daemon; SQL daemon endpoint |
| Stainless | Use Stainless; Stainless app location |
| Phone | Let paired phones reach Moguri; Let paired phones use session terminals; Notify paired phones; Allowed Tailscale logins |
| Guardrails | Default tool permission; Default autonomy; Global allowed environments; Local website allowlist; Tool and exact-command permissions |
| Sandbox | Allow the selected model provider's HTTPS endpoint and DNS aliases; SendBox configuration |
| Remote SSH | SSH target (null disables) |
| Subagents | Enable read-only subagents |
| Dependency cache | Registry |
| Scripts | Let the agent approve scripts with download or decode findings |
| Startup defaults | Global and current-profile startup defaults |
| Confirmations | Scheduling in an idle chat; Interrupted chats after a restart; Ask before attaching content from a session; Ask before closing the terminal pane; Confirm before detaching a child session; Ask before importing a repository a chat wrote code in; Allow Sandbox model retries from the saved workspace snapshot |
| Worktrees | Where sessions work |
| Retention | When deleting a session with subsessions; Confirm before archiving a session; Confirm before deleting a session; Confirm before archiving multiple sessions; Confirm before deleting multiple sessions; Delete archived sessions; Archived retention days |
| Budgets | Estimate costs from each model's provider API prices; Use API-price estimates for USD limits (not exact billing caps); Budget wind-down policy; Budget model estimates; Current-profile hard policy; Global hard policy |
| User guidance | Global user guidance; Open-source readiness; README sections; Issue types and fields; Pull request sections and evidence; Preferred technology stacks; Project bootstrap by language; Non-code writing style; Responses to the user; Community-file guidance; Security contact; Contributing contact; Preferred licenses; AI policy; Documentation style; When solving merge conflicts; When fixing CI; When planning a feature; When debugging; Instructions repository; Instructions branch or tag; Instructions file |
| System prompt | Editable system prompt |
| Skills | All skills; Skill gateway |
| Voice dictation | Enable voice dictation; Prepare microphone while composer is focused |
| Notifications | Include session title and message preview in OS banners and phone notifications |

## Secrets

Never part of a chat or a card. The card opens the field in Settings, focused and marked, and you type
the value there. A proposed value that looks like a token, key or password is dropped.

| Section | Settings |
| --- | --- |
| General | OTLP credential header values |
| Providers | Provider API key |
| Local models | API key |
| Linear | Linear personal API key |
| MCP gateway | Bearer credential (not saved in settings); Client secret, only if required |
| Decision providers | TypeSafe key; Laya key |
| Remote SSH | Remote model API key |
| Dependency cache | Bearer token |

## Link-only entries

These have an address but are not saved settings. Ask Moguri explains them and links to them.

### Group titles

A group title. Its settings have their own addresses.

| Section | Settings |
| --- | --- |
| General | You; Tour and hints; Profiles; Application; OpenTelemetry export |
| Repositories | Clone from URLs; Workspace folders; After adding |
| Project | User guidance overrides; Repository; New-session defaults; Folder access; Sandbox; Remote SSH workspace; Scripts; Run and cleanup; Preview port and Porto; Repository instructions and MCP; Project Kanban; Optional Linear team; Tour prompt for this repository; Isolated worktrees |
| Providers | Agent harnesses; Agent accounts; Local models; Chat names; Review agent; Claude Code sessions outside Moguri |
| Local models | Endpoint credentials |
| Kupo routing | Automatic context compaction; Complete policy; Decision model; Model and provider; Preferences; Workflows |
| GitHub | After each request; Git pushes; Branch names; Pull request automation; PR tour |
| MCP gateway | Servers; Remote MCP access |
| Guardrails | Allowed execution environments |
| Sandbox | Ready-to-use Sandbox |
| Remote SSH | Remote endpoint credentials |
| Scripts | Script reviews; Optional evolution |
| Startup defaults | Shared global model; Current-profile overrides |
| Retention | Encrypted storage; Keep awake; Automatic retention; Automatic cleanup; Structured answers; Session disk |
| Budgets | Local wind-down policy; Model-specific USD overrides |
| Artifacts | Documents |
| Candidates | Repository candidates; Cascade / Critique; Review staging and tests; Budget wind-down checkpoints |
| User guidance | Structured instruction templates; Instructions from Git |
| Skills | Find skills; Publisher keys; Blocked keys and versions |
| Voice dictation | Model; Microphone and activation |
| Notifications | Sounds; Custom sounds |
| Other computers | Work on another computer; Let another computer work on this one |

### Facts to read

Shows facts to read. There is nothing to change.

| Section | Settings |
| --- | --- |
| General | GitHub updates |
| Repositories | Import history; Registered projects |
| Project | Agent configuration found; Affected linked worktrees |
| Kupo routing | Model capabilities; Saved-policy availability |
| Decision providers | Saved-policy readiness |
| GitHub | Repository exceptions; Repository prompts |
| Remote SSH | Remote runs |
| Dependency cache | Dependency plan |
| Budgets | Model prices |
| Artifacts | Decision-provider history |
| Candidates | Interrupted Remote host and Sandbox operations |
| About Moguri | Moguri |

### Filters and selections

Only filters or selects what this page shows. Nothing is saved.

| Section | Settings |
| --- | --- |
| General | Inspected profile directory |
| Repositories | Original import batch |
| Project | Configuration project |
| Providers | Search model availability |
| Local models | Local model credential endpoint |
| MCP gateway | Server |
| Sandbox | Retained native execution; Retained native publication |
| Remote SSH | Remote model credential endpoint; Inspected remote run |
| Dependency cache | Package manager |
| Retention | Stored session filter; Stored session |
| Artifacts | Artifacts project; Search artifacts; Retained artifact; Artifact scope; Retained role index; Show archived documents; Retained decision |
| Candidates | Retained candidate; Retained candidate transport; Retained compound workflow; Retained budget checkpoint; Retained generation report; Retained role proposal |
| Skills | Search skill source; Saved skill publisher key |
| Repository memory | Search repository memory |

### Fields of a one-off action

Part of a one-off action: it does nothing until you run that action in Settings.

| Section | Settings |
| --- | --- |
| Repositories | Repository URLs; Import parent folder; Workspace folder path; Import once |
| Project | Branch for missing defaults; Managed worktree branch; Managed worktree base; Workspace reviewed for removal |
| Providers | AWS Region; Azure resource endpoint; Azure deployments |
| MCP gateway | MCP server name; MCP server type; MCP server command; MCP server arguments; MCP server URL; MCP server sign-in; Add a server; Client ID; Issuer URL; Registered loopback redirect URI |
| Phone | Tailscale login to allow |
| Marketplace | Hook definition JSON; Catalog source repository; Catalog commit SHA; Catalog path; Marketplace package name; Marketplace package version |
| Guardrails | Allowed website; Website allowance scope |
| Sandbox | Native source paths; Native publication repository |
| Subagents | Read-only assignment |
| Lifecycle hooks | Hook definition JSON; Catalog source repository; Catalog commit SHA; Catalog path; Marketplace package name; Marketplace package version |
| Artifacts | Artifact kind; Artifact name; Artifact folder; Artifact work item; Artifact text; Artifact repository project; Artifact source message; Promoted artifact kind; Promoted artifact name; Artifact destination root; Artifact commit branch; Also commit to a new local branch |
| Candidates | Candidate summary; Candidate file path; Proposed candidate file; Proposed file text; Candidate workspace name; Original candidate transport ID; Compound task; Compound request plan; Compound request architecture; Compound source paths; Compound new paths; Compound validation script; Compound test deadline; Remote checkpoint source paths; Checkpoint commit message; Candidate generation task |
| Skills | Skill source type; Skill source name; Skill source location |
| Knowledge tiers | Knowledge tier; Knowledge title; Knowledge text; Sky lifetime; Promotion tier; Promoted title; Reviewed compressed text |
| Voice dictation | Speech model path; Local WAV path |
| Notifications | Notification sound path; Sound reviewed for removal |
| Other computers | Address of the other computer; Pairing code from the other computer; Name for the other computer; Name of this computer there; Computer name |

### One-off actions

Runs a one-off action, which you start and confirm in Settings.

| Section | Settings |
| --- | --- |
| General | Command line; Settings file; Active profile |
| Repositories | Missing project folders |
| Providers | Accounts |
| MCP gateway | Exact MCP JSON arguments; OAuth connection |
| Phone | Expose it on your tailnet; Paired phones |
| Guardrails | Remembered approvals |
| Retention | Manage stored sessions |
| Skills | Global skill folders |
| Knowledge tiers | Promote |
| Repository memory | Coding-style knowledge |
| Voice dictation | Dictate into this session |
| About Moguri | Updates |

### Reviews

Needs a review in Settings of exactly what will change before it is saved.

| Section | Settings |
| --- | --- |
| Project | Remote name; New remote URL; Change remote URL |
| Providers | Watch Claude Code sessions started outside Moguri |
| Kupo routing | Model profile JSON; Lineage draft model; Lineage critic model; Reviewed draft lineage; Reviewed critic lineage; Lineage source kind; Lineage source URL; Lineage source text; Lineage review expiry; Lineage review limitations; Reviewed exact lineage source; Independent model pair |
| MCP gateway | Allow Remote MCP access forwarding; Confirm exact Remote MCP review |
| Marketplace | Installed capabilities |
| Sandbox | SendBox version to review; Publish to your files |
| Lifecycle hooks | Installed capabilities |
| Retention | Session storage location; Change storage location |
| Candidates | Reviewed compound input and model cost; Reviewed compound staging and test; Reviewed original checkpoint effects; Reviewed exact peer source; Reviewed accepted-work checkpoint Git branch; Approve one generation call and proposal retention |
| Skills | Skill permitted paths; Skill file access; Skill artifact signature; Pinned skill publisher; Skill publisher public key; Verify the publisher with an Ed25519 key I trust; Block reason; Saved publisher name; Saved publisher public key; Skill version digest to block |
| Voice dictation | Use a model you already have |
| Other computers | Let paired computers use Moguri here; Host access port |

### Parts of another setting

A part of another setting that Ask Moguri can change.

| Section | Settings |
| --- | --- |
| Kupo routing | First AI lab; Second AI lab |
| Dependency cache | Name; Registry URL (HTTPS); Packages or @scope/*, one per line; Advisory service URL |
| Notifications | Play a sound |
| Decision providers | Use decision advice; Who answers; Model that decides; Jev version; Laya address; Laya checkpoint; Laya revision; Laya needs a key; Allow questions to leave this computer |
