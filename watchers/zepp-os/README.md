# remotty on Zepp OS (Amazfit)

A Zepp OS mini app (API 4.0, round 480x480 screen; built and tried on an
Amazfit T-Rex 3). The watch has no network: the **side service**, which runs
inside the Zepp app on the paired phone, makes the HTTP calls to the bridge.

| file | what it does |
|---|---|
| `page/home.js` | Entry page, a vertical swiper of three screens: the last reply, the tabs that need you, the voice queue. Yes/No by holding UP/DOWN (`POST /resposta`) |
| `page/talk.js` | Opened by a tap: records at once, ring and timer, tap or SELECT stops it, "Saving…" until the file is written, then queues it; BACK discards |
| `page/i18n/`, `setting/i18n/` | The `en-US` and `pt-BR` catalogs (`.po`); the key is the English text |
| `app.js` | Holds the voice queue (`getApp()._options.voice()`), the chunked transfer, the key listener stack (`keys`) and `vibrate` |
| `app-side/index.js` | Side service: the only place with `fetch`. Rebuilds notes from chunks, writes `status` and `queue` for the Settings page |
| `setting/index.js` | Settings page in the Zepp app: URL, token, live status, voice queue, "Test connection" |
| `shared/bridge.js` | Pure logic: config, requests, parsing `/estado` |
| `shared/recording.js` | Pure logic of a recording: the 10-minute limit, the warning, the clock, "is the file written?" |
| `shared/screens.js` | Pure logic of the screens: "is it a yes/no question?", which tabs show, counts, queue badge, font size, errors in words |
| `shared/keys.js` | `onKey` holds one listener per app: a page takes the keys and the page below gets them back; what each key does |
| `shared/ui.js` | Widgets of the screens (colours, the screen-sized button, arcs, dots), screen-on, key names |
| `shared/voice-queue.js` | Pure logic of the voice queue: states, retry, backoff, capacity, the crash guard, the 0.2.x migration |
| `shared/voice.js` | The queue as screens use it: `newRecording`, `enqueue`, `pending`, `failed`, `resume`, `bridgeOk`, `retryFailed`, `clearFailed`, `onChange` |
| `shared/packet.js` | The voice note on the BLE hop: chunks with id, offset and total; the phone's reassembly |
| `shared/version.js` | The version shown on the queue screen (a test keeps it equal to `app.json`) |
| `shared/vibration.js` | Pure logic of the vibrations: each scene as finite pulses that end in `stop()` |
| `shared/status.js` | What the Settings page shows: status line and colour, "3 min ago" (also on the watch) |
| `shared/text.js`, `shared/i18n.js` | Error text, stored-JSON parsing, `%d` filling; the watch's `getText` |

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
- `POST /resposta` and `POST /voz` are what you said. The bridge types the
  text into an agent with `remotty send <window> -`; for a voice note the
  reference bridge saves the audio and types only its file path, and the
  agent's own harness transcribes it.
- The `/voz` body is Zepp's Opus container: frames of a 4-byte big-endian
  payload length, 4 bytes of flags and one Opus packet, back to back, no file
  header. Read each packet's duration from its TOC byte
  ([RFC 6716 §3.1](https://www.rfc-editor.org/rfc/rfc6716#section-3.1)): the
  T-Rex 3 records SILK wideband in 60 ms frames, not 20 ms. To wrap the
  packets in Ogg, count the granule in 48 kHz samples with a pre-skip of 312
  ([RFC 7845](https://www.rfc-editor.org/rfc/rfc7845)); a fixed "320 samples
  per packet" makes the file 3 to 9 times too short. The reference bridge
  answers 422 to a body that does not parse that way (a frame running past the
  end, a TOC that does not parse), to a note under 0.5 s and to a silent one
  (fewer than 20% distinct packets), and 413 above 25 MB. A 10-minute note is
  about 1.3 MB.
- `X-Voz-Id` (`[A-Za-z0-9_-]{1,64}`, unique per recording) makes `/voz`
  idempotent: the watch resends a note whose 2xx it never saw, so the bridge
  answers 2xx to an id it already delivered without typing it again. Only a 2xx
  marks an id delivered (a 5xx may be retried); while the first copy is still
  being delivered, `409` tells the watch to try later. The bridge may forget
  old ids (the reference one keeps the last 500, across restarts). A request without the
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
              enqueue              32 KB chunks              side service
  record ──▶ recorded ──▶ transferring ─────────────▶ sending ──POST /voz──▶ 2xx: delivered
               ▲              │ error, no ack in 3 min    │                      (item removed,
               │              ▼                           ▼                       then file deleted)
               └──── attempts++, lastError, backoff ◀──── no network, 408/409/429, 5xx,
                                                           no answer in 3 min
                     401: back to recorded + whole queue paused ("Paused")
                     other 4xx (413, 422...): failed, kept until the user clears it
                     8 refusals from the phone (not BLE): failed
```

- **Where it lives:** each recording is its own `data://voz-<id>.opus` (the
  app's `/data`, [fs guide](https://docs.zepp.com/docs/guides/framework/device/fs/)),
  and the index is one JSON value (`voice-queue`; 0.2.x wrote `voz-fila`,
  read once and migrated) in `LocalStorage` from `@zos/storage`,
  which the [docs](https://docs.zepp.com/docs/reference/device-app-api/newAPI/storage/localStorage/)
  say is "cleared after Mini Program uninstallation" (permission
  `device:os.local_storage`). Neither page says in words that it survives a
  reboot: that is checklist item 6.
- **End-to-end ack:** the side service reports `voice.result` with the HTTP
  status; the watch deletes the file only on a 2xx. A phone without network
  reports status 0, a retry.
- **Capacity:** 20 recordings or five 10-minute notes (about 6.6 MB). A
  recording starts only with room for a whole 10-minute note; a full queue
  refuses to record and says so; it never drops an old recording. A recording
  orphaned by a reboot or a killed app (its file on `/data`, no queue item)
  joins the queue on the next start as "Recovered after a crash". A note you
  threw away (BACK, a tap under 1 s, no sound) is never one of them: its name
  is written to `voice-discarded` before the delete, because the Recorder may
  still be flushing after `stop()` and write the file again; such a file is
  deleted on the next start, not sent.
- **Order and retry:** one send at a time, the oldest note that is ready; a
  note waiting out its backoff (5 s, 10 s, 20 s... up to 5 min) never holds a
  newer one back. A BLE reconnect (ZML's `onBleChanged`, from `@zos/ble`
  `addListener`) skips every backoff. A working `/estado` (the home screen asks
  on open and every 30 s, and not while a note is crossing) skips the backoff of
  notes that failed on the bridge's side only: a note failing over BLE keeps
  its wait. An item caught in transit when the app
  closed goes back to `recorded` on the next start; `X-Voz-Id` keeps that resend
  from typing twice.
- **Watch → phone:** ZML `request`s whose body is a `Buffer`: 1 byte of id
  length, the `X-Voz-Id`, the offset and the note's size (4 bytes each), then
  up to 32 KB of the file as the Recorder wrote it (`shared/packet.js`), read
  with `openSync`/`readSync` so the watch never holds the whole note. Each
  request waits for the phone's `{ok, next}` before the next one goes (30 s
  timeout each): ZML pushes all the 3518-byte BLE messages of one request in a
  single loop, so a 10-minute note in one request (~350 messages, 2–3 copies
  in the watch heap) is the kind of large transfer that rebooted the watch.
  The first request carries no audio and asks what the phone already holds, so
  a resend after a drop goes on from there. Every ack also tells the queue the
  note is moving, so a long note is never mistaken for a stuck one. Once the
  phone holds the whole note (`transferring` → `sending`) it keeps it until the
  bridge answers 2xx, retrying `POST /voz` from its copy, and the bridge's
  verdict follows as `voice.result`; a 2xx that arrives after the watch gave
  up on the transfer still counts. The phone remembers the last 20 notes it
  delivered: if that `voice.result` is lost, the watch's resend gets
  `next = total` on its first, empty request and the 200 again, never the
  whole note over BLE. A note saved without the Recorder's STOP event (the 3 s
  cap) waits 3 s more before its first send, also across a reconnect: the
  sender takes the file's size when it starts. A chunk ack updates the queue in
  memory only; the queue is written to `LocalStorage` on state changes. 0.2.0 used TransferFile (`sendFile`) and
  the T-Rex 3 rebooted on it.
- **Crash guard:** a note still `transferring` when the app starts means the
  app died while the watch was sending it (a clean exit turns it back into
  `recorded` in `onDestroy`). It is not resent by itself: it shows as failed,
  "App closed while sending", until you hold UP on the queue screen; a note
  that crashed it twice goes behind every other note. The rest of
  the queue and new recordings go on (0.2.1–0.2.2 paused the whole queue and a
  new note stuck behind it). A bug in the transport costs one reboot per note,
  never a loop. Only a wrong token (401) pauses the whole queue (`paused`).
- **Only while the app is open.** The queue runs in the app's pages; the App
  Service has 600 ms per run, too short for a file transfer, so a closed app
  sends nothing until it is opened again. So while a note crosses BLE the home
  page keeps the screen on (60 s, re-armed by every chunk ack, so a stalled
  link lets it go off), shows "Sending 45%" on the status line and the queue
  screen, and the first BACK only asks "BACK again to exit".

## Screens and keys

A watch, not a phone: the whole screen is one button that means "talk", the
physical keys do the rest, and every result is felt as a vibration.

| input | home | tabs | queue | recording |
|---|---|---|---|---|
| tap anywhere | record | record | record | stop, queue it |
| SELECT click | record | record | record | stop, queue it |
| UP / DOWN click | system paging (previous / next screen); the first click on a pending question says "Hold UP: yes" / "Hold DOWN: no" | same | same | — |
| UP hold | **yes**, only while a question waits | — | **send the failed notes again** | — |
| DOWN hold | **no**, only while a question waits | — | **clear the failed notes**: the first hold vibrates and asks "hold DOWN again to clear", a second within 5 s clears | — |
| BACK click | leaves the app (while a note is sending, a second BACK within 3 s) | same | same | **discard** (a note over 10 s asks for a second BACK within 3 s) |

- **Home:** a short status line on top ("3 min ago", "Sending 40% · 6m" with
  the minutes left while a note crosses BLE, or why the bridge failed: "No
  phone", "Wrong token"…), the reply in 32/28/24 px by length, the tab
  counts with the queue badge (`? 2   ! 1   … 3   2↑ !1`). A pending question
  turns the reply amber and shows "Yes"/"No" arcs by UP and DOWN; the first
  UP or DOWN click on it flashes "Hold UP: yes" / "Hold DOWN: no" instead of
  paging away (a second click pages); the arcs stay
  while it waits, also after a failed answer, and go away once answered. An
  error never replaces the last reply: it is kept in `LocalStorage` and
  greyed. A first run with nothing set up says where to add the bridge. Three
  dots by the right edge (radius 6, the current one white) show which of the
  three screens you are on and are the cue that UP/DOWN page. A red dot under
  "Talk" marks the tap that records; tabs and queue show a dim one at the same
  place, since a tap records there too.
- **Wording:** the wrist speaks in outcomes ("Computer offline", "Not
  delivered"), not in the architecture; "bridge" stays on the Settings page,
  where the owner types its URL. The key names stay English in pt-BR: they are
  what the bezel prints.
- **Tabs:** only `esperando`, `alerta`, `ocupada`, at most 5, then "+N · 41 idle".
- **Queue:** "2 waiting", "1 failed", the last error in words ("Note was silent",
  "Phone not reachable"…), "Sending 45%" or the connection ("Connected", "Computer offline"), and the app version. With failed
  notes it shows "Hold UP to retry · DOWN to clear" and two arcs by the keys: white
  by UP, red by DOWN. Yes/no never answers here, even while a question waits.
- **Recording:** starts on open, a ring fills over 10 minutes, the clock
  counts up over a grey `10:00`, the limit. At 9:30 the warning cue plays, the ring turns amber and the clock
  counts down `0:30…0:00`; it stops by itself at 10:00 with the limit cue.
  Under 1 s is a stray tap and is thrown away. A minute with no sound (every
  10 s window under 10% distinct packets, the mark of a muted or covered mic)
  ends it: with nothing heard it is discarded ("No sound heard"), after speech
  it is sent with the limit cue and "Stopped: silence" for a second. Leaving the page without a stop
  (system BACK, swipe, the page killed) keeps a note over 10 s and queues it
  as it is. The screen stays on (`setPageBrightTime`,
  `pauseDropWristScreenOff`, `pausePalmScreenOff`); the page redraws once a
  second.
- **Vibrations:** one strong pulse = started or accepted; two pulses
  (`NOTIFICATION`) = done (queued, yes/no delivered); a long one (600 ms) =
  discarded; three short strong pulses = error; two strong pulses 0.6 s apart
  = 30 s of recording left; a long one then two = cut at the 10-minute limit.
  Every vibration ends in `stop()` by 1.5 s (`shared/vibration.js`): on a
  T-Rex 3 an error started
  `STRONG_REMINDER` without a `stop()` and the watch vibrated without end, so
  that scene is no longer sent; the app times short pulses itself.
- **No alert on the watch:** the phone's notification (ntfy) already vibrates
  it. Opening the app cancels the alarms an older version left.
- **Language:** the watch follows its system language through
  `page/i18n/<lang>.po` (`getText`), the Settings page through
  `setting/i18n/<lang>.po` (`gettext`); `en-US` and `pt-BR` ship, and a test
  fails when a key on screen is missing from either.
- Colours on black: white text, grey `0x8A8A8A` secondary, amber `0xFFB020`
  question and waiting tabs, red `0xFF3B30` recording and errors, green only
  for 2 s after "sent" ("Sent: yes" / "Sent: no" for an answer).
- **Glyphs:** the T-Rex 3's font is not documented, so watch text stays in
  Latin-1 plus `…` and `↑`, kept from 0.2.x; a test holds the catalogs to it
  and checklist item 0 looks at them on the watch.

## Versions

`app.json` `version.name` is semver, shown on the queue screen; `version.code`
goes up by one for every version installed or published. MAJOR: the bridge
contract changes in a way an old bridge or an old watch cannot follow. MINOR:
something new. PATCH: a fix. Every version gets its entry at the top of
`CHANGELOG.md`; `test/version.test.mjs` fails when the CHANGELOG, `app.json`,
`package.json`, `package-lock.json` and `shared/version.js` disagree.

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
   status reads "No phone" (the watch did not reach the side service), "Wrong
   token", "Set up in Zepp app" or "Computer offline" (the phone cannot reach the
   URL). Repeat with the phone locked for 10 minutes. In English and in
   Portuguese, the `…` of "Reading…", the `↑` of the queue badge and the
   accents ("não", "Configurações") render as letters, not boxes.
1. **Keys:** a SELECT click records, UP/DOWN holds answer yes/no on home and
   retry/clear on the queue screen, BACK leaves, with and without a glove.
   Hold UP on the tabs screen with a failed note and a question waiting: nothing
   happens; hold UP on the queue screen: the failed note is retried. That
   confirms `getSwiperIndex()` counts from 1 (0.3.3 read it from 0). Note whether a click on SELECT
   still does the system's action (the docs disagree, see below).
2. **Paging:** UP and DOWN clicks move between the three screens, with and
   without a glove. If they do not, the page must call `swipeToIndex` itself.
3. **Tap = talk:** a tap anywhere on any screen opens the recording; a swipe
   still pages (the screen-sized button must not swallow the drag). The red
   dot under "Talk" reads outdoors, and the dim one on tabs and queue is seen
   but does not compete with the text. Check the bezel: if the keys are not
   labelled UP/DOWN/SELECT/BACK, the hints must name what it prints.
4. **SELECT with a glove** starts and stops a recording.
5. **Recording:** one pulse at start, ring and timer moving, screen on for the
   whole 10 minutes with the wrist down, the warning cue and a countdown at
   9:30, the limit cue and an automatic stop at 10:00; the note arrives whole.
   Then lower the wrist until the screen does go off (palm over it) while
   recording: does the app survive, and does the note keep recording? That
   answer decides whether the screen may go off to save battery (README,
   "Decisions"). Time how long the 10-minute note takes to reach the phone.
6. **BACK mid-recording** under 10 s discards: long vibration, nothing reaches
   the bridge. Over 10 s, the first BACK only vibrates and asks; a second
   within 3 s discards. Swipe away a 20 s recording: it shows in the queue and
   arrives. Stop a 30 s recording and press BACK at once, while "Saving…"
   shows (title, ring and clock grey): the note is kept and arrives (0.3.1 deleted it). The app does not
   hang (reported on the GTR4). Discard a 20 s note with BACK twice, then
   close the app and open it again: the queue stays empty and nothing reaches
   the bridge (a Recorder still flushing after `stop()` would have brought it
   back as "Recovered after a crash" before 0.4.1).
7. **A tap under 1 s** discards and does not join the queue. Cover the mic
   with a palm from the start: about a minute later "No sound heard" shows and
   nothing joins the queue. Talk 10 s, then keep quiet in a quiet room: the
   note stops on its own about a minute later, shows "Stopped: silence" and
   arrives. If a quiet room does
   not stop it, the T-Rex 3 encodes room noise as distinct packets and only a
   muted mic triggers it; if it ever stops while you talk, lower
   `SILENT_RATIO` in `shared/packet.js`.
8. **Queue:** phone in airplane mode, record: the badge shows `1↑`. Network
   back: it arrives on its own and "sent" shows green. Then turn Bluetooth off,
   record two, reboot the watch, open it: still `2↑`; Bluetooth on: both arrive
   once each, in order. Record silence: it shows as failed (422) on the queue
   screen; hold DOWN: it vibrates and asks, hold DOWN again within 5 s: it
   clears. With two failed notes, record a third while the phone is reachable:
   it arrives at once (0.2.2 held it behind the failed ones).
   Crash guard: the queue screen shows `v0.4.0` at the bottom; a recording
   stopped with the phone reachable goes out without a reboot.
   Long note: record 10 minutes with the phone reachable; it arrives once, with
   no reboot. Lower the wrist on the home screen while it sends: the screen
   stays on and "Sending N%" climbs, then shows the minutes left ("· 6m")
   after the second chunk; write down how long the transfer took and whether
   the estimate held (the 60 s screen-on per chunk assumes a 32 KB chunk acks
   well within it). Record it in "Decisions".
   Battery: write down the % before this note is recorded and after it
   arrives, with nothing else running; that is the worst case of the
   screen-on decisions (README, "Decisions").
   BACK once while it sends: it vibrates and asks, the app stays. Turn Bluetooth off halfway through its transfer and on again: it
   goes on, it does not start over. Measure the app's free `/data`: five
   10-minute notes (6.6 MB) must fit.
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
    round edge, and so does a 200-character amber question (the reply box
    narrows to x 115–415 for the yes/no hints). A longer one from another bridge is cut to 200 with `…`; an
    empty one reads "No reply yet".
13. **Settings page:** in the Zepp app, Settings shows the status in green
    ("Connected · N tabs"); a wrong token turns it red after "Test
    connection". With the phone in Portuguese, the page and the watch read
    pt-BR.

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
- **`getSwiperIndex()` counts from 1** (its typings: "starting from `1`"),
  while the swiper's `on_page` callback counts from 0. `shared/keys.js`
  `screenAt` turns it into the screen a hold acts on. Checklist item 1.
- **`onKey` keeps one listener per app** ("the last registered" wins), so
  `shared/keys.js` hands the keys back to the page below when one closes.
- **Wrist gestures exist but are not used:** `onWristMotion` (API 3.0, lift,
  lower, flip) fires on every outdoor arm swing.
- **Old alert alarms:** an earlier version armed a 1-minute `@zos/alarm` for an
  App Service alert (600 ms per run, which hardly fits BLE + HTTPS). It is gone;
  `page/home.js` cancels every alarm the app still holds when it opens, which is
  why `device:os.alarm` stays in the permissions until no watch runs 0.2.x.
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
  one Opus packet (SILK wideband, 60 ms on the T-Rex 3, about 2 KB/s). The
  file is complete only after the Recorder's STOP event. The app sends it as
  it is; the bridge converts it (see `POST /voz` in the bridge contract). A
  note kept when its page died may end in half a frame; the side service
  sends only the whole frames.
- **TransferFile is not used:** on the T-Rex 3, `sendFile` of a fresh
  recording rebooted the watch (0.2.0). The voice note goes as a binary
  request instead (see "Voice queue").
- **fetch with a binary body:** the [fetch docs](https://docs.zepp.com/docs/reference/side-service-api/fetch/)
  do not say what `body` accepts. `zml.d.ts` types `ArrayBuffer`, untested. If
  `/voz` arrives empty or corrupt, this is the suspect. The docs also warn that
  `res.body` comes back as a JSON string on some models; the parser handles it.
- **fetch timeout:** the fetch docs list only `url`, `method`, `headers`,
  `body`. ZML's `this.fetch` adds `timeout: 10000` unless given one, so `/voz`
  passes 120000: the bridge saves the note and types its path in a few
  seconds, the rest is the upload of up to ~1.3 MB. If the phone still cuts it
  at 10 s, the note is retried and `X-Voz-Id` stops a double send, but it never
  reads as delivered: check item 8 on a long note.
- **Settings page:** the [TextInput docs](https://docs.zepp.com/docs/reference/app-settings-api/ui/textinput/)
  have no password mode, so the token shows in clear. The page re-renders when
  the side service writes to `settingsStorage` ("the Settings App is
  responsive", [Settings Storage](https://docs.zepp.com/docs/reference/app-settings-api/settings-storage/));
  "Test connection" writes `test`, which the side service hears in
  `onSettingsChange`; a change to `url` or `token` runs the same test, so a
  bad one turns the status red without a tap.
- **Screen on while recording:** `setPageBrightTime` resets with the page;
  `pauseDropWristScreenOff`/`pausePalmScreenOff` are reset by the page when it
  stops. The forum's T-Rex 2 fix ([discussions #396](https://github.com/orgs/zepp-health/discussions/396))
  used the same calls. Checklist item 5.
- **Screen off kills the app:** the
  [`setWakeUpRelaunch` docs](https://docs.zepp.com/docs/reference/device-app-api/newAPI/display/setWakeUpRelaunch/)
  say that by default the system turns the screen off in a mini app's page
  and "will exit the Mini Program after 10s". That is why the recording keeps
  the screen on (see "Decisions").
- **`setProperty(prop.MORE, {...})`** changes several properties of the reply
  text at once (x, w, text, colour, size); the TEXT docs show it only with `y`.
  If the reply does not resize, this is the suspect (checklist item 12).

## Decisions

Review findings that were weighed and not done, so the next review need not
raise them again.

- **The screen stays on for the whole 10-minute recording.** Turning it off
  after the first minute would save the AMOLED, but the docs say the system
  exits a mini app 10 s after its screen goes off, which would cut the note
  there; `setWakeUpRelaunch` only reopens the app on the next wake, the
  recording would still be gone. What it costs is kept down instead: a 1 s
  redraw (0.2.x: 250 ms). Revisit after checklist item 5 shows what the T-Rex 3
  really does with the screen off mid-recording, with checklist item 8's
  battery % for one 10-minute note recorded and sent (not measured yet).
- **The 5-minute backoff cap stays for notes failing over BLE.** A note that
  keeps failing on BLE (phone out of range) is never marked failed, since that
  is the phone and not the note; with chunked transfers each attempt costs one
  short request when the phone already holds the bytes, and a working
  `/estado` no longer cuts that wait.
- **`MAX_BYTES` is five 10-minute notes, not measured.** The app's free
  `/data` on the T-Rex 3 is not known; 6.6 MB is a guess with room to spare
  on a watch with GBs of storage. Checklist item 8 measures it.
- **The Settings page shows no transfer progress and no "send now" button.**
  The queue line already says how many notes wait and how to retry failed
  ones; a per-chunk progress line would write `settingsStorage` 40 times a
  note for a page nobody watches during a send.
- **The version stays on the queue screen at 24 px** (was 20 px): the owner
  checks which build runs on the watch itself after a sideload, where the
  Settings page may lag.
- **"Saving…" dims the ring and clock instead of animating them.** The save
  holds the page at most `SAVE_CAP_MS` (3 s); the extra `SAVE_CAP_MS` wait a
  capped note gets runs in the queue, after the page has gone. Grey title,
  ring and clock mark "stopped, writing" at once, and a sweep would only
  redraw an arc 15 times to say the same in under 3 s.
- **The token field shows the token in clear:** the Settings App's
  `TextInput` has no password mode.
- **Bridge wire words stay Portuguese** (`/estado`, `/resposta`, `/voz`,
  `resposta`, `abas`, `texto`, `quando`, `pergunta`, `nome`, `estado`, the tab
  states, `X-Voz-Id`, `sim`/`não`) and so do the `LocalStorage` keys the home
  page already wrote (`ultimo-estado`, `respondido`) and the recording's file
  name (`voz-<id>.opus`): renaming them would break the bridge or strand data
  already on the watch. Everything else in the code is English.
- **No jitter on the backoff.** Jitter spreads the retries of many clients
  hitting one server; here one watch sends to one phone, one note at a time,
  so there is nobody to fall in step with.
- **The Settings page keeps its light colours, each text on its own light
  block.** The Settings App docs (UI components, register) show no theme hint,
  so the page cannot tell a dark Zepp app from a light one. Neutral colours
  with no background would leave the grey and blue text guessing; instead the
  header moved into a light block like the rest (0.4.3), so no dark text sits
  on the host's background in either theme. A wrong URL or token shows at once
  in the status line (the side service tests every change).
- **"BACK again to exit" stays that short.** It flashes on the status line on
  the curved top edge, where about 18 characters fit; "Press BACK again to
  exit" would be cut.
- **The recording page keeps its brightness for the whole note.** Dimming it
  takes `setBrightness`, which changes the watch's own setting (auto
  brightness off first) and must be put back by the page: a crash or a kill
  mid-note would leave the owner's watch dim. Blanking the clock instead saves
  little on an AMOLED that already shows only a ring and a few digits on
  black. Revisit with checklist item 5's battery numbers.
- **No SELECT confirmation after 2 minutes of recording.** A stray touch is
  caught by the silence stop instead (a minute, no question asked); a prompt
  mid-note would interrupt a long note that is going fine and needs a hand
  the owner may not have free.
- **The ring and clock stay lit on a long recording.** They are a few hundred
  pixels on black; the silence stop already ends the recordings nobody is
  talking into, which is where the screen-on time was wasted.
- **No cap on the screen-on while a note crosses BLE (yet).** Home keeps the
  screen on as long as chunks keep acking, and a stalled link lets it go off
  within two chunk timeouts. A slow but live link could hold it for the whole
  ~1.3 MB, about 10 minutes at the assumed 2 KB/s; the status line now shows
  the minutes left. A cap would let the app exit mid-note, and the note then
  waits for the next open, so it trades a delivered note for battery. The
  transfer time and battery % for one 10-minute note (checklist item 8) are
  not measured yet: set the cap from those numbers, not before.
- **The sender does not re-stat the file before the last chunk.** A note
  saved without the STOP event waits out one more save cap before it is sent
  (`queueWait`), and a short read fails the attempt instead of sending zeros;
  re-reading the size mid-transfer would change `total` under the phone's
  copy.
