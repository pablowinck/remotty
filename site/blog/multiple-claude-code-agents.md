---
title: "Run Multiple Claude Code Agents With tmux and Worktrees"
description: "Run multiple Claude Code agents in parallel without collisions: one git worktree and one tmux window per agent, plus alerts, shared ports and cleanup."
url: https://remotty.tech/blog/multiple-claude-code-agents
datePublished: 2026-12-20
dateModified: 2026-12-28
---

# Run Multiple Claude Code Agents With tmux and Worktrees

To run multiple Claude Code agents at once, give each one its own git worktree and its own tmux window. The worktree is a separate checkout on its own branch, so agents don't edit each other's files; tmux keeps every session running after you close the terminal and lets you hop between them.

## Why each agent needs its own worktree

Two agents in one folder share one working tree: one rewrites a file the other is reading, a test run picks up a half-done change, and a commit sweeps in work that was not ready.

A [git worktree](https://git-scm.com/docs/git-worktree) fixes that. The docs say a linked worktree shares everything with the repository except per-worktree files such as `HEAD` and the index. Each agent gets its own files and branch, while history, remotes and every branch stay in one `.git`.

## Step 1: create one worktree per task

By hand, from the main checkout, one branch per task:

```
cd ~/code/app
git worktree add ../app-auth -b auth
git worktree add ../app-billing -b billing
```

Or let Claude Code do it. `claude --worktree auth` (short: `-w`) creates `.claude/worktrees/auth/` on a new branch, `worktree-auth`, and starts the session there. The [worktrees guide](https://code.claude.com/docs/en/worktrees) lists the details that bite:

- The branch starts from the remote's default branch, not your current `HEAD`. Set `worktree.baseRef` to `"head"` to carry unpushed work.
- Run `claude` once in the repo first and accept the trust prompt, or `--worktree` exits with an error.
- Gitignored files such as `.env` are not there. List them in a `.worktreeinclude` file to have them copied.
- Add `.claude/worktrees/` to `.gitignore`.

## Step 2: one tmux window per agent

A tmux session holds the agents; each window runs one Claude Code in one worktree. In the [tmux manual](https://man.openbsd.org/tmux), `-c` sets the window's directory and `-n` its name:

```
tmux new-session -d -s agents -n auth -c ~/code/app-auth claude
tmux new-window -t agents: -n billing -c ~/code/app-billing claude
tmux attach -t agents
```

Switch with the prefix and the window number, detach with prefix `d`, and come back later with `tmux attach`, from the same machine or over SSH. A window whose command is `claude` closes when Claude exits; omit it to get a shell. Why a window and not a split: [tmux panes vs windows](https://remotty.tech/blog/tmux-panes-vs-windows).

Claude Code can also do both steps: the [CLI reference](https://code.claude.com/docs/en/cli-reference) says `claude -w auth --tmux` creates a tmux session for the worktree, using iTerm2's native panes when available, and `--tmux=classic` forces plain tmux.

![Diagram. A repository at ~/code/app with one shared .git feeds three worktrees, app-auth, app-billing and app-docs, each on its own branch. Each worktree has its own tmux window running claude, which edits only that folder. One agent is asking a question, one is working, one has finished. A note at the bottom says ports, databases, Docker projects and the token budget are still shared.](https://remotty.tech/media/blog/multiple-claude-code-agents-layout.webp)
Files and branches are isolated per agent; ports, databases and usage are not.

## Other ways to run multiple Claude Code agents

Worktrees plus tmux is the plain-tools route. Claude Code's [guide to running agents in parallel](https://code.claude.com/docs/en/agents) describes built-in options too:

Ways to run several Claude Code agents

| Approach | File isolation | Where you watch them |
| --- | --- | --- |
| git worktree + tmux | One worktree per agent | tmux windows, any terminal or SSH |
| `claude -w name --tmux` | Worktree Claude Code creates (no edit enforcement) | A tmux session or iTerm2 panes |
| Agent view (`claude --bg`, `claude agents`) | Each session moves into its own worktree before editing | One screen; research preview |
| Subagents | Optional: `isolation: worktree` | Inside one session |
| Agent teams | None: split the files between teammates | A lead session; experimental, off by default |

[Agent view](https://code.claude.com/docs/en/agent-view) sessions run with no terminal open, but on your machine: a shutdown or restart stops them. tmux windows end with it too; [bringing every session back](https://remotty.tech/blog/resume-claude-code-sessions) takes a saved list. The tmux route works the same for Codex, a shell or any other program. If you want a tool to manage the worktrees and windows for you, see [Claude Squad and its alternatives](https://remotty.tech/blog/claude-squad-alternatives).

## Know which agent needs you

With five agents, the hard part is noticing one is waiting. Claude Code [hooks](https://code.claude.com/docs/en/hooks-guide) can run a command for a `Notification` event. The `permission_prompt` matcher fires when a permission prompt has waited about six seconds; `idle_prompt` fires when Claude finished answering about 60 seconds ago and you have not typed since.

Point the hook at a desktop notification, a push service or a chat message. A full setup, with Codex and tmux signals and a triage routine, is in [how to manage multiple AI coding agents](https://remotty.tech/blog/manage-multiple-ai-coding-agents).

Inside tmux, a terminal bell flags its window with `!` in the status line (see the [manual](https://man.openbsd.org/tmux)) when `monitor-bell` is on, the default. [remotty](https://remotty.tech/) builds on the hook approach: every window of one tmux session becomes a tab in a browser, amber when an agent asks something and green when it finished while you looked elsewhere.

Want those tmux windows as tabs on a laptop, tablet or phone? remotty serves one tmux session (`-session` picks which) to devices you pair, over your tailnet. It isolates nothing: the worktrees do that.

```
go install github.com/pablowinck/remotty/cmd/remotty@latest
remotty hooks install   # amber and green from Claude Code's own hooks
```

[Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## What worktrees do not isolate

- **Your account.** Every agent runs as you and can reach your whole home folder. Before you turn permission prompts off, read [claude --dangerously-skip-permissions with many agents](https://remotty.tech/blog/claude-dangerously-skip-permissions).
- **Ports.** Two dev servers on port 3000 still collide. Give each worktree its own port.
- **Databases.** Agents running migrations against one local database step on each other. Use a database per branch or a throwaway one per test run.
- **Docker Compose.** The [project name](https://docs.docker.com/compose/how-tos/project-name/) comes from the directory name unless the file sets a top-level `name:`. With a fixed name, every worktree shares one project, so `up` in one recreates the other's containers; pass `-p` with a unique name.
- **Usage.** [Claude Code's docs](https://code.claude.com/docs/en/agents) say running several sessions or subagents at once multiplies token usage.

## Merge and clean up

Review each branch like a colleague's pull request, merge it from the main checkout, then remove the worktree:

```
git merge auth
git worktree remove ../app-auth
git branch -d auth
```

`git worktree remove` refuses a worktree with uncommitted or untracked files unless you pass `--force`, which protects work an agent forgot to commit. After deleting a folder by hand, run `git worktree prune`.

Sessions started with `claude --worktree` ask on exit whether to keep a worktree that has changes. A clean one is removed with its branch, unless you gave the session a name (`/rename`); then it asks first.

To [check on them from a phone](https://remotty.tech/blog/claude-code-remote-control-vs-ssh), see [how to run Claude Code from your phone](https://remotty.tech/blog/run-claude-code-from-phone).

## FAQ

### What does claude --worktree do?

It creates a git worktree under .claude/worktrees/ in a folder with the name you pass, on a new branch named worktree- plus that name, and starts Claude Code inside it. By default the branch starts from the remote's default branch, not from your current HEAD; the worktree.baseRef setting changes that.

### Do I need tmux to run multiple Claude Code agents?

No. Separate terminal tabs work, and Claude Code's agent view runs background sessions without any terminal open. tmux helps when you want every agent in one place that survives a closed terminal or a dropped SSH connection.

### Why is my .env file missing in a new worktree?

A worktree is a fresh checkout and gitignored files are not in it. Copy them by hand, or list them in a .worktreeinclude file so worktrees that Claude Code creates get a copy.

### Can two worktrees use the same branch?

No, by default git worktree add refuses a branch that another worktree has checked out. Give every agent its own branch and merge them afterwards.

### How do I know which agent is waiting for me?

Use a Claude Code Notification hook. The permission_prompt and idle_prompt matchers fire when an agent asks for permission or has been idle about 60 seconds after answering, and the hook can run any command that reaches you.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
