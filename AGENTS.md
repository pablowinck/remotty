# Working on remotty

## Commands

```sh
./scripts/check.sh                 # everything: vet, unit tests, build, browser tests
./scripts/check.sh --e2e -g "Enter"  # rebuild, then only the matching browser tests
go test ./features/access/         # one Go package
```

A change is done when `./scripts/check.sh` ends with `== all green`. It needs
`go`, `node` and `tmux`, and no sudo: Playwright downloads its own Chromium
and WebKit (Safari's engine, for `e2e/ios.spec.js`). It runs on Linux and macOS.
On Linux WebKit also needs system libraries (`sudo npx --prefix e2e playwright
install-deps webkit`); without them the check skips `ios.spec.js` and says so.
Touching iOS code? Run it where WebKit starts.
`--e2e` skips vet and unit tests for a fast loop; extra arguments go to
Playwright. Run the full check before you call it done.

Work in a git worktree, never in the main checkout: other agent sessions edit
remotty at the same time, and a `git add -A` there commits their half-done work
with yours (it did once: their JS went in without their test updates, and
`main` went red). Commit only your own files, then push to `main`.

To try a build by hand, replace the running one; never start a second
`remotty serve` on `localhost`. Cookies ignore the port, so pairing with a copy
on `:7682` overwrites the `remotty-local` cookie of the real one on `:7681` and
logs that browser out (the tmux windows survive). Replace it like this:

```sh
cp ~/go/bin/remotty /tmp/remotty-prev   # rollback copy
go build -o ~/go/bin/remotty ./cmd/remotty && systemctl --user restart remotty
```

## Where things go

The code is organised by feature, the same three on each side:

| feature | Go (server) | UI | browser tests |
|---|---|---|---|
| pairing, cookies, security guard | `features/access/` | `web/features/access.js` | `e2e/access.spec.js` |
| tmux windows (tabs) | `features/sessions/` | `web/features/sessions.js`, picking several in `selection.js` | `e2e/sessions.spec.js`, `selection.spec.js` |
| the terminal itself | `features/terminal/` | `web/features/terminal.js` | `e2e/terminal.spec.js` |
| attachments | `features/uploads/` | `web/features/uploads.js` | `e2e/uploads.spec.js` |
| `remotty mcp` (agents driving agents) | `features/mcp/`, keys in `features/sessions/keys.go` | — | Go tests, plus one in `e2e/sessions.spec.js` |
| watch apps (talk to a bridge, not to remotty) | — | `watchers/<platform>/` | `node --test` in each, run by `check.sh` |
| the website remotty.tech (not in the binary) | — | `site/` | `site/tools/*.test.mjs`, run by `check.sh` |

`cmd/remotty` only parses flags and wires features together. `e2e/resilience.spec.js`
covers restarts and dropped connections; `e2e/fixtures.js` holds the helpers
(`pair`, `typeInTerminal`, `host.capture`, `host.tmux`).

- **Extending a feature** (a key on the key bar, a field on a window): edit the
  files of that feature only. Most UI changes need no Go at all.
- **A new feature**: add the same three places, plus a route in the feature's
  own Go package, registered from `cmd/remotty/serve.go`.
- **User-visible behaviour**: update the "Using it" section of the README.
- **The website** (`site/`) is static HTML, no build; Vercel deploys `main` when
  `site/` changes. After editing a page run `node site/tools/md.mjs` (the Markdown
  twins agents read); `e2e/site-shots.mjs` retakes the real UI screenshots. A site
  change needs no tag: it is not in the binary.

## Rules

- **No request may leave the page's origin.** No CDN, font service, analytics or
  update check. The e2e `page` fixture fails any test that tries.
- **Never write untrusted text as HTML.** Window names and terminal titles are set
  by programs inside the terminal. Use `textContent`.
- **Every route but pairing goes through `RequireDevice`.** Every state change and
  every WebSocket goes through the Origin check in `Guard.Wrap`.
- **Bytes sent to the terminal are what a real keyboard sends**: Enter is `\r`,
  Ctrl+X is the letter's code minus 64, arrows are `\x1b[A`..`\x1b[D`.
- **No new dependency** for what a few lines of stdlib do.

## Versions and releases

remotty follows [Semantic Versioning 2.0.0](https://semver.org). Its public API
is what a user or a script relies on across an upgrade: the CLI (subcommands,
flags, `pair --json`, the `remotty version` line), the `remotty mcp` tools with
their arguments and results, a paired device staying paired (cookie names,
the pairing link), and what an upgrade must read back (`~/.local/state/remotty`,
the `@remotty-*` tmux options). The `/api/*` routes and `web/` are not: they
ship inside the same binary.

- **MAJOR**: an upgrade breaks it. 98e0001 renamed the localhost cookie, which
  would have unpaired every desktop browser; b130216 kept the old name accepted,
  so it shipped as a fix. Mark a breaking commit `feat(x)!:`.
- **MINOR**: something new, old use unchanged: 3405df9 added `pin_agent` and an
  optional `pinned` to `create_agent`.
- **PATCH**: a fix, same API: 669fbbc stopped a long file name panicking the upload.

`go install ...@latest` takes the highest tag, not `main`, so a fix reaches
users only once tagged. Tag the commit you pushed, after `./scripts/check.sh`
was green on it; the bump follows the commits since the last tag:

```sh
git log --oneline $(git describe --tags --abbrev=0)..origin/main
git tag -a v1.2.0 -m "v1.2.0" <sha> && git push origin v1.2.0
```

Never move or delete a pushed tag: the Go module proxy keeps the first one
forever; ship the next PATCH instead. A v2 needs the module path to end in `/v2`,
or `go install ...@v2.0.0` refuses it. The version comes from Go's build info,
nothing to bump by hand: `remotty version` prints the tag, a pseudo-version
(`v1.2.1-0.<date>-<commit>`) for commits past it, and `+dirty` for uncommitted
changes.

## Every test must be seen failing

A test counts only after you have watched it fail: break the code it covers,
run it, see it red, restore. This applies to every test, not only security ones.
Use a copy, not `git checkout`, to restore, or you will also undo your own change:

```sh
cp web/features/terminal.js /tmp/keep.js    # save
# ...break it, run the test, see red...
cp /tmp/keep.js web/features/terminal.js    # restore
```

A negative assertion ("was refused", "does not contain") also needs a positive
anchor next to it, so a dead server cannot pass it. Prove terminal behaviour on
both sides: what xterm shows (`#terminal .xterm-rows`) and what tmux holds
(`host.capture(windowId)`). And make the expected text something only execution
produces, like `$((3*5))` turning into `15`, because the shell echoes what you type.

## Tests never touch the real world

The e2e fixture gives each test its own tmux socket, state dir, `HOME` and port.
Go tests use `t.TempDir()`. Keep it that way: a test that reads your real tmux
or `~/.local/state/remotty` is a bug.
