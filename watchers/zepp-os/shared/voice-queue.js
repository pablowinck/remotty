// Send queue of voice notes recorded on the watch. Pure (no @zos/*): shared/voice.js keeps it in
// LocalStorage and calls these functions; node --test covers every transition.
//
// recorded -> transferring (chunks to the phone) -> sending (side service POSTs /voz) -> delivered (2xx):
// the item leaves the queue and only then its file is deleted. Any failure goes back to recorded
// with a backoff; a definitive 4xx goes to failed; 401 pauses the whole queue until a request works.
import { NOTE_MAX_BYTES } from './recording.js'

export const CAPACITY = 20
// Room for five notes of MAX_RECORDING_MS, and a recording starts only with room for a whole one.
// shortcut: not measured against the T-Rex 3's free /data, raise it once checklist item 8 measures it.
export const MAX_BYTES = 5 * NOTE_MAX_BYTES
// Every chunk ack moves `since`, so this bounds one chunk (30 s) or the phone's POST /voz (120 s), not a note.
export const STUCK_MS = 3 * 60 * 1000
// Transfer failures the phone itself reported (a refused packet) before the note is shown as failed.
// BLE errors never count: a phone out of range is not a broken note.
export const MAX_ATTEMPTS = 8
const IN_TRANSIT = ['transferring', 'sending']
const BACKOFF_CAP_MS = 5 * 60 * 1000
// 4xx the bridge may lift by itself (timeout, a duplicate still being delivered, rate limit).
const TRANSIENT = [408, 409, 429]

// Every queue is { items, pause } in this key order: voice.js skips a save whose JSON did not change.
export function empty() {
  return { items: [], pause: null }
}

// 0.2.x stored Portuguese names; a note queued before the update must still go out.
const OLD_STATE = { gravado: 'recorded', transferindo: 'transferring', enviando: 'sending', falhou: 'failed' }
function migrate(i) {
  if (!('arquivo' in i)) return i
  return {
    id: i.id, file: i.arquivo, bytes: i.bytes, created: i.criado, state: OLD_STATE[i.estado] || 'recorded',
    attempts: i.tentativas || 0, lastError: i.ultimoErro || null, retryAt: i.proximaEm || 0, since: i.desde || null,
  }
}

// `stored`: the parsed LocalStorage value (this version's, or 0.2.x's { itens, pausa }).
export function read(stored) {
  if (!stored) return empty()
  const items = Array.isArray(stored.items) ? stored.items : Array.isArray(stored.itens) ? stored.itens : null
  if (!items) return empty()
  // 0.2.x paused the whole queue on a crash ('crash'); only the 401 pause is global now.
  const pause = stored.pause === 'token' || stored.pausa === 'token' ? 'token' : null
  return { items: items.map(migrate), pause }
}

const queuedBytes = (queue) => queue.items.reduce((sum, i) => sum + (i.bytes || 0), 0)

export function canRecord(queue) {
  if (queue.items.length >= CAPACITY) return { ok: false, reason: 'full' }
  if (queuedBytes(queue) + NOTE_MAX_BYTES > MAX_BYTES) return { ok: false, reason: 'full' }
  return { ok: true }
}

// warning: something the page noticed while saving (the file not settling in time), shown as the last error.
// wait: ms before the first send, for a file the Recorder may still be flushing.
export function add(queue, { id, file, bytes, warning, wait = 0 }, now) {
  const item = { id, file, bytes, created: now, state: 'recorded', attempts: 0, lastError: warning || null, retryAt: now + wait }
  return { ...queue, items: [...queue.items, item] }
}

// One send at a time: the oldest recorded item that is ready. One in backoff never holds back a
// newer note (0.2.2 did: a fresh recording waited up to 5 min behind two that kept failing).
export function next(queue, now) {
  if (queue.pause) return null
  if (queue.items.some((i) => IN_TRANSIT.includes(i.state))) return null
  // A retryAt further off than any backoff means the clock was set back: it is due now.
  const due = (i) => (i.retryAt || 0) <= now || i.retryAt - now > BACKOFF_CAP_MS
  return queue.items.find((i) => i.state === 'recorded' && due(i)) || null
}

export function backoff(attempts) {
  return Math.min(5000 * 2 ** Math.max(attempts - 1, 0), BACKOFF_CAP_MS)
}

export function classify(status) {
  if (status >= 200 && status < 300) return 'delivered'
  if (status === 401) return 'token'
  if (status >= 400 && status < 500 && !TRANSIENT.includes(status)) return 'failed'
  return 'retry'
}

function change(queue, id, fields) {
  return { ...queue, items: queue.items.map((i) => (i.id === id ? { ...i, ...fields } : i)) }
}

function backToRecorded(item, error, now) {
  const attempts = item.attempts + 1
  return { state: 'recorded', attempts, lastError: error, retryAt: now + backoff(attempts), since: null }
}

function failedTransfer(item, error, now) {
  const back = backToRecorded(item, error, now)
  if (/^BLE/.test(error) || back.attempts < MAX_ATTEMPTS) return back
  return { ...back, state: 'failed' }
}

const without = (queue, id) => ({ ...queue, items: queue.items.filter((i) => i.id !== id) })

// event: { type: 'transferring' | 'transferred' | 'failure', error? }, { type: 'progress', percent } or { type: 'result', status, error? }.
// Returns the new queue and the file to delete (only on a 2xx from the bridge).
export function transition(queue, id, event, now) {
  const item = queue.items.find((i) => i.id === id)
  const nothing = { queue, remove: null }
  if (!item) return nothing
  if (event.type === 'transferring') {
    if (item.state !== 'recorded') return nothing
    return { queue: change(queue, id, { state: 'transferring', since: now, percent: 0, rateFrom: null }), remove: null }
  }
  // A 2xx that comes late (the watch gave up on a transfer the phone finished) is still a delivery;
  // only a note the user sees as failed waits for the user.
  if (event.type === 'result' && classify(event.status) === 'delivered' && item.state !== 'failed') {
    return { queue: without(queue, id), remove: item.file }
  }
  if (!IN_TRANSIT.includes(item.state)) return nothing // a late or repeated event
  if (event.type === 'progress') {
    if (item.state !== 'transferring') return nothing
    // rateFrom: the first ack, not the start: a resumed note jumps to what the phone already holds.
    const rateFrom = item.rateFrom || { percent: event.percent || 0, at: now }
    return { queue: change(queue, id, { since: now, percent: event.percent || 0, rateFrom }), remove: null }
  }
  if (event.type === 'transferred') {
    if (item.state !== 'transferring') return nothing
    return { queue: change(queue, id, { state: 'sending', since: now }), remove: null }
  }
  if (event.type === 'failure') return { queue: change(queue, id, failedTransfer(item, event.error || 'failed', now)), remove: null }
  if (event.type !== 'result') return nothing
  const where = classify(event.status)
  const error = event.error || 'HTTP ' + event.status
  if (where === 'failed') return { queue: change(queue, id, { state: 'failed', lastError: error, since: null }), remove: null }
  const back = change(queue, id, backToRecorded(item, error, now))
  return { queue: where === 'token' ? { ...back, pause: 'token' } : back, remove: null }
}

// An item in transit since before `limit` lost its answer (app closed, side service gone):
// back to recorded. So is one whose `since` is in the future: the clock was set back (time sync). On app start pass Infinity; the bridge's X-Voz-Id makes the resend safe.
export function releaseStuck(queue, limit, now) {
  const items = queue.items.map((i) =>
    IN_TRANSIT.includes(i.state) && ((i.since || 0) <= limit || i.since > now) ? { ...i, ...backToRecorded(i, 'no answer', now) } : i,
  )
  return { ...queue, items }
}

// On app start. transferring means the watch itself was sending when the app died; a clean exit
// (App onDestroy) turns it back into recorded first, so only a crash or a reboot leaves it here.
// Never resend that note by itself: if the transport kills the watch, an automatic resend is a
// reboot loop. It waits as failed until the queue screen's retry; the rest of the queue goes on.
// sending was on the phone: resend it later.
export const CRASH = 'crashed while sending'
export function onOpen(queue, now) {
  const items = queue.items.map((i) =>
    i.state === 'transferring' ? { ...i, state: 'failed', lastError: CRASH, since: null, crashes: (i.crashes || 0) + 1 } : i,
  )
  return releaseStuck({ ...queue, items }, Infinity, now)
}

// The queue screen's retry (hold UP): failed notes go back to the queue, at once, pause lifted.
// A note that crashed the app twice goes behind every other one, so it cannot hold the queue hostage.
export function retryFailed(queue) {
  const items = queue.items.map((i) => (i.state === 'failed' ? { ...i, state: 'recorded', retryAt: 0, attempts: 0 } : i))
  const crashedTwice = (i) => (i.crashes || 0) >= 2
  return { items: [...items.filter((i) => !crashedTwice(i)), ...items.filter(crashedTwice)], pause: null }
}

// Lifts a backoff, never the first wait of a note the Recorder may still be flushing (add's `wait`).
const lift = (i) => (i.attempts ? { ...i, retryAt: 0 } : i)

// A BLE reconnect: lift the 401 pause and every backoff wait.
export function resume(queue) {
  return { items: queue.items.map((i) => (i.state === 'recorded' ? lift(i) : i)), pause: null }
}

// A working /estado (every 30 s while the app is open) proves the bridge, not BLE: lift the 401 pause
// and the wait of notes that failed on the bridge's side, but keep the backoff of a failing BLE transfer.
export function bridgeOk(queue) {
  const ready = (i) => i.state === 'recorded' && !/^BLE/.test(String(i.lastError || ''))
  return { items: queue.items.map((i) => (ready(i) ? lift(i) : i)), pause: null }
}

export function clearFailed(queue) {
  const failed = queue.items.filter((i) => i.state === 'failed')
  return { queue: { ...queue, items: queue.items.filter((i) => i.state !== 'failed') }, remove: failed.map((i) => i.file) }
}

// A recording whose page died before it was queued (watch reboot, app killed): files on /data that
// match the recording's name and no queue item. The 'voz-' prefix is kept from 0.2.x: it names files
// already on the watch. discarded: files the user threw away, which a Recorder flushing after stop() may
// have written again. → { recover: the files to queue, remove: the discarded ones to delete again }.
export function orphans(queue, names, discarded = []) {
  const known = new Set(queue.items.map((i) => i.file))
  const found = names.filter((n) => /^voz-[A-Za-z0-9_-]+\.opus$/.test(n) && !known.has(n))
  return { recover: found.filter((n) => !discarded.includes(n)), remove: found.filter((n) => discarded.includes(n)) }
}

// Milliseconds until the queue needs another look (backoff over, or an item stuck in transit), or null.
// Never longer than STUCK_MS or the backoff cap: a clock set back by hours must not freeze the queue.
export function nextWait(queue, now) {
  if (queue.pause) return null
  const moving = queue.items.find((i) => IN_TRANSIT.includes(i.state))
  if (moving) return Math.min(Math.max((moving.since || 0) + STUCK_MS - now, 0), STUCK_MS)
  const waits = queue.items.filter((i) => i.state === 'recorded').map((i) => Math.min(Math.max((i.retryAt || 0) - now, 0), BACKOFF_CAP_MS))
  return waits.length ? Math.min(...waits) : null
}

export function summary(queue) {
  const failed = queue.items.filter((i) => i.state === 'failed').length
  return { pending: queue.items.length - failed, failed, pause: queue.pause }
}

export function newId(now, random) {
  return now.toString(36) + '-' + Math.floor(random * 36 ** 6).toString(36)
}
