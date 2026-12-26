---
title: "ccmux: Which One? Four Tools With the Same Name Compared"
description: "ccmux is the name of at least four tools for running coding agents. How to tell which one you have, what each does in tmux and git, and which one to install."
url: https://remotty.tech/blog/ccmux
datePublished: 2026-12-26
dateModified: 2026-12-26
---

# ccmux: Which One? Four Tools With the Same Name Compared

ccmux is not one tool. More than [30 GitHub repositories](https://github.com/search?q=ccmux+in%3Aname) have it in their name, and at least four install a command called `ccmux`, from Homebrew, an install script, PyPI or npm. Three of those run your coding agents in tmux; the npm one replaces tmux. Check the author first, because one can overwrite another.

## Which ccmux is which

We installed all four in clean Linux containers on December 26, 2026, with a small program standing in for Claude Code, and looked at what each left in tmux and git.

Four tools that install a ccmux command

| Author (version) | Install | Where agents run | Worktrees | Terminal closed |
| --- | --- | --- | --- | --- |
| [epilande](https://github.com/epilande/ccmux) (1.4.8) | `brew install ccmux` | Windows in your own tmux session | Optional, in `.claude/worktrees/` | Agents keep running |
| [skzv](https://github.com/skzv/ccmux) (0.8.0) | Install script, or `brew` from its own tap | One tmux session per agent | Optional, in `.worktrees/` | Agents keep running |
| [TheHumbleTransistor](https://github.com/TheHumbleTransistor/ccmux) (0.11.1) | `pipx install ccmux` | Windows in a tmux session it owns | Optional, in `.ccmux/worktrees/` | Agents keep running |
| [Shin-sibainu](https://github.com/Shin-sibainu/ccmux) (0.6.2) | `npm install -g ccmux-cli` | Panes in the app, no tmux | None | Its shells end |

![Diagram of two agents, login and docs, in four tools. Homebrew version by epilande: two windows inside your tmux session main. skzv: two tmux sessions, c-api-login and c-api-docs. PyPI version by TheHumbleTransistor: two windows in its own session, ccmux-inner. npm version by Shin-sibainu: two panes inside one app process, with no tmux.](https://remotty.tech/media/blog/ccmux-four-tools.webp)
The first three survive a closed terminal because tmux holds the agents.

## Already have one? Find out which

List every copy on your PATH, then ask the first one who it is:

```
type -a ccmux
ccmux --help
```

The first lines of the help text differ:

- **“Track all your AI coding agents”:** epilande.
- **“starting, resuming, and supervising Claude Code sessions”:** skzv.
- **“Manage Claude Code sessions in a shared workspace”:** TheHumbleTransistor.
- **“not a directory: --help”:** Shin-sibainu. It reads the flag as a folder name. A `GLIBC` error also points to this one.

## epilande: keep your own tmux

This one adds a layer to the tmux you already use. Its README says it [discovers agents already running in your panes](https://github.com/epilande/ccmux#-why) and marks each one idle, working or waiting. In our test it listed two stand-in agents as idle, one of them started by hand; we did not test working or waiting.

Run inside tmux, this starts an agent in its own worktree and adds a window to your session:

```
ccmux spawn claude --worktree fix-login
```

For Claude Code, `ccmux setup` adds three hooks to `~/.claude/settings.json`. They stay there after `brew uninstall`, so run `ccmux setup --uninstall` first.

Run that `spawn` inside a tmux session named `main` and [remotty](https://remotty.tech/), our own tool, shows its windows as a list in a browser page, on the devices you pair. By default, agents from skzv's and TheHumbleTransistor's versions don't show up: they live in other sessions. Needs Linux, WSL2 or macOS, tmux 3.2+, Go 1.24+, and Tailscale on both ends.

```
tmux new -A -s main     # spawn agents in here; the rest goes in another terminal
go install github.com/pablowinck/remotty/cmd/remotty@latest
tailscale serve --bg 7681
remotty serve
remotty pair            # in a third terminal; scan the QR code
```

[Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## skzv: one dashboard for several machines

Here every agent gets a tmux session named after its project, such as `c-blog`. The dashboard also [finds other machines on your tailnet](https://github.com/skzv/ccmux#%EF%B8%8F-multi-machine-auto-discovered) that run its daemon with `listen_tailnet = true`, and the README has a [phone setup](https://github.com/skzv/ccmux#-mobile-setup) through a separate app, Moshi.

Two things to know. The project [calls itself alpha](https://github.com/skzv/ccmux#status). And its license is the [Functional Source License](https://github.com/skzv/ccmux/blob/main/LICENSE), which forbids offering it as a competing commercial product; each release becomes MIT after two years.

## TheHumbleTransistor: a sidebar for Claude Code

Run `ccmux` in a repository and you get a session list, Claude Code and a shell on one screen. A window narrower than 100 columns gets a [one-pane layout with buttons](https://github.com/TheHumbleTransistor/ccmux#small-screens-and-the-auto-hiding-sidebar), meant for a phone over SSH.

Watch the worktrees. `ccmux new -w` checks out a commit, not a branch. When we committed there and ran `ccmux remove`, no branch held that commit any more, and the prompt had not mentioned it. Create a branch in the worktree before the agent commits; with one, the work stayed. If Git says the name already exists, pick another:

```
git switch -c my-new-branch
```

## Shin-sibainu: no tmux, and Windows support

The npm package is a terminal multiplexer of its own: split panes, tabs, a file tree and a file preview.

On Linux it needs glibc 2.39 or newer: it ran on Debian 13 and failed on Debian 12 with `GLIBC_2.39' not found`. It is the only one of the four with a [native Windows build](https://github.com/Shin-sibainu/ccmux#download-binary). Its [last release](https://github.com/Shin-sibainu/ccmux/releases) is from May 7, 2026.

npm 12 blocks the package's install script, and the command then says `ccmux binary not found`. This fixed it for us:

```
npm install -g --allow-scripts=ccmux-cli ccmux-cli
```

The price is persistence: when we closed the terminal, the shell inside it ended too.

## Don't install two

They share a command name, and two of them share a config folder. In our tests:

- **Homebrew refuses.** With epilande's version installed, the one from skzv's tap stops with an error.
- **The skzv script does not.** It replaced the `pipx` command in `~/.local/bin` without a warning.
- **npm depends on its folder.** With Homebrew's Node, it stopped with `EEXIST` because epilande's command was already there; don't add `--force`, which overwrites files. With another npm folder, you get a second copy, and your PATH order decides which one runs.
- **Uninstalling reaches too far.** skzv's `ccmux uninstall` deleted `~/.config/ccmux`, with the settings of epilande's version inside. Its README documents a [`--keep-config`](https://github.com/skzv/ccmux#uninstall) flag that spares the folder.

## Which one to pick

- **You live in tmux and use several agents:** epilande.
- **Your agents are spread over machines on a tailnet:** skzv.
- **You only use Claude Code and want a ready-made layout:** TheHumbleTransistor.
- **You are on Windows without WSL:** Shin-sibainu.
- **None fits:** we also tested [Claude Squad, workmux and dmux](https://remotty.tech/blog/claude-squad-alternatives).

In all three tmux versions, a new worktree came without our gitignored `.env`, so copy it before the agent runs your tests. Two can do it for you: epilande's with a `.worktreeinclude` file that names it (tested), TheHumbleTransistor's with a [`post_create` step](https://github.com/TheHumbleTransistor/ccmux#worktree-configuration). For the second, this `ccmux.toml` worked in our test:

```
[worktree]
post_create = ["cp $CCMUX_REPO_ROOT/.env ."]
```

Don't copy the README's `.env` line: it uses `CCMUX_INSTANCE_PATH`, which version 0.11.1 doesn't set, so the file never reached our worktree.

## FAQ

### Is ccmux the same as cmux?

No. [cmux](https://github.com/manaflow-ai/cmux), with one c, is a macOS terminal app based on Ghostty, with vertical tabs and notifications for coding agents.

### Does ccmux work with Codex?

It depends on the author. [epilande](https://github.com/epilande/ccmux#-why) and [skzv](https://github.com/skzv/ccmux#-every-agent-one-workflow) list Codex among many agents. TheHumbleTransistor's is built for Claude Code. Its `ccmux.toml` [can launch another command](https://github.com/TheHumbleTransistor/ccmux/pull/61), but support for other agents is still an [open request](https://github.com/TheHumbleTransistor/ccmux/issues/52).

### What happens to my agents if I close the terminal?

With the three tmux versions, they kept running in our tests. With the npm version, the shells inside the app ended with it.

### Is there an npm package called ccmux?

Not on December 26, 2026. The npm package is [ccmux-cli](https://github.com/Shin-sibainu/ccmux#via-npm-recommended), by Shin-sibainu. The package named ccmux [on PyPI](https://pypi.org/project/ccmux/) is TheHumbleTransistor's, and the one [in Homebrew](https://formulae.brew.sh/formula/ccmux) is epilande's.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
