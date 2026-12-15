---
title: "remotty: your tmux agents in a browser tab"
description: "Run 20–30 coding agents in tmux on your own machine and drive them from a tablet, phone or watch. One Go binary, private on your tailnet, no telemetry."
url: https://remotty.tech/
---

# Your agents, on every screen.

tmux in a browser tab. One Go binary. Private on your tailnet.

`go install github.com/pablowinck/remotty/cmd/remotty@latest`

then `remotty serve` · Linux, macOS, WSL2 · [GitHub](https://github.com/pablowinck/remotty)

**Desktop.** Every tmux window is a tab. Folders, search, Alt+1…9.

**Tablet.** Built for it. A key bar for Esc, Ctrl and arrows.

**Phone.** Pair with a QR code. Install it as an app.

**Watch.** The last reply, yes or no, a voice note. Zepp OS today.

```
$ claude mcp add remotty -- remotty mcp
› tools/call list_agents
{ "agents": [
  { "id": "@0", "name": "api-tests", "folder": "remotty" },
  { "id": "@1", "name": "history",   "folder": "remotty" },
  { "id": "@3", "name": "disk",      "folder": "infra",
    "attention": "ask" },
  { "id": "@4", "name": "uptime",    "folder": "infra",
    "attention": "done" } ],
  "folders": ["remotty", "infra"] }
› tools/call send_text { "id": "@3", "text": "yes" }
```

**Another agent.** `remotty mcp` lets one agent open, read and prompt the others.

## Private by default.

- Listens on `127.0.0.1`. You publish it on your tailnet.
- One-time 50-bit pairing code, valid 5 minutes.
- `remotty revoke` closes a lost device's terminals within a second.
- No analytics, no telemetry, no third-party request. A test fails if one appears.

## Small on purpose.

- One Go binary with the UI inside. Nothing fetched at runtime.
- tmux holds the agents. Close the browser, they keep running.
- The same windows are one `tmux attach` away over ssh.
- Three Go dependencies. MIT licensed.

## Start in a minute.

`go install github.com/pablowinck/remotty/cmd/remotty@latest`

Needs tmux 3.2+ and Go 1.24+. [Quick start](https://github.com/pablowinck/remotty#quick-start)

[GitHub](https://github.com/pablowinck/remotty) [Blog](https://remotty.tech/blog) [About](https://remotty.tech/about) [Privacy](https://remotty.tech/privacy) [llms.txt](https://remotty.tech/llms.txt)

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
