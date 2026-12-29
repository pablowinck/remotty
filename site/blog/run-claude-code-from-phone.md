---
title: "How to run Claude Code from your phone"
description: "Keep Claude Code running on your own machine and drive it from a phone: tmux for persistence, a private network for access, and a screen built for touch."
url: https://remotty.tech/blog/run-claude-code-from-phone
datePublished: 2026-12-15
dateModified: 2026-12-29
---

# How to run Claude Code from your phone

You do not run Claude Code on the phone. You run it on a computer you own, keep it alive when nobody is looking, and use the phone as a window into it. Three pieces make that work: something that keeps the session running, a private way to reach the machine, and a screen that is usable with thumbs. This post walks through each, with the trade-offs.

## 1. Keep the session alive with tmux

Claude Code is a terminal program. If it runs in a normal terminal window, it dies when that window or the ssh connection closes. Run it inside [tmux](https://github.com/tmux/tmux/wiki) instead: tmux owns the terminal, and any number of clients can attach and detach without the program noticing.

```
tmux new -s main          # a session called main
claude                    # start Claude Code in its first window
# Ctrl-b c opens another window, Ctrl-b d detaches
```

Each agent gets its own tmux window. Detach, walk away, attach again from any device, and the conversation is exactly where it was. This is also what makes a long task safe: the phone losing signal on a train does not kill the agent, only your view of it.

## 2. Reach the machine without opening it to the internet

The machine sits at home or in the office, behind a router. Do not forward a port to it. A terminal on that machine can do anything you can, with your credentials, so it should be reachable only by your own devices.

The simplest way is a private mesh network such as [Tailscale](https://tailscale.com/kb/1017/install): install it on the computer and on the phone, sign in to the same account, and the two can reach each other by name, encrypted, from anywhere, with no port open to the internet. What you publish only on the tailnet, as remotty is, stays out of reach of everyone else; other services on the machine keep whatever exposure they already had. A VPN you already run works too; the point is that only your devices get in.

## 3. Pick the screen

With the session alive and the machine reachable, you need a client on the phone. There are two families. (Claude Code's own Remote Control is a third route for Claude Code alone; see [Remote Control vs SSH vs a web terminal](https://remotty.tech/blog/claude-code-remote-control-vs-ssh).)

### An ssh app

Termius, Blink Shell (iOS) or Termux (Android) connect over ssh, and you run `tmux attach`. It works, and it is the most universal answer: any server, any program. What gets in the way on a phone is tmux itself. Switching between ten windows means prefix keys on a touch keyboard, there is no list of which agent is waiting for you, and scrolling back through a long answer needs tmux's copy mode (or `set -g mouse on`). Mobile networks also drop ssh connections often; [mosh](https://mosh.org/) helps with that (see [mosh vs SSH, tested](https://remotty.tech/blog/mosh-vs-ssh)).

### A browser tab

The other option is a small server on the machine that shows the tmux windows in a web page (see [tmux web access compared](https://remotty.tech/blog/tmux-web-browser) for the general tools). That is what [remotty](https://remotty.tech/) does: each tmux window becomes a tab in a list, one tap opens it, and a key bar adds the keys a phone keyboard lacks (Esc, Tab, Ctrl, arrows). It listens on localhost only and you publish it on your tailnet with `tailscale serve`, so the page is reachable only from your own devices.

```
go install github.com/pablowinck/remotty/cmd/remotty@latest
tailscale serve --bg 7681
remotty serve
remotty pair              # scan the QR code with the phone
```

The trade-off: it only shows tmux windows on that one machine, and it needs Linux, macOS or WSL2 with tmux 3.2 or newer.

## Know when an agent needs you

The hard part of running agents from a phone is not typing, it is knowing which one is stuck on a question. Claude Code has [hooks](https://docs.claude.com/en/docs/claude-code/hooks) that run a command when it waits for input or finishes. Point them at something that reaches the phone: a push notification service, a chat bot, or a marker in the tab list. In remotty, `remotty hooks install` adds hooks that turn a tab amber when the agent asks something and green when it finished while you looked elsewhere.

## Permission prompts

Claude Code asks before running commands it is not allowed to run on its own. From a phone those prompts are a menu with numbered options: answer with the digit, or the arrow keys and Enter. If you approve the same things every time, add them to the allow list in `.claude/settings.json` instead of answering from a train. Be careful with skipping permissions entirely on a machine that holds credentials; nothing in a remote viewer sandboxes the agent.

## Pasting screenshots and files

Claude Code reads an image when its file path appears in the prompt. From a phone, the file first has to reach the machine. Options are a shared folder (Syncthing, a cloud drive) or a client that uploads it: remotty's 📎 button saves the file on the host and pastes its path at the prompt, the way a desktop terminal pastes a dropped file. For speech, see [talking to Claude Code on a remote machine](https://remotty.tech/blog/claude-code-voice-mode-over-ssh).

## A setup that holds up

- Agents run in tmux on a machine that stays on (on WSL2, keep the distro alive; on a laptop, stop it from sleeping), each in its own git worktree (see [running multiple Claude Code agents](https://remotty.tech/blog/multiple-claude-code-agents)).
- The machine is reachable only over a private network, never a forwarded port.
- Hooks tell you which agent is waiting, so you do not poll thirty windows.
- The same session is still one `tmux attach` away from a laptop when you get back.

That last point matters more than any client: because tmux holds the agents, you can change how you look at them at any time without stopping one. If you want the browser route, the [quick start](https://github.com/pablowinck/remotty#quick-start) takes a few minutes.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
