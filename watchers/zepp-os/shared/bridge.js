// Pure logic of the bridge contract (no @zos/*), so it runs under node --test and in the side service.
// The wire keeps the bridge's Portuguese routes and fields: /estado, /resposta, /voz, resposta, abas, texto...

const TAB_STATE_ICONS = { ocupada: '◐', esperando: '?', ociosa: '·', alerta: '!' }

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

const VOZ_ID = /^[A-Za-z0-9_-]{1,64}$/

// vozId: the queue item's id, sent as X-Voz-Id so the bridge drops a resend it already delivered.
export function buildRequest(config, route, body, vozId) {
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
    if (vozId !== undefined) {
      if (!VOZ_ID.test(vozId)) throw new Error('invalid voice id: ' + vozId)
      headers['X-Voz-Id'] = vozId
    }
    // ZML's fetch defaults to 10 s; the bridge transcribes before answering (up to 5 min).
    return { url: config.url + '/voz', method: 'POST', headers, body, timeout: 300000 }
  }
  throw new Error('unknown route: ' + route)
}

export function parseState(body) {
  const parsed = typeof body === 'string' ? JSON.parse(body) : body
  if (!parsed || !Array.isArray(parsed.abas)) throw new Error('/estado has no abas')
  const r = parsed.resposta
  const resposta = r && typeof r.texto === 'string' ? { texto: r.texto, quando: String(r.quando ?? '') } : null
  const abas = parsed.abas
    .filter((a) => a && typeof a.nome === 'string')
    .map((a) => ({ id: String(a.id ?? ''), nome: a.nome, estado: String(a.estado ?? '') }))
  return { resposta, abas }
}

export function changed(lastWhen, state) {
  return Boolean(state.resposta && state.resposta.quando && state.resposta.quando !== lastWhen)
}

export function tabLine(tab) {
  return (TAB_STATE_ICONS[tab.estado] || '•') + ' ' + tab.nome + ' ' + tab.estado
}

// notify() action params stay ASCII: nothing guarantees UTF-8 survives in a param.
export function replyFromAction(param) {
  return { sim: 'sim', nao: 'não' }[String(param ?? '').trim()] ?? null
}
