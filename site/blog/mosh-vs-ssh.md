---
title: "Mosh vs SSH: Which One for a Phone and Coding Agents"
description: "Mosh vs SSH, tested: what each does when your phone changes network or goes offline, why mosh still needs tmux, and when plain SSH over Tailscale is enough."
url: https://remotty.tech/blog/mosh-vs-ssh
datePublished: 2026-12-27
dateModified: 2026-12-27
---

# Mosh vs SSH: Which One for a Phone and Coding Agents

Mosh vs SSH comes down to your connection. SSH is fine while the network holds. Mosh logs in through SSH, then switches to UDP, so [its connection stays up](https://manpages.debian.org/stable/mosh/mosh.1.en.html) through sleep, a new IP address and a bad signal. For a coding agent, run tmux under either one: it is what keeps the agent alive.

## Mosh vs SSH: what we measured

We put a client and a server in two containers (OpenSSH 9.6, mosh 1.4.0, tmux 3.4) and broke the link between them. Rows marked “measured” come from that test; the rest is in mosh's [manual](https://manpages.debian.org/stable/mosh/mosh.1.en.html).

SSH and mosh compared

| Situation | SSH | Mosh |
| --- | --- | --- |
| Client gets a new IP (measured) | Frozen, still dead after 65 s | Answered within 5 s |
| 30 s offline, same IP (measured) | Back after about 25 s more | Back in about 1 s |
| 50 s offline, same IP (measured) | Back after about 5 s more | Back in about 2 s |
| 2 min offline, same IP (measured) | Back after about 98 s more | Back in about 1 s |
| 500 lines printed at once (measured) | All 500 in the scrollback | Only the last screen |
| Slow link | Each key waits for the server | Most keys echo at once |
| Port forwarding, sshfs | Yes | No |
| Needs | One TCP port | SSH, a UDP port, mosh on both ends |

For the offline rows we typed a line with the network down and timed how long it took to run afterwards, three times each. An agent printing during a 2-minute gap froze SSH for about as long (94 s). With nothing sent either way, SSH answered in under a second.

SSH's wait is partly luck. TCP [doubles its wait after every failed retry](https://www.rfc-editor.org/rfc/rfc6298#section-5), so after a long outage the next try may be seconds away or more than a minute.

## Why mosh survives a network change

An SSH session is one TCP connection, tied to its starting address. Mosh sends [encrypted UDP packets with increasing sequence numbers](https://mosh.org/#techinfo), and the server replies to wherever the newest valid packet came from.

![Diagram of a phone that changes network. Top: the ssh connection, tied to the old address, is cut. Bottom: mosh-client sends UDP from the new address and mosh-server keeps the same screen. tmux on the computer holds the agents in both cases.](https://remotty.tech/media/blog/mosh-vs-ssh-roaming.webp)
Mosh keeps your view of the session. tmux keeps the session.

It also sends the current screen instead of every byte. That is why [Ctrl+C still works](https://mosh.org/#techinfo) while a program floods the terminal, and why [only the visible screen is synchronized](https://mosh.org/#faq): whatever scrolled past is not in your phone's scrollback.

## Mosh does not replace tmux

The standard mosh client protects against a lost network, not a lost app. When we killed both clients, as can happen when a phone closes a background app, the program started over plain SSH died. The one started over mosh kept running, but a new `mosh` login opened a fresh shell.

Inside tmux, it was one attach away. So start both together:

```
mosh you@box -- tmux new -A -s main
```

`new -A` attaches to the session `main`, or [creates it if it doesn't exist](https://man.openbsd.org/tmux). tmux also keeps the lines mosh skips, up to its history limit: scroll with `prefix [` and Page Up. The exception is a full-screen program such as Claude Code in [fullscreen rendering](https://code.claude.com/docs/en/fullscreen): it keeps its own history, so press Page Up inside it.

## Do you still need mosh over Tailscale?

Less often. Tailscale's docs say an SSH session [may pause briefly but will stay connected](https://tailscale.com/docs/reference/ssh-over-tailscale#smoothly-switch-between-networks) when the phone moves from Wi-Fi to cellular, if the switch is quick. Two cases still favor mosh, which runs over UDP:

- **Longer gaps.** A tunnel or a lift is the “same IP” case in the table: if you typed or the agent printed during the gap, SSH can stay silent long after the signal is back.
- **Android.** One user's [open Tailscale issue](https://github.com/tailscale/tailscale/issues/22336) reports that TCP connections, SSH included, opened on mobile data close about two seconds after the phone joins Wi-Fi, with the developer option “Mobile data always active” on.

Mosh uses a UDP port [between 60000 and 61000](https://mosh.org/#usage). With Tailscale you [usually don't need to open any firewall ports](https://tailscale.com/docs/reference/faq/firewall-ports).

Is the link fine but tmux keys are hard on a touch screen? [remotty](https://remotty.tech/), our own tool, lists the windows of the tmux session `main` in a browser tab. It runs over TCP, so on a lossy link prefer mosh. You need Linux, WSL2 or macOS with tmux 3.2+, Go 1.24+ and Tailscale, plus Tailscale on the phone.

```
go install github.com/pablowinck/remotty/cmd/remotty@latest
tailscale serve --bg 7681
remotty serve
remotty pair   # in another shell; scan the QR code
```

[Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## Set up mosh for a phone

1. Install mosh on the computer: `sudo apt-get install mosh` or `brew install mosh`. On a Mac, SSH often [can't find `mosh-server`](https://mosh.org/#faq); the line below fixes that for [Homebrew on Apple silicon](https://docs.brew.sh/Installation).
2. On the phone, use an app that speaks mosh. The [mosh site](https://mosh.org/#getting) lists Blink Shell for iOS and Termux for Android. A Blink maintainer says [even an iOS update won't kill your mosh session](https://github.com/blinksh/blink/issues/528#issuecomment-1942066867) there.
3. Behind a firewall, open a small UDP port range and pass it with `-p`.
4. Give abandoned sessions an end. By default `mosh-server` [waits forever](https://manpages.debian.org/stable/mosh/mosh-server.1.en.html) for a client that never returns.

The Mac line, run once on the Mac (it covers tmux too):

```
echo 'export PATH=/opt/homebrew/bin:$PATH' >> ~/.zshenv
```

Steps 3 and 4 in one command, with a limit of one week:

```
mosh -p 60000:60010 \
  --server="env MOSH_SERVER_NETWORK_TMOUT=604800 mosh-server" \
  you@box -- tmux new -A -s main
```

When the limit passes, only `mosh-server` exits. We tested with 15 seconds: tmux and the program inside it kept running.

Eleven ports allow eleven sessions, and each killed client holds one until the limit. If mosh says “Address already in use”, run `ssh you@box pkill mosh-server` and wait a few seconds. That ends every mosh session you have there, not tmux.

## When plain SSH is enough

Stay with SSH on a stable network, for `scp`, port forwarding and scripts, or where UDP is blocked. Two lines in `~/.ssh/config` (put your host's name for `box`) make a dead session end by itself:

```
Host box
  ServerAliveInterval 15
```

With the default count of 3, `ssh` [disconnects after about 45 seconds](https://man.openbsd.org/ssh_config#ServerAliveCountMax) without an answer. Then reconnect and attach to tmux. For the rest of the setup, see [how to run Claude Code from your phone](https://remotty.tech/blog/run-claude-code-from-phone).

## FAQ

### Is mosh more secure than SSH?

Neither replaces the other. Mosh logs in through SSH with the same keys or password, then [encrypts its own packets with AES-128](https://mosh.org/#techinfo). It does need a reachable UDP port.

### Why can't I scroll up in mosh?

Mosh [synchronizes only the visible screen](https://mosh.org/#faq), so its site suggests screen or tmux on the server. In tmux, press the prefix, then [, then Page Up.

### What does “Nothing received from server on UDP port” mean?

The SSH login worked, but UDP packets are not getting through, [usually because of a firewall](https://mosh.org/#faq). Open the port range mosh uses, or use a private network that carries UDP.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
