import * as hmUI from '@zos/ui'
import { create, id, codec } from '@zos/media'
import { statSync, rmSync } from '@zos/fs'
import { BasePage } from '@zeppos/zml/base-page'

const ESTADOS = { gravado: 'Waiting to send', transferindo: 'Sending to the phone...', enviando: 'On the phone, sending to the bridge...' }

// Tap to record, tap to stop; the recording joins the voice queue (shared/voz.js), which sends it
// when the phone and the bridge answer and deletes it only after the bridge's 2xx.
Page(
  BasePage({
    build() {
      this.status = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 40, y: 90, w: 400, h: 140, color: 0xffffff, text_size: 30,
        align_h: hmUI.align.CENTER_H, text_style: hmUI.text_style.WRAP,
        text: 'Tap to talk',
      })
      this.button = hmUI.createWidget(hmUI.widget.BUTTON, {
        x: 120, y: 260, w: 240, h: 120, radius: 60, text_size: 34,
        normal_color: 0x1f4e9c, press_color: 0x555555, text: 'Record',
        click_func: () => (this.recording ? this.stop() : this.record()),
      })
      this.voz = getApp()._options.voz()
      this.parar = this.voz.aoMudar(() => this.mostrarItem())
      this.mostrarFila()
    },
    record() {
      const vaga = this.voz.novaGravacao()
      if (!vaga.ok) return this.show(vaga.motivo + ': nothing is dropped, wait for the phone')
      this.gravacao = vaga
      try {
        this.recorder = this.recorder || create(id.RECORDER)
        this.recorder.setFormat(codec.OPUS, { target_file: 'data://' + vaga.arquivo })
        this.recorder.start()
      } catch (e) {
        return this.show('Recording failed: ' + ((e && e.message) || e))
      }
      this.recording = true
      this.button.setProperty(hmUI.prop.TEXT, 'Stop')
      this.show('Recording...')
    },
    stop() {
      this.recording = false
      this.button.setProperty(hmUI.prop.TEXT, 'Record')
      try {
        this.recorder.stop()
      } catch (e) {
        return this.show('Stop failed: ' + ((e && e.message) || e))
      }
      const { id: vozId, arquivo } = this.gravacao
      const info = statSync({ path: arquivo })
      if (!info || !info.size) {
        rmSync({ path: arquivo })
        return this.show('Empty recording: the microphone captured nothing')
      }
      this.atual = vozId
      this.voz.enfileirar({ id: vozId, arquivo, bytes: info.size })
      this.mostrarItem()
    },
    // State of the last recording; once it leaves the queue it was delivered.
    mostrarItem() {
      if (!this.atual) return this.mostrarFila()
      const item = this.voz.item(this.atual)
      if (!item) return this.show('Sent' + this.contagem())
      if (item.estado === 'falhou') return this.show('Bridge refused: ' + item.ultimoErro)
      const erro = item.ultimoErro ? '\n(' + item.ultimoErro + ', try ' + (item.tentativas + 1) + ')' : ''
      const token = this.voz.pausa() === 'token' ? '\nPaused: check the token' : ''
      this.show(ESTADOS[item.estado] + erro + token + this.contagem())
    },
    mostrarFila() {
      this.show('Tap to talk' + this.contagem())
    },
    contagem() {
      const p = this.voz.pendentes().length
      const f = this.voz.falhados().length
      return (p ? '\n' + p + ' pending' : '') + (f ? '\n' + f + ' failed' : '')
    },
    show(text) {
      this.status.setProperty(hmUI.prop.TEXT, text)
    },
    onDestroy() {
      if (this.parar) this.parar()
      // Reports of the Recorder locking up on the GTR4 when a page leaves without releasing it.
      if (this.recording) this.recorder.stop()
      if (this.recorder && this.recorder.destroy) this.recorder.destroy()
    },
  }),
)
