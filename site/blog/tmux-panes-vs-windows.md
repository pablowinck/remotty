---
title: "tmux Panes vs Windows: Which to Use for Coding Agents"
description: "tmux panes vs windows: a window is a full-screen tab, a pane is a split inside it. When to use each for coding agents, and how to turn one into the other."
url: https://remotty.tech/blog/tmux-panes-vs-windows
datePublished: 2026-12-22
dateModified: 2026-12-22
---

# tmux Panes vs Windows: Which to Use for Coding Agents

In tmux panes vs windows, the question is what you need to see at the same time. A window is a full-screen tab; a pane is a split inside one. For coding agents, give each agent its own window, and use panes for what belongs to that agent: a shell, a test run, a log.

## tmux panes vs windows: the difference

The [tmux wiki](https://github.com/tmux/tmux/wiki/Getting-Started) defines the levels: a pane holds one terminal and its program, a window groups one or more panes, and a session groups windows. The keys below are the defaults in the [tmux manual](https://man.openbsd.org/tmux); the prefix is `Ctrl+b`.

tmux windows and panes compared

| | Window | Pane |
| --- | --- | --- |
| What you see | One at a time, full screen | All panes of the window at once |
| Size | The whole terminal | A share of the window |
| In the status line | Listed with number, name and flags | Not listed |
| Create | `prefix c` | `prefix %` (left/right), `prefix "` (top/bottom) |
| Move between | `prefix 0` to `9`, `prefix w` for a list | `prefix` + arrow keys, `prefix q` for numbers |
| Best for | Separate tasks, one per agent | Things you read together |

## Why each agent should get a window

Opening four agents in a grid looks productive. It stops working for three reasons:

- **Width.** Agents print diffs, plans and menus. Four tiled panes in an 80-column terminal leave about 40 columns each, so many diff lines wrap. On a 50-column phone screen, about 24.
- **Alerts are per window.** The [manual](https://man.openbsd.org/tmux) marks a window with `!` after a bell. With four agents in it, the flag does not say which one rang.
- **Silence is per window too.** `monitor-silence`, once you set an interval, flags a [window with no activity](https://man.openbsd.org/tmux). One chatty pane keeps the window active, so a stuck neighbour is never flagged.

A window per agent fixes all three: full width, its own name and its own flag. With a [tmux](https://man.openbsd.org/tmux) session named `main` running (`tmux new -s main` starts one):

```
tmux new-window -t main: -n fix-login -c ~/code/fix-login claude
tmux new-window -t main: -n docs -c ~/code/docs claude
```

Name the window after the task, not the tool: five windows called `claude` tell you nothing. If the agents share a repository, give each one [its own git worktree](https://remotty.tech/blog/multiple-claude-code-agents) as well; neither panes nor windows keep agents out of each other's files.

![Two tmux layouts. Left: four agents in a grid of panes in one window, and a status line with a single flagged entry, agents. Right: one window per agent, the status line flags only docs, and the open window fix-login has the agent on a wide left pane and a shell on the right.](https://remotty.tech/media/blog/tmux-panes-vs-windows-layout.webp)
Left: one flag for four agents. Right: one flag per agent, and a pane for the shell that goes with it.

## When a pane is the right choice

Split when two things only make sense together. The usual case is the agent on the left and a shell in the same folder on the right, to run the tests it says are passing:

```
tmux split-window -h -d -l 35% -t main:fix-login -c ~/code/fix-login
```

Per the [manual](https://man.openbsd.org/tmux), `-h` splits left and right, `-l` sets the size, `-c` the folder, and `-d` leaves the cursor where it was, in the agent. Press `prefix z` to zoom the agent to the full window when a diff needs room, and again to go back.

Panes also fit two agents you are comparing on the same prompt, and Claude Code's [agent teams](https://code.claude.com/docs/en/agent-teams), an experimental feature that can open each teammate in its own tmux pane. That layout suits a short burst you watch, not agents you leave for an hour.

Desktop notifications are one point for panes. Claude Code's [hooks reference](https://code.claude.com/docs/en/hooks) says that with tmux's `allow-passthrough on`, only panes tmux is showing can send them to your terminal. For background windows of the session you are attached to, use `all`, which needs tmux 3.4 or later.

One window per agent also maps to browser tabs: remotty shows each window of the session `main` as a tab, on any device you pair over your tailnet. It lists windows, not panes, so a split stays a split on a phone. Needs tmux 3.2+, Go 1.24+ and Tailscale.

```
go install github.com/pablowinck/remotty/cmd/remotty@latest
remotty hooks install   # amber and green tabs, for sessions started after this
tailscale serve --bg 7681
remotty serve
remotty pair   # in another shell; scan the QR code
```

[Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## Turn a pane into a window, and back

You don't have to get it right the first time. `prefix !` breaks the current pane out into its own window ([manual](https://man.openbsd.org/tmux)). From a shell, you can also name it:

```
tmux break-pane -d -s main:fix-login.1 -n login-tests
tmux join-pane -h -d -l 35% -s main:login-tests -t main:fix-login
```

The first line moves pane 1 of `fix-login` to a new window; the second brings it back as a split. The program inside keeps running: on tmux 3.6, the process ID was the same before and after. `prefix q` shows the pane numbers if yours differ.

So if you already have a grid of agents, press `prefix !` in a pane, `prefix ,` to name the new window and `prefix l` to go back to the grid ([manual](https://man.openbsd.org/tmux)). Repeat until one agent is left there. Nothing restarts.

## A layout that holds up

1. One session for the machine, or one per project if you never mix them.
2. One window per agent, named after its task.
3. At most one extra pane in it, for the shell or log that belongs to that task.
4. `prefix w` to pick from the list, `prefix z` to zoom.

Past five or six agents, finding the one that needs you matters more than layout. That part is in [how to manage multiple AI coding agents](https://remotty.tech/blog/manage-multiple-ai-coding-agents), and [remotty](https://remotty.tech/) covers it in a browser, with amber and green tabs set by Claude Code's hooks.

## FAQ

### What is the difference between a pane and a window in tmux?

A pane is one terminal running one program. A window holds one or more panes and fills the screen, and the status line lists windows by name. You see all panes of the current window at once, but only one window at a time ([tmux wiki](https://github.com/tmux/tmux/wiki/Getting-Started)).

### How do I turn a tmux pane into a window?

Press the prefix, then `!`. That runs `break-pane`, which moves the current pane into a window of its own. To go the other way, use `join-pane`. Both are in the [tmux manual](https://man.openbsd.org/tmux).

### How do I make a tmux pane full screen?

Press the prefix, then `z`. The pane fills the window until you press it again, and the status line shows a `Z` flag meanwhile ([tmux manual](https://man.openbsd.org/tmux)).

### Should each project get a tmux session or a window?

Use a session per project if you want to attach to one project at a time. Use one session with a window per task if you want everything in one list. A [session is a group of windows](https://github.com/tmux/tmux/wiki/Getting-Started), so you can start with one and split later.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
