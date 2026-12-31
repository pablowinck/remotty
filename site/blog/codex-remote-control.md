---
title: "Codex Remote Control: Phone Setup, Linux and tmux"
description: "Codex remote control from your phone: the desktop app setup, the experimental CLI pairing, what works on Linux, and why closing a terminal may not stop Codex."
url: https://remotty.tech/blog/codex-remote-control
datePublished: 2026-12-31
dateModified: 2026-12-31
---

# Codex Remote Control: Phone Setup, Linux and tmux

Codex remote control lets you start, steer and approve Codex work on your computer from the ChatGPT app on your phone. The supported setup starts in the ChatGPT desktop app on a Mac or Windows PC. The Codex CLI has an experimental version. On Linux, a terminal you reach from the phone is the fallback that needs no Codex pairing.

We tested Codex CLI 0.180.0 on Debian 13 and Ubuntu 24.04 with a local stand-in for OpenAI's API. We did not pair a phone: pairing details come from OpenAI's docs and issue tracker.

## Three ways to reach Codex from a phone

Ways to use Codex from a phone, checked on December 31, 2026

| Question | ChatGPT desktop app | Codex CLI `/rc` | Terminal, by SSH app or browser |
| --- | --- | --- | --- |
| Status | [Generally available](https://learn.chatgpt.com/docs/changelog#codex-2026-06-25) | Marked experimental in `--help` | Ordinary terminal access |
| Computer | [macOS or Windows](https://learn.chatgpt.com/docs/remote-connections#before-you-set-up-mobile-access) | Linux unclear, see below; without a ChatGPT login, we got no code | Any you can reach by SSH |
| Login | [ChatGPT Plus, Pro, Business or Enterprise; no API key](https://learn.chatgpt.com/docs/pricing#feature-availability) | ChatGPT; refused our API key login | Whatever Codex accepts, API key included |
| Other agents | No | No | Yes, any terminal program |

## Set up Codex remote control

### From the desktop app

1. Update the ChatGPT app on both devices, and sign in to the same account and workspace.
2. On the computer, open **Settings > Connections > Control this Mac or PC** and choose **Set up** or **Add**.
3. Scan the QR code with the phone and finish the login checks.

These are [OpenAI's steps](https://learn.chatgpt.com/docs/remote-connections#set-up-mobile-access). The computer must stay awake, online and running the app. In a workspace, an admin may need to allow it.

### From the CLI

```
codex remote-control start
codex remote-control pair
```

The second command [prints a short-lived code](https://learn.chatgpt.com/docs/developer-commands?surface=cli#codex-remote-control) to enter in the ChatGPT app. Since [version 0.171.0](https://github.com/openai/codex/releases/tag/rust-v0.171.0), you can also type `/rc` inside Codex.

## Does it work on Linux?

OpenAI's pages disagree. The setup guide says you [can't set up mobile access from the CLI](https://learn.chatgpt.com/docs/remote-connections#before-you-set-up-mobile-access), while the command reference documents `pair`. An [issue about this](https://github.com/openai/codex/issues/35928) has been open since July. A [Linux desktop app](https://learn.chatgpt.com/docs/linux/linux-app) is in preview, but the guide lists only macOS and Windows hosts.

User reports are mixed:

- One person [connected an iPhone to Ubuntu](https://github.com/openai/codex/issues/38115), with drops and history errors.
- On iOS, typing the code [crashed the ChatGPT app](https://github.com/openai/codex/issues/56971) for several users. The issue is closed, but a user reported it again on December 26.
- On Android, pairing with a headless Linux machine [fails after the browser login](https://github.com/openai/codex/issues/60348) in an issue that is still open.

On iOS there may be a direct route: OpenAI's changelog lists [SSH hosts with private keys](https://learn.chatgpt.com/docs/changelog#codex-2026-07-06-mobile). We did not test it. Set up a second way in before leaving home.

## Closing the terminal may not stop Codex

A plain `codex` normally starts a background server and runs your chat there. We gave it a 20-second task and closed the tmux window after about four seconds:

Did the task finish after its window closed? Three runs each

| Started with | Background server | Task finished |
| --- | --- | --- |
| `codex` | Yes | 3 of 3 |
| `codex --no-daemon` | No | 0 of 3 |
| `codex -c model_reasoning_effort=low` | Not used | 0 of 3 |

![Diagram with two halves. On the left, started with plain codex: the tmux window is closed, but the chat lives in a separate background server, the task finishes, and another window or a paired phone can open the same chat. On the right, started with codex --no-daemon: the chat lives inside the window, so closing the window stops the task.](https://remotty.tech/media/blog/codex-remote-control-background-server.webp)
Where the chat lives decides what closing a window does.

In practice:

- **A closed window is not a stop button.** Codex keeps working or waiting for approval. To stop it, reopen the chat with `codex resume` and press Esc.
- **Remote control sees only chats on that server.** For one started with `--no-daemon`, a Codex developer's advice is to [finish active work, exit, and resume it in a normal session](https://github.com/openai/codex/issues/61627#issuecomment-6899717891).
- **Two screens can share a chat.** In two tmux windows, prompts and approval requests appeared in both.

A reboot still ends the task. On Ubuntu, no Codex process came back by itself, but `codex resume --last`, run in the same folder, reopened the saved chat.

## Skip Codex pairing: tmux and a private network

Run Codex in tmux, then open that terminal from the phone. When the connection drops, tmux also keeps your shells, other agents and `--no-daemon` chats running:

```
tmux new -A -s main
codex
```

On a machine with no browser, sign in with [`codex login --device-auth`](https://learn.chatgpt.com/docs/auth#login-on-headless-devices), after enabling device codes in ChatGPT's security settings. Reach the machine over a VPN or a mesh network such as Tailscale, not an open port. For the phone side, see [mosh vs SSH](https://remotty.tech/blog/mosh-vs-ssh).

[remotty](https://remotty.tech/), our own tool, shows the windows of the tmux session `main` as tabs in the phone's browser. It needs Linux, WSL2 or macOS, tmux 3.2+, [Go 1.24+](https://go.dev/dl/), and Tailscale on both devices, with Serve approved once in its admin console. On Linux:

```
go install github.com/pablowinck/remotty/cmd/remotty@latest
sudo tailscale serve --bg 7681
~/go/bin/remotty install
loginctl enable-linger
~/go/bin/remotty pair
```

[Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## Make Codex ring when it needs you

By default, Codex notifies you [only when its terminal is unfocused](https://learn.chatgpt.com/docs/config-file/config-reference). tmux passes focus changes on only with [`focus-events`](https://man.openbsd.org/tmux#focus-events) on, and it was off by default in our tmux. With both defaults, Codex waited for approval in a background window and tmux showed nothing.

Open `~/.codex/config.toml`. If it already has a `[tui]` line, add the other two lines right below it, or edit them if they exist: a repeated `[tui]` or key stops Codex from starting. If not, paste all three at the end of the file:

```
[tui]
notification_condition = "always"
notification_method = "bel"
```

Without the last line, Codex [prefers another signal](https://learn.chatgpt.com/docs/config-file/config-advanced#tui-options) on some terminals; when we simulated them, tmux did not mark the window. Restart Codex. In our tests, a waiting or finished chat then rang the bell, which tmux shows as `!` next to the window name. It is not a push notification: you still [have to look](https://remotty.tech/blog/manage-multiple-ai-coding-agents).

## FAQ

### Does Codex remote control work with an API key?

No. OpenAI's [feature table](https://learn.chatgpt.com/docs/pricing#feature-availability) marks mobile remote control as unavailable for API keys. In our test, the CLI answered “Sign in with ChatGPT to manage remote control.”

### Can I continue a running Codex CLI session from my phone?

Yes, if the chat runs on Codex's background server, which a plain `codex` normally uses, and your phone pairs. Without pairing, open the same terminal through tmux.

### Does my computer have to stay on?

Yes. Codex runs on it in all three setups, so sleep, shutdown or a lost connection cuts you off. If it can't stay on, OpenAI offers [cloud environments](https://learn.chatgpt.com/docs/environments/cloud-environments).

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
