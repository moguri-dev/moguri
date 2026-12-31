# Settings reference

The desktop Settings pages keep their on-screen text short. These pages hold the full
behavior, limits and safeguards behind each setting. The [design rules](../design.md) describe how
Settings presents them; the linked architecture contracts remain authoritative for implementation.

The rail lists only the 9 pages below. Each page shows all of its sections on one scrolling
page; see [Settings rail structure](../design.md#settings-rail-structure).

## General

- [General](general.md)
- [Repositories](repositories.md)
- [Project](project.md)

## Models

- [Providers](providers.md)
- [Local models](local-models.md)
- [Kupo routing](kupo-routing.md)
- [Decision providers](decision-providers.md)

## Integrations

- [GitHub](github-workflows.md) (previously "GitHub workflows")
- [Linear](linear-workflows.md) (previously "Linear workflows")
- [MCP gateway](mcp-gateway.md)
- [sql-not-so-lite](sql-not-so-lite.md)
- [Stainless](stainless.md)
- [Phone](phone.md)
- [Other computers](other-computers.md)
- [Plugins](plugins.md)
- Marketplace: no additional detail beyond the on-screen text.

## Execution and permissions

- [Guardrails](guardrails.md)
- [Sandbox](sandbox.md)
- [Remote SSH](remote-ssh.md)
- [Subagents](subagents.md)
- [Scripts](scripts.md)
- [Lifecycle hooks](lifecycle-hooks.md)
- [Dependency cache](dependency-cache.md)

## Sessions

- [Startup defaults](startup-defaults.md)
- [Confirmations](confirmations.md)
- [Retention](retention.md)
- [Context compaction](context-compaction.md)
- [Budgets](budgets.md)
- [Artifacts](artifacts.md)
- [Candidates](candidates.md)

## Instructions

- [User guidance](user-guidance.md)
- [System prompt](system-prompt.md)
- [Skills](skills.md)
- [Knowledge tiers](knowledge-tiers.md)
- [Repository memory](repository-memory.md)

## Interface

Previously four groups (Appearance, Voice, Accessibility, Notifications).

- [Appearance](appearance.md)
- [Keyboard shortcuts](keyboard-shortcuts.md)
- [Voice dictation](voice-dictation.md)
- [Notifications](notifications.md)

## Experimental

- [Experimental features](experimental.md)
- [One chat](one-chat.md)

## About

- About Moguri: version, what is new in the installed version, and updates; see [GitHub updates](general.md#github-updates).

## Links to a setting

Every section and setting has an address that a chat answer can link to, for example
`#settings/appearance/color-palette`. Ask Moguri uses them to show where something is changed, and can
[change it on a card you confirm](ask-moguri.md); see
[Settings links](../design.md#settings-links) and [Experimental features](experimental.md#ask-moguri).
