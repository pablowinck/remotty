import { notify } from '@zos/notification'
import { BasePage } from '@zeppos/zml/base-page'
import { replyFromAction } from '../shared/bridge'

// One-shot run, woken by the alarm (no param) or by a notification button (param sim/nao).
// The last "quando" lives in the side service's settingsStorage: an App Service writes fs only with the screen off.
// Known risk (README): a one-shot run has a 600 ms ceiling, and the BLE + HTTPS round trip may not fit.
AppService(
  BasePage({
    onInit(param) {
      const reply = replyFromAction(param)
      if (reply) return this.request({ method: 'reply', params: { text: reply } }).catch(() => {})
      this.request({ method: 'state.new' })
        .then((r) => r && r.fresh && this.alert(r.fresh.resposta.texto))
        .catch(() => {})
    },
    alert(text) {
      notify({
        title: 'remotty',
        content: text,
        vibrate: 5,
        actions: [
          { text: 'Yes', file: 'app-service/watch', param: 'sim' },
          { text: 'No', file: 'app-service/watch', param: 'nao' },
        ],
      })
    },
  }),
)
