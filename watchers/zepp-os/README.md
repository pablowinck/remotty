# remotty on Zepp OS (Amazfit)

A Zepp OS mini app (API 4.0, round 480x480 screen; built and tried on an
Amazfit T-Rex 3). The watch has no network: the **side service**, which runs
inside the Zepp app on the paired phone, makes the HTTP calls to the bridge.

| file | what it does |
|---|---|
| `page/home.js` | Entry page, a vertical swiper of three screens: the last reply, the tabs that need you, the voice queue. Yes/No by holding UP/DOWN (`POST /resposta`) |
| `page/talk.js` | Opened by a tap: records at once, ring and timer, tap or SELECT stops it, "saving…" until the file is written, then queues it; BACK discards |
| `app.js` | Holds the voice queue (`getApp()._options.voz()`), the key listener stack (`teclas`) and `vibrar` |
| `app-side/index.js` | Side service: the only place with `fetch`. Writes `status` and `fila` for the Settings page |
| `setting/index.js` | Settings page in the Zepp app: URL, token, live status, voice queue, "Test connection" |
| `shared/bridge.js` | Pure logic: config, requests, parsing `/estado` |
| `shared/tela.js` | Pure logic of the screens: "is it a yes/no question?", which tabs show, counts, queue badge, font size, recording length, "is the file written?" |
| `shared/teclas.js` | `onKey` holds one listener per app: a page takes the keys and the page below gets them back |
| `shared/ui.js` | Widgets of the screens (colours, the screen-sized button, arcs) and key names for the readout |
| `shared/voz-fila.js` | Pure logic of the voice queue: states, retry, backoff, capacity, the crash guard |
| `shared/voz.js` | The queue as screens use it: `novaGravacao`, `enfileirar`, `pendentes`, `falhados`, `enviarPendentes`, `reenviarFalhados`, `limparFalhados`, `aoMudar` |
| `shared/pacote.js` | The voice note on the BLE hop: id + recording in one binary request |
| `shared/versao.js` | The version shown on the queue screen (a test keeps it equal to `app.json`) |
| `shared/vibracao.js` | Pure logic of the vibrations: each scene as finite pulses that end in `stop()` |
| `shared/status.js` | What the Settings page shows: status line and colour, "3 min ago" (also on the watch) |

```sh
node --test                    # the tests need no npm install
npm ci --ignore-scripts
npm run build                  # zeus build -t 'Amazfit T-Rex 3' → dist/*.zab (no login needed)
./qjsc-check.sh                # compiles the built bundles with zeus's own QuickJS (qjsc)
npm run check                  # all three
```

`zeus build` only bundles; `zeus preview` also compiles every bundle with
QuickJS 2020-07-05, which is older than the JavaScript the bundler emits. With
`@zeppos/zml` 0.0.50 the build passed and the preview died with
`SyntaxError: invalid property name at app.js:1`: zml ships a class field named
`set` (`class J{set=new Set()}`), which that QuickJS rejects. zml is pinned to
exactly `0.0.43` for that reason; `qjsc-check.sh` (run by `scripts/check.sh`
when `zeus` is installed) fails on the same error, so try a zml upgrade with it.

## Bridge contract

The app speaks to one HTTPS (or HTTP) base URL with a bearer token. Every
request carries `Authorization: Bearer <token>`; anything but a 2xx is shown as
an error. Routes and field names are Portuguese because the reference bridge
already serves them; keep them exactly as written.

| request | body | reply |
|---|---|---|
| `GET /estado` | — | `{"resposta": {"texto": "...", "quando": "...", "pergunta": true} \| null, "abas": [{"id": "@3", "nome": "build", "estado": "ocupada\|esperando\|ociosa\|alerta"}]}` |
| `POST /resposta` | `{"texto": "sim"}` or `{"texto": "não"}` (JSON, `Content-Type: application/json`) | any 2xx |
| `POST /voz` | the recording exactly as the Recorder wrote it, Zepp's own Opus container, not Ogg (`Content-Type: audio/opus`), header `X-Voz-Id: <id>` | any 2xx |

- `resposta` is the last answer an agent sent to the wrist, or `null`. `quando`
  is any string that changes when the answer does (an ISO timestamp also
  gives the "3 min ago"); the watch remembers which `quando` it answered.
- `pergunta` (optional boolean): the reply waits for a yes/no. Without it the
  watch reads the text: a reply ending in `(sim/não)` is a question. Send it
  when the text may be cut before the end (the reference hook cuts at 200
  characters). Anything but a boolean is ignored.
- `abas` are the remotty tabs. `estado` picks the icon and the order on the
  tabs screen: `esperando` (asks you) ?, `alerta` (bell) !, `ocupada` (busy) …;
  `ociosa` (idle) tabs are only counted. An unknown `estado` shows last with •.
  An entry without a string `nome` is dropped; `abas` missing is an error.
- `POST /resposta` and `POST /voz` are what you said: the bridge types the text
  (or the voice note's transcript) into an agent with `remotty send <window> -`.
- The `/voz` body is Zepp's Opus container: frames of a 4-byte big-endian
  payload length, 4 bytes of flags and one Opus packet (mono, 16 kHz, 20 ms),
  back to back, no file header. Wrap the packets in Ogg (`OpusHead` with 16000
  Hz, 320 samples per packet) before a transcriber reads them, and answer 422
  to a body that does not parse that way (a frame running past the end).
- `X-Voz-Id` (`[A-Za-z0-9_-]{1,64}`, unique per recording) makes `/voz`
  idempotent: the watch resends a note whose 2xx it never saw, so the bridge
  answers 2xx to an id it already delivered without typing it again. Only a 2xx
  marks an id delivered (a 5xx may be retried); while the first copy is still
  being transcribed, `409` tells the watch to try later. The bridge may forget
  old ids (the reference one keeps 500, in memory). A request without the
  header is handled as before.
- Status codes the queue acts on: 2xx delivered; 401 pauses the whole queue
  (shown as "check the token"); 408, 409, 429 and 5xx are retried; any other
  4xx (`413` too big, `415`, `422` no speech) is final and shown as failed.

There is no published reference bridge yet: today it is a small server outside
this repo. Anything that answers the table above works.

## Voice queue

The watch keeps every recording until the bridge has it, because either hop
can be down: BLE to the phone, or the phone's network (no Tailscale, no signal).

```
              enfileirar            binary request           side service
  record ──▶ gravado ──▶ transferindo ──────────────▶ enviando ──POST /voz──▶ 2xx: entregue
               ▲              │ error/canceled            │                      (item removed,
               │              ▼                           ▼                       then file deleted)
               └──── tentativas++, ultimoErro, backoff ◀── no network, 408/409/429, 5xx,
                                                           no answer in 6 min
                     401: back to gravado + whole queue paused ("check the token")
                     other 4xx (413, 422...): falhou, kept until the user clears it
```

- **Where it lives:** each recording is its own `data://voz-<id>.opus` (the
  app's `/data`, [fs guide](https://docs.zepp.com/docs/guides/framework/device/fs/)),
  and the index is one JSON value in `LocalStorage` from `@zos/storage`,
  which the [docs](https://docs.zepp.com/docs/reference/device-app-api/newAPI/storage/localStorage/)
  say is "cleared after Mini Program uninstallation" (permission
  `device:os.local_storage`). Neither page says in words that it survives a
  reboot: that is checklist item 6.
- **End-to-end ack:** the side service reports `voice.result` with the HTTP
  status; the watch deletes the file only on a 2xx. A phone without network
  reports status 0, a retry.
- **Capacity:** 20 recordings or 4 MB. A full queue refuses to record and says
  so; it never drops an old recording.
- **Order and retry:** one send at a time, the oldest note that is ready; a
  note waiting out its backoff (5 s, 10 s, 20 s... up to 5 min) never holds a
  newer one back. It resumes on a BLE reconnect (ZML's `onBleChanged`,
  from `@zos/ble` `addListener`) and after every working `/estado` (the home
  screen asks on open and every 30 s). An item caught in transit when the app
  closed goes back to `gravado` on the next start; `X-Voz-Id` keeps that resend
  from typing twice.
- **Watch → phone:** one ZML `request` whose body is a `Buffer`: 1 byte of id
  length, the `X-Voz-Id` and the file as the Recorder wrote it
  (`shared/pacote.js`). ZML cuts it into 3518-byte BLE messages and the side
  service gets it back whole; a 60 s note is a few hundred KB, the same
  one-request size [amazfit_audio_recorder](https://github.com/danielemarsico/amazfit_audio_recorder)
  sends. The side service answers `{ok: true}` as soon as it holds the bytes
  (`transferindo` → `enviando`) and the bridge's verdict follows as
  `voice.result`. 0.2.0 used TransferFile (`sendFile`) and the T-Rex 3
  rebooted on it.
- **Crash guard:** a note still `transferindo` when the app starts means the
  app died while the watch was sending it (a clean exit turns it back into
  `gravado` in `onDestroy`). It is not resent by itself: it shows as failed,
  "crashed while sending", until you hold UP on the queue screen. The rest of
  the queue and new recordings go on (0.2.1–0.2.2 paused the whole queue and a
  new note stuck behind it). A bug in the transport costs one reboot per note,
  never a loop. Only a wrong token (401) pauses the whole queue (`paused`).
- **Only while the app is open.** The queue runs in the app's pages; the App
  Service has 600 ms per run, too short for a file transfer, so a closed app
  sends nothing until it is opened again.

## Screens and keys

A watch, not a phone: the whole screen is one button that means "talk", the
physical keys do the rest, and every result is felt as a vibration.

| input | home | tabs | queue | recording |
|---|---|---|---|---|
| tap anywhere | record | record | record | stop, queue it |
| SELECT click | record | record | record | stop, queue it |
| UP / DOWN click | system paging (previous / next screen) | same | same | — |
| UP hold | **yes**, only while a question waits | — | **send the failed notes again** | — |
| DOWN hold | **no**, only while a question waits | — | **clear the failed notes**: the first hold vibrates and asks "hold DOWN again to clear", a second within 5 s clears | — |
| BACK click | leaves the app | same | same | **discard** |

- **Home:** status line on top ("3 min ago", or why the bridge failed, plus the
  queue badge `2↑ !1`, `paused`), the reply in 32/28/24 px by length, the tab
  counts (`? 2   ! 1   … 3`). A pending question turns the reply amber and
  shows "yes"/"no" arcs by UP and DOWN; they go away once answered. An error
  never replaces the last reply: it is kept in `LocalStorage` and greyed.
- **Tabs:** only `esperando`, `alerta`, `ocupada`, at most 5, then "+N · 41 idle".
- **Queue:** pending, failed, the last error, the bridge status, the app version and the last
  three key events received (`keys: UP press, UP long, UP release`): it is how
  to measure the buttons on a real watch without a log. With failed notes it
  shows "hold ▲ retry · hold ▼ clear" and two arcs by the keys: white by UP,
  red by DOWN. Yes/no never answers here, even while a question waits.
- **Recording:** starts on open, a ring fills over 60 s (amber and a light pulse
  at 50 s), stops by itself at 60 s. Under 1 s is a stray tap and is thrown away.
  The screen stays on (`setPageBrightTime`, `pauseDropWristScreenOff`,
  `pausePalmScreenOff`).
- **Vibrations:** one strong pulse = started or accepted; two pulses
  (`NOTIFICATION`) = done (queued, yes/no delivered); a long one (600 ms) =
  discarded; three short strong pulses = error. Every vibration ends in
  `stop()` by 1.3 s (`shared/vibracao.js`): on a T-Rex 3 an error started
  `STRONG_REMINDER` without a `stop()` and the watch vibrated without end, so
  that scene is no longer sent; the app times short pulses itself.
- **No alert on the watch:** the phone's notification (ntfy) already vibrates
  it. Opening the app cancels the alarms an older version left.
- Colours on black: white text, grey `0x8A8A8A` secondary, amber `0xFFB020`
  question and waiting tabs, red `0xFF3B30` recording and errors, green only
  for 2 s after "sent".

## Versions

`app.json` `version.name` is semver, shown on the queue screen; `version.code`
goes up by one for every version installed or published. MAJOR: the bridge
contract changes in a way an old bridge or an old watch cannot follow. MINOR:
something new. PATCH: a fix. Every version gets its entry at the top of
`CHANGELOG.md`; `test/versao.test.mjs` fails when the CHANGELOG, `app.json`,
`package.json` and `shared/versao.js` disagree.

## Install on a watch

1. Register the app on the [Zepp Open Platform](https://console.zepp.com/) and
   put the `appId` it gives you in `app.json`. The `1093521` there is a
   placeholder, not a registered app.
2. In the Zepp phone app, turn on developer mode: Profile → your watch → scroll
   to the end → Developer Mode.
3. Here, run `zeus login` (it opens the browser to sign in to the Open
   Platform), then `zeus preview` and pick your watch. It prints a QR code.
4. In the Zepp app, Developer Mode → Scan, and read the QR. The app goes to the
   watch.
5. In the Zepp app, open the "remotty" mini app → Settings, and fill in the
   bridge URL and token. The phone must reach the URL (a VPN such as Tailscale
   on the phone works).

## Checklist on a real watch (in this order)

*Item 0 was verified on a T-Rex 3 on 2026-12-10 with zml 0.0.43 (the old start
page showed the bridge's reply over the tailnet). The rest is not yet.*

0. **Fetch:** open remotty. The home screen shows the bridge's reply. A red
   status reads "no phone" (the watch did not reach the side service), "wrong
   token", "set up in the Zepp app" or "bridge down" (the phone cannot reach the
   URL). Repeat with the phone locked for 10 minutes.
1. **Measure the keys:** swipe to the queue screen and press each key, click
   and hold. The `keys:` line must show SELECT click, UP and DOWN hold, BACK
   click. Note whether a click on SELECT still does the system's action (the
   docs disagree, see below) and which key turns the screen off when held 1 s.
2. **Paging:** UP and DOWN clicks move between the three screens, with and
   without a glove. If they do not, the page must call `swipeToIndex` itself.
3. **Tap = talk:** a tap anywhere on any screen opens the recording; a swipe
   still pages (the screen-sized button must not swallow the drag).
4. **SELECT with a glove** starts and stops a recording.
5. **Recording:** one pulse at start, ring and timer moving, screen on for 60 s
   with the wrist down, a light pulse at 50 s, stops by itself at 60 s.
6. **BACK mid-recording** discards: long vibration, nothing reaches the bridge,
   and the app does not hang (reported on the GTR4).
7. **A tap under 1 s** discards and does not join the queue.
8. **Queue:** phone in airplane mode, record: the badge shows `1↑`. Network
   back: it arrives on its own and "sent" shows green. Then turn Bluetooth off,
   record two, reboot the watch, open it: still `2↑`; Bluetooth on: both arrive
   once each, in order. Record silence: it shows as failed (422) on the queue
   screen; hold DOWN: it vibrates and asks, hold DOWN again within 5 s: it
   clears. With two failed notes, record a third while the phone is reachable:
   it arrives at once (0.2.2 held it behind the failed ones).
   Crash guard: the queue screen shows `v0.2.3` at the bottom; a recording
   stopped with the phone reachable goes out without a reboot.
   Full file: talk 5 s and stop; "saving…" shows briefly, no "last error" on
   the queue screen, and your words reach the central (0.2.1 sent 60 ms and
   got a 422 "sem fala").
9. **Yes/No:** with no question, holding UP does nothing. Make the bridge
   answer a reply ending in "(sim/não)": the reply turns amber with yes/no
   arcs; hold UP: one pulse, then two, `sim` reaches the central, the arcs go.
10. **Wrong token:** the status reads "wrong token", the badge `paused`, and
    the last reply stays on screen.
11. **47 idle and 2 waiting:** the tabs screen shows only the 2 and "47 idle".
12. **A 200-character reply** fits the home screen without being cut by the
    round edge.
13. **Settings page:** in the Zepp app, Settings shows the status in green
    ("OK, N tabs"); a wrong token turns it red after "Test connection".

## Limits seen in the docs (not verified on hardware)

- **Can a JS app take over a key click? The docs disagree.** The
  [physical buttons guide](https://docs.zepp.com/docs/designs/interaction/physical-buttons/)
  says JS apps "do not have the permission to intercept" a tap and may
  intercept "long press for 1 second or 5 seconds". The
  [`onKey` reference](https://docs.zepp.com/docs/reference/device-app-api/newAPI/interaction/onKey/)
  says returning `true` skips the default for any key and event, and
  [ZeppOS-HTTP-Buttons](https://github.com/giovaboy/ZeppOS-HTTP-Buttons) takes
  SELECT and BACK clicks that way (tested on T-Rex Ultra and Balance). So the
  design never depends on suppressing a click: UP/DOWN clicks keep the system's
  paging, SELECT click opens the recording (harmless if the system also acts),
  BACK on the recording discards whether the app or the system handles it
  (`onDestroy` discards too). Only the holds carry the app's own actions. The
  same guide says the upper key held 5 s opens power-off: none of the app's
  holds should need 5 s. Checklist item 1.
- **`onKey` keeps one listener per app** ("the last registered" wins), so
  `shared/teclas.js` hands the keys back to the page below when one closes.
- **Wrist gestures exist but are not used:** `onWristMotion` (API 3.0, lift,
  lower, flip) fires on every outdoor arm swing.
- **Old alert alarms:** an earlier version armed a 1-minute `@zos/alarm` for an
  App Service alert (600 ms per run, which hardly fits BLE + HTTPS). It is gone;
  `page/home.js` cancels every alarm the app still holds when it opens, which is
  why `device:os.alarm` stays in the permissions.
- **Recorder:** the [Recorder docs](https://docs.zepp.com/docs/reference/device-app-api/newAPI/media/Recorder/)
  only have `setFormat/start/stop/getStatus/addEventListener` and accept only
  `codec.OPUS`. No `destroy()` is documented or typed, so `onDestroy` calls
  `stop()` and uses `destroy` only if it exists. No microphone permission is
  listed there, and without one the T-Rex 3 answered "permission denied": the
  app declares `data:os.mic.record` and `device:os.mic`, as the open source
  [amazfit_audio_recorder](https://github.com/danielemarsico/amazfit_audio_recorder)
  (MIT) does, which records with the same Recorder and calls no
  `requestPermission()` (the static list asks at install time).
- **The recording is not Ogg.** The Recorder writes its own Opus container:
  each frame is a 4-byte big-endian payload length, 4 bytes of flags, then
  one Opus packet (mono, 16 kHz, 20 ms). The app sends the file as it is; the
  bridge converts it (see `POST /voz` in the bridge contract).
- **TransferFile is not used:** on the T-Rex 3, `sendFile` of a fresh
  recording rebooted the watch (0.2.0). The voice note goes as a binary
  request instead (see "Voice queue").
- **fetch with a binary body:** the [fetch docs](https://docs.zepp.com/docs/reference/side-service-api/fetch/)
  do not say what `body` accepts. `zml.d.ts` types `ArrayBuffer`, untested. If
  `/voz` arrives empty or corrupt, this is the suspect. The docs also warn that
  `res.body` comes back as a JSON string on some models; the parser handles it.
- **fetch timeout:** the fetch docs list only `url`, `method`, `headers`,
  `body`. ZML's `this.fetch` adds `timeout: 10000` unless given one, so `/voz`
  passes 300000 (the bridge transcribes before it answers). If the phone still
  cuts it at 10 s, the note is retried and `X-Voz-Id` stops a double send, but
  it never reads as delivered: check item 4 on a long note.
- **Settings page:** the [TextInput docs](https://docs.zepp.com/docs/reference/app-settings-api/ui/textinput/)
  have no password mode, so the token shows in clear. The page re-renders when
  the side service writes to `settingsStorage` ("the Settings App is
  responsive", [Settings Storage](https://docs.zepp.com/docs/reference/app-settings-api/settings-storage/));
  "Test connection" writes `testar`, which the side service hears in
  `onSettingsChange`.
- **Screen on while recording:** `setPageBrightTime` resets with the page;
  `pauseDropWristScreenOff`/`pausePalmScreenOff` are reset by the page when it
  stops. The forum's T-Rex 2 fix ([discussions #396](https://github.com/orgs/zepp-health/discussions/396))
  used the same calls. Checklist item 5.
- **`setProperty(prop.MORE, {...})`** changes several properties of the reply
  text at once (x, w, text, colour, size); the TEXT docs show it only with `y`.
  If the reply does not resize, this is the suspect (checklist item 12).
