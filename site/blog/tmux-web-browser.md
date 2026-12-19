---
title: "tmux Web Access: Use tmux in the Browser on Any Device"
description: "tmux web access needs a small server, since tmux has no web mode. Compare ttyd, wetty, tmate and tmux-aware clients, and keep the terminal page private."
url: https://remotty.tech/blog/tmux-web-browser
datePublished: 2026-12-17
dateModified: 2026-12-19
---

# tmux Web Access: Use tmux in the Browser on Any Device

tmux web access needs a small server on the machine, because tmux has no web mode. Tools such as ttyd or wetty serve a terminal page; you run tmux inside it, publish it only on a private network, and attach from any browser. The session lives in tmux, so closing the tab never stops what runs.

This post covers how the pieces fit, four ways to set it up, and the tmux settings that bite once a phone and a laptop share one session. For the agent side of the same setup, see [how to run Claude Code from your phone](https://remotty.tech/blog/run-claude-code-from-phone).

## How tmux in a browser works

[tmux](https://github.com/tmux/tmux/wiki/Getting-Started) runs a server that owns your windows. Anything that attaches is a client: a terminal on the desk, an SSH session, or a web page. A browser version adds two parts on the machine:

- a web server that starts a pseudo-terminal (PTY) running `tmux attach` for each viewer;
- a WebSocket that carries keystrokes in and screen updates out, drawn in the page by a terminal emulator such as xterm.js.

Because tmux keeps the session, a dropped connection only closes one client. The programs inside keep running, and the next client sees the same screen.

![Diagram: a phone browser and a laptop browser reach a web server on the host over a private HTTPS network. The web server, bound to loopback, connects to a tmux server holding three windows named claude, codex and tests. An SSH client attaches to the same tmux server directly. Each viewer is just another tmux client.](https://remotty.tech/media/blog/tmux-web-browser-flow.webp)
Every browser tab is one more tmux client; the tmux server keeps the windows when all of them leave.

## Option 1: ttyd running tmux

[ttyd](https://github.com/tsl0922/ttyd) shares one command over the web. Make that command tmux, so every visit lands in the same session instead of a fresh shell:

```
ttyd -W -i lo tmux new -A -s main   # lo0 on macOS
```

`new -A` attaches to `main` if it exists and creates it otherwise. Per ttyd's README, the page is read-only unless you pass `-W`, `-i` binds it to one interface, and `-c user:password` adds basic authentication. You get one session per URL and tmux's own keys for everything else.

## Option 2: wetty over SSH

[wetty](https://github.com/butlerx/wetty) is a terminal over HTTP that opens an SSH login, to localhost by default, so you log in as you would over SSH and then run `tmux attach`. Its docs recommend a reverse proxy for HTTPS and an `--allowed-origin` set to the public address behind it.

## Option 3: tmate, now self-hosted only

Many guides still suggest [tmate](https://github.com/tmate-io/tmate), a tmux fork for instant terminal sharing. Its README now says the public tmate servers were shut down in July 2025, so it no longer works out of the box; you have to run your own tmate-ssh-server.

## Option 4: a tmux-aware web client

The tools above show one terminal. A tmux-aware client reads the session itself and gives each window its own control.

[remotty](https://remotty.tech/), for example, lists the windows of one tmux session as tabs, adds a key bar with Esc, Tab, Ctrl and arrows for touch screens, and pairs each device with a QR code or a one-time code. It runs on Linux, macOS or WSL2 with tmux 3.2 or newer.

Ways to put a tmux session in a browser

| Option | What the page shows | Access control | Keep in mind |
| --- | --- | --- | --- |
| ttyd | One command, here tmux | Basic auth, SSL | Read-only unless started with `-W` |
| wetty | An SSH or login shell | Your SSH login | Reverse proxy for HTTPS |
| tmate | A shared tmux fork session | Your own server | Public servers shut down in July 2025 |
| tmux-aware client | Each window as a tab | Varies by tool | Tied to tmux on that machine |

Running several agents in tmux and want them as tabs on a phone or tablet? remotty does that on your own machine, with no hosted part.

```
go install github.com/pablowinck/remotty/cmd/remotty@latest
```

[Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## Keep tmux web access private

A terminal page is a shell running as you, next to your SSH keys and API tokens. Whatever tool you pick, bind it to loopback and publish it only to your own devices. With Tailscale, [Tailscale Serve](https://tailscale.com/kb/1312/serve) routes traffic from devices on your tailnet to a local port and can provision TLS certificates for the machine's tailnet name:

```
tailscale serve --bg 7681   # the port your web terminal listens on
```

Its sibling, Funnel, opens a service to the public internet; a terminal should not be on it. The differences are in [Tailscale Serve vs Funnel](https://remotty.tech/blog/tailscale-serve-vs-funnel).

## tmux settings for several clients

Once a laptop and a phone attach to one session, three tmux defaults matter. All are in the [tmux manual](https://man.openbsd.org/tmux.1).

- **Size:** a window has one size. With `window-size latest`, the default in current tmux, the client used last sets it, so the desk view shrinks while you type on the phone.
- **Scrolling:** the page holds only the visible screen. Add `set -g mouse on` to `~/.tmux.conf` so the mouse wheel enters copy mode when the program in the pane is not using the mouse; `q` leaves it. On an iPad, see [tmux on iPad](https://remotty.tech/blog/tmux-on-ipad) for the keys.
- **Watching only:** `tmux attach -r` is read-only and ignores its size, and `attach -d` detaches every other client.

## FAQ

### Can I open a tmux session in a browser without installing anything?

Not on the machine side. tmux has no web server of its own, so something has to turn its terminal into a web page: ttyd, wetty, a tmux-aware client, or a web SSH client. The device you browse from needs nothing but a browser.

### Is it safe to expose ttyd to the internet?

ttyd offers basic authentication and SSL, but the page is a shell running as you, with your keys and tokens. Bind it to loopback and reach it over a private network such as a tailnet or a VPN instead of opening a port to the internet.

### Why does my tmux window change size when I open it on my phone?

Every viewer is a tmux client, and tmux picks one size per window. With window-size set to latest, the default in current tmux, the client that was used last sets the size, so the laptop redraws at phone width until you type there again.

### How do I scroll back in tmux from a browser?

The browser only sees the visible screen; the history lives in tmux. Turn on set -g mouse on in ~/.tmux.conf so the mouse wheel enters copy mode and scrolls when the program in the pane is not using the mouse, then press q to leave it.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
