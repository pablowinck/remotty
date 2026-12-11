import { BaseSideService } from '@zeppos/zml/base-side'
import { readConfig, buildRequest, parseState } from '../shared/bridge'
import { statusOf } from '../shared/status'
import { createReceiver } from '../shared/packet'
import { errorText } from '../shared/text'

class BridgeError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

// Runs inside the Zepp phone app: the only side with fetch (the watch has no network).
AppSideService(
  BaseSideService({
    async callBridge(route, body, voiceId) {
      const config = readConfig((k) => this.settings.getItem(k))
      if (config.error) throw new Error(config.error)
      const res = await this.fetch(buildRequest(config, route, body, voiceId))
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
        this.saveStatus({ status: e.status, error: errorText(e) })
        throw e
      }
    },

    saveStatus(result) {
      this.settings.setItem('status', JSON.stringify(statusOf(result, Date.now())))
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
        .catch((e) => res(null, { error: errorText(e) }))
    },

    onCall(msg) {
      if (msg && msg.method === 'voice.queue') this.settings.setItem('queue', JSON.stringify(msg.params || {}))
    },

    // The Settings page's "Test connection" writes a fresh value to `test`; a new URL or token is
    // tested at once too, so a bad one shows on the page without a tap.
    onSettingsChange({ key }) {
      if (['test', 'url', 'token'].includes(key)) this.state().catch(() => {})
    },

    // One chunk of a voice note (shared/packet.js createReceiver). The answer says which offset the phone
    // wants next; once it holds the whole note the bridge's verdict follows as voice.result. The notes stay
    // here until the bridge answers 2xx, so a phone offline retries /voz from its copy.
    receiveVoice(packet, res) {
      if (!this.voiceReceiver) {
        this.voiceReceiver = createReceiver({
          post: (id, audio) => this.callBridge('voz', audio, id),
          report: (id, status, error) => this.reportVoice(id, status, error),
        })
      }
      this.voiceReceiver(packet, (answer) => res(null, answer, { dataType: 'json' }))
    },

    reportVoice(id, status, error) {
      this.call({ method: 'voice.result', params: { id, status, error } }).catch(() => {})
    },
  }),
)
