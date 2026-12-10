import * as hmUI from '@zos/ui'
import { push } from '@zos/router'
import { setScrollMode, getSwiperIndex, SCROLL_MODE_SWIPER } from '@zos/page'
import { KEY_UP, KEY_DOWN, KEY_SELECT, KEY_EVENT_CLICK, KEY_EVENT_LONG_PRESS } from '@zos/interaction'
import { cancel, getAllAlarms } from '@zos/alarm'
import { LocalStorage } from '@zos/storage'
import { BasePage } from '@zeppos/zml/base-page'
import { perguntaPendente, abasRelevantes, linhaAba, contagens, seloFila, tamanhoFonte, statusDoErro } from '../shared/tela'
import { haQuanto } from '../shared/status'
import { VERSAO } from '../shared/versao'
import { COR, texto, telaToda, arco, mudar, visivel, nomeTecla } from '../shared/ui'

const LINHAS = 5
const COR_ABA = { esperando: COR.ambar, alerta: COR.vermelho }
const DICA_FALHOU = 'hold SELECT: send again\nhold DOWN: clear'
const app = () => getApp()._options

// Three screens in a vertical swiper: home (reply), tabs, queue. A tap anywhere records;
// UP/DOWN keep the system's paging; holding UP/DOWN answers yes/no while a question waits.
Page(
  BasePage({
    build() {
      this.guardado = new LocalStorage()
      this.voz = app().voz()
      // The watch no longer alerts by itself (the phone's notification vibrates it): drop old alarms.
      getAllAlarms().forEach((id) => cancel(id))
      setScrollMode({ mode: SCROLL_MODE_SWIPER, options: { height: 480, count: 3 } })
      this.montarInicio(0)
      this.montarAbas(480)
      this.montarFila(960)
      this.soltarTeclas = app().teclas((key, ev) => this.tecla(key, ev))
      this.pararFila = this.voz.aoMudar(() => this.mostrarFila())
      this.ultimo = this.ler('ultimo-estado')
      this.desenhar()
      this.atualizar()
      this.timer = setInterval(() => this.atualizar(), 30000)
    },

    montarInicio(y) {
      telaToda(y, () => this.falar())
      this.status = texto(100, y + 30, 280, 34, 24, COR.cinza, 'reading...')
      this.arcoSim = arco(y, 195, 225, COR.ambar)
      this.arcoNao = arco(y, 135, 165, COR.cinza)
      // Just "yes"/"no" by the arc: the hint must fit left of the reply on a round edge.
      this.dicaSim = texto(40, y + 112, 70, 34, 24, COR.ambar, 'yes')
      this.dicaNao = texto(40, y + 330, 70, 34, 24, COR.cinza, 'no')
      this.resposta = texto(60, y + 80, 360, 260, 32, COR.branco, '')
      this.contas = texto(90, y + 350, 300, 36, 28, COR.branco, '')
      texto(160, y + 400, 160, 32, 24, COR.vermelho, '● talk')
    },

    montarAbas(y) {
      telaToda(y, () => this.falar())
      texto(140, y + 34, 200, 34, 24, COR.cinza, 'tabs')
      this.linhas = []
      for (let i = 0; i < LINHAS; i++) this.linhas.push(texto(60, y + 84 + i * 56, 360, 52, 28, COR.branco, '', { align_h: hmUI.align.LEFT }))
      this.rodapeAbas = texto(80, y + 376, 320, 34, 24, COR.cinza, '')
    },

    montarFila(y) {
      telaToda(y, () => this.falar())
      texto(140, y + 34, 200, 34, 24, COR.cinza, 'queue')
      this.filaPendentes = texto(60, y + 100, 360, 44, 32, COR.branco, '')
      this.filaFalhados = texto(60, y + 150, 360, 44, 32, COR.vermelho, '')
      this.filaErro = texto(60, y + 205, 360, 60, 24, COR.cinza, '')
      this.filaStatus = texto(60, y + 270, 360, 32, 24, COR.cinza, '')
      this.filaTecla = texto(60, y + 310, 360, 32, 24, COR.cinza, 'keys: press one')
      this.arcoLimpar = arco(y, 315, 345, COR.vermelho)
      this.dicaLimpar = texto(80, y + 350, 320, 60, 24, COR.cinza, DICA_FALHOU)
      texto(190, y + 420, 100, 28, 20, COR.cinza, 'v' + VERSAO)
    },

    atualizar() {
      this.request({ method: 'state' }, { timeout: 15000 })
        .then((r) => (r.error ? this.falhou(r.error) : this.chegou(r)))
        .catch((e) => this.falhou('BLE: ' + ((e && e.message) || e)))
    },

    chegou(estado) {
      this.ultimo = estado
      this.erro = null
      this.guardado.setItem('ultimo-estado', JSON.stringify(estado))
      this.desenhar()
      // The bridge answers again: send the voice notes that waited.
      this.voz.enviarPendentes()
    },

    // The last reply stays on screen, greyed: an error never replaces it.
    falhou(erro) {
      this.erro = erro
      this.desenhar()
    },

    desenhar() {
      const estado = this.ultimo || { resposta: null, abas: [] }
      this.mostrarResposta(estado.resposta)
      this.mostrarAbas(estado.abas)
      this.mostrarFila()
    },

    // LocalStorage hands back what it holds or a string, depending on the firmware: keep JSON.
    ler(chave) {
      try {
        const valor = this.guardado.getItem(chave, null)
        return typeof valor === 'string' ? JSON.parse(valor) : valor
      } catch (e) {
        return null
      }
    },

    pendente() {
      return Boolean(this.ultimo) && perguntaPendente(this.ultimo.resposta, this.ler('respondido'))
    },

    mostrarResposta(resposta) {
      const pergunta = !this.erro && this.pendente()
      const corpo = resposta ? resposta.texto : this.ultimo ? '(no reply yet)' : ''
      const cor = this.erro ? COR.cinza : pergunta ? COR.ambar : COR.branco
      const caixa = pergunta ? { x: 115, w: 310 } : { x: 60, w: 360 }
      mudar(this.resposta, { ...caixa, y: 80, h: 260, text: corpo, color: cor, text_size: tamanhoFonte(corpo) })
      ;[this.arcoSim, this.arcoNao, this.dicaSim, this.dicaNao].forEach((w) => visivel(w, pergunta))
      this.mostrarStatus()
    },

    mostrarStatus() {
      const quando = this.ultimo && this.ultimo.resposta ? haQuanto(this.ultimo.resposta.quando, Date.now()) : ''
      const linha = this.erro ? statusDoErro(this.erro) : quando
      const selo = seloFila({ pendentes: this.voz.pendentes().length, falhados: this.voz.falhados().length, pausa: this.voz.pausa() })
      this.status.setProperty(hmUI.prop.TEXT, [this.aviso || linha, selo].filter(Boolean).join('   '))
      this.status.setProperty(hmUI.prop.COLOR, this.aviso ? COR.verde : this.erro ? COR.vermelho : COR.cinza)
    },

    mostrarAbas(abas) {
      this.contas.setProperty(hmUI.prop.TEXT, this.ultimo ? contagens(abas) : '')
      const r = abasRelevantes(abas, LINHAS)
      this.linhas.forEach((linha, i) => {
        const aba = r.visiveis[i]
        linha.setProperty(hmUI.prop.TEXT, aba ? linhaAba(aba) : '')
        if (aba) linha.setProperty(hmUI.prop.COLOR, COR_ABA[aba.estado] || COR.branco)
      })
      const vazio = !r.visiveis.length && this.ultimo
      if (vazio) mudar(this.linhas[1], { text: 'nobody needs you', color: COR.cinza })
      const partes = [r.mais ? '+' + r.mais : '', r.ociosas ? r.ociosas + ' idle' : ''].filter(Boolean)
      this.rodapeAbas.setProperty(hmUI.prop.TEXT, partes.join(' · '))
    },

    mostrarFila() {
      const p = this.voz.pendentes().length
      const falhados = this.voz.falhados()
      if (this.antes && p < this.antes.p && falhados.length === this.antes.f) this.piscar('sent')
      this.antes = { p, f: falhados.length }
      this.filaPendentes.setProperty(hmUI.prop.TEXT, p ? p + '↑ pending' : falhados.length ? '' : 'queue empty')
      this.filaFalhados.setProperty(hmUI.prop.TEXT, falhados.length ? falhados.length + '! failed' : '')
      const ultimo = falhados.length ? falhados[falhados.length - 1].ultimoErro : this.voz.pendentes().map((i) => i.ultimoErro).filter(Boolean).pop()
      const motivo = { token: 'paused: wrong token, fix it in the Zepp app', crash: 'paused: the app died sending' }[this.voz.pausa()]
      this.filaErro.setProperty(hmUI.prop.TEXT, motivo || (ultimo ? 'last error: ' + ultimo : ''))
      this.filaStatus.setProperty(hmUI.prop.TEXT, this.erro ? statusDoErro(this.erro) : this.ultimo ? 'bridge ok' : '')
      visivel(this.arcoLimpar, falhados.length > 0)
      visivel(this.dicaLimpar, falhados.length > 0)
      this.mostrarStatus()
    },

    // Green "sent" in the status line for 2 s, the only place green appears.
    piscar(texto) {
      this.aviso = texto
      if (this.timerAviso) clearTimeout(this.timerAviso)
      this.timerAviso = setTimeout(() => {
        this.aviso = null
        this.mostrarStatus()
      }, 2000)
    },

    falar() {
      push({ url: 'page/talk' })
    },

    tecla(key, ev) {
      this.registrar(nomeTecla(key, ev))
      if (key === KEY_SELECT && ev === KEY_EVENT_CLICK) {
        this.falar()
        return true
      }
      const naFila = ev === KEY_EVENT_LONG_PRESS && getSwiperIndex() === 2
      if (naFila && key === KEY_SELECT) return this.reenviar()
      if (ev !== KEY_EVENT_LONG_PRESS) return false
      if (naFila && key === KEY_DOWN && !this.pendente()) return this.limpar()
      if (!this.pendente()) return false
      if (key === KEY_UP) return this.responder('sim')
      if (key === KEY_DOWN) return this.responder('não')
      return false
    },

    // The last three key events on the queue screen: PRESS, LONG, RELEASE tell how the watch reports a hold.
    registrar(nome) {
      this.teclas = [...(this.teclas || []), nome].slice(-3)
      this.filaTecla.setProperty(hmUI.prop.TEXT, 'keys: ' + this.teclas.join(', '))
    },

    // The only way a failed note is sent again: a note that crashed the app mid-send never resends by itself.
    reenviar() {
      if (!this.voz.falhados().length) return false
      app().vibrar('NOTIFICATION')
      this.voz.reenviarFalhados()
      return true
    },

    // Two holds within 5 s clear the failed notes: the first one only vibrates and asks.
    limpar() {
      if (!this.voz.falhados().length) return false
      const agora = Date.now()
      if (!this.armado || agora - this.armado > 5000) {
        this.armado = agora
        app().vibrar('SHORT_STRONG')
        this.dicaLimpar.setProperty(hmUI.prop.TEXT, 'hold again to clear')
        return true
      }
      this.armado = null
      this.voz.limparFalhados()
      this.dicaLimpar.setProperty(hmUI.prop.TEXT, DICA_FALHOU)
      app().vibrar('NOTIFICATION')
      return true
    },

    // The wire words stay Portuguese: they are what POST /resposta types into the agent.
    responder(texto) {
      const quando = this.ultimo.resposta.quando
      app().vibrar('SHORT_STRONG')
      this.request({ method: 'reply', params: { text: texto } }, { timeout: 15000 })
        .then((r) => {
          if (r.error) return this.recusado(r.error)
          this.guardado.setItem('respondido', JSON.stringify(quando))
          app().vibrar('NOTIFICATION')
          this.piscar(texto === 'sim' ? 'yes sent' : 'no sent')
          this.desenhar()
        })
        .catch((e) => this.recusado('BLE: ' + ((e && e.message) || e)))
      return true
    },

    recusado(erro) {
      app().vibrar('STRONG_REMINDER')
      this.falhou(erro)
    },

    onDestroy() {
      if (this.soltarTeclas) this.soltarTeclas()
      if (this.pararFila) this.pararFila()
      if (this.timer) clearInterval(this.timer)
      if (this.timerAviso) clearTimeout(this.timerAviso)
      // home is the bottom page: leaving it leaves the app, and no vibration may outlive it.
      app().pararVibracao()
    },
  }),
)
