// What the Settings page shows about the bridge and the voice queue. Pure, for node --test.
// The side service stores `status` after every /estado and `fila` when the watch reports its queue,
// both as JSON strings in settingsStorage (the only channel the Settings App reads).

const VERDE = '#1b7f3a'
const VERMELHO = '#c0392b'
const CINZA = '#888888'

// After GET /estado: ok with the tab count, or why it failed.
export function statusDe({ abas, status, erro }, agora) {
  if (Array.isArray(abas)) return { ok: true, mensagem: 'OK, ' + abas.length + ' tabs', quando: agora }
  return { ok: false, mensagem: motivo(status, erro), quando: agora }
}

function motivo(status, erro) {
  if (status === 401) return 'HTTP 401: wrong token'
  if (status) return 'HTTP ' + status
  const texto = String(erro || '')
  if (/set the/i.test(texto)) return texto
  return texto ? 'No network: ' + texto : 'No network'
}

// quando: ms, or the bridge's ISO `quando`; an unreadable one shows nothing.
export function haQuanto(quando, agora) {
  const t = typeof quando === 'string' ? Date.parse(quando) : quando
  if (!Number.isFinite(t)) return ''
  const s = Math.max(0, Math.floor((agora - t) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return Math.floor(s / 60) + ' min ago'
  if (s < 86400) return Math.floor(s / 3600) + ' h ago'
  return Math.floor(s / 86400) + ' d ago'
}

function json(valor) {
  if (!valor) return null
  try {
    return typeof valor === 'string' ? JSON.parse(valor) : valor
  } catch (e) {
    return null
  }
}

export function linhaStatus(valor, agora) {
  const s = json(valor)
  if (!s || typeof s.mensagem !== 'string') return { texto: 'Not tested yet', cor: CINZA }
  return { texto: s.mensagem + ' (' + haQuanto(Number(s.quando) || 0, agora) + ')', cor: s.ok ? VERDE : VERMELHO }
}

export function linhaFila(valor) {
  const f = json(valor)
  if (!f || typeof f.pendentes !== 'number') return null
  const partes = [f.pendentes + ' voice notes pending']
  if (f.falhados) partes.push(f.falhados + ' failed')
  if (f.pausa === 'token') partes.push('paused: wrong token')
  return { texto: partes.join(' / '), cor: f.falhados || f.pausa ? VERMELHO : f.pendentes ? CINZA : VERDE }
}
