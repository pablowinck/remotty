// What the Settings page shows about the bridge and the voice queue. Pure, for node --test.
// The side service stores `status` after every /estado and `queue` when the watch reports its queue,
// both as JSON strings in settingsStorage (the only channel the Settings App reads).
import { errorKind } from './screens.js'
import { fill, identity, parseStored } from './text.js'

const GREEN = '#1b7f3a'
const RED = '#c0392b'
const GREY = '#888888'

// After GET /estado: ok with the tab count, or why it failed. Stored untranslated: the Settings page words it in its own language.
export function statusOf({ abas, status, error }, now) {
  if (Array.isArray(abas)) return { ok: true, tabs: abas.length, at: now }
  return { ok: false, kind: errorKind(status ? 'HTTP ' + status : error), status: status || 0, at: now }
}

const REASON = {
  token: 'Wrong token (HTTP 401)', setup: 'Set the bridge URL and token above', phone: 'No network',
  network: 'No network', silent: 'Bridge refused (HTTP %d)', refused: 'Bridge refused (HTTP %d)', bridge: 'Bridge error (HTTP %d)',
}

const plural = (n, one, many, t) => (n === 1 ? t(one) : fill(t(many), n))

// at: ms, or the bridge's ISO `quando`; an unreadable one shows nothing.
export function timeAgo(at, now, t = identity) {
  const ms = typeof at === 'string' ? Date.parse(at) : at
  if (!Number.isFinite(ms)) return ''
  const s = Math.max(0, Math.floor((now - ms) / 1000))
  if (s < 60) return t('Just now')
  if (s < 3600) return fill(t('%d min ago'), Math.floor(s / 60))
  if (s < 86400) return fill(t('%d h ago'), Math.floor(s / 3600))
  return fill(t('%d d ago'), Math.floor(s / 86400))
}

export function statusLine(stored, now, t = identity) {
  const s = parseStored(stored)
  // A 0.2.x value ({ ok, mensagem, quando }) reads as untested until the next /estado rewrites it.
  if (!s || typeof s.ok !== 'boolean' || typeof s.at !== 'number') return { text: t('Not tested yet'), color: GREY }
  const what = s.ok ? t('Connected') + ' · ' + plural(s.tabs, '1 tab', '%d tabs', t) : fill(t(REASON[s.kind] || REASON.network), s.status)
  return { text: what + ' (' + timeAgo(Number(s.at) || 0, now, t) + ')', color: s.ok ? GREEN : RED }
}

export function queueLine(stored, t = identity) {
  const q = parseStored(stored)
  if (!q || typeof q.pending !== 'number') return null
  const parts = [q.pending ? plural(q.pending, '1 voice note waiting', '%d voice notes waiting', t) : t('No voice notes waiting')]
  if (q.failed) parts.push(fill(t('%d failed: hold UP on the watch queue screen to retry'), q.failed))
  if (q.pause === 'token') parts.push(t('Paused: wrong token'))
  return { text: parts.join(' / '), color: q.failed || q.pause ? RED : q.pending ? GREY : GREEN }
}
