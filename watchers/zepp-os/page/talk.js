import * as hmUI from '@zos/ui'
import { back } from '@zos/router'
import { create, id, codec } from '@zos/media'
import { statSync, rmSync } from '@zos/fs'
import { KEY_SELECT, KEY_BACK, KEY_EVENT_CLICK } from '@zos/interaction'
import { setPageBrightTime, pauseDropWristScreenOff, pausePalmScreenOff, resetDropWristScreenOff, resetPalmScreenOff } from '@zos/display'
import { BasePage } from '@zeppos/zml/base-page'
import { LIMITE_MS, AVISO_MS, LEITURA_MS, fimDaGravacao, arquivoPronto, tempo } from '../shared/tela'
import { COR, texto, telaToda, arco } from '../shared/ui'

const app = () => getApp()._options
const ACESA_MS = LIMITE_MS + 5000

// Opened by a tap: it records at once. A tap or SELECT stops it, waits for the file to be saved and
// queues it (shared/voz.js sends it); BACK throws it away, also while saving. A ring fills over the 60 s limit, amber for the last 10 s.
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
      // Held before start(): a START that reports false may come before start() returns.
      this.gravacao = vaga
      try {
        this.recorder = create(id.RECORDER)
        this.ouvir()
        this.recorder.setFormat(codec.OPUS, { target_file: 'data://' + vaga.arquivo })
        this.recorder.start()
      } catch (e) {
        this.gravacao = null
        return this.erro('recording failed\n' + ((e && e.message) || e))
      }
      if (!this.gravacao) return
      this.inicio = Date.now()
      this.manterAcesa()
      app().vibrar('SHORT_STRONG')
      this.timer = setInterval(() => this.andar(), 250)
    },

    // In its own try: without the STOP event the save still ends at the 3 s cap, so recording goes on.
    ouvir() {
      this.parouEm = null
      try {
        this.recorder.addEventListener(this.recorder.event.START, (ok) => this.aoComecar(ok))
        this.recorder.addEventListener(this.recorder.event.STOP, () => (this.parouEm = Date.now()))
      } catch (e) {
        // parouEm stays null: arquivoPronto waits out the cap
      }
    },

    // START reports a boolean; undefined says nothing, false means the microphone never started.
    aoComecar(ok) {
      if (ok !== false || !this.gravacao) return
      apagar(this.fechar().arquivo)
      this.erro('microphone did not start')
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
        app().vibrar('SHORT_MIDDLE')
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

    // Stop, wait for the file, queue; under 1 s it was a stray tap, thrown away. Taps while saving do nothing.
    parar() {
      if (this.salvando) return
      if (!this.gravacao) return back()
      const ms = Date.now() - this.inicio
      const gravacao = this.fechar()
      if (fimDaGravacao(ms) === 'curta') return this.jogarFora(gravacao.arquivo, 'DURATION')
      this.salvando = gravacao
      this.leituras = []
      this.parouAs = Date.now()
      this.titulo.setProperty(hmUI.prop.TEXT, 'saving…')
      this.titulo.setProperty(hmUI.prop.COLOR, COR.cinza)
      this.dica.setProperty(hmUI.prop.TEXT, 'BACK: discard')
      this.timer = setInterval(() => this.conferir(), LEITURA_MS)
    },

    // The Recorder writes the file after stop() returns: queue it only once arquivoPronto says so.
    conferir() {
      const agora = Date.now()
      this.leituras.push({ em: agora, bytes: tamanho(this.salvando.arquivo) })
      const r = arquivoPronto({ leituras: this.leituras, parouEm: this.parouEm, inicio: this.parouAs, agora })
      if (r === 'esperar') return
      const { id: vozId, arquivo } = this.salvando
      this.pararSalvar()
      const bytes = this.leituras[this.leituras.length - 1].bytes
      if (!bytes) return this.jogarFora(arquivo, 'STRONG_REMINDER')
      const aviso = r === 'estourou' ? (this.parouEm === null ? 'no STOP event in 3 s' : 'file still growing at 3 s') : undefined
      this.voz.enfileirar({ id: vozId, arquivo, bytes, aviso })
      app().vibrar('NOTIFICATION')
      back()
    },

    pararSalvar() {
      if (this.timer) clearInterval(this.timer)
      this.timer = null
      this.salvando = null
    },

    descartar() {
      const gravacao = this.gravacao ? this.fechar() : this.salvando
      if (!gravacao) return
      this.pararSalvar()
      apagar(gravacao.arquivo)
      app().vibrar('DURATION')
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
        // the file is checked by size next, up to the 3 s cap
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
      app().vibrar('STRONG_REMINDER')
      this.titulo.setProperty(hmUI.prop.TEXT, '')
      this.relogio.setProperty(hmUI.prop.TEXT, '')
      this.dica.setProperty(hmUI.prop.TEXT, mensagem + '\n\ntap to go back')
    },

    // No pararVibracao() here: "queued" and "discarded" vibrate right before the page goes, and
    // app.js stops every pulse on its own timer anyway.
    onDestroy() {
      // Left without a stop (system BACK, swipe): nothing half-recorded joins the queue.
      this.descartar()
      if (this.soltarTeclas) this.soltarTeclas()
      // Reports of the Recorder locking up on the GTR4 when a page leaves without releasing it.
      if (this.recorder && this.recorder.destroy) this.recorder.destroy()
    },
  }),
)

function tamanho(arquivo) {
  try {
    const info = statSync({ path: arquivo })
    return (info && info.size) || 0
  } catch (e) {
    return 0
  }
}

function apagar(arquivo) {
  try {
    rmSync({ path: arquivo })
  } catch (e) {
    // an orphan file only costs space
  }
}
