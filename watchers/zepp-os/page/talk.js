import * as hmUI from '@zos/ui'
import { back } from '@zos/router'
import { create, id, codec } from '@zos/media'
import { statSync, rmSync } from '@zos/fs'
import { KEY_SELECT, KEY_BACK, KEY_EVENT_CLICK } from '@zos/interaction'
import { setPageBrightTime, pauseDropWristScreenOff, pausePalmScreenOff, resetDropWristScreenOff, resetPalmScreenOff } from '@zos/display'
import { VIBRATOR_SCENE_SHORT_STRONG, VIBRATOR_SCENE_SHORT_MIDDLE, VIBRATOR_SCENE_DURATION, VIBRATOR_SCENE_NOTIFICATION, VIBRATOR_SCENE_STRONG_REMINDER } from '@zos/sensor'
import { BasePage } from '@zeppos/zml/base-page'
import { LIMITE_MS, AVISO_MS, fimDaGravacao, tempo } from '../shared/tela'
import { COR, texto, telaToda, arco } from '../shared/ui'

const app = () => getApp()._options
const ACESA_MS = LIMITE_MS + 5000

// Opened by a tap: it records at once. A tap or SELECT stops and queues it (shared/voz.js sends it);
// BACK throws it away. A ring fills over the 60 s limit, amber for the last 10 s.
Page(
  BasePage({
    build() {
      telaToda(0, () => this.parar())
      arco(0, 0, 360, COR.aro, 12)
      this.anel = arco(0, 270, 270, COR.vermelho, 12)
      this.titulo = texto(90, 120, 300, 40, 28, COR.vermelho, '● recording')
      this.relogio = texto(140, 170, 200, 90, 72, COR.branco, '0:00')
      this.dica = texto(90, 280, 300, 80, 24, COR.cinza, 'tap: send\nBACK: discard')
      this.soltarTeclas = app().teclas((key, ev) => this.tecla(key, ev))
      this.gravar()
    },

    gravar() {
      this.voz = app().voz()
      const vaga = this.voz.novaGravacao()
      if (!vaga.ok) return this.erro(vaga.motivo + '\nnothing is dropped')
      try {
        this.recorder = create(id.RECORDER)
        this.recorder.setFormat(codec.OPUS, { target_file: 'data://' + vaga.arquivo })
        this.recorder.start()
      } catch (e) {
        return this.erro('recording failed\n' + ((e && e.message) || e))
      }
      this.gravacao = vaga
      this.inicio = Date.now()
      this.manterAcesa()
      app().vibrar(VIBRATOR_SCENE_SHORT_STRONG)
      this.timer = setInterval(() => this.andar(), 250)
    },

    // The wrist drops while you talk: keep the screen on for the whole recording.
    manterAcesa() {
      try {
        setPageBrightTime({ brightTime: ACESA_MS })
        pauseDropWristScreenOff({ duration: ACESA_MS })
        pausePalmScreenOff({ duration: ACESA_MS })
      } catch (e) {
        // the recording goes on with the screen off
      }
    },

    andar() {
      const ms = Date.now() - this.inicio
      if (fimDaGravacao(ms) === 'limite') return this.parar()
      const fim = ms >= AVISO_MS
      if (fim && !this.avisado) {
        this.avisado = true
        app().vibrar(VIBRATOR_SCENE_SHORT_MIDDLE)
        this.anel.setProperty(hmUI.prop.COLOR, COR.ambar)
        this.relogio.setProperty(hmUI.prop.COLOR, COR.ambar)
      }
      this.anel.setProperty(hmUI.prop.END_ANGLE, 270 + Math.round((360 * ms) / LIMITE_MS))
      this.relogio.setProperty(hmUI.prop.TEXT, tempo(ms))
    },

    tecla(key, ev) {
      if (ev !== KEY_EVENT_CLICK) return false
      if (key === KEY_SELECT) {
        this.parar()
        return true
      }
      // The system's own BACK leaves the page: calling back() too could pop the home screen as well,
      // where a JS app may not intercept the click (README, "Limits").
      if (key === KEY_BACK) this.descartar()
      return false
    },

    // Stop and queue; under 1 s it was a stray tap, thrown away.
    parar() {
      if (!this.gravacao) return back()
      const ms = Date.now() - this.inicio
      const { id: vozId, arquivo } = this.fechar()
      if (fimDaGravacao(ms) === 'curta') return this.jogarFora(arquivo, VIBRATOR_SCENE_DURATION)
      const info = statSync({ path: arquivo })
      if (!info || !info.size) return this.jogarFora(arquivo, VIBRATOR_SCENE_STRONG_REMINDER)
      this.voz.enfileirar({ id: vozId, arquivo, bytes: info.size })
      app().vibrar(VIBRATOR_SCENE_NOTIFICATION)
      back()
    },

    descartar() {
      if (!this.gravacao) return
      const { arquivo } = this.fechar()
      apagar(arquivo)
      app().vibrar(VIBRATOR_SCENE_DURATION)
    },

    jogarFora(arquivo, vibracao) {
      apagar(arquivo)
      app().vibrar(vibracao)
      back()
    },

    // Stops the recorder and the screen-on; returns the recording, which this page no longer holds.
    fechar() {
      const gravacao = this.gravacao
      this.gravacao = null
      if (this.timer) clearInterval(this.timer)
      this.timer = null
      try {
        this.recorder.stop()
      } catch (e) {
        // the file is checked by size next
      }
      try {
        resetDropWristScreenOff()
        resetPalmScreenOff()
      } catch (e) {
        // page destruction resets the bright time anyway
      }
      return gravacao
    },

    erro(mensagem) {
      app().vibrar(VIBRATOR_SCENE_STRONG_REMINDER)
      this.titulo.setProperty(hmUI.prop.TEXT, '')
      this.relogio.setProperty(hmUI.prop.TEXT, '')
      this.dica.setProperty(hmUI.prop.TEXT, mensagem + '\n\ntap to go back')
    },

    onDestroy() {
      // Left without a stop (system BACK, swipe): nothing half-recorded joins the queue.
      this.descartar()
      if (this.soltarTeclas) this.soltarTeclas()
      // Reports of the Recorder locking up on the GTR4 when a page leaves without releasing it.
      if (this.recorder && this.recorder.destroy) this.recorder.destroy()
    },
  }),
)

function apagar(arquivo) {
  try {
    rmSync({ path: arquivo })
  } catch (e) {
    // an orphan file only costs space
  }
}
