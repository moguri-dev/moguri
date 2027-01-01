# One chat (experimental)

Technical reference for **Settings / Experimental / One chat**. Contract: SDK
decisions D151 and D152. Design and open questions:
[moguri#188](https://github.com/moguri-dev/moguri/issues/188).

Off by default. The switch is a service setting of the current profile
(`experiments.oneChat`), so it also travels with the settings file.

## What turning it on allows

Moguri may start work in **any imported project** without asking first. Permissions,
command approvals, autonomy, budgets and merge rules stay as they are. Ask Moguri
warns and asks again before it turns the switch on.

## What you see

- **Chat**: one box. Moguri hands each message to one or more projects. It asks
  when it is not sure which one you mean. Its own words show only then.
- **Files**: **Attach** takes the same sources as an ordinary chat: a local file or
  folder, a project file, GitHub or another session. Images can be pasted, and a
  paste of more than 50 lines becomes a file. Every task the message starts or
  continues gets them. Moguri picks the project from the file names only; the
  content goes to the task's agent.
- **Slash commands**: type `/` to see them. `/review`, `/security`, `/performance`,
  `/debug`, `/impeccable`, `/spar`, `/critique`, `/roast-me`, `/fix-ci`,
  `/fix-conflicts` and `/address-review` go along with the message and the task
  runs them. `/stop` stops the routing. A reply to a task also takes `/continue`.
  Any other command is refused before anything is sent.
- **Task cards**: state, the agent's last reply word for word, its pull requests,
  questions and approvals. **Reply** goes straight to that agent. **Wrong project**
  stops the task and starts a correction in the box for you to finish.
- **Projects**: one chat per project with all of its tasks. Search, filter by state
  and sort.
- **Inbox**: open pull requests, dependency updates and vulnerabilities of your
  projects, read from GitHub when you open it. A list that could not be read is
  named, so an empty inbox is never a hidden failure.
- **Suggestions**: ideas above the box. Choosing one fills the box; nothing starts
  until you send it.

There is no sidebar, terminal, browser, code change panel or model choice. The
model is Kupo with Dynamic workflow. **Settings** and **Standard view** stay in the
header.

## Limits

- At most four tasks work at once; more wait their turn.
- Two tasks of one project that change the same files are checked every 30 seconds.
  The later one is told to adapt. Only tasks in their own worktree are compared.
- A reply on a task card takes text and commands. Send files from the box.

## On the phone and in the terminal

Both show the chat, the projects and the GitHub inbox of the same profile, with
files and the same commands. The phone opens it while the mode is on, and cannot
turn the mode on or off. In the terminal, `/one-chat` opens it, and
`/one-chat on` or `/one-chat off` changes the mode.

## Turning it off

**Standard view** turns the switch off. Every task becomes an ordinary chat in the
sidebar with its history, and running work continues. Turning it on again returns
to the same chat.
