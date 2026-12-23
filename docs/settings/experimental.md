# Experimental features

Technical reference for **Settings / Experimental**. The app shows a short summary; this page keeps
the full detail.

## Experimental features (page help)

Early features you can try before they are finished. Each one is a switch with a one-line
description. A switch saves when you change it and starts off. Experimental features may change,
stop working or be removed in any update. When no experiment is available, the page says so.

| Experiment | What it does |
| --- | --- |
| [Single chat](#single-chat) | One chat instead of projects and sessions |

## Single chat

You write in one chat. Moguri finds the project, starts an agent there and shows its last reply in
the chat. The sidebar, folders, sessions and panels are hidden; the gear at the top right opens
Settings.

**Turning it on lets Moguri start work in any project you added, without asking you first.** Commands,
approvals, budgets and merge rules stay as you set them.

- **A task is one card.** It shows the project, the state (Working, Waiting, Needs you, Done, Failed
  or Stopped), the agent's last reply word for word, and links to its pull requests and their CI.
  You never see the steps in between.
- **You get one notification** when a task is finished or needs you. A task that waits for CI is not
  finished.
- **Approvals and questions** appear on the card.
- **Reply** on a card goes straight to that agent. A new message in the chat can also continue an
  earlier task: Moguri decides, and asks when it is not sure.
- **Wrong project** stops the task and starts a sentence in the message box for you to complete.
- **Several agents** can work at once, at most four. More wait. When two change the same files,
  Moguri tells both, the one that started later adapts, and the chat shows one line.
- **Open pull requests** lists what your agents have open.

The model in the message box only finds the project. Agents use the model and autonomy of
[Startup defaults](startup-defaults.md). Slash commands do not work in this chat.

Turn it off and everything is there: each task is an ordinary session with its whole history, and the
chat itself is a chat named "Single chat". Running work continues. The mode is in the desktop app only;
the phone app and the terminal show the ordinary sessions. How it works:
[SDK documentation](https://github.com/moguri-dev/moguri-sdk/blob/main/docs/architecture/single-chat.md).

## Where a switch is stored

A switch is a desktop preference of the current profile on this Mac (`localStorage`, one entry per
profile). Another profile has its own switches. Removing an experiment from the app makes its stored
switch read as off. These switches are not part of `~/.moguri/settings.json` and do not sync.

An experiment the local service has to read is a service setting instead: Single chat is
`experiments.singleChat` in the profile's settings, so every window of the profile sees the same value.

## Adding an experiment

Add one entry to `EXPERIMENTS` in `apps/desktop/src/experiments.ts` (a stable id, a title and one
sentence), then read it with `isExperimentOn("the-id", profileId)`. If the service has to read it, add a
field to the SDK's `experiments` settings section and name it in `serviceSetting`. The entry gives the switch, its
search match and its settings address. Remove the entry when the feature ships or is dropped. A
setting that has already shipped never moves here.

## Ask Moguri

Ask Moguri can link to this page (`#settings/experimental`) and explain an experiment. It can
also propose turning one on or off, on a card you confirm; see [Settings from Ask Moguri](ask-moguri.md).
