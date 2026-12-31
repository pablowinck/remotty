---
title: "How to Manage Multiple AI Coding Agents at Once"
description: "Manage multiple AI coding agents without babysitting: one task per named window, signals from Claude Code, Codex and tmux, one triage pass and a review cap."
url: https://remotty.tech/blog/manage-multiple-ai-coding-agents
datePublished: 2026-12-21
dateModified: 2026-12-31
---

# How to Manage Multiple AI Coding Agents at Once

To manage multiple AI coding agents, stop watching them and let them call you. Give each agent one task, one branch and one named window, have every agent signal when it needs input or finishes, and cap how much finished work waits for review. Starting agents is easy; your review time is the limit.

## Why it is hard to manage multiple AI coding agents

With two agents you can glance at both. Past five or six, a loop of checking each terminal eats the time the agents saved: most of the time they are busy and there is nothing to do. And when one has waited ten minutes for a yes, you were looking at another.

The fix is to make the work visible without visiting it: names that say what each agent does, signals for the two moments that need you, and a queue for what is done.

## One task, one branch, one named window

Give each agent a single task with a short name, and use that name for the branch, the [git worktree](https://git-scm.com/docs/git-worktree) folder and the window. When `fix-login` calls, you know what it is about before you open it.

```
cd ~/code/app
git worktree add ../fix-login -b fix-login
tmux new-window -t main: -n fix-login -c ~/code/fix-login claude
```

That opens a window in a running [tmux session](https://man.openbsd.org/tmux) named `main` (start one with `tmux new -s main`).

The [tmux manual](https://man.openbsd.org/tmux) says a name given at creation turns off automatic renaming for that window, so the name stays. In Claude Code, `claude -n fix-login` also names the session, shown in `/resume` and the terminal title (see the [CLI reference](https://code.claude.com/docs/en/cli-reference)). The worktree setup itself is in [how to run multiple Claude Code agents with tmux and worktrees](https://remotty.tech/blog/multiple-claude-code-agents).

Write down, in the prompt, the check that proves the task is done: the test command, the page that must load. An agent that knows how it will be judged stops at the right place, and you know what to rerun.

## Let each agent signal you

Two moments need you: an agent is blocked on a question or a permission prompt, or it finished. [Claude Code](https://code.claude.com/docs/en/hooks) and [Codex CLI](https://learn.chatgpt.com/docs/config-file/config-advanced) can announce both, and [tmux](https://man.openbsd.org/tmux) can flag any other program.

Signals each tool gives when an agent needs you or is done

| Tool | Needs you | Finished |
| --- | --- | --- |
| [Claude Code](https://code.claude.com/docs/en/hooks) | `Notification` hook, `permission_prompt` after about six seconds | `Stop` hook |
| [Claude Code agent view](https://code.claude.com/docs/en/agent-view) | Sessions that need you listed at the top | Grouped by state on one screen |
| [Codex CLI](https://learn.chatgpt.com/docs/config-file/config-advanced) | `tui.notifications` with `approval-requested` | `notify` program on `agent-turn-complete` |
| [Any program in tmux](https://man.openbsd.org/tmux) | A bell marks the window `!` (`monitor-bell` on) | `monitor-silence` marks a quiet window `~` |

For Claude Code, the [hooks reference](https://code.claude.com/docs/en/hooks) says `Stop` runs when the main agent has finished responding, and that a command hook gets the event as JSON on stdin, including `cwd`. With one worktree per task, the folder name is the task name. A small script in `~/.claude/notify.sh` (needs `jq`; `chmod +x` it):

```
#!/bin/sh
in=$(cat)
dir=$(printf '%s' "$in" | jq -r .cwd)
msg=$(printf '%s' "$in" | jq -r '.message // "finished"')
notify-send "$(basename "$dir")" "$msg"
```

Then add the hooks to `~/.claude/settings.json`:

```
{
  "hooks": {
    "Notification": [{ "matcher": "permission_prompt",
      "hooks": [{ "type": "command", "command": "~/.claude/notify.sh" }] }],
    "Stop": [{
      "hooks": [{ "type": "command", "command": "~/.claude/notify.sh" }] }]
  }
}
```

`notify-send` is the Linux command from Claude Code's [hooks guide](https://code.claude.com/docs/en/hooks-guide), which also has the macOS and Windows lines; it needs a desktop session, so swap in a push service to reach your phone. The [`idle_prompt`](https://code.claude.com/docs/en/hooks#notification) matcher adds a reminder when an agent has sat idle about 60 seconds after answering.

For Codex CLI, the [advanced configuration page](https://learn.chatgpt.com/docs/config-file/config-advanced) shows `notify = ["python3", "/path/to/notify.py"]` in `config.toml`; the program receives one JSON argument, and today the only event is `agent-turn-complete`. Codex can also ring the terminal bell for approvals, but inside tmux it may need [two settings](https://remotty.tech/blog/codex-remote-control) first.

For anything else in tmux, the [manual](https://man.openbsd.org/tmux)'s `monitor-silence` option does it: `tmux set -wg monitor-silence 30` flags a window that printed nothing for 30 seconds, and the status line shows the flags.

![Diagram. On the left, three sources of signals: Claude Code's Notification hook for a permission prompt or idle agent and its Stop hook for a finished one; Codex CLI's notify program on agent-turn-complete; and any program in a tmux window, marked with an exclamation mark after a bell or a tilde after a quiet interval. Arrows lead to three lanes on the right: Needs you, in amber, answered first; Finished, in green, which goes to a review queue where you run the tests, merge or close; and Working, with no signal and no visit. A dashed note says that when the review queue is at its cap, stop starting agents until it drains.](https://remotty.tech/media/blog/manage-multiple-ai-coding-agents-signals.webp)
Look only where a signal is: blocked agents first, finished ones into review.

## Triage in one pass

When you sit down, go through what signalled, in order: blocked agents first, because they cost time while they wait, then finished ones. From a shell, two tmux commands show the state without switching windows:

```
tmux list-windows -t main -F '#W #F'
tmux capture-pane -p -t main:fix-login | grep -v '^$' | tail -5
```

Per the [tmux manual](https://man.openbsd.org/tmux), the first prints each window with its flags (`!` rang, `~` went quiet, `*` current); the second prints what one window shows. Inside tmux, `prefix w` picks a window from a list (same [manual](https://man.openbsd.org/tmux)). With Claude Code alone, [agent view](https://code.claude.com/docs/en/agent-view) (`claude agents`) puts every background session on one screen.

[remotty](https://remotty.tech/) does this triage in a browser: every window of one tmux session is a tab, amber when an agent asks something and green when it finished while you were on another tab, and `Alt+1` to `Alt+9` jump between them.

Agents in tmux? remotty shows the session `main` as tabs on any device you pair over your tailnet, lit by Claude Code's own hooks once installed; sessions started before that stay unlit. It does not review or merge anything for you.

```
go install github.com/pablowinck/remotty/cmd/remotty@latest
remotty hooks install
tailscale serve --bg 7681
remotty serve
remotty pair   # in another shell; scan the QR code
```

[Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## Cap the review queue, not the agents

Each finished agent hands you a branch to check. If they finish faster than you review, the queue grows and the branches drift from `main`. Rules that keep it moving:

- **A cap on finished, unreviewed work.** At the cap, start nothing new; review or close.
- **Rerun the check yourself.** An agent's "all tests pass" is a claim. Run the command from the prompt before you merge.
- **Close fast.** A branch that went the wrong way is cheaper to drop and restart with a better prompt than to repair.
- **Watch the spend.** Claude Code's [guide to parallel agents](https://code.claude.com/docs/en/agents) says running several sessions at once multiplies token usage.

## FAQ

### How many AI coding agents can one person manage?

There is no fixed number. Starting agents costs seconds; reviewing what they produce costs your attention. The practical limit is how many finished branches you can check and merge, so cap the review queue and start new agents only when it drains.

### How do I know when an AI coding agent needs my input?

Let the agent tell you. Claude Code runs a [Notification hook](https://code.claude.com/docs/en/hooks) when a permission prompt has waited about six seconds and a Stop hook when it finishes responding. Codex CLI can run a [notify program](https://learn.chatgpt.com/docs/config-file/config-advanced) on agent-turn-complete. Any program in tmux can [ring a bell](https://man.openbsd.org/tmux), which marks its window with an exclamation mark.

### Do multiple coding agents need separate git worktrees?

If they work in the same repository, yes. Two agents in one folder edit the same files and pick up each other's half-done changes. A [git worktree](https://git-scm.com/docs/git-worktree) gives each agent its own checkout and branch while sharing one history.

### Can one AI agent manage the other agents?

Partly. Claude Code's [agent teams](https://code.claude.com/docs/en/agents) have a lead session that assigns tasks to teammates, but the feature is experimental and off by default, and teammates do not get separate worktrees. [Subagents](https://code.claude.com/docs/en/agents) run inside one session and report back to it. Either way you still review the result.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
