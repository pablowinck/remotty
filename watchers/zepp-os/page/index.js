import * as hmUI from '@zos/ui'
import { push } from '@zos/router'
import { showToast } from '@zos/interaction'
import { Vibrator } from '@zos/sensor'
import { set, cancel, getAllAlarms, REPEAT_MINUTE } from '@zos/alarm'
import { BasePage } from '@zeppos/zml/base-page'
import { tabLine } from '../shared/bridge'

const BUTTON = { h: 64, radius: 32, text_size: 28, press_color: 0x555555 }

// Last reply, the tabs, and Yes/No. Also opens voice (page/talk) and arms the alert (app-service/watch).
Page(
  BasePage({
    build() {
      this.reply = this.label(40, 50, 400, 120, 28, 'Reading...')
      this.tabs = this.label(70, 175, 340, 150, 24, '')
      // The bridge receives the Portuguese words: they are the wire values of POST /resposta.
      this.button('Yes', 60, 335, 170, 0x1b7f3a, () => this.answer('sim', 'yes'))
      this.button('No', 250, 335, 170, 0x9c2a2a, () => this.answer('não', 'no'))
      this.button('Talk', 60, 410, 170, 0x1f4e9c, () => push({ url: 'page/talk' }))
      this.alertButton = this.button(this.alertLabel(), 250, 410, 170, 0x444444, () => this.toggleAlert())
      this.refresh()
    },
    label(x, y, w, h, size, text) {
      return hmUI.createWidget(hmUI.widget.TEXT, {
        x, y, w, h, color: 0xffffff, text_size: size, text,
        align_h: hmUI.align.CENTER_H, text_style: hmUI.text_style.WRAP,
      })
    },
    button(text, x, y, w, color, click_func) {
      return hmUI.createWidget(hmUI.widget.BUTTON, { ...BUTTON, x, y, w, text, normal_color: color, click_func })
    },
    refresh() {
      this.request({ method: 'state' }, { timeout: 15000 })
        .then((r) => {
          if (r.error) return this.reply.setProperty(hmUI.prop.TEXT, 'Error: ' + r.error)
          this.reply.setProperty(hmUI.prop.TEXT, (r.resposta && r.resposta.texto) || '(no reply)')
          this.tabs.setProperty(hmUI.prop.TEXT, r.abas.map(tabLine).join('\n'))
          getApp()._options.voz().enviarPendentes()
        })
        .catch((e) => this.reply.setProperty(hmUI.prop.TEXT, 'BLE error: ' + ((e && e.message) || e)))
    },
    answer(text, shown) {
      this.request({ method: 'reply', params: { text } }, { timeout: 15000 })
        .then((r) => {
          if (r.error) return showToast({ text: 'Error: ' + r.error })
          new Vibrator().start()
          showToast({ text: 'Sent: ' + shown })
        })
        .catch((e) => showToast({ text: 'BLE error: ' + ((e && e.message) || e) }))
    },
    alertLabel() {
      return getAllAlarms().length ? 'Alert on' : 'Alert off'
    },
    toggleAlert() {
      const active = getAllAlarms()
      if (active.length) active.forEach((id) => cancel(id))
      // REPEAT_MINUTE with period 1 is the shortest interval the alarm API expresses (1 min).
      else set({ url: 'app-service/watch', delay: 60, repeat_type: REPEAT_MINUTE, repeat_period: 1, repeat_duration: 1, store: true })
      this.alertButton.setProperty(hmUI.prop.TEXT, this.alertLabel())
    },
  }),
)
