import { linhaStatus, linhaFila } from '../shared/status'

// Runs in the Zepp phone app. settingsKey writes straight to the settingsStorage the side service
// reads; the page re-renders by itself when the side service writes `status` or `fila` there.
const DESTAQUE = '#1f4e9c'
const bloco = { margin: '0 16px 20px', padding: '14px 16px', borderRadius: '12px', background: '#f4f6fa' }
const rotulo = { fontSize: '14px', fontWeight: 'bold', color: DESTAQUE }

const linha = (texto, style = {}) => Text({ paragraph: true, style: { fontSize: '14px', color: '#555', ...style } }, [texto])

AppSettingsPage({
  build(props) {
    const storage = props.settingsStorage
    const status = linhaStatus(storage.getItem('status'), Date.now())
    const fila = linhaFila(storage.getItem('fila'))
    return View({ style: { padding: '20px 0', fontFamily: 'sans-serif' } }, [
      View({ style: { margin: '0 16px 20px' } }, [
        Text({ bold: true, style: { fontSize: '24px', color: DESTAQUE } }, ['remotty']),
        linha('Your agents on the wrist: the last reply, the tabs, Yes/No and voice notes, through your bridge.'),
      ]),
      View({ style: bloco }, [
        TextInput({
          label: 'Bridge URL',
          placeholder: 'https://<host>.ts.net:8443',
          settingsKey: 'url',
          labelStyle: rotulo,
        }),
        linha('The phone must reach it (Tailscale on the phone works).', { fontSize: '12px', marginBottom: '12px' }),
        // shortcut: TextInput has no password mode in the Settings App API, so the token shows in clear.
        TextInput({ label: 'Token', placeholder: 'Bearer token of the bridge', settingsKey: 'token', labelStyle: rotulo }),
      ]),
      View({ style: bloco }, [
        Text({ style: rotulo }, ['Status']),
        linha(status.texto, { color: status.cor, fontWeight: 'bold', marginTop: '6px' }),
        fila ? linha(fila.texto, { color: fila.cor, marginTop: '4px' }) : linha('Voice queue: open the app on the watch once.', { marginTop: '4px' }),
        View({ style: { marginTop: '12px' } }, [
          Button({
            label: 'Test connection',
            color: 'primary',
            onClick: () => storage.setItem('testar', String(Date.now())),
          }),
        ]),
      ]),
    ])
  },
})
