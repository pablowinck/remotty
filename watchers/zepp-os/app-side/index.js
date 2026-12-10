import { BaseSideService } from '@zeppos/zml/base-side'
import { readConfig, buildRequest, parseState } from '../shared/bridge'
import { statusDe } from '../shared/status'
import { abrirVoz } from '../shared/pacote'

class BridgeError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

const mensagem = (e) => String((e && e.message) || e)

// Runs inside the Zepp phone app: the only side with fetch (the watch has no network).
AppSideService(
  BaseSideService({
    async callBridge(route, body, vozId) {
      const config = readConfig((k) => this.settings.getItem(k))
      if (config.error) throw new Error(config.error)
      const res = await this.fetch(buildRequest(config, route, body, vozId))
      if (res.status < 200 || res.status >= 300) throw new BridgeError('bridge HTTP ' + res.status, res.status)
      return res.body
    },

    // Every /estado also feeds the Settings page's live status.
    async state() {
      try {
        const state = parseState(await this.callBridge('estado'))
        this.saveStatus({ abas: state.abas })
        return state
      } catch (e) {
        this.saveStatus({ status: e.status, erro: mensagem(e) })
        throw e
      }
    },

    saveStatus(result) {
      this.settings.setItem('status', JSON.stringify(statusDe(result, Date.now())))
    },

    async handle(req) {
      if (req.method === 'state') return this.state()
      if (req.method === 'reply') {
        await this.callBridge('resposta', req.params && req.params.text)
        return { ok: true }
      }
      return undefined
    },

    onRequest(req, res) {
      if (req instanceof ArrayBuffer) return this.receiveVoice(req, res)
      if (!['state', 'reply'].includes(req.method)) return
      this.handle(req)
        .then((result) => res(null, result))
        .catch((e) => res(null, { error: mensagem(e) }))
    },

    onCall(msg) {
      if (msg && msg.method === 'voice.queue') this.settings.setItem('fila', JSON.stringify(msg.params || {}))
    },

    // The Settings page's "Test connection" writes a fresh value to `testar`.
    onSettingsChange({ key }) {
      if (key === 'testar') this.state().catch(() => {})
    },

    // A voice note from the watch (shared/pacote.js). The answer only says the phone holds the bytes;
    // the bridge's verdict follows as voice.result, so the watch's 120 s request never waits on /voz.
    receiveVoice(pacote, res) {
      let voz
      try {
        voz = abrirVoz(pacote)
      } catch (e) {
        return res(null, { ok: false, error: mensagem(e) }, { dataType: 'json' })
      }
      res(null, { ok: true }, { dataType: 'json' })
      // The watch deletes its copy only on status 2xx: no network here means status 0, a retry later.
      this.callBridge('voz', voz.audio, voz.id)
        .then(() => this.reportVoice(voz.id, 200, null))
        .catch((e) => this.reportVoice(voz.id, e.status || 0, mensagem(e)))
    },

    reportVoice(id, status, error) {
      this.call({ method: 'voice.result', params: { id, status, error } }).catch(() => {})
    },
  }),
)
