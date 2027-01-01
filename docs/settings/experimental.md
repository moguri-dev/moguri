# Experimental features

Technical reference for **Settings / Experimental**. The app shows a short summary; this page keeps
the full detail.

## Experimental features (page help)

Early features you can try before they are finished. Each one is a switch with a one-line
description. A switch saves when you change it and starts off. Experimental features may change,
stop working or be removed in any update. When no experiment is available, the page says so.

| Experiment | What it does |
| --- | --- |
| [One chat](one-chat.md) | Replaces the window with a single chat that starts work in the right project |

## Where a switch is stored

A switch is a desktop preference of the current profile on this Mac (`localStorage`, one entry per
profile). Another profile has its own switches. Removing an experiment from the app makes its stored
switch read as off. The switches are not part of `~/.moguri/settings.json` and do not sync: the
service settings schema is closed. An experiment the local service has to read names its key in the
service's `experiments` section with `service` and is saved there instead.

## Adding an experiment

Add one entry to `EXPERIMENTS` in `apps/desktop/src/experiments.ts` (a stable id, a title and one
sentence), then read it with `isExperimentOn("the-id", profileId)`, or from the snapshot when it names a `service` key. The entry gives the switch, its
search match and its settings address. Remove the entry when the feature ships or is dropped. A
setting that has already shipped never moves here.

## Ask Moguri

Ask Moguri can link to this page (`#settings/experimental`) and explain an experiment. It can
also propose turning one on or off, on a card you confirm; see [Settings from Ask Moguri](ask-moguri.md).
