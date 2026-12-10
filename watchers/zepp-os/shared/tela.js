// What the watch screens show, decided without @zos/* so node --test covers it.
// Glyphs stay in what any system font has (? ! … ↑): the T-Rex 3's font is not documented.

export const LIMITE_MS = 60000 // a voice note is 1–2 sentences for the central, and the queue holds 4 MB
export const AVISO_MS = 50000
export const CURTA_MS = 1000

const PERGUNTA = /\(\s*sim\s*\/\s*n[ãa]o\s*\)[\s.!?]*$/i

// The central ends a question that waits for the wrist with "(sim/não)".
export function ehPergunta(texto) {
  return typeof texto === 'string' && PERGUNTA.test(texto)
}

// A question is pending until the watch answers that very reply (same `quando`).
// The bridge's optional `pergunta` wins over reading the text.
export function perguntaPendente(resposta, respondido) {
  if (!resposta) return false
  const pergunta = typeof resposta.pergunta === 'boolean' ? resposta.pergunta : ehPergunta(resposta.texto)
  return pergunta && resposta.quando !== respondido
}

const ORDEM = { esperando: 0, alerta: 1, ocupada: 2 }
const ICONE = { esperando: '?', alerta: '!', ocupada: '…' }

// Only the tabs that matter: waiting for you, then bell, then busy (an unknown state last, never hidden).
export function abasRelevantes(abas, max = 5) {
  const ordem = (a) => (a.estado in ORDEM ? ORDEM[a.estado] : 3)
  const relevantes = abas
    .filter((a) => a.estado !== 'ociosa')
    .sort((a, b) => ordem(a) - ordem(b) || (a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0))
  return {
    visiveis: relevantes.slice(0, max).map((a) => ({ ...a, icone: ICONE[a.estado] || '•' })),
    mais: Math.max(0, relevantes.length - max),
    ociosas: abas.length - relevantes.length,
  }
}

export function linhaAba(aba) {
  const nome = aba.nome.length > 18 ? aba.nome.slice(0, 17) + '…' : aba.nome
  return aba.icone + '  ' + nome
}

// The one line on the home screen: "? 2   ! 1   … 3", or how many sit idle.
export function contagens(abas) {
  if (!abas.length) return 'no tabs'
  const n = (estado) => abas.filter((a) => a.estado === estado).length
  const partes = ['esperando', 'alerta', 'ocupada'].filter((e) => n(e)).map((e) => ICONE[e] + ' ' + n(e))
  return partes.length ? partes.join('   ') : 'all ' + abas.length + ' idle'
}

export function seloFila({ pendentes, falhados, pausa }) {
  const partes = []
  if (pausa) partes.push('paused')
  if (pendentes) partes.push(pendentes + '↑')
  if (falhados) partes.push('!' + falhados)
  return partes.join(' ')
}

// The reply is cut at ~200 characters by the central's hook; 24 is the smallest size the Zepp guide allows.
export function tamanhoFonte(texto) {
  const n = String(texto || '').length
  if (n <= 100) return 32
  if (n <= 150) return 28
  return 24
}

export function fimDaGravacao(ms) {
  if (ms < CURTA_MS) return 'curta'
  if (ms >= LIMITE_MS) return 'limite'
  return 'ok'
}

export const LEITURA_MS = 200
export const TETO_SALVAR_MS = 3000

// After recorder.stop(): is the file finished? The Recorder flushes after stop() returns, so reading
// it at once sent 60 ms of a note several seconds long (0.2.1). Ready once the STOP event came and two
// stat()s taken after it agree on a non-empty size. leituras: [{ em, bytes }], oldest first, one per
// LEITURA_MS; parouEm: Date.now() of the STOP event, or null; inicio: when stop() was called.
export function arquivoPronto({ leituras, parouEm, inicio, agora }) {
  if (agora - inicio >= TETO_SALVAR_MS) return 'estourou'
  if (parouEm === null) return 'esperar'
  const depois = leituras.filter((l) => l.em > parouEm).slice(-2)
  if (depois.length < 2 || !depois[1].bytes) return 'esperar'
  return depois[0].bytes === depois[1].bytes ? 'pronto' : 'esperar'
}

export function tempo(ms) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

// The page passes r.error from the side service, or 'BLE: ...' when the request itself failed.
export function statusDoErro(erro) {
  const texto = String(erro || '')
  if (/^BLE/.test(texto)) return 'no phone'
  if (/HTTP 401\b/.test(texto)) return 'wrong token'
  if (/set the/i.test(texto)) return 'set up in the Zepp app'
  const http = texto.match(/HTTP (\d{3})/)
  if (http) return 'bridge HTTP ' + http[1]
  return 'bridge down'
}
