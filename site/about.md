---
title: "About remotty"
description: "Why remotty exists: one person running 20–30 coding agents on a home machine and driving them from a tablet while travelling. Open source, MIT."
url: https://remotty.tech/about
---

# About remotty

remotty started in September 2026 for one reason: twenty to thirty coding agents (Claude Code, Codex and plain shells) running in tmux on a home machine, and a need to keep driving them from a tablet while travelling. ssh apps worked, but switching between thirty windows on a touch screen did not.

So remotty shows the tmux windows of one session as tabs in a browser. tmux stays the source of truth: closing the browser stops nothing, and the same windows are one `tmux attach` away over ssh or mosh. The page works on a desktop, a tablet and a phone, and a small watch app answers yes or no and sends voice notes.

## Principles

- **Your machine, your network.** remotty listens on loopback. You publish it on your own tailnet with `tailscale serve`; there is no hosted version and no account.
- **Nothing phones home.** No analytics, no telemetry, no update check, no third-party origin in the page. The browser tests fail if the page ever makes such a request.
- **Small enough to read.** One Go binary with the UI embedded, three Go dependencies, no JavaScript build step.

## Who makes it

remotty is written by Pablo Winck with contributors, and released under the MIT licence. Issues and pull requests are welcome on [GitHub](https://github.com/pablowinck/remotty), which is also the place to reach the author; see the [contact page](https://remotty.tech/contact).

Versions follow Semantic Versioning: only a new major version can break your flags, the `remotty mcp` tools or a paired device.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
