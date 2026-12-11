# Changelog

All notable changes to the remotty Zepp OS watch app. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the app follows
[Semantic Versioning](https://semver.org) (policy in the README, "Versions").
`code` is `app.json`'s `version.code`, one more for every published version.

## [0.5.1] - 2026-12-11 (code 16)

### Fixed

- **A silent note has one name.** The bridge's 422 read "Computer refused" on
  the status lines and "Too short or silent" on the queue's error line; both
  now say "Note was silent" (pt-BR "Nota muda").
- **"Saving…" no longer looks like a hang.** The ring and clock turn grey with
  the title when a note stops, instead of freezing in red.

## [0.5.0] - 2026-12-11 (code 15)

### Added

- **The minutes left while a note crosses BLE.** The status line reads
  "Sending 40% · 6m" once two chunk acks give a rate, measured from the first
  ack so a resumed note does not count the bytes the phone already held. A
  10-minute note may take about as long to cross; the owner no longer lowers
  the wrist expecting it done.
- **A pending question names its hold.** The first UP or DOWN click on it
  flashes "Hold UP: yes" / "Hold DOWN: no" (pt-BR "Segure UP: sim" / "Segure
  DOWN: não") instead of paging away from the question; the next click pages.

### Changed

- **One copy of the file helpers.** `fileSize` and the read at an offset live
  in `shared/files.js`, used by the sender (`app.js`) and the silence check
  (`page/talk.js`); the sender now opens the file per chunk instead of holding
  one handle for the whole transfer.

### Removed

- **`SHORT_MIDDLE`**, a vibration no screen played, from `app.js` and
  `shared/vibration.js`.

## [0.4.3] - 2026-12-11 (code 14)

### Fixed

- **The wrist speaks in outcomes, not in its architecture.** "Bridge down",
  "Bridge error" and "Bridge refused" read "Computer offline", "Computer
  error" and "Computer refused"; the queue says "Connected" for "Bridge OK"
  and "Not delivered" for "Bridge refused it". The Settings page, where the
  bridge URL is typed, keeps the word.
- **A tap's meaning shows on every screen.** A red dot under "Talk" marks the
  tap that records, and a dim one sits at the foot of the tabs and queue
  screens, where a tap records too.
- **The silence check no longer builds a ~450-character string per packet.**
  Packets are keyed by an FNV-1a hash, up to 10 minutes of a recording in the
  watch heap; a test pins that a one-byte difference, first or last, still
  counts as a distinct packet.
- **The Settings header sits on a light block** like the rest of the page, so
  no dark text lands on a dark Zepp app background.

## [0.4.2] - 2026-12-11 (code 13)

### Fixed

- **The recording and queue hints no longer promise what the next press will
  not do.** "BACK again to discard" goes back to "Tap: send / BACK: discard"
  after the 3 s window, and "Hold DOWN again to clear" goes back to the queue
  hint after 5 s, when the next press would only ask again.
- **A silence stop says so.** After speech, a minute of silence stopped the
  note with the limit cue and nothing on screen, so it read like hitting
  10:00. It now shows "Stopped: silence" for a second before leaving.
- Tests pin the queue cap at five 10-minute notes and the chunk timeout to a
  32 KB chunk crossing at 2 KB/s with 1.5x slack.

## [0.4.1] - 2026-12-10 (code 12)

### Fixed

- **A discarded note can no longer come back and be sent.** BACK twice, a
  tap under 1 s, "No sound heard" and a microphone that never started deleted
  the file right after the Recorder's `stop()`, but the Recorder may still be
  flushing then. A file it wrote again was found on the next start and sent
  as "Recovered after a crash". The discarded name is now kept in
  `LocalStorage` (`voice-discarded`, the last 20) before the delete, and such
  a file is deleted on the next start instead of queued.

## [0.4.0] - 2026-12-10 (code 11)

### Added

- **A recording with no sound stops by itself after a minute.** Every 10 s
  the page reads the frames written since the last check and applies the
  bridge's test for a muted mic (the same packet repeated). With nothing
  heard for a minute, a stray touch or a covered mic no longer keeps the
  screen on for 10 minutes and then sends 1.3 MB the bridge refuses (422): a
  note with no sound at all is discarded ("No sound heard", three pulses), and
  one that had speech before is sent with the limit cue. The watch's bar (10%
  distinct packets per 10 s) is half the bridge's 20% because its windows do
  not overlap, so it never drops a note the bridge would take.
- **The Settings page says where the token comes from:** the bridge host,
  and that it stays on the phone.

### Changed

- pt-BR wording on the watch: "App fechou no envio", "Recuperada (app
  caiu)", "BACK de novo: sair", and the hints in the infinitive ("Toque:
  enviar", "BACK: descartar").

## [0.3.4] - 2026-12-10 (code 10)

### Fixed

- **Holds act on the screen you are on.** `getSwiperIndex()` counts from 1,
  and 0.3.3 read it from 0: yes/no never answered on home, and retry/clear
  (the clear too) fired on the tabs screen. Now hold UP/DOWN answers on home
  and retries/clears only on the queue screen.
- **An unchanged queue is no longer rewritten** to `LocalStorage` and redrawn
  on every queue step and every 30 s `/estado`.
- **The recording screen shows the 10:00 limit** under the clock, so the
  9:30 warning is no surprise.

### Changed

- The side service's voice handling (one `POST /voz` per note at a time, the
  200 said again for a lost result, a failed POST retried from the phone's
  copy) moved to `shared/packet.js` `createReceiver`, now under `node --test`.

## [0.3.3] - 2026-12-10 (code 9)

### Fixed

- **A long note saved without the Recorder's STOP event is no longer sent
  cut short.** It waits 3 s more before its first send (a reconnect or a
  working `/estado` no longer skips that wait), and a short file read fails
  the attempt instead of sending zero bytes as audio.
- **A lost "delivered" no longer costs the whole note again over BLE:** the
  phone remembers the last 20 notes it delivered and answers a resend at once
  with the 200.
- **A watch clock set back (time sync) no longer freezes the queue** for
  hours, and no longer stops a recording early or lets it run past 10 minutes:
  the length is added up tick by tick.
- **A double tap that opens the recording no longer stops and drops it:** taps
  in the first 0.6 s are ignored.
- **Tab names with emoji** are cut between characters, not inside one, and
  emoji count once toward the reply's font size.
- **A long amber question stays inside the round edge** (the reply box is
  10 px narrower while the yes/no hints show).
- **The page dots are larger and brighter**, the only cue that UP/DOWN page.
- **Clearer copy:** "Hold UP to retry · DOWN to clear", "Ponte fora do ar".
- **Settings tests a new URL or token at once**, so a bad one shows without
  "Test connection".
- **Fewer flash writes:** a chunk ack updates the queue in memory only, about
  40 writes fewer per 10-minute note.

## [0.3.2] - 2026-12-10 (code 8)

### Fixed

- **BACK while "Saving…" keeps the note.** The stop already sent it, so the
  natural "stop, then BACK home" deleted a note of up to 10 minutes; now the
  page leaves and the note is queued. A recording past 10 s still takes two
  BACKs to discard.
- **Replies from any bridge fit the home screen:** a reply longer than 200
  characters is cut there with `…` (a cut-off "(sim/não)" still counts as a
  question), and an empty one reads "No reply yet" instead of a blank centre.

## [0.3.1] - 2026-12-10 (code 7)

### Fixed

- **A long note keeps sending after the recording.** The queue runs only
  while the app is open and the system exits it 10 s after the screen goes
  off, so a 10-minute note (about 40 chunks) stopped once the wrist went down.
  While a note crosses BLE the home page now keeps the screen on (60 s,
  re-armed by every chunk ack), shows "Sending 45%" on the status line and the
  queue screen, and the first BACK only asks "BACK again to exit".
- **A delivered "não" no longer reads as a failure:** the confirmations are
  "Sent: yes" / "Sent: no" ("Enviado: sim" / "Enviado: não"; it was "Não
  enviado", "not sent").
- **Queue screen copy:** "2 waiting" and "1 failed" instead of `2↑ pending`
  and `1! failed`; the compact `2↑ !1` stays in the home badge.
- **Only glyphs the watch already showed:** ▲ ▼ › ● are gone from the screens
  ("Hold UP retry · hold DOWN clear", "Talk", "Recording", "Zepp app >
  remotty > Settings"); the T-Rex 3's font is not documented, and a test now
  holds the catalogs to Latin-1 plus … and ↑.

## [0.3.0] - 2026-12-10 (code 6)

### Added

- **Voice notes up to 10 minutes** (was 60 s). At 9:30 a distinct cue (two
  strong pulses) warns, the ring turns amber and the clock counts down
  `0:30…0:00`. A note cut at the limit ends in a long pulse then "done", so it
  never feels like a stop you made.
- **The watch speaks Portuguese too:** every screen and the Settings page go
  through `en-US` and `pt-BR` catalogs (`page/i18n`, `setting/i18n`).
- **A page indicator** (three dots by the right edge) and a first-run screen
  that says where to set up the bridge instead of a blank centre.
- **An app icon** of its own (`>_` and the red talk dot), not the Zeus sample.

### Changed

- **A note crosses BLE in 32 KB chunks**, one request each with a 30 s
  timeout, the next sent only after the phone acks the last. 0.2.x sent the
  whole note in one request: ZML pushes all of its 3518-byte BLE messages in
  one synchronous loop, and a 10-minute note (~1.2 MB) never fit the fixed
  120 s timeout. A drop resumes at the offset the phone holds, and the phone
  keeps a received note until the bridge answers 2xx, so a phone offline or not
  set up retries `POST /voz` itself instead of the watch resending 1.2 MB.
- **Battery:** the recording page redraws once a second, not every 250 ms.
  The screen still stays on for the whole note: the docs say the system closes
  a mini app 10 s after its screen goes off (README, "Decisions").
- **Queue:** room for five 10-minute notes, and a recording starts only with
  room for a whole one. A note the phone refused 8 times (not a BLE error) is
  shown as failed instead of retried forever. A working `/estado` no longer
  wipes the backoff of a note failing over BLE. A note that crashed the app
  twice goes behind the others on retry.
- **Errors in words:** the queue screen says "Too short or silent", "Phone not
  reachable", "App closed while sending"… instead of `bridge HTTP 422` or a
  raw exception. The Settings page reads "Connected · 1 tab" and says how to
  retry failed notes.
- **The code is English** (files, identifiers, storage keys). A queue saved
  by 0.2.x is read and migrated on the first start; nothing queued is lost.
- `/voz` fetch timeout 120 s (was 300 s): the bridge saves the note and types
  its path, it no longer transcribes before answering.

### Fixed

- **Leaving the recording page lost the note.** A system BACK, a swipe or a
  killed page threw away up to the whole recording. A note over 10 s is now
  queued as it is; a single BACK click asks for a second within 3 s. A
  recording orphaned by a reboot joins the queue on the next start.
- **A late 2xx was ignored.** When the watch gave up on a transfer the phone
  finished anyway, the bridge's 2xx was dropped and the note sent again.
- Two quick yes/no holds typed the answer twice; a double tap opened two
  recordings. The `keys:` debug readout is gone from the queue screen.

The bridge contract is unchanged on the wire: same routes, the same body for
`POST /voz`. Its README now describes the real stream format (Opus TOC, 48 kHz
granule) and a bridge that saves the note instead of transcribing it.

## [0.2.3] - 2026-12-10 (code 5)

### Fixed

- **A new note no longer waits behind notes that failed.** With two notes in
  backoff, a third recorded with the phone reachable sat until the oldest
  one's backoff ran out (up to 5 min). The queue now sends the oldest note
  that is ready; still one send at a time.
- **The crash pause held the whole queue.** A note the watch was sending when
  the app died still shows as failed ("crashed while sending") and is never
  resent by itself, but the rest of the queue and new recordings go on. A
  `paused` left by 0.2.1–0.2.2 for a crash is dropped on update; the wrong
  token (401) pause stays global.

### Changed

- **Retry and clear live on the queue screen, on UP and DOWN held.** Hold UP
  sends the failed notes again; hold DOWN asks ("hold DOWN again to clear")
  and a second hold within 5 s clears them. The screen shows "hold ▲ retry ·
  hold ▼ clear" and an arc by each key only while there are failed notes.
  Yes/no (UP/DOWN held) answers only on the home screen. SELECT held does
  nothing now.

The bridge contract is unchanged.

## [0.2.2] - 2026-12-10 (code 4)

### Fixed

- **The recording was sent before the watch finished writing the file.** A
  note of several seconds reached the bridge as 82 bytes: one 60 ms Opus
  packet. The Recorder writes the file after `stop()` returns, and the page
  read it at once. Now the page waits for the Recorder's STOP event and for
  two size readings 200 ms apart to agree (`arquivoPronto` in
  `shared/tela.js`), at most 3 s; past that it queues what there is and the
  note shows why as its last error. The screen reads "saving…" meanwhile, a
  tap does nothing and BACK still discards.
- **A microphone that does not start shows an error** instead of a ring
  counting over nothing: the Recorder's START event reporting `false` stops
  the page with "microphone did not start".

The bridge contract is unchanged.

## [0.2.1] - 2026-12-10 (code 3)

### Fixed

- **The watch no longer sends the voice note with TransferFile.** On a T-Rex 3
  the whole watch rebooted right after a recording stopped, before any
  `POST /voz` reached the bridge, and again when the app reopened and resumed
  the note. The note now goes as one binary ZML request (`readFileSync`, then
  `messaging.request(Buffer)`), the transport the open source
  amazfit_audio_recorder uses on real watches; the side service unpacks it and
  posts the same bytes, `X-Voz-Id` and `Content-Type: audio/opus` to `/voz`.
  The bridge contract is unchanged.
- **A crash while sending can no longer turn into a reboot loop.** A note the
  watch was sending when the app died shows as failed ("crashed while
  sending") and the queue pauses; nothing is sent until you hold SELECT on the
  queue screen. A clean exit mid-send still resends by itself.

### Changed

- Queue screen: hold SELECT sends the failed notes again; hold DOWN (twice in
  5 s) clears them, instead of hold SELECT. The version shows at the bottom
  (`v0.2.1`).

## [0.2.0] - 2026-12-10 (code 2)

Everything after 0.1.0.

### Added

- Three screens in a vertical swiper: home (the last reply), tabs (only those
  that need you), queue. A tap anywhere or SELECT records; holding UP/DOWN
  answers yes/no only while a `(sim/não)` question waits; BACK on the
  recording discards it.
- Offline voice queue: recordings stay on the watch until the bridge answers
  2xx, one at a time with backoff; 401 pauses it, a final 4xx shows as failed,
  20 notes or 4 MB fill it. `POST /voz` carries `X-Voz-Id` so a resend is not
  typed twice.
- New Settings page in the Zepp app: URL, token, live status, the queue and
  "Test connection".

### Changed

- `@zeppos/zml` pinned to 0.0.43 (0.0.50 breaks `zeus preview`'s QuickJS).
- The start page, the Alert toggle and the App Service alert are gone.

### Fixed

- The microphone is declared (`data:os.mic.record`, `device:os.mic`): the
  T-Rex 3 answered "permission denied" without it.
- Every vibration is finite and ends in `stop()`: an error vibrated without end.

## [0.1.0] - 2026-12-10 (code 1)

### Added

- First version: the bridge's last reply on the watch, yes/no and a voice note.
