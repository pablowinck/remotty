---
title: "Claude Code Scroll in tmux: Fix the Wheel and Page Up"
description: "Claude Code scroll not working in tmux? Check the renderer with /tui, then fix the mouse wheel, Page Up and lost history."
url: https://remotty.tech/blog/claude-code-scroll-tmux
datePublished: 2027-01-02
dateModified: 2027-01-02
---

# Claude Code Scroll in tmux: Fix the Wheel and Page Up

Claude Code scroll in tmux depends on which renderer is running. In fullscreen, Claude Code scrolls its own conversation: use the mouse wheel or Page Up. In classic, the conversation sits in tmux's history: turn on tmux mouse mode, or press `Ctrl+b` and then Page Up. Type `/tui` to see which one you have.

We tested both renderers with Claude Code 2.1.358 on Linux, in tmux 3.5a, 3.6b and 3.8b, sending mouse wheel events to Xfce Terminal. A fake local API sent numbered lines, so we could see which were lost. We didn't test macOS.

## Find out which renderer you have

Type `/tui` and press Enter. Claude Code prints `Current renderer: classic` or `Current renderer: fullscreen`. Which one you start in [depends on your setup](https://code.claude.com/docs/en/fullscreen#fullscreen-by-default).

To switch, run `/tui fullscreen` or `/tui default` (classic). Claude Code [saves the choice and relaunches with the same conversation](https://code.claude.com/docs/en/fullscreen#enable-fullscreen-rendering), except in a few restricted sessions. `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1` forces classic, whatever you saved.

## What the mouse wheel does in each case

Wheel up in Claude Code inside tmux 3.5a, 3.6b and 3.8b, in Xfce Terminal

| Renderer | tmux `mouse off` | tmux `mouse on` |
| --- | --- | --- |
| Classic | Puts an old prompt in the input box | Scrolls the conversation in tmux copy mode |
| Fullscreen | Scrolls the conversation | Scrolls the conversation |
| Fullscreen with `CLAUDE_CODE_DISABLE_MOUSE=1` | Puts an old prompt in the input box | Nothing useful (3.5a opens an empty copy mode) |

The old prompt appears because the terminal turns the wheel into arrow keys. xterm calls that [Alternate Scroll](https://invisible-island.net/xterm/ctlseqs/ctlseqs.html#h3-Wheel-mice). In Claude Code, Up [goes back through your prompts](https://code.claude.com/docs/en/interactive-mode#general-controls). In xterm with default settings (tmux 3.8b), the wheel did nothing in classic with the mouse off.

![Diagram in two columns. Classic renderer: the conversation is in tmux's history, 2000 lines by default, so you scroll with tmux: the wheel with mouse on, or Ctrl+b then Page Up, and q to leave. Fullscreen renderer: the conversation is inside Claude Code and new messages don't go to tmux's history, so you scroll with Claude Code: the wheel, Page Up, or Ctrl+Home for the start.](https://remotty.tech/media/blog/claude-code-scroll-tmux-renderers.webp)
The program that holds the conversation is the one that scrolls it.

## Fix 1: turn on tmux mouse mode

This fixes classic. Since tmux 3.8, [mouse mode is on by default](https://github.com/tmux/tmux/blob/3.8b/CHANGES); older versions need this line:

```
printf '\nset -g mouse on\n' >> ~/.tmux.conf
tmux source-file ~/.tmux.conf
```

It worked without restarting Claude Code. Press `q` to leave copy mode. Until then, what you type goes to tmux, not to Claude.

Dragging now selects text in tmux. To select with your terminal, hold [Shift on many Linux terminals, or Option in iTerm2](https://github.com/tmux/tmux/wiki/FAQ).

## Fix 2: scroll from the keyboard

These work with the mouse on or off.

- **Classic:** `Ctrl+b`, then Page Up. `q` leaves.
- **Fullscreen:** [Page Up and Page Down](https://code.claude.com/docs/en/fullscreen#scroll-the-conversation) move half a screen, `Ctrl+Home` goes to the start and `Ctrl+End` to the latest message. On a MacBook, `Fn+↑` is Page Up, `Fn+←` is Home, and you click **Jump to bottom** instead of `Ctrl+End`.

Don't use copy mode in fullscreen. Ours showed shell output from before Claude Code started, not the earlier conversation.

## Claude Code scroll on a phone

A finger drag scrolls if your app turns it into wheel events; keep `mouse on` so both renderers can use them. Without Page Up, use `Ctrl+b`, `[` and the Up arrow in classic, or `Ctrl+o` and then `Ctrl+u` in fullscreen. `q` leaves both. See also [tmux on iPad](https://remotty.tech/blog/tmux-on-ipad).

[remotty](https://remotty.tech/), our own tool, shows the windows of the tmux session `main` in the phone's browser, where a finger drag scrolled both renderers in our emulated phone test, with `mouse on`. It needs Linux, WSL2 or macOS, tmux 3.2+, [Go 1.24+](https://go.dev/dl/), and Tailscale on both devices, with Serve approved once in its admin console. On Linux:

```
go install github.com/pablowinck/remotty/cmd/remotty@latest
sudo tailscale serve --bg 7681
~/go/bin/remotty install
loginctl enable-linger
~/go/bin/remotty pair
```

[Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## Fix 3: get back the start of a long conversation

tmux keeps [2000 lines per pane by default](https://man.openbsd.org/tmux#BUFFERS). In classic, a 3000-line answer lost its first 991 lines. Claude Code still has them:

1. Run `/tui fullscreen`, then press `Ctrl+Home`. In a 120-prompt classic conversation, this reached the first prompt.
2. To [search or save it](https://code.claude.com/docs/en/fullscreen#search-and-review-the-conversation), press `Ctrl+o`. Then `/` searches and `v` opens the text in `$VISUAL` or `$EDITOR`; close it and press `q` to return. After `/compact` in classic, our `v` file had only the newer prompts; `Ctrl+Home` reached the first on the second press.
3. Run `/tui default` to go back to classic.

To keep more in classic, run `tmux show -gv history-limit`. If it prints less than 50000, add `set -g history-limit 50000` to `~/.tmux.conf`, reload it and open a new window. Don't lower a bigger limit: since tmux 3.7 [a change reaches open panes too](https://github.com/tmux/tmux/blob/3.8b/CHANGES), and older lines are deleted.

Resuming in classic may not be enough: `claude --resume` redrew 66 of the 120 prompts.

## If the wheel still does nothing

- **iTerm2:** if Page Up works and the wheel doesn't, [turn on Enable mouse reporting](https://code.claude.com/docs/en/fullscreen#mouse-wheel-scrolling) in the profile's Terminal settings.
- **`tmux -CC`:** iTerm2's integration mode [doesn't work with fullscreen](https://code.claude.com/docs/en/fullscreen#use-with-tmux). Use classic there.
- **Split panes:** to scroll a fullscreen Claude Code while another pane is active, [you need `mouse on`](https://code.claude.com/docs/en/fullscreen#use-with-tmux).
- **Mouse capture off:** remove `CLAUDE_CODE_DISABLE_MOUSE` from your shell profile and the [`env` block of your Claude Code settings](https://code.claude.com/docs/en/env-vars). tmux [copied your environment when it started](https://man.openbsd.org/tmux#GLOBAL_AND_SESSION_ENVIRONMENT), so also run `tmux set-environment -gu CLAUDE_CODE_DISABLE_MOUSE`. Then start Claude Code in a new window.
- **It works but crawls:** in fullscreen, [`/scroll-speed`](https://code.claude.com/docs/en/fullscreen#mouse-wheel-scrolling) adjusts it.

## FAQ

### Why does the mouse wheel show my old prompts in Claude Code?

Your terminal is sending arrow keys instead of wheel events, and Up recalls the previous prompt. In tmux, we saw it in classic with mouse off. Add set -g mouse on to ~/.tmux.conf and reload it, or run /tui fullscreen.

### How do I scroll up in Claude Code inside tmux?

Type /tui first. In classic, press Ctrl+b and then Page Up, or use the wheel with tmux mouse mode on. In fullscreen, use the wheel or Page Up, without the tmux prefix.

### How do I turn off fullscreen in Claude Code?

Run /tui default. Claude Code saves the setting and relaunches in classic with the same conversation. If you set [CLAUDE_CODE_NO_FLICKER=1](https://code.claude.com/docs/en/env-vars), unset it too: it overrides the setting.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
