# Other computers

Technical reference for **Settings / Integrations / Other computers**. Contract:
[host access](https://github.com/moguri-dev/moguri-sdk/blob/main/docs/architecture/host-access.md)
(SDK D150). Set up an always-on computer without a screen:
[headless host](https://github.com/moguri-dev/moguri-sdk/blob/main/docs/headless-host.md).

## Work on another computer

Pair with a Moguri on another computer: enter its address, a pairing code it made
and the name it should show for this computer. The name used here is optional.

- Its chats appear in the sidebar, those that wait for you first. Choose one, or
  **Work on** beside the computer's name, to switch the window to it.
  **Back to this computer** returns.
- Agents, files, accounts and keys stay on that computer. Its voice, app and
  update settings cannot be used from here.
- A computer that cannot be reached keeps its last known chats. Moguri tries again
  on its own.
- **Remove** ends this computer's access and deletes its token from the keyring.

Requests go from the window to this computer's own service, which adds the token.
The window never sees it. An address must use HTTPS, or `http://127.0.0.1` through
an SSH tunnel.

## Let another computer work on this one

Off by default. While it is on, a listener on `127.0.0.1` accepts paired computers.
Publish it on your tailnet with the command shown, which Moguri never runs for you.

- **Create a pairing code**: works once and expires.
- **End access**: closes that computer's connections at once.
- A paired computer can start agents and commands as you. It cannot change
  accounts, keys, profiles or access.
