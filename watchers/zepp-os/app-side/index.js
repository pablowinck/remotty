import { BaseSideService } from '@zeppos/zml/base-side'
import { readConfig, buildRequest, parseState, changed } from '../shared/bridge'
import { statusDe } from '../shared/status'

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

    async newState() {
      const state = await this.state()
      if (!changed(this.settings.getItem('last_when'), state)) return { fresh: null }
      this.settings.setItem('last_when', state.resposta.quando)
      return { fresh: state }
    },

    async handle(req) {
      if (req.method === 'state') return this.state()
      if (req.method === 'state.new') return this.newState()
      if (req.method === 'reply') {
        await this.callBridge('resposta', req.params && req.params.text)
        return { ok: true }
      }
      return undefined
    },

    onRequest(req, res) {
      if (!['state', 'state.new', 'reply'].includes(req.method)) return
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

    onReceivedFile(file) {
      const id = file.params && file.params.id
      const send = async () => {
        // shortcut: reads the whole .opus into memory; a short voice note fits, long audio would need a stream.
        const audio = await fs.readFile(file.filePath)
        await this.callBridge('voz', audio, id)
      }
      const onChange = (ev) => {
        const state = (ev && ev.data && ev.data.readyState) || file.readyState
        if (state !== 'transferred' && state !== 'error' && state !== 'canceled') return
        file.off('change', onChange)
        if (state !== 'transferred') return this.reportVoice(id, 0, 'transfer ' + state)
        // The watch deletes its copy only on status 2xx: no network here means status 0, a retry later.
        send()
          .then(() => this.reportVoice(id, 200, null))
          .catch((e) => this.reportVoice(id, e.status || 0, mensagem(e)))
          .finally(() => fs.removeFile(file.filePath).catch(() => {}))
      }
      file.on('change', onChange)
      onChange()
    },

    reportVoice(id, status, error) {
      this.call({ method: 'voice.result', params: { id, status, error } }).catch(() => {})
    },
  }),
)
