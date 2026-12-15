---
title: "remotty: your tmux agents in a browser tab"
description: "Run 20–30 coding agents in tmux on your own machine and drive them from a tablet, phone or watch. One Go binary, private on your tailnet, no telemetry."
url: https://remotty.tech/
---

# Your agents, on every screen.

Drive 20–30 coding agents in tmux from one browser tab. Self-hosted and private on your tailnet.

`go install github.com/pablowinck/remotty/cmd/remotty@latest`

then `tailscale serve --bg 7681` and `remotty serve` Linux, macOS or WSL2 · tmux 3.2+

**Desktop.** Every tmux window is a tab. Claude Code's hooks light it amber when it asks, green when it is done.

**Tablet.** Esc, Ctrl and arrows without a hardware keyboard.

**Phone.** The terminal full width, the agent list one tap away. Pair by QR code, install it as an app.

**Watch.** The last reply, yes or no, a voice note. Zepp OS today.

**Agents driving agents.** One lead unblocks the other agents and reports what shipped. `claude mcp add -s user remotty -- remotty mcp`

## Private by default.

- Listens on `127.0.0.1`. You publish it on your tailnet.
- One-time 50-bit pairing code, valid 5 minutes.
- `remotty revoke` closes a lost device's terminals within a second.
- An agent with `remotty mcp` can type into every other tab: give it only to agents you would trust with your keyboard.
- No analytics, no telemetry, no third-party request. A test fails if one appears.

## Small on purpose.

- One Go binary with the UI inside. Nothing fetched at runtime.
- tmux holds the agents. Close the browser, they keep running.
- The same windows are one `tmux attach` away over ssh.
- Single-user: one tmux session on one machine.
- Three Go dependencies. MIT licensed.

## Install, serve, pair.

`go install github.com/pablowinck/remotty/cmd/remotty@latest`

then `tailscale serve --bg 7681`, `remotty serve`, `remotty pair` for each phone or tablet, and `remotty hooks install` for the amber and green tabs. Linux, macOS or WSL2 with tmux 3.2+, Go 1.24+ and Tailscale. [Quick start](https://github.com/pablowinck/remotty#quick-start)

[GitHub](https://github.com/pablowinck/remotty) [Blog](https://remotty.tech/blog) [About](https://remotty.tech/about) [Privacy](https://remotty.tech/privacy) [Contact](https://remotty.tech/contact) [llms.txt](https://remotty.tech/llms.txt)

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
