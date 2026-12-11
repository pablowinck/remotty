// What the watch screens show, decided without @zos/* so node --test covers it. Text goes through `t`,
// the page's getText (shared/text.js identity in tests); catalog keys are the English text.
// Glyphs stay in what any system font has (ASCII, Latin-1, … ↑): the T-Rex 3's font is not documented.
// test/i18n.test.mjs holds every catalog to that.
import { fill, identity } from './text.js'

const QUESTION = /\(\s*sim\s*\/\s*n[ãa]o\s*\)[\s.!?]*$/i

// The central ends a question that waits for the wrist with "(sim/não)".
export function isQuestion(text) {
  return typeof text === 'string' && QUESTION.test(text)
}

// A question is pending until the watch answers that very reply (same `quando`).
// The bridge's optional `pergunta` wins over reading the text.
export function questionPending(reply, answered) {
  if (!reply) return false
  const question = typeof reply.pergunta === 'boolean' ? reply.pergunta : isQuestion(reply.texto)
  return question && reply.quando !== answered
}

const ORDER = { esperando: 0, alerta: 1, ocupada: 2 }
const ICON = { esperando: '?', alerta: '!', ocupada: '…' }

// Only the tabs that matter: waiting for you, then bell, then busy (an unknown state last, never hidden).
export function relevantTabs(tabs, max = 5) {
  const order = (a) => (a.estado in ORDER ? ORDER[a.estado] : 3)
  const relevant = tabs
    .filter((a) => a.estado !== 'ociosa')
    .sort((a, b) => order(a) - order(b) || (a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0))
  return {
    shown: relevant.slice(0, max).map((a) => ({ ...a, icon: ICON[a.estado] || '•' })),
    more: Math.max(0, relevant.length - max),
    idle: tabs.length - relevant.length,
  }
}

// By characters, not UTF-16 units: an emoji cut in half shows as a box.
export function tabLine(tab) {
  const chars = Array.from(tab.nome)
  const name = chars.length > 18 ? chars.slice(0, 17).join('') + '…' : tab.nome
  return tab.icon + '  ' + name
}

// The counts line on the home screen: "? 2   ! 1   … 3", or how many sit idle.
export function counts(tabs, t = identity) {
  if (!tabs.length) return t('No tabs')
  const n = (state) => tabs.filter((a) => a.estado === state).length
  const parts = ['esperando', 'alerta', 'ocupada'].filter((e) => n(e)).map((e) => ICON[e] + ' ' + n(e))
  return parts.length ? parts.join('   ') : fill(t('All %d idle'), tabs.length)
}

// How much of the note crossing BLE the phone holds ("Sending 45%"), or '' when none is crossing, with the
// minutes left once two acks give a rate ("Sending 45% · 3m"; "Enviando 99% · 10m" is the 18 characters
// the status line holds): a 10-minute note may take minutes, and the owner should not lower the wrist
// expecting it done. items: voice.pending(); every chunk ack sets `percent`, `since` and `rateFrom`
// (voice-queue.js transition).
export function sendingText(items, t = identity) {
  const moving = items.find((i) => i.state === 'transferring')
  if (!moving) return ''
  const percent = moving.percent || 0
  const from = moving.rateFrom
  if (!from || percent <= from.percent || !(moving.since > from.at)) return fill(t('Sending %d%'), percent)
  const leftMs = ((moving.since - from.at) * (100 - percent)) / (percent - from.percent)
  return fill(fill(t('Sending %d% · %dm'), percent), Math.ceil(leftMs / 60000)) // percent < 100: never 0m
}

// The home page's screen-on while a note crosses BLE: 'keep' re-arms it on every queue change (each chunk
// ack), 'release' once the transfer ends, null leaves it. covered: the recording page is on top and holds
// its own screen-on, which a keep or release from home would cut short.
export function transferLight({ transferring, lit, covered }) {
  if (covered) return null
  if (transferring) return 'keep'
  return lit ? 'release' : null
}

export function queueBadge({ pending, failed, pause }, t = identity) {
  const parts = []
  if (pause) parts.push(t('Paused'))
  if (pending) parts.push(pending + '↑')
  if (failed) parts.push('!' + failed)
  return parts.join(' ')
}

// The reply is cut at ~200 characters by the central's hook; 24 is the smallest size the Zepp guide allows.
export function fontSize(text) {
  const n = Array.from(String(text || '')).length
  if (n <= 100) return 32
  if (n <= 150) return 28
  return 24
}

// One reading of an error string, for the watch and the Settings page alike. The page passes r.error
// from the side service ('bridge HTTP 502', 'Set the token…', a network message), or 'BLE: …'.
export function errorKind(error) {
  const text = String(error || '')
  if (/^BLE/.test(text)) return 'phone'
  if (/HTTP 401\b/.test(text)) return 'token'
  if (/^set the/i.test(text)) return 'setup'
  if (/HTTP 422\b/.test(text)) return 'silent'
  if (/HTTP 5\d\d\b/.test(text)) return 'bridge'
  if (/HTTP \d{3}\b/.test(text)) return 'refused'
  return 'network'
}

// The status line: an outcome, not the architecture ("Computer offline", not "Bridge down"). Short: it sits
// on the curved top edge (about 18 characters fit).
const STATUS = {
  phone: 'No phone', token: 'Wrong token', setup: 'Set up in Zepp app', silent: 'Note was silent',
  bridge: 'Computer error', refused: 'Computer refused', network: 'Computer offline',
}
export function statusText(error, t = identity) {
  return t(STATUS[errorKind(error)])
}

// The centre of a first run: what to do, not an empty screen.
export function coldStartText(error, t = identity) {
  const kind = errorKind(error)
  if (kind === 'setup') return t('Open Zepp app > remotty > Settings to add your bridge')
  if (kind === 'phone') return t('Phone not connected')
  return ''
}

// Why a note waits or failed, on the queue screen, in words (the raw text stays in the item).
export function noteError(error, t = identity) {
  const text = String(error || '')
  if (/crashed while sending/.test(text)) return t('App closed while sending')
  if (/recovered/.test(text)) return t('Recovered after a crash')
  if (/STOP|growing|page closed/.test(text)) return t('Saved, may be cut short')
  if (/no answer/.test(text)) return t('No answer, will retry')
  const kind = errorKind(text)
  if (kind === 'phone') return t('Phone not reachable')
  if (kind === 'token') return t('Wrong token, fix in Zepp app')
  if (kind === 'setup') return t('Set up in Zepp app')
  if (kind === 'silent') return t(STATUS.silent) // the status line's words: one event, one name
  if (kind === 'bridge') return t('Computer error, will retry')
  if (kind === 'refused') return t('Not delivered')
  return t('Phone could not send it')
}
