// Pure logic of the bridge contract (no @zos/*), so it runs under node --test and in the side service.
// The wire keeps the bridge's Portuguese routes and fields: /estado, /resposta, /voz, resposta, abas, texto...
import { isQuestion } from './screens.js'

function clean(value) {
  if (typeof value !== 'string') return ''
  const text = value.trim()
  // The Zepp app's settingsStorage sometimes returns the string JSON-serialised, quotes included.
  if (!/^".*"$/.test(text)) return text
  try {
    return String(JSON.parse(text)).trim()
  } catch (e) {
    return text
  }
}

export function readConfig(getItem) {
  const url = clean(getItem('url'))
  const token = clean(getItem('token'))
  if (!/^https?:\/\/[^\s/]+/.test(url)) return { error: 'Set the bridge URL in the Zepp app' }
  if (!token) return { error: 'Set the token in the Zepp app' }
  return { url: url.replace(/\/+$/, ''), token }
}

export const VOICE_ID = /^[A-Za-z0-9_-]{1,64}$/
// ZML's fetch defaults to 10 s. The bridge only saves the note and types its path into an agent (about
// 1 s plus up to 15 s for remotty send); the rest is uploading ~1.2 MB over a mobile link.
export const VOICE_FETCH_TIMEOUT_MS = 120000

// voiceId: the queue item's id, sent as X-Voz-Id so the bridge drops a resend it already delivered.
export function buildRequest(config, route, body, voiceId) {
  const headers = { Authorization: 'Bearer ' + config.token }
  if (route === 'estado') return { url: config.url + '/estado', method: 'GET', headers }
  if (route === 'resposta') {
    if (body !== 'sim' && body !== 'não') throw new Error('invalid reply: ' + body)
    headers['Content-Type'] = 'application/json'
    return { url: config.url + '/resposta', method: 'POST', headers, body: JSON.stringify({ texto: body }) }
  }
  if (route === 'voz') {
    if (!body || !body.byteLength) throw new Error('empty audio')
    headers['Content-Type'] = 'audio/opus'
    if (voiceId !== undefined) {
      if (!VOICE_ID.test(voiceId)) throw new Error('invalid voice id: ' + voiceId)
      headers['X-Voz-Id'] = voiceId
    }
    return { url: config.url + '/voz', method: 'POST', headers, body, timeout: VOICE_FETCH_TIMEOUT_MS }
  }
  throw new Error('unknown route: ' + route)
}

export function parseState(body) {
  const parsed = typeof body === 'string' ? JSON.parse(body) : body
  if (!parsed || !Array.isArray(parsed.abas)) throw new Error('/estado has no abas')
  const abas = parsed.abas
    .filter((a) => a && typeof a.nome === 'string')
    .map((a) => ({ id: String(a.id ?? ''), nome: a.nome, estado: String(a.estado ?? '') }))
  return { resposta: parseReply(parsed.resposta), abas }
}

// The home screen fits about 200 characters (README checklist item 12); the reference hook cuts there, any
// other bridge may not. An empty reply is no reply: the watch says so instead of a blank centre.
export const REPLY_MAX_CHARS = 200

function parseReply(r) {
  const texto = r && typeof r.texto === 'string' ? r.texto.trim() : ''
  if (!texto) return null
  const resposta = { texto, quando: String(r.quando ?? '') }
  // Optional: the bridge says outright that the reply waits for a yes/no.
  if (typeof r.pergunta === 'boolean') resposta.pergunta = r.pergunta
  const chars = Array.from(texto)
  if (chars.length <= REPLY_MAX_CHARS) return resposta
  // The cut drops a final "(sim/não)": read it from the whole text first.
  if (resposta.pergunta === undefined) resposta.pergunta = isQuestion(texto)
  resposta.texto = chars.slice(0, REPLY_MAX_CHARS - 1).join('') + '…'
  return resposta
}
