import * as hmUI from '@zos/ui'
import { push } from '@zos/router'
import { BasePage } from '@zeppos/zml/base-page'

// Entry page: one GET /estado through the side service, and the reply text on screen.
Page(
  BasePage({
    build() {
      this.text = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 60, y: 80, w: 360, h: 220,
        color: 0xffffff, text_size: 30,
        align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: 'Reading /estado...',
      })
      hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 100, y: 320, w: 280, h: 70, radius: 35,
        normal_color: 0x333333, press_color: 0x555555,
        text: 'Agents', text_size: 30,
        click_func: () => push({ url: 'page/index' }),
      })
      this.load()
      getApp()._options.voz()
    },
    load() {
      this.request({ method: 'state' }, { timeout: 15000 })
        .then((r) => {
          this.show(r.error ? 'Error: ' + r.error : (r.resposta && r.resposta.texto) || '(no reply)')
          // The bridge answers again: send the voice notes that waited (also on app open, below).
          if (!r.error) getApp()._options.voz().enviarPendentes()
        })
        .catch((e) => this.show('BLE error: ' + ((e && e.message) || e)))
    },
    show(text) {
      this.text.setProperty(hmUI.prop.TEXT, text)
    },
  }),
)
