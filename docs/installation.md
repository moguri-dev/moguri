# Installing, upgrading and removing Moguri

Moguri is a beta for Macs with Apple silicon, for [Linux](#linux) and for
[Windows](#windows); Linux and Windows builds start with 0.36.0. The Mac builds
are ad-hoc signed and **not notarized**: they are not Developer ID signed
production releases. The Windows installer is not signed either. To build from
source instead, see [development](development.md).

## Requirements

- A Mac with Apple silicon. There are no Intel Mac builds.
  [Linux](#linux-requirements) and [Windows](#windows-requirements) have their
  own requirements.
- An account with a supported model provider, or a configured local model.
  See [providers](settings/providers.md).
- Optional: the **Sandbox** environment installs the pinned SendBox runtime
  through its own reviewed setup; see [Sandbox](settings/sandbox.md). The
  **Remote** environment needs an SSH machine you configure; see
  [Remote SSH](settings/remote-ssh.md).

## Install with Homebrew

```sh
brew install --cask synctune-io/tap/moguri
```

The cask installs the same release DMG after checking its checksum, links the
`moguri` command, and keeps macOS quarantine, so the first launch still needs
**Open Anyway** as in step 4 below. After that Moguri updates itself, as after
a DMG install; see [Upgrade](#upgrade). For the terminal UI and CLI
without the app, use `brew install synctune-io/tap/moguri-tui` instead; both
install the `moguri` command, so choose one. See the tap's
[Moguri guide](https://github.com/synctune-io/homebrew-tap/blob/main/docs/moguri.md).

Installed either from `mbianchidev/tap`? That tap is closing.
[Move to the new one](https://github.com/synctune-io/homebrew-tap/blob/main/docs/migrating-from-mbianchidev-tap.md),
and don't skip the `brew trust` step: without it, Homebrew stops updating the app
and refuses to load the `moguri-tui` formula.

## Install from a release

1. Open the repository's GitHub **Releases** page and download
   `Moguri-<version>-macos-arm64.dmg` and `SHA256SUMS` from the same release.
2. In the folder that contains both files, verify the download:

   ```sh
   shasum -a 256 --check --ignore-missing SHA256SUMS
   ```

   It must print `OK` for the DMG. Do not open a file that fails this check.
3. Open the DMG and drag **Moguri** onto **Applications**.
4. Open Moguri from Applications. Because the build is not notarized, macOS
   blocks the first launch. If, and only if, you verified the checksum above:
   open **System Settings > Privacy & Security**, scroll down, click
   **Open Anyway**, then confirm **Open**. This follows
   [Apple's guidance for apps that are not notarized](https://support.apple.com/en-us/102445)
   and saves an exception for this app only.

Each release also publishes `Moguri-<version>-provenance.json`, which records
the exact source commit, and the updater's integrity manifest. The
[release process](releasing.md) explains what those prove.

### macOS launch troubleshooting

If macOS reports the app as damaged instead of offering **Open Anyway**, the
download quarantine is usually the cause for these ad-hoc-signed builds.
Moguri provides ad-hoc-signed macOS beta builds, not notarized production
releases. These steps apply only to a trusted `.app` whose source and
integrity you have verified with `SHA256SUMS`, if Gatekeeper blocks its first
launch because of download quarantine.

Move that verified `.app` bundle into `/Applications` first. The qualified
bundle is named `Moguri.app`; if your separately verified build uses a different
name, substitute its actual bundle name:

```sh
xattr -dr com.apple.quarantine "/Applications/Moguri.app"
```

Then reopen the app yourself from Applications. This removes quarantine
recursively from this app only; it does not verify, sign or notarize it.
Never use this for untrusted downloads or to bypass malware warnings, and do
not disable Gatekeeper globally.

## Linux

Each [release](https://github.com/moguri-dev/moguri/releases) from 0.36.0 on has
a `.deb` and an AppImage, for x64 and arm64. They are added some minutes after
the Mac files. Every push builds them, installs them in a clean container and
starts them; not every desktop and distribution was tried
([moguri-dev/moguri#161](https://github.com/moguri-dev/moguri/issues/161)).

### Linux requirements

- x64 or arm64 with glibc 2.28 or newer. Every push checks the `.deb` on Debian
  12 and the AppImage on Ubuntu 24.04. The arm64 `.deb` was also checked by hand
  on Ubuntu 22.04 and 24.04. Other distributions are not tested.
- A desktop session with a D-Bus session bus and an **unlocked Secret Service
  keyring**: GNOME Keyring, KWallet with its Secret Service interface, or
  KeePassXC. Moguri keeps its data key and every credential there and has no
  plain-text fallback. Without a keyring the app shows the service's reason
  and does not start.
- `git` and `rg` (ripgrep) for sessions, `xdg-utils` for opening links and
  files, and `openssh-client` for the Remote environment.
- For the terminal UI's copy action: `wl-clipboard` on Wayland, or `xclip` or
  `xsel` on X11.
- For the AppImage only: `fusermount3` (package `fuse3`), unprivileged user
  namespaces (see [the sandbox note](#appimage-and-the-chromium-sandbox)) and
  the shared libraries the `.deb` would install, among them GTK 3, NSS, ALSA
  and `libatomic.so.1` for the bundled Node runtime. Minimal systems often
  lack the last one: Debian and Ubuntu call the package `libatomic1`.

The `.deb` depends on the libraries the app needs and on `xdg-utils`, and
recommends the rest: `git`, `ripgrep`, a keyring, `libnotify4`, the tray
library and `openssh-client`. It suggests the clipboard tools.

### Install the .deb (Debian, Ubuntu)

```sh
sha256sum --check Moguri-<version>-linux-<arch>.SHA256SUMS --ignore-missing
sudo apt install ./Moguri-<version>-linux-<arch>.deb
```

`<arch>` is `x64` or `arm64`. The package installs the app under
`/opt/Moguri`, a menu entry and icons, and two commands: `moguri` (the CLI and
terminal UI, run by the bundled Node runtime, so no system Node is needed) and
`moguri-desktop` (the app). Remove it with `sudo apt remove moguri`.

### Run the AppImage (other distributions)

```sh
sha256sum --check Moguri-<version>-linux-<arch>.SHA256SUMS --ignore-missing
chmod +x Moguri-<version>-linux-<arch>.AppImage
./Moguri-<version>-linux-<arch>.AppImage
```

The AppImage installs nothing: no menu entry and no `moguri` command. Run the
bundled CLI and terminal UI through it instead:

```sh
./Moguri-<version>-linux-<arch>.AppImage moguri --version
./Moguri-<version>-linux-<arch>.AppImage moguri tui
```

**Settings > General > Command line** refuses to install a launcher from an
AppImage, because the files it would point to exist only while the AppImage
is mounted.

#### AppImage and the Chromium sandbox

Moguri never turns the Chromium sandbox off. The `.deb` ships the sandbox
helper setuid root, as Chromium packages do. An AppImage cannot, so it needs
unprivileged user namespaces. Ubuntu 23.10 and newer restrict them with
AppArmor: there the AppImage stops with a message that says so. Use the `.deb`
on Ubuntu, or allow user namespaces for this boot with
`sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` if you accept
that for every program on the machine.

### X11 and Wayland

Moguri follows Electron's default: it runs natively on Wayland in a Wayland
session and on X11 otherwise. To use XWayland instead, start it with
`moguri-desktop --ozone-platform=x11`. The window uses the desktop's own frame
and title bar, and the menu bar stays hidden until you press **Alt**.

### What differs from macOS

| Feature | On Linux |
| --- | --- |
| Local and Remote sessions | Run natively. |
| Sandbox environment | Unsupported. The Env picker shows the service's reason, and a Sandbox chat never runs as Local. |
| Virtual disks | Unsupported; **Settings > Retention** says why. |
| Stainless browser | Unsupported; **Settings > Stainless** shows the service's reason. |
| Updates | An AppImage in a folder you can write updates itself. For any other install the app shows the command to run; see [updates on Linux](#updates-on-linux). |
| Tray icon | Shown only on desktops with a system tray (GNOME needs an AppIndicator extension). Nothing depends on it. |
| Shortcuts | **Ctrl** where macOS uses **Cmd**; menus, tooltips and help show the Linux keys. A global shortcut under Wayland needs the desktop's global shortcuts portal. |
| Microphone | There is no system permission prompt; Moguri's own **Voice dictation** setting is the gate. The local speech runtimes are not qualified on Linux. |
| Credentials | The Secret Service keyring instead of the macOS Keychain. |
| State | `$XDG_STATE_HOME/moguri`, or `~/.local/state/moguri`, instead of `~/Library/Application Support/Moguri`. |

Not tested yet: a real GNOME or KDE login, a real tray, a real microphone, and
distributions other than Debian 12 and Ubuntu 24.04.

## Windows

Moguri runs natively on Windows 11 and Windows Server 2025, on x64. It does
not use WSL.

Each [release](https://github.com/moguri-dev/moguri/releases) from 0.36.0 on has
an installer, added some minutes after the Mac files.

### Windows requirements

- Windows 11 or Windows Server 2025 on x64. There is no Arm build.
- [Git for Windows](https://gitforwindows.org). Local sessions run their
  commands in its Bash. Without it the app opens and says so, and Local chats
  cannot start. Install it while Moguri runs; Moguri finds it within seconds.
- `rg` (ripgrep) for searching, for example `winget install BurntSushi.ripgrep.MSVC`.
- A local folder for your projects. Network folders are refused.

### Install on Windows

1. Download `Moguri-<version>-windows-x64.exe` and
   `Moguri-<version>-windows-x64.SHA256SUMS` from the same release.
2. In PowerShell, in the folder that contains both files, verify the download:

   ```powershell
   (Get-FileHash .\Moguri-<version>-windows-x64.exe).Hash -eq (Get-Content .\Moguri-<version>-windows-x64.SHA256SUMS).Split(' ')[0]
   ```

   It must print `True`. Do not run a file that fails this check. With the
   [GitHub CLI](https://cli.github.com) you can also check who built it:
   `gh attestation verify .\Moguri-<version>-windows-x64.exe --repo moguri-dev/moguri`.
3. Run the installer. It has no publisher signature, so Microsoft Defender
   SmartScreen says **Windows protected your PC**. If, and only if, you verified
   the download: choose **More info**, then **Run anyway**. A PC with Smart App
   Control or a company policy can refuse unsigned programs entirely.

The installer needs no administrator rights. It puts Moguri in
`%LOCALAPPDATA%\Programs\Moguri` for your Windows user only, with a Start menu
entry and an uninstaller. It does not change your PATH: **Settings > General >
Command line** adds the `moguri` command ([setup](setup.md#windows-command-line)).

`/VERYSILENT` installs without a window. Installing over a running Moguri
closes it first, which saves drafts and stops its service.

### What differs from macOS on Windows

| Feature | On Windows |
| --- | --- |
| Local sessions | Run natively, with Bash from Git for Windows. |
| Remote sessions | The Remote host is still a Mac or Linux computer. |
| Sandbox environment | Unsupported. The Env picker shows the service's reason, and a Sandbox chat never runs as Local. |
| Virtual disks | Unsupported; **Settings > Retention** says why. |
| Stainless browser | Unsupported; **Settings > Stainless** shows the service's reason. |
| Voice dictation | No local speech runtime is qualified on Windows. |
| Updates | Moguri does not check for or install updates. **Settings > General** links the releases page; run a newer installer over the old version. |
| Tray icon | In the notification area. Windows may keep it in the hidden icons menu. |
| Shortcuts | **Ctrl** where macOS uses **Cmd**. |
| Credentials | Windows Credential Manager instead of the macOS Keychain. |
| State | `%LOCALAPPDATA%\Moguri` instead of `~/Library/Application Support/Moguri`. |

Every push installs, uses and uninstalls Moguri on Windows Server 2025. Not
tested yet: a Windows 11 desktop, the SmartScreen prompt, a real microphone,
notifications a person clicks, and phone pairing over a real tailnet.

## First use

1. Sign in to a provider. In the desktop app, open **Settings > Models >
   Providers**; in the TUI, press **Ctrl+L** and pick one from the list.
   Complete the provider's own authorization yourself.
2. Pick a model. The composer shows **Env**, **Model**, **Autonomy level** and
   **Budget**. Defaults are Local, no model until you sign in or configure a
   local model, Manual and Unlimited.
3. Add a project, or start a project-free chat, and send a prompt. With
   Manual autonomy, Moguri asks before running shell commands. It edits files in the
   session's own worktree without asking.

The [setup guide](setup.md) covers every workflow in depth, and the
[Settings reference](settings/README.md) documents each setting.

## Command line tool

The app bundles the `moguri` CLI and TUI, but does not add them to your PATH.
Open the app and choose **Settings > General > Command line > Install
`moguri` command**, then follow
[the PATH instructions](setup.md#macos-command-line-installation).
On Linux the `.deb` already provides `moguri`; see
[Linux command line](setup.md#linux-command-line), and on Windows see
[Windows command line](setup.md#windows-command-line).

## Upgrade

- **In the app:** by default Moguri checks the upstream GitHub releases at
  startup and every four hours, verifies the ZIP against the release's
  integrity manifest and stages it. You review and confirm the install and
  restart. However many versions behind, it goes straight to the latest one. Public releases need no token. To raise GitHub's rate limit, save a
  read-only token under **Settings >
  General > GitHub updates**; see
  [General settings](settings/general.md#github-updates). Turn off
  **Check for and download updates automatically** in the same page to check
  only on demand.
- **Manually:** quit Moguri, verify and open the new DMG, and drag Moguri onto
  Applications to replace the old app.
- **With Homebrew:** Moguri updates itself in the app, as above. Versions
  before 0.36.2 could not: for them, quit Moguri and run
  `brew update && brew upgrade --cask moguri` once. `brew upgrade` leaves an
  app alone that already updated itself.
- **On Linux:** see [updates on Linux](#updates-on-linux).
- **On Windows:** download the newest installer from the releases page and run
  it. It replaces the old version and keeps your data.

After an update, the first start shows **Moguri was updated to X** once. **See
what's new** opens a page inside Moguri with every change since the version you
had before, release by release. Open it again from **Settings / About / See
what's new** or the command palette. It is read from the public GitHub releases
(the source the updater already uses). If they cannot be read, the page says so
and offers **Try again** and **Read them on GitHub**.

Moguri migrates its local state forward on first start. Migrations are
one-way: an older Moguri refuses newer state rather than deleting it, so you
cannot downgrade after running a newer version.

### Updates on Linux

Moguri checks for releases on the same schedule, with the same setting, as on
macOS. It verifies the size, SHA-512, version and architecture of each download, and a
signed [build attestation](https://docs.github.com/en/actions/concepts/security/artifact-attestations)
that proves the release workflow of `moguri-dev/moguri` built it. It refuses an
older version, and it installs nothing when it cannot reach
`tuf-repo-cdn.sigstore.dev` for the keys that check the attestation.

| How you installed it | What happens |
| --- | --- |
| AppImage, in a file and folder you can write | Moguri updates itself: **Restart now** replaces the file and starts the new version. The old file stays beside it until the new version has started, and goes back if it does not start. |
| AppImage in another place, for example `/opt` | Moguri downloads and verifies the update, then shows the command that replaces the file. |
| `.deb` | Moguri downloads and verifies the new `.deb`, then shows the `sudo apt install` command for that file. |
| Homebrew | The same as any AppImage in a folder you can write: Moguri updates itself. |
| Unpacked folder | Moguri links the release page. |

The command appears in a banner at the top of the window, with **Copy**,
**Release notes** and **Dismiss**. Dismiss hides the banner for that version;
**Settings > General > GitHub updates** keeps the command. Moguri never runs
`sudo` for you. Run the command in a terminal, then quit Moguri and open it
again. apt may print a notice that the user `_apt` cannot read the file, because the
download is in your private state folder; the package is still installed.

An AppImage keeps its file name when it updates itself, so a name without a
version, such as `Moguri.AppImage`, stays correct.

You can check a download yourself with the
[GitHub CLI](https://cli.github.com/manual/gh_attestation_verify):

```sh
gh attestation verify Moguri-<version>-linux-<arch>.deb --repo moguri-dev/moguri
```

## Where your data lives

Moguri stores its encrypted state in `~/Library/Application Support/Moguri`,
or in `MOGURI_STATE_DIR` if you set it. Credentials live in the macOS Keychain.
On Linux the state is in `$XDG_STATE_HOME/moguri` or `~/.local/state/moguri`,
and credentials are in the Secret Service keyring.
On Windows the state is in `%LOCALAPPDATA%\Moguri` and credentials are in
Credential Manager.
See [state, policy and diagnostics](setup.md#state-policy-and-diagnostics).

## Remove Moguri

1. If you installed the command line tool, use **Settings > General > Command
   line > Remove `moguri` command** first. It removes only the unchanged
   launcher it created, not the PATH line in your shell startup file.
2. Quit Moguri and move `Moguri.app` from Applications to the Trash, or run
   `brew uninstall --cask synctune-io/tap/moguri` if you installed it with
   Homebrew.

On Windows, use **Settings > Apps > Installed apps > Moguri > Uninstall**. It
closes Moguri, removes the app, its Start menu entry and the `moguri` command
from your PATH, and says where your data stays: `%LOCALAPPDATA%\Moguri`, the
`.moguri` folder in your user folder and Credential Manager. The app's window
data stays in `%APPDATA%\moguri`.

Removing the app keeps your state directory and Keychain entries, so a later
reinstall picks up where you left off. Delete them only if you intend to
discard your sessions, artifacts and saved credentials.
