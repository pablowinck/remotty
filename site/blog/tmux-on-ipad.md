---
title: "tmux on iPad: Escape, Prefix, Scrolling and Copy Fixes"
description: "tmux on iPad works best with tmux on your computer and the iPad as a client. Fix the missing Escape and Ctrl keys, scrolling, copy and paste, and sleep."
url: https://remotty.tech/blog/tmux-on-ipad
datePublished: 2026-12-18
dateModified: 2027-01-02
---

# tmux on iPad: Escape, Prefix, Scrolling and Copy Fixes

tmux on iPad works best when tmux runs on your computer and the iPad is only a client, over SSH, mosh or a browser tab. Then five things need fixing: the missing Escape key, the Ctrl+b prefix on a touch keyboard, scrolling back, copying text out and sleep. A few lines of `~/.tmux.conf` solve most of it.

## Where tmux runs: on the iPad or on your computer

There are three common routes, and they differ mostly in where the tmux server lives:

- **On the iPad:** [iSH](https://ish.app/) runs a Linux shell locally through an x86 emulator, and you can install tmux inside it. It works offline, but the session lives inside that one app.
- **An SSH or mosh app:** a terminal app such as [Blink Shell](https://docs.blink.sh/) connects to your computer and you run `tmux attach` there. Some apps, such as [Muxly](https://muxly.sh/), speak tmux control mode and show panes natively.
- **A browser tab:** a web terminal on your computer serves the session to Safari over a private network. The setup is in [tmux web access compared](https://remotty.tech/blog/tmux-web-browser).

![Diagram titled Three ways to reach tmux from an iPad. On the iPad, the iSH app leads to tmux on the iPad, inside the emulator. An SSH or mosh app goes straight to the tmux server on your computer. A Safari tab goes over private HTTPS to a web terminal server bound to loopback, which connects to the same tmux server. The tmux server holds windows named claude, codex and tests and keeps running when the iPad sleeps.](https://remotty.tech/media/blog/tmux-on-ipad-paths.webp)
With the last two routes, the iPad is just another tmux client and your windows stay on the computer.

Three ways to use tmux from an iPad

| Route | Where tmux runs | When the iPad sleeps | Keys you lack |
| --- | --- | --- | --- |
| iSH | On the iPad, emulated | Lives only as long as the iSH app | Depends on the app's key bar |
| SSH or mosh app | Your computer | SSH drops; mosh resumes; tmux keeps running | Apps such as Blink add Esc and Ctrl |
| Browser tab | Your computer | Reload the tab; tmux keeps running | Depends on the web terminal |

## Fix 1: the Escape key

Many iPad keyboards have no Escape key, and vim, Claude Code and tmux's copy mode all use it. Apple lets you change what Caps Lock and the other modifier keys do: [Settings > General > Keyboard > Hardware Keyboard > Modifier Keys](https://support.apple.com/guide/ipad/use-shortcuts-ipaddf61a0c2/ipados), then pick a key and its action.

If Escape works but feels slow in vim, tmux is waiting to see whether it starts a longer key sequence. [Since tmux 3.5](https://github.com/tmux/tmux/blob/master/CHANGES) that wait, `escape-time`, defaults to 10 milliseconds; on an older tmux, set it yourself.

## Fix 2: a prefix you can type

The on-screen keyboard has no Ctrl, so the default prefix Ctrl+b is hard to reach. Add a second prefix on a key the touch keyboard has, such as the backtick:

```
set -g prefix2 `
bind ` send-prefix -2    # press ` twice to type a real backtick
```

Ctrl+b keeps working from a hardware keyboard.

## Fix 3: scrolling back

The history lives in tmux, not in the iPad app, so you scroll it with copy mode. From the keyboard: prefix, then `[`, then Page Up, or Ctrl+u in vi mode. `q` leaves.

For touch and trackpad, add `set -g mouse on`. tmux then turns mouse wheel input into copy mode, unless the program in the pane uses the mouse or, since 3.6, runs full screen. Whether a finger swipe arrives as wheel input depends on the app; if it does nothing, the keyboard route still works. Claude Code can keep the conversation outside tmux's history, so it [scrolls differently](https://remotty.tech/blog/claude-code-scroll-tmux).

Want the browser route with the keys an iPad lacks? remotty puts your tmux windows in a Safari tab, adds an Esc, Tab, sticky Ctrl and arrow bar, and runs on your own computer.

```
go install github.com/pablowinck/remotty/cmd/remotty@latest
```

[Quick start in the README](https://github.com/pablowinck/remotty#quick-start)

## Fix 4: copy and paste

Pasting is the easy half: ⌘V in the terminal app, or `prefix ]` for tmux's own buffer. Copying out of tmux is harder, because the text sits on another machine. tmux can send a copy to your device with the [OSC 52](https://invisible-island.net/xterm/ctlseqs/ctlseqs.html) escape sequence:

```
set -g set-clipboard on
```

The default, `external`, already sends tmux's own copies; `on` also lets programs such as vim set the clipboard (see the [tmux manual](https://man.openbsd.org/tmux.1)). It only reaches the iPad if your terminal app accepts OSC 52, so check its documentation. In [remotty](https://remotty.tech/), holding a finger on the terminal opens the screen as plain text for the iPad's own selection.

## Fix 5: when the iPad sleeps

A plain SSH connection can drop when the iPad locks or you switch apps, but tmux on your computer keeps running, so `tmux attach` brings you back. [mosh](https://mosh.org/) goes further: it roams between networks and resumes when the connection returns. It only syncs the visible screen, so keep tmux for the history.

## FAQ

### Can tmux run natively on an iPad?

Not as a normal app. iSH runs a Linux shell on the iPad through an x86 emulator, and tmux can run inside it, but most people run tmux on a computer and use the iPad as a client over SSH, mosh or a web terminal.

### How do I press Escape in tmux on an iPad keyboard?

Remap a modifier key in Settings > General > Keyboard > Hardware Keyboard > Modifier Keys, or use the Escape key on your terminal app's key bar. If Escape feels slow in vim inside tmux, check that escape-time is 10 milliseconds, the default since tmux 3.5.

### How do I scroll up in tmux on an iPad?

Press the prefix, then [ to enter copy mode, then Page Up, or Ctrl+u in vi mode; q leaves. With set -g mouse on, a swipe or trackpad scroll may enter copy mode too, if your app sends it to tmux as mouse wheel input.

### Does tmux keep running when the iPad goes to sleep?

If tmux runs on your computer, yes: only the connection from the iPad drops, and you attach again with tmux attach. If tmux runs inside iSH on the iPad, it lives only as long as iSH does.

---

[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)
