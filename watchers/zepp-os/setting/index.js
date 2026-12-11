import { gettext } from 'i18n'
import { statusLine, queueLine } from '../shared/status'

// Runs in the Zepp phone app. settingsKey writes straight to the settingsStorage the side service
// reads; the page re-renders by itself when the side service writes `status` or `queue` there.
// Text goes through gettext (setting/i18n/<language>.po); a missing key falls back to the English key.
const t = (key) => gettext(key) || key
// Every text sits on a light block of its own: the Settings App API gives no theme hint, so no dark text may
// land on the host page's background, which may be dark (README, "Decisions").
const ACCENT = '#1f4e9c'
const block = { margin: '0 16px 20px', padding: '14px 16px', borderRadius: '12px', background: '#f4f6fa' }
const label = { fontSize: '14px', fontWeight: 'bold', color: ACCENT }

const line = (value, style = {}) => Text({ paragraph: true, style: { fontSize: '14px', color: '#555', ...style } }, [value])

AppSettingsPage({
  build(props) {
    const storage = props.settingsStorage
    const status = statusLine(storage.getItem('status'), Date.now(), t)
    const queue = queueLine(storage.getItem('queue'), t)
    return View({ style: { padding: '20px 0', fontFamily: 'sans-serif' } }, [
      View({ style: block }, [
        Text({ bold: true, style: { fontSize: '24px', color: ACCENT } }, ['remotty']),
        line(t('Your agents on the wrist: the last reply, the tabs, Yes/No and voice notes, through your bridge.')),
      ]),
      View({ style: block }, [
        TextInput({ label: t('Bridge URL'), placeholder: 'https://<host>.ts.net:8443', settingsKey: 'url', labelStyle: label }),
        line(t('The phone must reach it (Tailscale on the phone works).'), { fontSize: '12px', marginBottom: '12px' }),
        // shortcut: TextInput has no password mode in the Settings App API, so the token shows in clear.
        TextInput({ label: t('Token'), placeholder: t('Bearer token of the bridge'), settingsKey: 'token', labelStyle: label }),
        line(t('Copy it from the bridge host. Only the phone keeps it, to call the bridge; the watch never gets it.'), { fontSize: '12px' }),
      ]),
      View({ style: block }, [
        Text({ style: label }, [t('Status')]),
        line(status.text, { color: status.color, fontWeight: 'bold', marginTop: '6px' }),
        queue ? line(queue.text, { color: queue.color, marginTop: '4px' }) : line(t('Voice queue: open the app on the watch once.'), { marginTop: '4px' }),
        View({ style: { marginTop: '12px' } }, [
          Button({ label: t('Test connection'), color: 'primary', onClick: () => storage.setItem('test', String(Date.now())) }),
        ]),
      ]),
    ])
  },
})
