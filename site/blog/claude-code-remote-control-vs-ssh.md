---
title: "Claude Code Remote Control vs SSH vs a Web Terminal"
description: "Claude Code Remote Control, SSH with tmux, or a web terminal: how each reaches the agent on your machine, what it needs, and which one fits your setup."
url: https://remotty.tech/blog/claude-code-remote-control-vs-ssh
datePublished: 2026-12-16
dateModified: 2026-12-16
---

# Claude Code Remote Control vs SSH vs a Web Terminal

Claude Code Remote Control takes the least setup for steering a Claude Code session from your phone, if you have a claude.ai plan. SSH with tmux reaches any terminal program, with no relay in between. A web terminal puts that terminal in a browser tab. Pick by your agents, your login and where your data may go.

All three keep the agent on a computer you own. They differ in what travels to the phone and what you see there. For the full phone setup, see [how to run Claude Code from your phone](https://remotty.tech/blog/run-claude-code-from-phone).

## What Claude Code Remote Control does

[Remote Control](https://code.claude.com/docs/en/remote-control) connects claude.ai/code or the Claude app on iOS and Android to a Claude Code session running on your machine. You start it with `claude remote-control`, or type `/remote-control` inside a session, then open the printed URL or scan its QR code.

```
claude remote-control     # server mode: waits for connections, prints a URL
# or, inside a running session:
/remote-control
```

Your machine makes outbound HTTPS requests only and opens no inbound port. Messages go through the Anthropic API over TLS. While it is connected, the transcript is stored on Anthropic's servers, which is how it syncs across devices and reconnects after a network drop. Execution and file access stay local.

The limits, per the same docs:

- It needs a Pro, Max, Ultra, Team or Enterprise plan with a claude.ai login. API keys are not supported, nor Bedrock, Google Cloud's Agent Platform, Microsoft Foundry or a custom `ANTHROPIC_BASE_URL`.
- It is a Claude Code feature. Codex, a shell or a test runner in another window are not part of it.
- The phone shows the conversation, not the terminal. Some commands, such as `/plugin` or `/resume`, work only from the local CLI.
- The `claude` process must keep running. On a remote machine, the docs say to start it inside tmux or screen.

In return you get push notifications from the Claude app when a task finishes or needs a decision, and server mode can serve several sessions from one process.

## SSH with tmux

The classic route: an SSH app on the phone, a private network such as [Tailscale](https://tailscale.com/kb/1017/install) so no port faces the internet, and [tmux](https://github.com/tmux/tmux/wiki) on the machine so agents survive the connection dropping. You see the real terminal, and it works for every program and every way of signing in to Claude Code.

The cost is the phone itself. tmux prefix keys on a touch keyboard are slow, nothing tells you by default which of ten windows is waiting for you, and mobile networks drop SSH often. [Mosh](https://mosh.org/) helps with the last one: its site says it roams between connections and resumes when service comes back.

## A web terminal

A small server on the machine shows a terminal in a web page, so the client is any browser. [ttyd](https://github.com/tsl0922/ttyd) shares a terminal over the web and offers basic authentication and SSL. Put it behind a private network too: a terminal page is a shell with your credentials.

[remotty](https://remotty.tech/) is a web terminal built around tmux: each window of a tmux session becomes a tab, a key bar adds Esc, Tab, Ctrl and arrows, and Claude Code hooks turn a tab amber when the agent asks something. It listens on loopback; you publish it on your tailnet with `tailscale serve`.

![Diagram of three paths from a phone to an agent on your own machine. Remote Control: the Claude app talks to the Anthropic API, which relays to the claude process that connects out over HTTPS. SSH plus tmux: an SSH or mosh app reaches sshd over a private network, which attaches to tmux. Web terminal: a browser tab reaches a small web server over a private network with HTTPS, which attaches to tmux.](https://remotty.tech/media/blog/claude-code-remote-control-vs-ssh-paths.webp)
Remote Control relays through Anthropic; SSH and a web terminal go straight to your machine over a private network.

## Side by side

Three ways to drive an agent on your own machine from a phone

| | Remote Control | SSH + tmux | Web terminal |
| --- | --- | --- | --- |
| Works with | Claude Code only | Any terminal program | Any terminal program |
| Login | claude.ai plan; no API key | Anything Claude Code supports | Anything Claude Code supports |
| On the phone | Claude app or browser | An SSH app | A browser |
| You see | The conversation | The terminal | The terminal |
| Network path | Outbound HTTPS to Anthropic | Your private network | Your private network |
| Synced session copy | On Anthropic's servers while connected | None | None |
| "Needs you" alert | Push from the Claude app | Whatever you wire to hooks | Depends on the tool |
| Setup | One command | SSH server, app, tmux, private network | Server, tmux, private network |

Want the terminal route in a browser tab, with a list that shows which agent waits? remotty does that for tmux on Linux, macOS or WSL2.

```
go install github.com/pablowinck/remotty/cmd/remotty@latest
```

[Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## Which one to pick

- **One Claude Code session, a claude.ai plan, little setup:** Remote Control. Start it inside tmux so it outlives the terminal.
- **Other agents, an API key or a gateway:** SSH or a web terminal, since Remote Control does not cover them.
- **No synced copy of the session on someone else's servers:** SSH or a self-hosted web terminal over a private network. Claude Code still sends prompts and replies to its model provider, as it does at your desk.
- **Many agents at once on a phone:** tmux either way, plus Claude Code [hooks](https://code.claude.com/docs/en/hooks) so you learn which one is waiting instead of checking each.

They also combine. Run Claude Code with Remote Control inside tmux: quick replies from the Claude app, and the whole terminal one `tmux attach` away.

## FAQ

### Does Claude Code Remote Control work with an API key?

No. Anthropic's docs say it needs a claude.ai sign-in on a Pro, Max, Ultra, Team or Enterprise plan, and API keys are not supported. It is also unavailable on Amazon Bedrock, Google Cloud's Agent Platform and Microsoft Foundry, or when ANTHROPIC_BASE_URL points at another host.

### Does Anthropic see my session when I use Remote Control?

Execution and file access stay on your machine. While Remote Control is connected, the transcript (messages, replies and tool activity) is also stored on Anthropic's servers to sync it across devices. Your prompts and Claude's replies go to your model provider either way, under its [data usage policy](https://code.claude.com/docs/en/data-usage); SSH or a web terminal adds no synced copy.

### When should I choose SSH and tmux over Remote Control?

When the agent is not Claude Code, when you use an API key or a gateway, when you need commands that only work in the terminal, or when you do not want a synced copy of the session on Anthropic's servers. Remote Control wins when you want a chat view and push notifications with almost no setup.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
