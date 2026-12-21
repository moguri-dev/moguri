# Experimental features

Technical reference for **Settings / Experimental**. The app shows a short summary; this page keeps
the full detail.

## Experimental features (page help)

Early features you can try before they are finished. Each one is a switch with a one-line
description. A switch saves when you change it and starts off. Experimental features may change,
stop working or be removed in any update. When no experiment is available, the page says so.

No experiment ships in this version, so the page shows its empty state.

## Where a switch is stored

A switch is a desktop preference of the current profile on this Mac (`localStorage`, one entry per
profile). Another profile has its own switches. Removing an experiment from the app makes its stored
switch read as off. The switches are not part of `~/.moguri/settings.json` and do not sync: the
service settings schema is closed, and an experiment the local service has to read needs its own
SDK settings section first.

## Adding an experiment

Add one entry to `EXPERIMENTS` in `apps/desktop/src/experiments.ts` (a stable id, a title and one
sentence), then read it with `isExperimentOn("the-id", profileId)`. The entry gives the switch, its
search match and its settings address. Remove the entry when the feature ships or is dropped. A
setting that has already shipped never moves here.

## Ask Moguri

Ask Moguri can link to this page (`#settings/experimental`) and explain an experiment. It cannot
propose turning one on or off: experimental features are outside the allowlist in
[D94](../architecture/decisions.md#d94-ask-moguri-settings-links-confirmed-changes-and-experimental-features).
