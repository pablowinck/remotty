---
title: "remotty: your tmux agents in a browser tab"
description: "Run 20–30 coding agents in tmux on your own machine and drive them from a tablet, phone or watch. One Go binary, private on your tailnet, no telemetry."
url: https://remotty.tech/
---

# Your agents, on every screen.

Drive 20–30 Claude Code or Codex agents in tmux from one private browser tab.

`go install github.com/pablowinck/remotty/cmd/remotty@latest`

Go 1.24+ · tmux 3.2+ · Tailscale · Linux, macOS or WSL2

![remotty on a desktop browser: Claude Code agents in folders on the left, one amber because it asks something and one green because it finished, beside a Claude Code session that just fixed a failing Go test](https://remotty.tech/media/desktop.webp)

**Desktop.** Every window in your tmux session is a tab. Claude Code's hooks light it amber when it asks, green when it is done.

![remotty on a tablet: a Codex session that added a /version route, with a key bar under it: Esc, Tab, Ctrl and arrows](https://remotty.tech/media/tablet.webp)

**Tablet.** Esc, Ctrl and arrows without a hardware keyboard.

![remotty on a phone: Claude Code asks whether to add a test, with its options and the key bar under it](https://remotty.tech/media/phone.webp)

**Phone.** The terminal full width, the agent list one tap away. Attach a screenshot or a voice note to the prompt. [Pair by QR code](https://remotty.tech/blog/run-claude-code-from-phone).

**Watch.** The last reply, yes or no, a voice note. The Zepp OS app is in the repo; its bridge is not published, so you host one from [the bridge contract](https://github.com/pablowinck/remotty/tree/main/watchers/zepp-os#bridge-contract).

![A lead Claude Code session driving the others through remotty mcp: it found the agent waiting on a question, answered it, waited for it to finish, and reported what each of the four agents shipped](https://remotty.tech/media/mcp.webp)

**Agents driving agents.** One lead unblocks the other agents and reports what shipped. `claude mcp add -s user remotty -- remotty mcp`

## Private by default.

- Listens on `127.0.0.1`. You publish it on your tailnet.
- One-time 50-bit pairing code, valid 5 minutes.
- `remotty revoke` closes a lost device's terminals within a second.
- An agent with `remotty mcp` can type into every other tab: give it only to agents you would trust with your keyboard.
- No analytics, telemetry or third-party requests.

## Small on purpose.

- One Go binary with the UI inside. Nothing fetched at runtime.
- tmux holds the agents. Close the browser, they keep running.
- The same windows are one `tmux attach` away over ssh.
- Single-user: one tmux session on one machine.
- Three Go dependencies. MIT licensed.

## Install, serve, pair.

`go install github.com/pablowinck/remotty/cmd/remotty@latest`

1. `tailscale serve --bg 7681`
2. `remotty serve`
3. `remotty pair` for each phone or tablet
4. `remotty hooks install` for the amber and green tabs

Linux, macOS or WSL2 with tmux 3.2+, Go 1.24+ and Tailscale. [Quick start](https://github.com/pablowinck/remotty#quick-start)

[GitHub](https://github.com/pablowinck/remotty) [Blog](https://remotty.tech/blog) [About](https://remotty.tech/about) [Privacy](https://remotty.tech/privacy) [Contact](https://remotty.tech/contact) [llms.txt](https://remotty.tech/llms.txt)

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
