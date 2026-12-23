# Phone

Technical reference for **Settings / Integrations / Phone**. Contract:
[phone gateway](https://github.com/moguri-dev/moguri-sdk/blob/main/docs/architecture/phone-gateway.md)
(SDK D86). Setup walkthrough: [Phone gateway](../setup.md#phone-gateway).

## Page help

Steer sessions from a phone on your tailnet. The gateway listens only on
`127.0.0.1` and is published to your tailnet by Tailscale Serve. Off by default.

## Let paired phones reach Moguri

A checkbox that saves immediately. It can only turn on once at least one allowed
login exists. Turning it off closes the listener and every phone connection;
paired devices stay paired.

## Let paired phones use session terminals

A checkbox that saves immediately, off by default. A phone can open a terminal
in a session's folder and run commands there as you, with no approval step.

## Notify paired phones

A checkbox that saves immediately, off by default. Sends questions, approvals,
finished, failed and stopped turns, CI results and automation results. The
session name and the start of the response are included only while
**Include session title and message preview in OS banners and phone
notifications** is on under **Notifications**.

## Allowed Tailscale logins

A list whose Add and Remove save immediately. Every request must carry one of
these logins in the `Tailscale-User-Login` header that Tailscale Serve sets.
Removing the login a phone was paired with stops that phone until you add it
back.

## Tailscale Serve

Shows the exact `tailscale serve --bg --https=443 http://127.0.0.1:PORT`
command, with **Copy command**. Moguri never runs `tailscale` itself.
On Windows, run the command in PowerShell; the Tailscale installer puts `tailscale` on your PATH.

## Port

A written value (**Local port**, 1024 to 65535) with an explicit **Save**. Default `47831`; a port
you saved earlier stays. Changing it restarts the listener; update the `tailscale serve` target to match.

## Pair a phone

Creates an 8-character code that works once, for 5 minutes, and is kept only in
memory. The page shows the code with a countdown. A new code replaces the old
one. The receipt never records the code. **Pair a phone** needs the gateway on.

## Paired phones

Each device shows its name, login and pairing time. **Unpair**, then
**Unpair now**, revokes the device's token at once and closes its
connection. Only a SHA-256 digest of each token is stored.
