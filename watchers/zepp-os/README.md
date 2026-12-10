# remotty on Zepp OS (Amazfit)

A Zepp OS mini app (API 4.0, round 480x480 screen; built and tried on an
Amazfit T-Rex 3). The watch has no network: the **side service**, which runs
inside the Zepp app on the paired phone, makes the HTTP calls to the bridge.

| file | what it does |
|---|---|
| `page/start.js` | Entry page: `GET /estado`, shows `resposta.texto` |
| `page/index.js` | Last reply, the tabs, Yes/No (`POST /resposta`) with a vibration, the Talk button and the "Alert on/off" toggle |
| `page/talk.js` | Tap to record, tap to stop: Recorder (Opus) → `sendFile` → side service → `POST /voz` |
| `app-service/watch.js` | Woken by an alarm every minute. Reads `/estado` and calls `notify()` with Yes/No when `quando` changes |
| `app-side/index.js` | Side service: the only place with `fetch` |
| `setting/index.js` | Settings page in the Zepp app: `url` and `token` |
| `shared/bridge.js` | Pure logic: config, requests, parsing `/estado`, "did it change?" |

```sh
node --test                    # the tests need no npm install
npm ci --ignore-scripts
npm run build                  # zeus build -t 'Amazfit T-Rex 3' → dist/*.zab (no login needed)
```

## Bridge contract

The app speaks to one HTTPS (or HTTP) base URL with a bearer token. Every
request carries `Authorization: Bearer <token>`; anything but a 2xx is shown as
an error. Routes and field names are Portuguese because the reference bridge
already serves them; keep them exactly as written.

| request | body | reply |
|---|---|---|
| `GET /estado` | — | `{"resposta": {"texto": "...", "quando": "..."} \| null, "abas": [{"id": "@3", "nome": "build", "estado": "ocupada\|esperando\|ociosa\|alerta"}]}` |
| `POST /resposta` | `{"texto": "sim"}` or `{"texto": "não"}` (JSON, `Content-Type: application/json`) | any 2xx |
| `POST /voz` | the raw Opus recording (`Content-Type: audio/opus`) | any 2xx |

- `resposta` is the last answer an agent sent to the wrist, or `null`. `quando`
  is any string that changes when the answer does (a timestamp works); the
  alert fires on a new `quando`, not on new text.
- `abas` are the remotty tabs. `estado` picks the icon: `ocupada` (busy) ◐,
  `esperando` (asks you) ?, `ociosa` (idle) ·, `alerta` (bell) !. An entry
  without a string `nome` is dropped; `abas` missing is an error.
- `POST /resposta` and `POST /voz` are what you said: the bridge types the text
  (or the voice note's transcript) into an agent with `remotty send <window> -`.

There is no published reference bridge yet: today it is a small server outside
this repo. Anything that answers the table above works.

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

1. **Fetch:** open remotty. The screen must show the bridge's `resposta.texto`.
   "BLE error" means the watch did not reach the side service. "Error: bridge
   HTTP 401" points at the token. "Error: Network..." means the Zepp app cannot
   reach the URL, or rejected its certificate. Repeat with the phone locked for
   10 minutes.
2. **Yes/No:** tap Yes. The watch vibrates, shows "Sent: yes", and `sim`
   reaches the agent.
3. **Recorder:** in Talk, record about 3 s and stop. "Empty recording" means
   the microphone captured nothing. Leave the page mid-recording and check the
   app does not hang (reported on the GTR4).
4. **TransferFile + POST /voz:** the screen must go from "Sending..." to
   "Sent". Check on the bridge that the body arrived as valid Opus, size > 0.
5. **notify with actions:** turn "Alert on" and close the app. Make a new reply
   on the bridge and wait up to 1 minute. A "remotty" notification with Yes/No
   must arrive, and Yes must reach the agent.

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
- **`notify.vibrate`:** effects 0–5 apply only to a linear motor.
