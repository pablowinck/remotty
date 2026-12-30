---
title: "Claude Code VPS or Home Machine? RAM, Cost and Crashes"
description: "Claude Code VPS, home machine or cloud session: what each costs, how much RAM the agents use, and how to stop one build from closing every tmux window."
url: https://remotty.tech/blog/claude-code-vps
datePublished: 2026-12-30
dateModified: 2026-12-30
---

# Claude Code VPS or Home Machine? RAM, Cost and Crashes

A Claude Code VPS makes sense when your agents must keep working through a power cut at home, or should stay away from your personal files. If you already own a computer that can stay on, it costs only electricity. Either way, size the memory for your builds, which need far more than an idle session.

## Claude Code VPS vs home machine vs cloud sessions

Where to run Claude Code around the clock. Prices checked on December 30, 2026, before tax

| Question | Home machine | VPS | Anthropic's cloud sessions |
| --- | --- | --- | --- |
| Monthly cost | Electricity | 4 GB: $24 at [DigitalOcean](https://www.digitalocean.com/pricing/droplets) or [Lightsail](https://aws.amazon.com/lightsail/pricing/). 8 GB: $48 and $44. [Hetzner Regular Performance](https://www.hetzner.com/cloud/regular-performance): from €16.99 and €30.49 | [No separate charge](https://code.claude.com/docs/en/claude-code-on-the-web); counts toward your plan's limits |
| Memory | What you own | What you rent | [16 GB, 4 vCPUs](https://code.claude.com/docs/en/cloud-environments#resource-limits) |
| Stops when | Power or internet fails, or it sleeps | The server reboots or runs out of memory | Idle: the VM [pauses after a few minutes](https://code.claude.com/docs/en/cloud-environments#time-limits) |
| An agent can reach | Your files, your home network, the internet | What you put there, the internet, and your tailnet if it joins one | Your repository and, [by default](https://code.claude.com/docs/en/cloud-environments#network-access), a list of allowed domains |

Apple rates an M4 Mac mini at [4 W idle and 65 W at most](https://support.apple.com/en-us/103253). At $0.20 per kWh, that is about $0.60 to $9.40 of electricity a month.

## Which one to pick

- **Home**, if you have a machine that can stay on, or need a Mac. Turn off automatic sleep, and set a Mac desktop to [start up after a power failure](https://support.apple.com/guide/mac-help/change-energy-settings-on-a-mac-desktop-mchlp1168/mac).
- **VPS**, if your power or internet is unreliable, or your agents [skip permission prompts](https://remotty.tech/blog/claude-dangerously-skip-permissions) and should not sit next to your personal files.
- **Cloud sessions**, if the work is one repository and one task.

## Set up the server

If your provider logs you in as `root`, create a user first:

```
adduser dev
usermod -aG sudo dev
install -d -m 700 -o dev -g dev /home/dev/.ssh
install -m 600 -o dev -g dev ~/.ssh/authorized_keys /home/dev/.ssh/
```

1. Log in as a normal user with sudo rights. Claude Code [refuses to skip permissions as root](https://code.claude.com/docs/en/permission-modes#skip-all-checks-with-bypasspermissions-mode).
2. Install Tailscale, test an SSH login through it, and then close the public SSH port. Its [ufw guide](https://tailscale.com/docs/how-to/secure-ubuntu-server-with-ufw) also covers key expiry, which can lock you out.
3. In your tailnet's access rules, stop the server from opening connections to your other devices. By default, [every device can reach all the others](https://tailscale.com/docs/reference/examples/acls#allow-all-default-acl), your home computer included.
4. Install Claude Code and open tmux, as below. Then run `claude` inside it.

```
sudo apt update && sudo apt install -y tmux curl
curl -fsSL https://claude.ai/install.sh | bash
export PATH="$HOME/.local/bin:$PATH"
tmux new -A -s main
```

With no browser on the server, [press `c` to copy the login URL](https://code.claude.com/docs/en/authentication#log-in-to-claude-code) or select it, open it on your computer and paste the code back. The login is [stored in a file on the server](https://code.claude.com/docs/en/authentication#credential-management), so protect the VPS like your account.

[remotty](https://remotty.tech/), our own tool, shows the windows of the tmux session `main` in a browser tab on your phone or tablet. It needs Linux, WSL2 or macOS, tmux 3.2+, [Go 1.24+](https://go.dev/dl/), and Tailscale on both ends, with Serve approved once in its admin console. On Linux:

```
go install github.com/pablowinck/remotty/cmd/remotty@latest
sudo tailscale serve --bg 7681
~/go/bin/remotty install
loginctl enable-linger
~/go/bin/remotty pair
```

[Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## How much RAM Claude Code needs

Anthropic asks for [4 GB or more](https://code.claude.com/docs/en/setup#system-requirements). We ran Claude Code 2.1.358 on virtual machines with 2 vCPUs and 4 GB, with a local stand-in for Anthropic's API. The first idle session took about 125 MB, and each of the next three about 40 MB more.

Long sessions grow: Claude Code [shows a warning past 2.5 GB of heap memory](https://code.claude.com/docs/en/troubleshooting#high-cpu-or-memory-usage). The bigger risk is what agents start, such as compilers and test suites.

## What happens when a build fills the memory

On a 4 GB Ubuntu 24.04 server, we opened three agents in tmux and let one start 12 processes of 500 MB each. In all three runs, every window was gone, idle agents included.

The kernel log showed why: Linux killed the user's D-Bus daemon and systemd manager before any build process, and the windows went down with them. A 2 GB swap file gave the same result three times.

![Diagram of a 4 GB server with three tmux windows, one agent in each. Without a limit, agent A's build fills all the memory and the three windows close. With a 2 GB limit per pane, only processes in agent A's window are killed, and agents B and C keep running.](https://remotty.tech/media/blog/claude-code-vps-memory.webp)
The same build, without and with a limit per pane.

## Limit the memory of each tmux pane

On Ubuntu 24.04, tmux puts each pane in its own systemd scope, so one small file can cap them all. An unsplit window is one pane.

**Let large builds finish first.** The limit also hits panes already open: in our test, it killed a running 2.5 GB process at once. Pick a number that suits your server, then run this as the agents' user:

```
mkdir -p ~/.config/systemd/user/tmux-spawn-.scope.d
cat > ~/.config/systemd/user/tmux-spawn-.scope.d/memory.conf <<'EOF'
[Scope]
MemoryMax=2G
MemorySwapMax=0
OOMPolicy=continue
EOF
systemctl --user daemon-reload
```

[`MemoryMax`](https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html#MemoryMax=bytes) is the limit, and `MemorySwapMax=0` keeps the pane out of swap. [`OOMPolicy=continue`](https://www.freedesktop.org/software/systemd/man/latest/systemd.scope.html) keeps the rest of the pane when one process is killed. Without the file, one oversized process also closed its agent. Check with tmux open:

```
systemctl --user show 'tmux-spawn-*' -p MemoryMax -p OOMPolicy
```

For 2G, each pane should print `MemoryMax=2147483648` and `OOMPolicy=continue`. With the file, the kernel killed build processes, and the three agents survived all three runs.

If nothing is printed, tmux is not using scopes. On Ubuntu 22.04 and Debian 12, the packaged tmux is built without systemd support, so this file has no effect. Debian 13's cloud image lacked one package. Installing it takes a reboot, which ends open sessions:

```
sudo apt install dbus-user-session
sudo reboot
```

### What the limit does not do

- **It counts per pane.** On a 4 GB server, two builds limited to 1.9 GB each still closed every window; at 1.5 GB they did not. Keep the sum well under your RAM.
- **It can kill the agent.** With two builds at 1.5 GB per pane, two runs of three killed both building agents. A long session can reach the limit too. [Resume them](https://remotty.tech/blog/resume-claude-code-sessions) from their saved conversations.
- **It does not cover Docker.** Containers run outside the pane, [without a memory limit by default](https://docs.docker.com/engine/containers/resource_constraints/). Set one with `--memory`.

## FAQ

### Can Claude Code run on a VPS with 1 GB of RAM?

Four idle sessions fit on our 1 GB Debian 13 test server and left about half a gigabyte for builds. Anthropic asks for 4 GB, and the installer [can be killed on small servers](https://code.claude.com/docs/en/troubleshoot-install#install-killed-on-low-memory-linux-servers); one documented fix is swap.

### Does Claude Code keep running after I close SSH?

Inside tmux, it did in our test on Ubuntu 24.04 and Debian 13. A reboot ends it.

### Is a VPS safer than my own computer?

For your personal files, yes, as long as the server cannot reach your computer over a tailnet. The repository, keys and Claude login on it are still within an agent's reach.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
