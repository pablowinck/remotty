# Changelog

All notable changes to the remotty Zepp OS watch app. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the app follows
[Semantic Versioning](https://semver.org) (policy in the README, "Versions").
`code` is `app.json`'s `version.code`, one more for every published version.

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
