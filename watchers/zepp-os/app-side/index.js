import { BaseSideService } from '@zeppos/zml/base-side'
import { readConfig, buildRequest, parseState, changed } from '../shared/bridge'

// Runs inside the Zepp phone app: the only side with fetch (the watch has no network).
AppSideService(
  BaseSideService({
    async callBridge(route, body) {
      const config = readConfig((k) => this.settings.getItem(k))
      if (config.error) throw new Error(config.error)
      const res = await this.fetch(buildRequest(config, route, body))
      if (res.status < 200 || res.status >= 300) throw new Error('bridge HTTP ' + res.status)
      return res.body
    },

    async newState() {
      const state = parseState(await this.callBridge('estado'))
      if (!changed(this.settings.getItem('last_when'), state)) return { fresh: null }
      this.settings.setItem('last_when', state.resposta.quando)
      return { fresh: state }
    },

    async handle(req) {
      if (req.method === 'state') return parseState(await this.callBridge('estado'))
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
        .catch((e) => res(null, { error: String((e && e.message) || e) }))
    },

    onReceivedFile(file) {
      const send = async () => {
        // shortcut: reads the whole .opus into memory; a short voice note fits, long audio would need a stream.
        const audio = await fs.readFile(file.filePath)
        await this.callBridge('voz', audio)
      }
      const onChange = (ev) => {
        const state = (ev && ev.data && ev.data.readyState) || file.readyState
        if (state !== 'transferred' && state !== 'error' && state !== 'canceled') return
        file.off('change', onChange)
        if (state !== 'transferred') return this.reportVoice('transfer ' + state)
        send()
          .then(() => this.reportVoice(null))
          .catch((e) => this.reportVoice(String((e && e.message) || e)))
          .finally(() => fs.removeFile(file.filePath).catch(() => {}))
      }
      file.on('change', onChange)
      onChange()
    },

    reportVoice(error) {
      this.call({ method: 'voice.result', params: { error } }).catch(() => {})
    },
  }),
)
