---
title: "claude --dangerously-skip-permissions With Many Agents"
description: "Running claude --dangerously-skip-permissions on several agents? Give each one a container and its own clone. Tested commands, limits and safe cleanup."
url: https://remotty.tech/blog/claude-dangerously-skip-permissions
datePublished: 2026-12-24
dateModified: 2026-12-30
---

# claude --dangerously-skip-permissions With Many Agents

`claude --dangerously-skip-permissions` runs almost every tool call without asking, so with many agents the real limit is where each one runs. Give every agent its own container, a non-root user and its own clone, and mount nothing else from your machine. Without containers, use auto mode instead.

## What the flag still stops

The flag equals [`--permission-mode bypassPermissions`](https://code.claude.com/docs/en/permission-modes#skip-all-checks-with-bypasspermissions-mode). A short list of [actions no mode auto-approves](https://code.claude.com/docs/en/permission-modes#actions-no-mode-auto-approves) survives it, such as tools you put under an explicit `ask` rule.

It also catches an `rm` aimed at your home or working directory: the terminal asks, and an unanswered prompt can [end in a denial after two minutes](https://code.claude.com/docs/en/permission-modes#time-limits-and-denials-in-auto-and-bypasspermissions-modes). But the docs warn that [the check can miss some commands](https://code.claude.com/docs/en/permission-modes#critical-paths). Treat it as a seat belt, not a wall.

## What changes with many agents

One bypassed agent can damage what your account can reach. Several also reach each other. In our test, a shell in one tmux window typed a command into the next window with [`tmux send-keys`](https://man.openbsd.org/tmux), and it ran. So one agent without prompts can press Enter for a careful one.

What one bad command can reach, by where the agent runs

| Where it runs | Other agents' files | Your home and keys | Network |
| --- | --- | --- | --- |
| [Git worktree](https://code.claude.com/docs/en/worktrees) on your machine | Yes, at least through shell commands | Yes | Open |
| [Bash sandbox](https://code.claude.com/docs/en/sandboxing) on your machine | Readable; sandboxed shell commands can't write to them, but file tools and unsandboxed retries can | Most files readable; file tools and unsandboxed retries can also write | Open: no prompt in this mode |
| Container with its own clone | No, not mounted | No, not mounted | [Open by default](https://docs.docker.com/engine/network/) |
| [Virtual machine](https://code.claude.com/docs/en/sandbox-environments#virtual-machine) with its own clone | No | No | Depends on your VM setup; own kernel |

Anthropic's guidance is direct: [always run these sessions](https://code.claude.com/docs/en/sandbox-environments#how-isolation-relates-to-permission-modes) inside a container, a VM or its sandbox runtime. The Bash sandbox alone is, in the same guide, not sufficient for unattended runs. If that VM is a rented server, see [how to size a VPS for Claude Code](https://remotty.tech/blog/claude-code-vps).

## Run claude --dangerously-skip-permissions in one container per agent

We ran these steps on Linux with Claude Code 2.1.358, stopping short of a real sign-in. Save this as `claude-box/Dockerfile`. The settings line makes Claude Code [ring the terminal bell](https://code.claude.com/docs/en/terminal-config#get-a-terminal-bell-or-notification) when it finishes or waits while you are away.

```
FROM node:22
RUN npm install -g @anthropic-ai/claude-code
USER node
RUN mkdir -p ~/.claude && echo '{"preferredNotifChannel":"terminal_bell"}' > ~/.claude/settings.json
WORKDIR /work
```

```
docker build -t claude-box claude-box
```

Then make one clone per task, on its own branch:

```
cd ~/code/app
git clone --no-hardlinks . ../boxes/fix-login
git -C ../boxes/fix-login switch -c fix-login
git -C ../boxes/fix-login config user.name "agent"
git -C ../boxes/fix-login config user.email "agent@localhost"
```

Why not a worktree? Its `.git` is a file pointing at the main repository, so with only that folder mounted, git failed in our test with "not a git repository". Mounting the main `.git` as well would hand every agent your real repository.

The [`--no-hardlinks`](https://git-scm.com/docs/git-clone) option matters too: a local clone shares object files with the original by default. In our test, a container that overwrote them corrupted the original repository.

Start the agent in a window of a running tmux session called `main` (`tmux new -s main`):

```
tmux new-window -t main: -n fix-login "docker run -it --rm \
  -e CLAUDE_CONFIG_DIR=/home/node/.claude \
  -v claude-fix-login:/home/node/.claude \
  -v $HOME/code/boxes/fix-login:/work \
  claude-box claude --dangerously-skip-permissions"
```

The first run asks you to sign in, trust `/work` and [accept the bypass warning](https://code.claude.com/docs/en/permission-modes#skip-all-checks-with-bypasspermissions-mode). The [named volume keeps that](https://code.claude.com/docs/en/devcontainer#persist-authentication-and-settings-across-rebuilds) for the next run. Use one volume per agent, so none can edit another's settings.

On Linux, `node` is [user 1000](https://github.com/nodejs/docker-node/blob/main/docs/BestPractices.md#non-root-user); if `id -u` prints something else, git and file writes in `/work` can fail, so build the image with a matching user.

![Diagram. On the left, your machine holds the main repository at ~/code/app, your SSH keys and the tmux session main. On the right, three containers named fix-login, billing and docs each hold only their own clone, mounted at /work, and their own settings volume. An arrow labelled git fetch goes from the fix-login container back to the main repository. A dashed line marks the network, open unless you add a firewall.](https://remotty.tech/media/blog/claude-dangerously-skip-permissions-containers.webp)
Each container sees one clone and one settings volume; work comes back only when you fetch it.

[remotty](https://remotty.tech/) shows the windows of that `main` session as tabs on devices you pair over your tailnet, and a tab turns red when a container rings the bell. Its amber and green hooks do not reach out of a container, and it sandboxes nothing.

```
go install github.com/pablowinck/remotty/cmd/remotty@latest
tailscale serve --bg 7681
remotty serve
remotty pair   # in another shell; scan the QR code
```

[Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## Bring the work back without trusting the folder

Fetch the branch from your own checkout, with `main` checked out, and read it there:

```
cd ~/code/app
git fetch --no-tags ../boxes/fix-login refs/heads/fix-login:refs/heads/fix-login
git diff main...fix-login
```

The long form is on purpose. By default [`git fetch` also brings tags](https://git-scm.com/docs/git-fetch) that point into the fetched history. In our test, a commit tagged `main` in the box vanished from the diff after a plain fetch, yet still came in with the merge.

Don't open the box folder on your machine or run `git status` there. The agent can write to its `.git`, and git's docs say [most commands should not be run in an untrusted one](https://git-scm.com/docs/git-upload-pack#_security). In our test, a `core.fsmonitor` script planted in the container ran on the host at the first `git status`. The fetch above did not trigger it.

Read the diff before running the branch, too: its tests and package scripts run as you.

Before deleting anything, stop the agent and fetch again; if git rejects that because the agent rewrote its branch, fetch into a new name. Then list, from inside a container, uncommitted files and the commits made in the box, including kept stashes and commits removed by a reset:

```
docker run --rm -v $HOME/code/boxes/fix-login:/work claude-box \
  sh -c "git status --short --ignored; git log --oneline --all --reflog --not --remotes"
```

Merged commits stay on that list, and a stash the agent dropped is not on it. Delete only when the branch is merged and you need nothing else there. The second command also removes that agent's sign-in and session history:

```
rm -rf ~/code/boxes/fix-login
docker volume rm claude-fix-login
```

## What a container does not fix

- **Leaks.** Containers [can make outgoing connections by default](https://docs.docker.com/engine/network/). Anthropic warns that a malicious project can still [exfiltrate anything inside the container](https://code.claude.com/docs/en/devcontainer), including the Claude Code credentials. Its [reference dev container](https://code.claude.com/docs/en/devcontainer#restrict-network-egress) adds an outbound firewall.
- **Secrets you mount.** Leave out `~/.ssh` and cloud credentials, and give the clone test-only values.
- **The Docker socket.** Whoever controls the daemon [can mount your whole disk](https://docs.docker.com/engine/security/#docker-daemon-attack-surface) in a new container. Never pass it in.

## If you stay on your own machine

Use `claude --permission-mode auto`. A classifier reviews actions before they run, and it is the [starting mode in recent versions](https://code.claude.com/docs/en/permission-modes#which-mode-a-session-starts-in). Anthropic says it [reduces prompts but does not guarantee safety](https://code.claude.com/docs/en/permission-modes#eliminate-prompts-with-auto-mode), though isolation [is not required the way it is](https://code.claude.com/docs/en/sandbox-environments#how-isolation-relates-to-permission-modes) for the bypass flag.

Worktrees fit well there: see [how to run multiple Claude Code agents](https://remotty.tech/blog/multiple-claude-code-agents). To lock yourself out of bypass mode on the host, set [`permissions.disableBypassPermissionsMode`](https://code.claude.com/docs/en/permissions#managed-settings) to `"disable"` in your settings.

## FAQ

### Is --dangerously-skip-permissions safe inside a git worktree?

Not by itself. A [worktree](https://code.claude.com/docs/en/worktrees) gives the agent its own files and branch, but the process still runs as you, so it can read and change anything your account can. Use a container or a VM that holds only that task's clone.

### Why does Claude Code still ask with --dangerously-skip-permissions?

A few actions are [never auto-approved by default](https://code.claude.com/docs/en/permission-modes#actions-no-mode-auto-approves): tools matched by an explicit ask rule, tools that need your answer, and rm or rmdir commands that Claude Code recognizes as aimed at a critical path such as your home directory.

### Is auto mode the same as --dangerously-skip-permissions?

No. In [auto mode](https://code.claude.com/docs/en/permission-modes#eliminate-prompts-with-auto-mode) a classifier model reviews actions and blocks the ones it judges risky. With --dangerously-skip-permissions [most tool calls run unreviewed](https://code.claude.com/docs/en/permission-modes#skip-all-checks-with-bypasspermissions-mode).

### Can I run --dangerously-skip-permissions as root in Docker?

No. On Linux and macOS Claude Code [refuses to start with this flag as root](https://code.claude.com/docs/en/sandbox-environments#how-isolation-relates-to-permission-modes). Switch to a normal user in the Dockerfile; the [official node image](https://github.com/nodejs/docker-node/blob/main/docs/BestPractices.md#non-root-user) already has one called node.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
