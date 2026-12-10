// Send queue of voice notes recorded on the watch. Pure (no @zos/*): the pages keep the queue in
// localStorage and call these functions; node --test covers every transition.
//
// gravado -> transferindo (binary request to the phone) -> enviando (side service POSTs /voz) -> entregue (2xx):
// the item leaves the queue and only then its file is deleted. Any failure goes back to gravado
// with a backoff; a definitive 4xx goes to falhou; 401 pauses the whole queue until a request works.

export const CAPACIDADE = 20
export const MAX_BYTES = 4 * 1024 * 1024
export const PRESO_MS = 6 * 60 * 1000 // longer than the side service's fetch timeout for /voz
const EM_TRANSITO = ['transferindo', 'enviando']
// 4xx the bridge may lift by itself (timeout, a duplicate still being processed, rate limit).
const TRANSITORIOS = [408, 409, 429]

export function vazia() {
  return { itens: [], pausa: null }
}

// localStorage may hand back the JSON string, an object or nothing.
export function ler(valor) {
  let fila = valor
  if (typeof valor === 'string') {
    try {
      fila = JSON.parse(valor)
    } catch (e) {
      return vazia()
    }
  }
  if (!fila || !Array.isArray(fila.itens)) return vazia()
  return { itens: fila.itens, pausa: fila.pausa || null }
}

export function podeGravar(fila) {
  if (fila.itens.length >= CAPACIDADE) return { ok: false, motivo: 'Queue full (' + CAPACIDADE + ')' }
  const bytes = fila.itens.reduce((soma, i) => soma + (i.bytes || 0), 0)
  if (bytes >= MAX_BYTES) return { ok: false, motivo: 'Queue full (' + Math.round(bytes / 1024) + ' KB)' }
  return { ok: true }
}

// aviso: something the page noticed while saving (the file not settling in time), shown as the last error.
export function adicionar(fila, { id, arquivo, bytes, aviso }, agora) {
  const item = { id, arquivo, bytes, criado: agora, estado: 'gravado', tentativas: 0, ultimoErro: aviso || null }
  return { ...fila, itens: [...fila.itens, item] }
}

// One send at a time, in recording order: the oldest gravado item waits out its backoff
// instead of letting a newer one jump ahead.
export function proximo(fila, agora) {
  if (fila.pausa) return null
  if (fila.itens.some((i) => EM_TRANSITO.includes(i.estado))) return null
  const item = fila.itens.find((i) => i.estado === 'gravado')
  if (!item || (item.proximaEm || 0) > agora) return null
  return item
}

export function atraso(tentativas) {
  return Math.min(5000 * 2 ** Math.max(tentativas - 1, 0), 5 * 60 * 1000)
}

export function classificar(status) {
  if (status >= 200 && status < 300) return 'entregue'
  if (status === 401) return 'token'
  if (status >= 400 && status < 500 && !TRANSITORIOS.includes(status)) return 'falhou'
  return 'tentar'
}

function mudar(fila, id, mudanca) {
  return { ...fila, itens: fila.itens.map((i) => (i.id === id ? { ...i, ...mudanca } : i)) }
}

function deVolta(item, erro, agora) {
  const tentativas = item.tentativas + 1
  return { estado: 'gravado', tentativas, ultimoErro: erro, proximaEm: agora + atraso(tentativas), desde: null }
}

// evento: { tipo: 'transferindo' | 'transferido' | 'falha', erro? } or { tipo: 'resposta', status, erro? }.
// Returns the new queue and the file to delete (only on a 2xx from the bridge).
export function transicao(fila, id, evento, agora) {
  const item = fila.itens.find((i) => i.id === id)
  const nada = { fila, apagar: null }
  if (!item) return nada
  if (evento.tipo === 'transferindo') {
    if (item.estado !== 'gravado') return nada
    return { fila: mudar(fila, id, { estado: 'transferindo', desde: agora }), apagar: null }
  }
  if (!EM_TRANSITO.includes(item.estado)) return nada // a late or repeated event
  if (evento.tipo === 'transferido') {
    if (item.estado !== 'transferindo') return nada
    return { fila: mudar(fila, id, { estado: 'enviando', desde: agora }), apagar: null }
  }
  if (evento.tipo === 'falha') return { fila: mudar(fila, id, deVolta(item, evento.erro || 'failed', agora)), apagar: null }
  if (evento.tipo !== 'resposta') return nada
  const destino = classificar(evento.status)
  if (destino === 'entregue') return { fila: { ...fila, itens: fila.itens.filter((i) => i.id !== id) }, apagar: item.arquivo }
  const erro = evento.erro || 'HTTP ' + evento.status
  if (destino === 'falhou') return { fila: mudar(fila, id, { estado: 'falhou', ultimoErro: erro, desde: null }), apagar: null }
  const voltou = mudar(fila, id, deVolta(item, erro, agora))
  return { fila: destino === 'token' ? { ...voltou, pausa: 'token' } : voltou, apagar: null }
}

// An item in transit since before `limite` lost its answer (app closed, side service gone):
// back to gravado. On app start pass Infinity; the bridge's X-Voz-Id makes the resend safe.
export function soltarPresos(fila, limite, agora) {
  const itens = fila.itens.map((i) =>
    EM_TRANSITO.includes(i.estado) && (i.desde || 0) <= limite ? { ...i, ...deVolta(i, 'no answer', agora) } : i,
  )
  return { ...fila, itens }
}

// On app start. transferindo means the watch itself was sending when the app died; a clean exit
// (App onDestroy) turns it back into gravado first, so only a crash or a reboot leaves it here.
// Never resend by itself after that: if the transport kills the watch, an automatic resend is a
// reboot loop. The note waits as falhou and the whole queue pauses (or each pending note would
// cost one reboot) until the queue screen's retry. enviando was on the phone: resend it later.
export const CRASH = 'crashed while sending'
export function aoAbrir(fila, agora) {
  const caiu = fila.itens.some((i) => i.estado === 'transferindo')
  const itens = fila.itens.map((i) => (i.estado === 'transferindo' ? { ...i, estado: 'falhou', ultimoErro: CRASH, desde: null } : i))
  return soltarPresos({ itens, pausa: caiu ? 'crash' : fila.pausa }, Infinity, agora)
}

// The queue screen's retry (hold SELECT): failed notes go back to the queue, at once, pause lifted.
export function reenviarFalhados(fila) {
  return { pausa: null, itens: fila.itens.map((i) => (i.estado === 'falhou' ? { ...i, estado: 'gravado', proximaEm: 0 } : i)) }
}

// "Send pending" and a working /estado: lift the 401 pause and the backoff wait. A crash pause
// stays: a working bridge says nothing about the watch's own transport.
export function retomar(fila) {
  return { pausa: fila.pausa === 'crash' ? 'crash' : null, itens: fila.itens.map((i) => (i.estado === 'gravado' ? { ...i, proximaEm: 0 } : i)) }
}

export function limparFalhados(fila) {
  const falhados = fila.itens.filter((i) => i.estado === 'falhou')
  // Clearing is an explicit action too: it lifts a crash pause, never the token one.
  const pausa = fila.pausa === 'crash' ? null : fila.pausa
  return { fila: { pausa, itens: fila.itens.filter((i) => i.estado !== 'falhou') }, apagar: falhados.map((i) => i.arquivo) }
}

// Milliseconds until the queue needs another look (backoff over, or an item stuck in transit), or null.
export function proximaEspera(fila, agora) {
  if (fila.pausa) return null
  const transito = fila.itens.find((i) => EM_TRANSITO.includes(i.estado))
  if (transito) return Math.max((transito.desde || 0) + PRESO_MS - agora, 0)
  const item = fila.itens.find((i) => i.estado === 'gravado')
  return item ? Math.max((item.proximaEm || 0) - agora, 0) : null
}

export function resumo(fila) {
  const falhados = fila.itens.filter((i) => i.estado === 'falhou').length
  return { pendentes: fila.itens.length - falhados, falhados, pausa: fila.pausa }
}

export function novoId(agora, aleatorio) {
  return agora.toString(36) + '-' + Math.floor(aleatorio * 36 ** 6).toString(36)
}
