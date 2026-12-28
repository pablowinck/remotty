# remotty

**[remotty.tech](https://remotty.tech)**

Your tmux windows in a browser tab. Built to run 20–30 coding agents on a home
machine and drive them from a tablet while travelling.

![One tmux session on a PC, a tablet, a phone and an Amazfit watch: typing on the phone syncs every screen, each device can watch a different agent, and the watch answers yes and records a voice note](docs/remotty.gif)

- **One binary, no runtime.** Go, with the UI embedded. Nothing is fetched at runtime.
- **Nothing phones home.** No analytics, no telemetry, no auto-update, no third-party
  origin in the page. A test fails if the page ever makes such a request.
- **tmux is the source of truth.** Close the browser and the agents keep running. The
  same windows are one `tmux attach` away over ssh or mosh.
- **Reachable only where you put it.** It listens on loopback; you publish it on your
  private tailnet with `tailscale serve`.

## Quick start

Requires Linux, WSL2 or macOS, tmux 3.2+ (`brew install tmux` on a Mac), and
[Go](https://go.dev/dl/) 1.24+ to build.

```sh
go install github.com/pablowinck/remotty/cmd/remotty@latest
tailscale serve --bg 7681   # HTTPS on your tailnet, private to your devices
remotty serve
```

`@latest` is the latest release; `remotty version` says which one you have.
Use `@main` for the newest commit, or `@v1.0.0` for a given release. Releases
follow [Semantic Versioning](https://semver.org): only a new major version can
break your flags, MCP tools or pairings.

`remotty serve` finds this machine's tailnet name by itself and prints the URL to
open. On a Mac, the Tailscale app's own CLI is found too, even when `tailscale`
is not on your PATH. To keep it running across reboots and crashes, install it
as a service instead (no root needed; it takes the same flags as `serve`):

```sh
remotty install
```

On Linux that is a systemd user service; run `loginctl enable-linger` to keep it
up while you are logged out. On macOS it is a launchd agent in
`~/Library/LaunchAgents`, started at login, with logs in `~/Library/Logs/remotty.log`.
macOS has no linger: installed over ssh with no one logged in at the Mac, it
runs until logout, and after a reboot it starts only once someone logs in there.
It records your current `PATH`, so run it from the shell whose `tmux` and
`claude` you want the agents to use.

On WSL2, the distro stops once no Windows process holds it open, taking remotty
and tmux with it. Start `wsl.exe -d <distro> --exec dbus-launch true` from the
Windows Startup folder or Task Scheduler to keep it alive. The first `tailscale serve` asks you to enable Serve for your tailnet in the
admin console; that is a one-time click.

On the Windows PC itself, open **http://localhost:7681**, not the `.ts.net`
address. With Tailscale running inside WSL, only WSL is on the tailnet: Windows
cannot resolve `*.ts.net` (the browser says `DNS_PROBE_FINISHED_NXDOMAIN`), while
WSL forwards localhost to Windows. localhost pairs on its own, separately from the
tailnet address, so run `remotty pair` and type the code once. Then install it as
an app (below) from that tab.

Pair a device:

```sh
remotty pair
# (a QR code)
# Pairing code: CBGS5-KOE6K  (valid 5 minutes, one use)
# Or open this link on the device: https://box.tailnet.ts.net/#CBGS5KOE6K
```

Point the phone or tablet camera at the QR code and it pairs by itself. You can
also open the link, or type the code. The code
travels in the URL fragment, which browsers never send to a server.

A paired device stays paired as long as you use it: each use pushes its expiry
30 days ahead. Only a device left unused for 30 days has to pair again.

```sh
remotty devices     # what is paired
remotty revoke ID   # unpair; its open terminals close within a second
```

## Using it

- The left column lists every window of the tmux session `main`. Amber: an
  agent asks you something (a question or a permission prompt). Green: it
  finished while you were looking at another tab. Opening the tab puts either
  out. Red is a terminal bell. Claude Code's own hooks set amber and green, so
  they never depend on the model remembering; install them once with
  `remotty hooks install` (it adds to `~/.claude/settings.json` and keeps what is
  there). Sessions started before that do not light up. A question lights the
  tab at once, a permission prompt after about 6 seconds without typing. If you
  installed the hooks before v1.7.4, run it again: it takes out a
  `PermissionRequest` hook that kept Claude Code's
  `CLAUDE_CODE_EVEN_MORE_DANGEROUSLY_SKIP_PERMISSIONS` from working.
- **Keyboard first.** `Alt+1`…`Alt+9` open the first nine agents as the list
  shows them, top to bottom (each tab shows its chip; collapsing a folder or
  typing in the finder renumbers them), `Alt+↓` / `Alt+↑` go to the next or previous one. `Ctrl+Shift+K`
  opens the finder above the list: type to filter by name (or a window
  number), arrows to move, `Enter` to open, and you are typing in that agent.
  None of these keys ever reach the shell. On a Mac, iPad or iPhone keyboard,
  Alt is ⌥ Option and the hints say so (`⌥1`). As in Ghostty:
  ⌘T asks for a new agent's name (Enter creates it; empty, an unnamed one),
  ⌘W closes the open agent, ⌘E duplicates it, and ⌘Z reopens the last one
  closed, still running, for 5 minutes. Off Apple ⌘ is the Win or Super key,
  which the system keeps, so there they are `Alt+Shift+N`, `W`, `D` and `Z`. If nothing is named exactly that, the last row
  creates a new agent with the name you typed. The top row starts marked, so
  `Enter` on an empty finder opens it. `Esc` goes back to the terminal.
- On a wide screen the icon next to "remotty" hides the list and the terminal
  takes the whole width; the same icon, top left, brings it back, and so does
  ⌘B (`Alt+Shift+B` off Apple; on a phone it opens the drawer). With the list
  hidden, `Ctrl+Shift+K` (or New agent) floats the finder in the middle of the screen,
  like Spotlight: the same search, create, folders and `Alt+N` chips, `↑`/`↓` to
  move between the agents shown (folder headers are skipped) and `Enter` to open, gone again
  once you open an agent or press `Esc`.
- **On a tablet the screen stays on** while remotty is open, as for a video
  (a desktop keeps its own sleep). Installed from Edge or Chrome on Android it
  opens full screen, without the status and navigation bars; an app installed
  before this needs reinstalling to pick it up. In a browser tab, **Settings →
  Appearance → Full screen** does the same until the app goes to the background.
- These are the defaults. **Settings → Shortcuts** rebinds any of them, per
  device: click a row and press the new keys (`Esc` cancels, `Backspace` leaves
  it without one). Keys another action had move over, with an Undo. Keys the
  terminal needs are refused: a key without Alt, Ctrl or ⌘, Ctrl plus one key
  (`Ctrl+C`, `Ctrl+R`), Alt plus a letter (the shell's word moves) and
  Alt+Enter. For Open agent 1–9 you press any digit and the modifiers are kept.
- Double-click a tab to rename it. Its `⋯` menu renames it (the way on a phone, where a tap
  opens the agent), closes it, moves it to a folder, pins it (pinned agents sit
  under `Pinned`, above every folder, on every device; `Unpin` puts them back in their folder), or
  duplicates it: a new agent right below, in the same folder and directory, running
  again what runs there (`claude --dangerously-skip-permissions`, say) with the same
  arguments, and a shell when it is back at the prompt.
- **Folders** group agents, say one per project or line of work. Create one in the
  finder: type a name and pick `+ New folder`, the row below `+ New agent`. Tap a folder to collapse or expand it, drag it to reorder the folders,
  and use its `⋯` to create an agent right inside it, rename it or delete it (deleting keeps its agents running,
  in the folder around it or outside any). Folders nest: drop a folder on the middle of another to put
  it inside, near its edge to put it beside, or pick its `⋯` › `Move to…`; its
  agents and folders go along. A collapsed folder still
  shows the tab you have open, and its dot lights up when an agent inside rings.
  Folders are kept in tmux, so every device sees them. Whether a folder is
  collapsed is remembered per browser.
- **Settings → Appearance → Recent first** lists the agents you opened last on
  top, so the ones you no longer visit sink to the bottom. Pinned agents stay
  above; folders are not shown and dragging is off in that mode. When an agent
  was last opened is kept in tmux, so every device sorts the same; the switch
  itself is per device.
- 📎 attaches a photo or file: it is saved on the host (`~/.local/state/remotty/uploads`,
  private to you) and its path is pasted at the prompt, the way a desktop
  terminal pastes a dropped file, so Claude Code attaches an image as
  `[Image #1]`. Up to 50 MB; nothing leaves the host. A bigger file is not
  copied: the host finds it in your home folder by name and size and pastes its
  own path (so this works for files dropped on the host itself). Pick
  several at once, drop files from the desktop anywhere on the page, or paste a
  copied file with Ctrl+V (a WhatsApp voice note copies as a file). The path goes
  to the agent you attached it to, even if you open another while it uploads.
- 🎤 records a voice note: tap to start (the button pulses), tap again to stop.
  It is uploaded like an attachment and its path is typed at the prompt; what
  reads the audio is up to whatever runs in the terminal.
- **Restore** (under the agent list; ↺ next to "+" on a phone) lists the Claude
  Code conversations no process holds anymore that had a message in the last 24
  hours — after the machine or tmux went down — and reopens the ones you tick,
  one window each. Those that stopped in the last 2 hours come ticked. Each comes
  back under the name its tab had, in the folder it was in (remotty notes both
  every 30 s while the agent runs), else under its /rename or the title Claude
  Code gave it. It runs `claude --resume <id>` in the
  conversation's own directory; change it with `-restore-command` (for example
  `-restore-command "claude --dangerously-skip-permissions --resume"`), or pass
  `-restore-command ""` to hide the button.
  Its "When" menu also goes back to the layout as it was at a snapshot: remotty
  keeps one every 30 min while the layout changes (and a new one after tmux or
  the machine restarts), in `~/.local/state/remotty/snapshots.json`, so after
  days off "As it was 3 days ago" is still there. The menu lists the 10 newest
  points, skipping one that would reopen the same as a newer one. It reopens
  what of that layout is not open now, after the agents that are: every folder, empty ones too, each
  tab with its name, folder, pin and directory, Claude Code conversations through
  the restore command with their `--model`, `--permission-mode`, `--add-dir` and
  `--dangerously-skip-permissions`. Other tabs come back as a shell in their
  directory; what ran in them is not run again.
- Shift+Enter (or Alt/⌥+Enter) is a new line in Claude Code's prompt, not Enter: it
  sends ESC CR, the Meta+Enter that Claude Code's `/terminal-setup` binds it to.
- Ctrl+V pastes the viewer's clipboard, as in any desktop terminal. On a Mac, iPad
  or iPhone it is ⌘V, and Ctrl+V stays the terminal's own ^V, as in Terminal.app.
- Drag a tab to reorder the agents (on a touch screen, hold it first so a swipe
  still scrolls), or move the open one with Alt+Shift+↑/↓; dropped or moved next
  to an agent in a folder, it joins that folder. The order is tmux's
  own window order, so ssh and every other device see it.
- Drag the line between the agent list and the terminal to widen or narrow the
  list; double-click it to fit the longest name. Each browser keeps its own width.
- Drag a finger down on the terminal to scroll back through its history (tmux
  copy mode; `q` leaves it). This needs `set -g mouse on` in `~/.tmux.conf`.
- Drag the mouse over text to copy it to the system clipboard: tmux copies on
  release and sends it out as OSC 52. Programs that copy by themselves (Claude
  Code's copy-on-select, vim) work too: remotty sets tmux `set-clipboard on`.
  The page only ever writes the clipboard; an OSC 52 read request is ignored.
- On a phone or tablet, hold a finger still on the terminal to copy: the screen
  opens as plain text, where the phone's own selection works (hold a word, drag
  the handles, Copy). `Copy all` copies the whole screen, `Done` goes back.
- The bottom bar has the keys a tablet keyboard lacks: Esc, Tab, Enter, a sticky Ctrl,
  arrows, ^C and paste. **Settings → Key bar** (Settings is under the agent list)
  picks which of them show and in what order (drag ⠿, or Alt+↑/↓ on a key), with
  a preview of the bar above. It is per device: a touch screen starts with every
  key, a mouse and keyboard with none. 🎤 and 📎 always show.
  **Settings → Appearance** picks the theme, per device: Graphite (the default) or
  Ghostty (its stock colours and JetBrains Mono 13, embedded), and the terminal's
  text size (10 to 24 px, for a big or a small screen), which stays across themes.
- ⌘-click a link (Ctrl-click off Apple) to open it: plain-text URLs and the OSC 8
  links Claude Code prints. With the page open on the host itself, the host opens
  it in its default browser (`open` on macOS, `xdg-open` on Linux); anywhere else,
  or if the host cannot, it opens in this browser.
- Hold an agent still and let go (finger or mouse, or `⋯` › `Select`) to select it, then tap
  others: `Move to…` puts them all in a folder, `Close` closes them all, `Done` or Esc
  leaves. It works on a filtered list too. `Undo` in the status line brings back
  everything just closed, still running; closed agents are kept for 5 minutes.
- On a phone, or a tablet held upright, the terminal takes the whole width and the
  page fits the screen exactly. The top bar names the open agent, with its dot;
  tap it for the agent list, the same as on a desktop, as a drawer: search,
  folders, `⋯`, Restore and Settings. Picking an agent, tapping outside or Esc
  closes it. `+` opens it on the finder, which creates. The keys sit in two rows
  with no sideways scrolling.
  Tapping an agent leaves the soft keyboard down until you tap the terminal; with a
  hardware keyboard (once it has sent Alt, Ctrl, ⌘ or Esc), the tapped agent takes
  the keys at once.
  When the soft keyboard opens, the terminal shrinks to what is left, on iOS too
  (where Safari covers the page instead of resizing it). Tapping a field never
  zooms the page in.
- Install it as an app for a window of its own, in the taskbar and Alt+Tab: in
  Edge, `⋯` › Apps › Install this site as an app; in Chrome, `⋮` › Cast, save and
  share › Install page as app. The app draws its own title bar, as desktop apps
  do: the agent list reaches the top of the window, next to the window buttons.
  An app installed before this keeps the browser's bar until the browser
  refreshes its copy of the manifest; to get it now, uninstall the app (leave
  "also clear data" unchecked, or it has to pair again) and install it again
  from a tab. If the bar still shows, the `⌄` next to its `⋯` hides it.

### Let one agent drive the others (MCP)

`remotty mcp` is an MCP server on stdio. Plug it into Claude Code and one agent
can run the rest: open agents in folders, prompt them, read their screens and
answer their menus (Claude Code's multiple-choice questions included).

```sh
claude mcp add -s user remotty -- remotty mcp
```

It talks to tmux directly, as you, so it needs no pairing and no running server;
the page shows what it does within a couple of seconds. Pass the same
`-tmux-socket` / `-session` as `serve` if you changed them. Tools:

- `list_agents`: every window (id like `@3`, name, folder, idle or ringing,
  `attention`: `ask`, `done` or empty) and
  every folder; the agent's own window is marked `self`.
- `create_agent` (name, optional folder, dir, command, e.g. `claude`, and
  `pinned`), `rename_agent`, `close_agent`, `duplicate_agent`, `move_agent`,
  `pin_agent` (`pinned:false` unpins).
- `create_folder` (optionally inside a parent), `rename_folder`, `delete_folder`,
  `nest_folder`. A nested folder is written `jobs/seo`.
- `send_text`: types a prompt into a window as a paste, then Enter.
- `send_keys`: presses keys (`Enter`, `Escape`, `Up`, `Down`, `Tab`, `C-c`, a
  digit...), to pick an option in a menu.
- `read_screen`: what a window shows, plus scrollback on request.
- `wait_agent`: blocks until an agent is done and returns its screen: done is
  a screen that has not changed for 3 s (a working Claude Code ticks its spinner
  every second), or a new line holding the text you pass as `until` (the prompt
  that names it does not count). It gives up after
  2 minutes (up to 10) with `ready: false`; call it again to keep waiting.

From a script, without MCP, `remotty send` does what `send_text` does. The
window is an id or an exact name (two windows with that name: it refuses, pass
the id); with no text, or `-`, it reads stdin, so quotes and newlines need no
escaping. Exit 0: delivered; 1: no such window; 2: empty text.

```sh
printf 'review "PR 12"\nthen stop' | remotty send central -
```

Whatever runs in an agent can type into every other one, so add it only to
agents you would let use your keyboard.

### On a watch

[`watchers/`](watchers/) holds watch apps (Zepp OS / Amazfit today) that show
the last reply and the tabs, answer Yes/No and send a voice note. They talk to
a small bridge on the host that types into tabs with `remotty send`; its
contract is in [`watchers/zepp-os/README.md`](watchers/zepp-os/README.md#bridge-contract).

## Security model

The host usually holds credentials worth more than the terminal itself, so access
is deliberately narrow:

| Threat | Mitigation |
|---|---|
| A page using your devices | `Permissions-Policy` allows the microphone to this page only, for voice notes; camera and location stay off |
| Anyone on the LAN | Listens on `127.0.0.1` only. On WSL2 the Windows side still reaches it through localhost forwarding, which is why every route but pairing requires a paired device |
| Guessing the pairing code | 50-bit one-time code, 5-minute lifetime, burnt after five wrong tries |
| Stolen or leaked device | `remotty revoke` drops it and closes its live terminals |
| A malicious site you visit (CSRF, WebSocket hijacking) | Exact `Origin` allowlist on every write and every WebSocket; `SameSite=Strict` cookie |
| DNS rebinding | `Host` allowlist; anything else gets 421 |
| Injected script via terminal output or window names | Names rendered with `textContent`; enforced CSP with `script-src 'self'` |
| Supply chain | Three small Go dependencies (PTY, WebSocket, QR), xterm.js bundled with its license, no build step |

On `http://localhost` the device cookie cannot be `Secure` (Safari drops it), so
it has another name there and is accepted only for a loopback `Host`.

Only hashes of the pairing code and device tokens are stored, in
`~/.local/state/remotty` with mode 0600. The CSP allows `'unsafe-inline'` for
styles only, because xterm.js injects a `<style>` element.

## Development

```sh
./scripts/check.sh
```

That is the whole gate: `go vet`, unit tests, a build, and a Playwright suite that
drives the real binary in a tablet-sized Chromium against a private tmux server.
It never touches your own tmux or credentials. See [AGENTS.md](AGENTS.md) for the
conventions.

```
cmd/remotty/        the binary: CLI and HTTP wiring
features/access/    pairing, device cookies, the security guard
features/sessions/  tmux windows
features/terminal/  WebSocket <-> PTY bridge
features/uploads/   files from the browser, saved on the host
features/mcp/       `remotty mcp`: the same windows as tools for an agent
web/                the UI (plain ES modules, embedded into the binary)
web/features/       UI code for the same three features
e2e/                browser tests
watchers/           watch apps that reach remotty through a bridge
site/               remotty.tech: static pages and blog, deployed by Vercel
```

## License

MIT. xterm.js is MIT, see `web/lib/xterm/LICENSE`.
