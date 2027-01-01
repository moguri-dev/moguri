# Decision providers

Technical reference for **Settings / Decision providers**. The app shows a short summary;
this page keeps the full detail.

## Decision providers and Local Autopilot (page help)

Off by default, with no selected model. Explicitly select a bounded-model System One-compatible
transport, exact model ID, output/deadline/call bounds and separate hosted-data consent. Saving never
starts inference, selects a solver, changes Env or grants tools.

Current Autopilot automatically approves tools; `reviewDelegatedTools` applies only to retained legacy bounded
configurations. Technical questions need `kind: technical-choice`, an exact question and identical
offered choices, with freeform disabled. They are not user-only facts. Steering starts off and selects
only original user-authored id/text alternatives; `continue` and `askUser` are reserved.

## Who answers

| Provider | Needs |
| --- | --- |
| One of your models | A model from the list |
| Jev by TypeSafe | A full version, a TypeSafe key, a price under **Budgets** and permission to send questions out |
| Laya on your own server | An address, a checkpoint and the exact revision the server has loaded |

Each shows whether it is ready, and why not. Choices save at once; written values
have a **Save** button. Keys are kept in the OS keyring, never in settings.
**Check the server** asks Laya which revisions it has loaded; it runs no decision.
Jev and Laya are marked **Not proven yet**: their answers have not been checked on
real work. They work only in Local chats.

## Available model IDs

The disclosure was previously labeled "Available exact model IDs". Use the exact IDs listed there in the
policy JSON.

## Warning

Confidence and selected probability are separate, uncalibrated advice. Laya has its own two
thresholds, because its confidence is another measure. Remote/native (Sandbox) Autopilot stays
blocked and is never moved to the Local controller. There is no provider or model fallback, and a
decision never grants a new permission or a Git approval.

## Saved-policy readiness

After saving, explicitly select Autopilot in the composer. Inspect the model actor, original
request, raw output, charges and cancellation under Artifacts / Decision-provider observations. User
answers and approvals always win races against a decision.
