---
title: "Resume Claude Code Sessions After a Reboot, All at Once"
description: "How to resume Claude Code sessions after a reboot or crash: what survives, why --continue mixes up agents, and a tested script that reopens each one in tmux."
url: https://remotty.tech/blog/resume-claude-code-sessions
datePublished: 2026-12-28
dateModified: 2026-12-28
---

# Resume Claude Code Sessions After a Reboot, All at Once

To resume Claude Code sessions after a reboot, run `claude --continue` in each project folder, or `claude --resume` to pick from a list. The conversations are on disk; only the processes and tmux windows are gone. With several agents open, save the list of sessions beforehand and reopen each one by its ID, as shown below.

## What a reboot takes and what it leaves

Claude Code [saves each session continuously](https://code.claude.com/docs/en/sessions#resume-a-session) to a transcript file under `~/.claude/projects/`, and deletes it [after 30 days by default](https://code.claude.com/docs/en/claude-directory#cleaned-up-automatically). tmux windows are not saved: after a restart [you lose the running programs, directories and layouts](https://github.com/tmux-plugins/tmux-resurrect).

We ran Claude Code 2.1.358 in tmux 3.5a on Debian 13, killed everything, both abruptly and with a normal stop signal, and brought it back:

- **Back:** the messages, the session name and the model's context.
- **Interrupted:** a shell command that was running. It is marked as interrupted or cut off, and did not run again by itself.
- **Gone:** the tmux windows.

A power cut can cost a little more. The transcript is [written asynchronously and may lag](https://code.claude.com/docs/en/hooks#common-input-fields) behind the conversation, so check the last message before you go on.

## Ways to resume Claude Code sessions, compared

The test had three agents: two in the same folder, one in another.

What each route brought back after the crash

| Route | Result |
| --- | --- |
| `claude --continue` in each window | Both windows in the shared folder opened the same conversation |
| `claude --resume` | The conversation you pick from the list, one at a time |
| tmux-resurrect, default settings | Windows, names and folders, with an empty shell in each |
| tmux-resurrect told to restore `claude` | Claude Code started again with new, empty conversations |
| Saved list of session IDs (below) | Each window with its own conversation |
| remotty's Restore button (from its README, not part of this test) | Conversations from the last 24 hours, one window each |

The first row is the trap. `--continue` opens the [most recent session in the current directory](https://code.claude.com/docs/en/sessions#resume-a-session), so two agents in one folder become one conversation open twice. Claude Code warned us about it on screen. Its docs say both copies [write to one transcript](https://code.claude.com/docs/en/sessions#branch-a-session), and messages can later be missing.

[tmux-resurrect](https://github.com/tmux-plugins/tmux-resurrect) restores, by default, only [a conservative list of programs](https://github.com/tmux-plugins/tmux-resurrect/blob/master/docs/restoring_programs.md), and Claude Code is not on it. [tmux-assistant-resurrect](https://github.com/timvw/tmux-assistant-resurrect) is an add-on that saves session IDs for it; we have not tested it.

## Bring every agent back in its own window

[`claude agents --json`](https://code.claude.com/docs/en/agent-view#list-sessions-as-json) prints the running sessions with their ID, folder and name. Save that every ten minutes, and after a reboot one script reopens them. You need tmux, `jq` and a running cron.

![Diagram. Before the reboot, three Claude Code agents named api, tests and docs run in tmux, two of them in the same folder. On disk there are the transcripts, saved by Claude Code, and the session list, saved by a cron job. After the reboot, three tmux windows with the same names each run claude --resume with a different ID.](https://remotty.tech/media/blog/resume-claude-code-sessions-reboot.webp)
The transcripts hold what was said. The list holds which agents were open, and where.

Save this as `~/.local/bin/agents-save` (create the folder if you don't have it). It skips an empty list, and writes one file per time of day, so you keep about a day of them:

```
#!/bin/sh
PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
mkdir -p ~/.agents
list=$(claude agents --json) && [ "$list" != "[]" ] &&
  printf '%s\n' "$list" > ~/.agents/"$(date +%H%M)".json
```

And this as `~/.local/bin/agents-open`:

```
#!/bin/sh
# usage: agents-open ~/.agents/0220.json
[ -s "$1" ] || { echo "no such list: $1" >&2; exit 1; }
running=$(claude agents --json) || exit 1
# also count windows where Claude Code is still starting
running="$running $(tmux list-panes -a -F "#{pane_start_command}" 2>/dev/null)"
tmux has-session -t =main 2>/dev/null || tmux new-session -d -s main
# "##" is a literal # to tmux, which would run a #(command) in a name
jq -r '.[] | select(.kind == "interactive" and .sessionId)
  | [.sessionId, .cwd, .name // "claude"]
  | map(gsub("#"; "##")) | @tsv' "$1" |
while IFS="$(printf '\t')" read -r id dir name; do
  case $running in *"$id"*) continue ;; esac  # already open
  running="$running $id"
  tmux new-window -d -t main: -n "$name" -c "$dir" \
    "claude --resume $id; exec \$SHELL"
done
```

Then make both executable and schedule the first one:

```
chmod +x ~/.local/bin/agents-save ~/.local/bin/agents-open
```

Run `crontab -e` and add this line:

```
*/10 * * * * ~/.local/bin/agents-save
```

Ten minutes later, check that `~/.agents` has a file with your agents in it. No file? Run `command -v claude` and add its folder to the `PATH` line. After a reboot, pick the newest one from before it and open it:

```
ls -lt ~/.agents | head
~/.local/bin/agents-open ~/.agents/0220.json
tmux attach -t main
```

A second run skips every session that is running or still has its restored window; close that window first if you want it reopened. An agent you started after the last save is not in the file: find it with `claude --resume`.

Prefer a button? [remotty](https://remotty.tech/), our own tool, shows the windows of the tmux session `main` in a browser tab, and its Restore reopens the stopped Claude Code conversations you tick. It needs Linux, WSL2 or macOS, tmux 3.2+ and Go 1.24+, plus Tailscale to reach it from other devices. The last command prints a pairing QR code.

```
go install github.com/pablowinck/remotty/cmd/remotty@latest
tailscale serve --bg 7681
remotty install
remotty pair
```

[Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## What to check before you type “continue”

- **Permission mode.** A session that ran with `--dangerously-skip-permissions` [comes back in your default mode](https://code.claude.com/docs/en/sessions#permission-mode-on-resume). To change that, add the flag to the `claude --resume` line in the script; it then applies to every window. Read [the risks with many agents](https://remotty.tech/blog/claude-dangerously-skip-permissions) first.
- **Other flags.** `--mcp-config`, `--add-dir`, `--settings` and a few more [must be passed again](https://code.claude.com/docs/en/sessions#flags-to-pass-again-when-you-resume).
- **The interrupted command.** It may have done half its work. Ask the agent to check the state, with `git status` for example, before it repeats a migration or a deploy.
- **Agents you never wrote to.** They have no transcript, so that window says “No conversation found” and leaves you a shell.
- **A trust question.** An agent in your home folder, or whose folder was deleted, waits at “Trust this folder?” until you answer.
- **Background sessions.** The script skips them. After a restart, open `claude agents` and [attach or reply](https://code.claude.com/docs/en/agent-view#sessions-show-as-failed-after-shutdown) to continue one.

Do agents share a folder? Give each its own checkout: see [running multiple Claude Code agents with worktrees](https://remotty.tech/blog/multiple-claude-code-agents). In our test, a session started with `--worktree` came back in its worktree.

## FAQ

### Does a restart delete my Claude Code conversation?

No. Transcripts are files under ~/.claude/projects and stay there across a restart. By default Claude Code deletes them after 30 days; the cleanupPeriodDays setting changes that.

### What is the difference between claude --continue and claude --resume?

claude --continue opens the most recent session in the current folder. claude --resume opens a list to choose from, or goes straight to one session if you add its name or ID.

### Why can't I find my session after a restart?

The list shows [the current worktree by default](https://code.claude.com/docs/en/sessions#where-the-session-picker-looks). Press Ctrl+A to see every project on the machine. Sessions made with claude -p are left out, but claude --resume with the session ID still opens them.

### Does tmux-resurrect restore Claude Code?

Not the conversation. By default it brings back the window and folder with a shell. Told to restore claude, it started the original command again in our test, which opened a new conversation.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
