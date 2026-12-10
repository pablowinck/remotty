# remotty on Zepp OS (Amazfit)

A Zepp OS mini app (API 4.0, round 480x480 screen; built and tried on an
Amazfit T-Rex 3). The watch has no network: the **side service**, which runs
inside the Zepp app on the paired phone, makes the HTTP calls to the bridge.

| file | what it does |
|---|---|
| `page/start.js` | Entry page: `GET /estado`, shows `resposta.texto` |
| `page/index.js` | Last reply, the tabs, Yes/No (`POST /resposta`) with a vibration, the Talk button and the "Alert on/off" toggle |
| `page/talk.js` | Tap to record, tap to stop: Recorder (Opus) → the voice queue |
| `app.js` | Holds the voice queue (`getApp()._options.voz()`) and resumes it on a BLE reconnect |
| `app-service/watch.js` | Woken by an alarm every minute. Reads `/estado` and calls `notify()` with Yes/No when `quando` changes |
| `app-side/index.js` | Side service: the only place with `fetch`. Writes `status` and `fila` for the Settings page |
| `setting/index.js` | Settings page in the Zepp app: URL, token, live status, voice queue, "Test connection" |
| `shared/bridge.js` | Pure logic: config, requests, parsing `/estado`, "did it change?" |
| `shared/voz-fila.js` | Pure logic of the voice queue: states, retry, backoff, capacity |
| `shared/voz.js` | The queue as screens use it: `novaGravacao`, `enfileirar`, `pendentes`, `falhados`, `enviarPendentes`, `limparFalhados`, `aoMudar` |
| `shared/status.js` | What the Settings page shows: status line and colour, "3 min ago" |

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
| `GET /estado` | — | `{"resposta": {"texto": "...", "quando": "..."} \| null, "abas": [{"id": "@3", "nome": "build", "estado": "ocupada\|esperando\|ociosa\|alerta"}]}` |
| `POST /resposta` | `{"texto": "sim"}` or `{"texto": "não"}` (JSON, `Content-Type: application/json`) | any 2xx |
| `POST /voz` | the raw Opus recording (`Content-Type: audio/opus`), header `X-Voz-Id: <id>` | any 2xx |

- `resposta` is the last answer an agent sent to the wrist, or `null`. `quando`
  is any string that changes when the answer does (a timestamp works); the
  alert fires on a new `quando`, not on new text.
- `abas` are the remotty tabs. `estado` picks the icon: `ocupada` (busy) ◐,
  `esperando` (asks you) ?, `ociosa` (idle) ·, `alerta` (bell) !. An entry
  without a string `nome` is dropped; `abas` missing is an error.
- `POST /resposta` and `POST /voz` are what you said: the bridge types the text
  (or the voice note's transcript) into an agent with `remotty send <window> -`.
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
              enfileirar                TransferFile             side service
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
- **Order and retry:** one send at a time, oldest first; backoff 5 s, 10 s,
  20 s... up to 5 min. It resumes when a page opens, on a BLE reconnect
  (ZML's `onBleChanged`, from `@zos/ble` `addListener`), after every working
  `/estado`, and on `enviarPendentes()` (a "Send pending" button for the new
  screens). An item caught in transit when the app closed goes back to
  `gravado` on the next start; `X-Voz-Id` keeps that resend from typing twice.
- **Only while the app is open.** The queue runs in the app's pages; the App
  Service has 600 ms per run, too short for a file transfer, so a closed app
  sends nothing until it is opened again.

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

1. **Fetch:** *verified on a T-Rex 3 on 2026-12-10, with zml 0.0.43: the
   start page showed the bridge's `resposta.texto` over the tailnet.* Open
   remotty. The screen must show the bridge's `resposta.texto`.
   "BLE error" means the watch did not reach the side service. "Error: bridge
   HTTP 401" points at the token. "Error: Network..." means the Zepp app cannot
   reach the URL, or rejected its certificate. Repeat with the phone locked for
   10 minutes.
2. **Yes/No:** tap Yes. The watch vibrates, shows "Sent: yes", and `sim`
   reaches the agent.
3. **Recorder:** in Talk, record about 3 s and stop. "Empty recording" means
   the microphone captured nothing. Leave the page mid-recording and check the
   app does not hang (reported on the GTR4).
4. **TransferFile + POST /voz:** the screen must go from "Sending to the
   phone..." to "Sent". Check on the bridge that the body arrived as valid Opus, size > 0.
5. **notify with actions:** turn "Alert on" and close the app. Make a new reply
   on the bridge and wait up to 1 minute. A "remotty" notification with Yes/No
   must arrive, and Yes must reach the agent.
6. **Voice queue:** turn Bluetooth off on the phone, record two notes, and
   check Talk shows "2 pending". Close the app, reboot the watch, open it: still
   2 pending. Turn Bluetooth on: both arrive once each, in order, and the count
   goes to 0. Repeat with the phone in airplane mode but Bluetooth on (transfer
   works, POST fails): nothing is lost. Record silence: it shows as failed (422).
7. **Settings page:** in the Zepp app, Settings shows the status in green
   ("OK, N tabs"); a wrong token turns it red ("HTTP 401: wrong token") after
   "Test connection".

## Limits seen in the docs (not verified on hardware)

- **An App Service one-shot run has 600 ms.** Source: [App Service guide](https://docs.zepp.com/docs/guides/framework/device/app-service/).
  The BLE → side service → HTTPS round trip of the alert hardly fits. The docs
  do not say whether an App Service reaches the side service. The table allows
  `@zos/ble` "except `mst*`", and ZML uses `ble.send`, but it also forbids the
  global `setTimeout`. On the forum, a request from an App Service works in the
  simulator and dies silently on a Bip 5 Unity
  ([discussions #351](https://github.com/orgs/zepp-health/discussions/351)).
  The alert is written but may not work: it is item 5 of the checklist. If it
  fails, a phone notification (ntfy, for example) already vibrates the watch.
- **Alarm interval:** the [`@zos/alarm` set API](https://docs.zepp.com/docs/reference/device-app-api/newAPI/alarm/set/)
  has `REPEAT_MINUTE` with `repeat_period`; the smallest unit is 1 minute and
  no other minimum is stated. The app uses 1 minute with `store: true`.
- **Recorder:** the [Recorder docs](https://docs.zepp.com/docs/reference/device-app-api/newAPI/media/Recorder/)
  only have `setFormat/start/stop/getStatus/addEventListener` and accept only
  `codec.OPUS`. No `destroy()` is documented or typed, so `onDestroy` calls
  `stop()` and uses `destroy` only if it exists. No microphone permission is
  listed.
- **TransferFile in the side service:** the [side service docs](https://docs.zepp.com/docs/reference/side-service-api/transfer-file/)
  have broken examples (`getOnbox`, undefined `file`, `else (...)`) and do not
  say how to read the received file. The app follows ZML instead
  (`onReceivedFile` + `fs.readFile(file.filePath)`), from the official
  `zml/examples/file-pipeline`.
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
- **`notify.vibrate`:** effects 0–5 apply only to a linear motor.
