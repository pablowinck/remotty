---
title: "Claude Squad Alternatives: 5 Terminal Tools Compared"
description: "Claude Squad alternatives for the terminal: Agent Deck, workmux, dmux, CCManager and Claude Code itself. What each leaves in tmux and git, and how to switch."
url: https://remotty.tech/blog/claude-squad-alternatives
datePublished: 2026-12-23
dateModified: 2026-12-26
---

# Claude Squad Alternatives: 5 Terminal Tools Compared

The closest Claude Squad alternatives in the terminal are Agent Deck, which has a similar session list, and workmux, which uses plain tmux windows. dmux puts every agent in one split window, CCManager needs no tmux, and Claude Code has worktrees and a session list built in. Choose by where you want your agents to live.

## Why people look past Claude Squad

[Claude Squad](https://github.com/smtg-ai/claude-squad) is a terminal app that gives each agent a tmux session and a git worktree, with a preview and a diff tab. Three gaps to know about:

- **Worktree setup.** New worktrees lack `.env` and dependencies. A setup hook is still an [open request](https://github.com/smtg-ai/claude-squad/issues/260).
- **Status.** A session is [running, ready, loading or paused](https://github.com/smtg-ai/claude-squad/blob/v1.0.20/session/instance.go). None of them means "asking you a question".
- **Windows.** An [open issue](https://github.com/smtg-ai/claude-squad/issues/275) reports that the native build (1.0.17) fails on every new session.

## Claude Squad alternatives compared

We ran each third-party tool in a clean Linux container on December 23, 2026, with a small script standing in for the agent, and looked at what it left in tmux and git. The Claude Code row comes from its [worktrees](https://code.claude.com/docs/en/worktrees), [agent view](https://code.claude.com/docs/en/agent-view) and [CLI](https://code.claude.com/docs/en/cli-reference) docs.

Where each tool puts your agents

| Tool (version) | In tmux | Worktree per agent | Terminal closed |
| --- | --- | --- | --- |
| Claude Squad 1.0.20 | One session per agent | Always, in `~/.claude-squad` | Agents keep running |
| Agent Deck 1.16.46 | One session per agent | With `--worktree` | Agents keep running |
| workmux 0.1.290 | One window per agent, in your session | Always, next to the repo | Agents keep running |
| dmux 5.11.1 | One pane per agent, in one window | Always, in `.dmux/` in the repo | Agents keep running |
| CCManager 4.4.11 | Nothing | You pick or create one | Agents stop |
| Claude Code | Nothing; `--worktree --tmux` makes a session (or iTerm2 panes) | With `--worktree`; `--bg` sessions get one before editing | `--bg` sessions keep running |

![Diagram of two agents, fix-login and docs, in four layouts. Claude Squad and Agent Deck: two separate tmux sessions. workmux: two windows, wm-fix-login and wm-docs, inside the session main. dmux: two panes side by side in one window, next to a sidebar. CCManager: two processes inside the app, with no tmux.](https://remotty.tech/media/blog/claude-squad-alternatives-tmux.webp)
The same two agents in each tool: sessions, windows, panes, or no tmux at all.

## Agent Deck: the closest match

[Agent Deck](https://github.com/asheshgoplani/agent-deck) also keeps a list with a live preview, and marks each session running, waiting, idle or error. It adds groups, forked conversations and a [web UI](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/remote-and-web.md) protected by a token. Two things to know: the README calls it a research preview, and unless you use Homebrew, it [installs its own updates](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/install.md) by default.

## workmux: your own tmux, plus worktrees

[workmux](https://github.com/raine/workmux) has no app to live in. One command makes the branch, the worktree and a window in the tmux session you are in:

```
workmux add fix-login -a claude
workmux merge fix-login   # merge, then delete worktree, window and branch
```

Its [configuration](https://github.com/raine/workmux#configuration) can copy `.env` and run install commands, `workmux setup` adds [working, waiting and finished icons](https://github.com/raine/workmux#agent-status-tracking) to window names, and agents can run in a [container or VM](https://workmux.dev/guide/sandbox/). One caution: the author says in the [README](https://github.com/raine/workmux) that they no longer use it, although a [release](https://github.com/raine/workmux/releases) came out on December 21.

Run `workmux add` inside a tmux session named `main` and remotty, our own tool, lists its windows as tabs in one browser page, on the devices you pair. Claude Squad's agents don't show up, since each has its own session. remotty creates no worktrees and merges nothing. Needs Linux, WSL2 or macOS, tmux 3.2+, Go 1.24+ and Tailscale.

```
tmux new -s main        # run workmux add in here; the rest goes in another terminal
go install github.com/pablowinck/remotty/cmd/remotty@latest
remotty hooks install   # amber and green tabs, for Claude Code sessions started after this
tailscale serve --bg 7681
remotty serve
remotty pair            # in a third terminal; scan the QR code
```

[Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## dmux: every agent on one screen

[dmux](https://github.com/standardagents/dmux) asks for a prompt, lets you pick one or more agents, and opens a pane for each. It can merge a branch or open a pull request from the pane menu. The cost is width: on a 180-column terminal, two agents got 69 columns each.

Check one setting before you start. dmux launches agents with permission prompts off: the [default `permissionMode`](https://github.com/standardagents/dmux/blob/main/docs/src/content/configuration.js) is `bypassPermissions`, and in our run Claude started with `--dangerously-skip-permissions`. Set it to an empty string to use each agent's own defaults.

## CCManager: no tmux

[CCManager](https://github.com/kbwo/ccmanager) runs agents inside its own process and shows each as busy, waiting or idle. The trade-off is in its README: closing it kills the agents. On the next start it offers to launch the same commands again, but not the conversations. Run it inside tmux if you work over SSH.

## Claude Code alone

If every agent is Claude, try the built-in route first. [`claude --worktree fix-login`](https://code.claude.com/docs/en/worktrees) starts a session in its own worktree, and [`claude agents`](https://code.claude.com/docs/en/agent-view) lists background sessions with the ones that need you on top. Agent view is a research preview. The details are in [running multiple Claude Code agents](https://remotty.tech/blog/multiple-claude-code-agents).

## How to switch without losing work

Pause sessions; don't kill them. In our test, `D` deleted the worktree and its branch, including a commit that was never pushed. Pausing has a gap too: it removes the worktree, and gitignored files such as `.env` go with it.

1. Ask each agent to write what is left to do in a file on its branch, and wait until it is idle. The conversation does not move with the code.
2. Run `git status` in each worktree: it should be on its own branch. Copy out the gitignored files you need.
3. Press `c` on every session. It [commits the changes and pauses](https://github.com/smtg-ai/claude-squad#menu). If a help box opens, press Enter.
4. **Check that every pause worked.** Each session must show `⏸`, and `git worktree list`, run in each repository, must show nothing under `~/.claude-squad`. If a commit fails, the session stays active, and the next steps would delete its files.
5. Check that `git show --stat` lists the agent's latest work on each branch, then push it.
6. Quit with `q` and run `cs reset` inside the repository.
7. Open the branch in the new tool, for example `workmux add dev/fix-login -a claude` inside tmux (`dev/` was our username), and copy the ignored files back.

## Which one to pick

- **You like the list and want better status:** Agent Deck.
- **You already live in tmux:** workmux. [One window per agent](https://remotty.tech/blog/tmux-panes-vs-windows) also scales better than panes.
- **You compare agents side by side:** dmux.
- **You don't want tmux:** CCManager, or Claude Code's agent view.
- **You check agents from a phone:** Agent Deck's web UI, or workmux with [remotty](https://remotty.tech/).
- **Someone told you “use ccmux”:** that is [at least four different tools](https://remotty.tech/blog/ccmux).

## FAQ

### Is Claude Squad still maintained?

Slowly. As of December 23, 2026, the latest [release](https://github.com/smtg-ai/claude-squad/releases) is 1.0.20, from August 20, and the last [commit](https://github.com/smtg-ai/claude-squad/commits/main) on main is from November 13.

### Does Claude Squad work on Windows?

Not natively, according to an [open issue](https://github.com/smtg-ai/claude-squad/issues/275): the app opens, but creating a session fails. It needs tmux, so run it inside WSL. [Agent Deck](https://github.com/asheshgoplani/agent-deck/blob/main/docs/guide/install.md) also asks for WSL.

### Are these tools free?

The five third-party tools are free and open source; Claude Code is [not open source](https://github.com/anthropics/claude-code/blob/main/LICENSE.md). Claude Squad uses the [AGPL-3.0](https://github.com/smtg-ai/claude-squad/blob/main/LICENSE.md); [Agent Deck](https://github.com/asheshgoplani/agent-deck/blob/main/LICENSE), [workmux](https://github.com/raine/workmux/blob/main/LICENSE), [dmux](https://github.com/standardagents/dmux#license) and [CCManager](https://github.com/kbwo/ccmanager/blob/main/LICENSE) use the MIT license. You still pay for the agents they run.

### Can I use them with Codex or Gemini?

Yes. The READMEs of [Claude Squad](https://github.com/smtg-ai/claude-squad), [Agent Deck](https://github.com/asheshgoplani/agent-deck), [workmux](https://github.com/raine/workmux#agent-status-tracking), [dmux](https://github.com/standardagents/dmux) and [CCManager](https://github.com/kbwo/ccmanager) all list Codex and Gemini CLI. Claude Code's [built-in options](https://code.claude.com/docs/en/agents) run Claude sessions only.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
