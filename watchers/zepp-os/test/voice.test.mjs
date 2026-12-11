import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as Q from '../shared/voice-queue.js'
import { createVoice } from '../shared/voice.js'
import { NOTE_MAX_BYTES } from '../shared/recording.js'
import { CHUNK_TIMEOUT_MS } from '../shared/packet.js'
import { VOICE_FETCH_TIMEOUT_MS } from '../shared/bridge.js'

const T0 = 1_000_000
const withNotes = (...ids) => ids.reduce((q, id) => Q.add(q, { id, file: id + '.opus', bytes: 1000 }, T0), Q.empty())
const stateOf = (queue, id) => queue.items.find((i) => i.id === id)?.state
const step = (queue, id, event, now = T0) => Q.transition(queue, id, event, now).queue
const go = (queue, id, event, now = T0) => Q.transition(queue, id, event, now)
const onPhone = (queue, id) => step(step(queue, id, { type: 'transferring' }), id, { type: 'transferred' })

test('happy path: recorded -> transferring -> sending -> delivered deletes the file', () => {
  let q = withNotes('a')
  assert.equal(stateOf(q, 'a'), 'recorded')
  q = step(q, 'a', { type: 'transferring' })
  assert.equal(stateOf(q, 'a'), 'transferring')
  const t = go(q, 'a', { type: 'transferred' })
  assert.equal(stateOf(t.queue, 'a'), 'sending')
  assert.equal(t.remove, null)
  const r = go(t.queue, 'a', { type: 'result', status: 200 })
  assert.equal(r.queue.items.length, 0)
  assert.equal(r.remove, 'a.opus')
})

test('the file stays until the bridge answers 2xx: no network, 5xx, transient 4xx', () => {
  const q = onPhone(withNotes('a'), 'a')
  for (const status of [0, 500, 502, 503, 408, 409, 429]) {
    const r = go(q, 'a', { type: 'result', status })
    assert.equal(r.remove, null, 'status ' + status)
    assert.equal(stateOf(r.queue, 'a'), 'recorded', 'status ' + status)
    assert.equal(r.queue.items[0].attempts, 1)
    assert.equal(r.queue.items[0].lastError, 'HTTP ' + status)
    assert.ok(r.queue.items[0].retryAt > T0)
  }
})

test('a failed transfer goes back to recorded with the error kept', () => {
  const r = go(step(withNotes('a'), 'a', { type: 'transferring' }), 'a', { type: 'failure', error: 'transfer error' })
  assert.equal(stateOf(r.queue, 'a'), 'recorded')
  assert.equal(r.queue.items[0].lastError, 'transfer error')
  assert.equal(r.remove, null)
})

test('a definitive 4xx is failed, not retried, file kept for the user', () => {
  for (const status of [400, 413, 415, 422]) {
    const r = go(onPhone(withNotes('a'), 'a'), 'a', { type: 'result', status, error: 'sem fala' })
    assert.equal(stateOf(r.queue, 'a'), 'failed', 'status ' + status)
    assert.equal(r.remove, null)
    assert.equal(Q.next(r.queue, T0 + 10 ** 9), null, 'failed is never picked again')
  }
})

test('401 pauses the whole queue until resume', () => {
  const q = step(onPhone(withNotes('a', 'b'), 'a'), 'a', { type: 'result', status: 401 })
  assert.equal(q.pause, 'token')
  assert.equal(stateOf(q, 'a'), 'recorded')
  assert.equal(Q.next(q, T0 + 10 ** 9), null)
  assert.equal(Q.next(Q.resume(q), T0).id, 'a')
  assert.equal(Q.next(Q.bridgeOk(q), T0).id, 'a', 'a working /estado lifts the token pause too')
})

test('one at a time, oldest ready first; one in backoff does not hold the next back', () => {
  let q = withNotes('a', 'b')
  assert.equal(Q.next(q, T0).id, 'a')
  q = step(q, 'a', { type: 'transferring' })
  assert.equal(Q.next(q, T0), null, 'nothing while a is in transit')
  q = step(q, 'a', { type: 'failure', error: 'x' })
  assert.equal(Q.next(q, T0 + 1000).id, 'b', 'b goes while a waits out its backoff')
  assert.equal(Q.next(q, T0 + Q.backoff(1)).id, 'a', 'a ready again: oldest first')
  assert.equal(Q.next(Q.resume(q), T0).id, 'a', 'resume skips the backoff')
})

// A time sync from the phone can set the watch's clock back by hours mid-send.
test('a clock set back never freezes the queue', () => {
  const moving = step(withNotes('a', 'b'), 'a', { type: 'transferring' }, T0)
  const back = T0 - 3 * 3600 * 1000
  assert.equal(Q.nextWait(moving, back), Q.STUCK_MS, 'the stuck check comes within STUCK_MS, not hours')
  assert.equal(stateOf(Q.releaseStuck(moving, back - Q.STUCK_MS, back), 'a'), 'recorded', 'a since in the future is stuck')
  assert.equal(stateOf(Q.releaseStuck(moving, T0 - 1, T0), 'a'), 'transferring', 'since == now is not')
  const waiting = withNotes('b')
  assert.equal(Q.nextWait(waiting, back), 5 * 60 * 1000, 'a retryAt hours ahead waits no longer than the backoff cap')
  assert.equal(Q.next(waiting, back).id, 'b', 'and is due at once')
  const backingOff = Q.add(Q.empty(), { id: 'c', file: 'c', bytes: 1, wait: 5 * 60 * 1000 }, T0)
  assert.equal(Q.next(backingOff, T0), null, 'a wait within the cap is still kept')
})

// 0.3.2: a note saved on the cap went out at once, its size read while the Recorder still flushed it.
test('the save wait of a new note survives a BLE reconnect and a working /estado', () => {
  const q = Q.add(Q.empty(), { id: 'a', file: 'a', bytes: 1, warning: 'no STOP event in 3 s', wait: 3000 }, T0)
  assert.equal(Q.next(q, T0), null)
  assert.equal(Q.next(Q.resume(q), T0), null, 'resume keeps it')
  assert.equal(Q.next(Q.bridgeOk(q), T0), null, 'bridgeOk keeps it')
  assert.equal(Q.next(q, T0 + 3000).id, 'a')
})

test('backoff grows and is capped', () => {
  assert.equal(Q.backoff(1), 5000)
  assert.equal(Q.backoff(2), 10000)
  assert.ok(Q.backoff(3) > Q.backoff(2))
  assert.equal(Q.backoff(50), 5 * 60 * 1000)
})

test('late or repeated events do nothing', () => {
  const q = withNotes('a')
  assert.equal(step(q, 'a', { type: 'transferred' }), q)
  assert.equal(step(q, 'a', { type: 'progress' }), q)
  assert.equal(step(q, 'zz', { type: 'transferring' }), q)
  assert.equal(step(q, 'a', { type: 'result', status: 500 }), q, 'a late non-2xx for an item not in transit')
  const t = step(q, 'a', { type: 'transferring' })
  assert.equal(step(t, 'a', { type: 'transferring' }), t)
})

// 10-minute notes: a BLE timeout often fires while the phone finishes anyway.
test('a 2xx that arrives after the watch gave up still delivers: item gone, file deleted', () => {
  const back = step(onPhone(withNotes('a'), 'a'), 'a', { type: 'failure', error: 'BLE: timeout' })
  assert.equal(stateOf(back, 'a'), 'recorded')
  const r = go(back, 'a', { type: 'result', status: 200 })
  assert.equal(r.queue.items.length, 0)
  assert.equal(r.remove, 'a.opus')
  const failed = step(onPhone(withNotes('b'), 'b'), 'b', { type: 'result', status: 422 })
  assert.equal(go(failed, 'b', { type: 'result', status: 200 }).queue, failed, 'a note shown as failed waits for the user')
})

test('capacity: refuses the 21st item, and any recording without room for a whole note', () => {
  let q = Q.empty()
  for (let i = 0; i < Q.CAPACITY - 1; i++) q = Q.add(q, { id: 'i' + i, file: 'x', bytes: 10 }, T0)
  assert.equal(Q.canRecord(q).ok, true)
  q = Q.add(q, { id: 'last', file: 'x', bytes: 10 }, T0)
  assert.deepEqual(Q.canRecord(q), { ok: false, reason: 'full' })
  assert.equal(q.items.length, Q.CAPACITY)
  const room = (bytes) => Q.canRecord(Q.add(Q.empty(), { id: 'g', file: 'x', bytes }, T0)).ok
  assert.equal(room(Q.MAX_BYTES - NOTE_MAX_BYTES), true, 'exactly one whole note left')
  assert.equal(room(Q.MAX_BYTES - NOTE_MAX_BYTES + 1), false, 'one byte short of a whole note')
  assert.equal(room(4 * NOTE_MAX_BYTES), true, 'four full 10-minute notes queued: room for a fifth')
  assert.equal(room(4 * NOTE_MAX_BYTES + 1), false, 'the cap is five 10-minute notes, not more')
})

test('releaseStuck sends back what lost its answer, keeps what is recent', () => {
  const q = step(withNotes('a'), 'a', { type: 'transferring' }, T0)
  assert.equal(stateOf(Q.releaseStuck(q, T0 - 1, T0), 'a'), 'transferring')
  assert.equal(stateOf(Q.releaseStuck(q, T0, T0), 'a'), 'recorded')
  assert.equal(stateOf(Q.releaseStuck(q, Infinity, T0), 'a'), 'recorded')
  const failed = { ...q, items: [{ ...q.items[0], state: 'failed' }] }
  assert.equal(stateOf(Q.releaseStuck(failed, Infinity, T0), 'a'), 'failed')
})

// The rate for the time left is measured from the first ack: a resend starts at what the phone holds.
test('progress keeps the first ack as rateFrom; a new transfer clears it', () => {
  let q = step(withNotes('a'), 'a', { type: 'transferring' }, T0)
  q = step(q, 'a', { type: 'progress', percent: 50 }, T0 + 1000)
  q = step(q, 'a', { type: 'progress', percent: 60 }, T0 + 5000)
  assert.deepEqual(q.items[0].rateFrom, { percent: 50, at: T0 + 1000 })
  assert.equal(q.items[0].percent, 60)
  q = step(q, 'a', { type: 'failure', error: 'BLE: x' }, T0 + 6000)
  q = step({ ...q, items: [{ ...q.items[0], retryAt: 0 }] }, 'a', { type: 'transferring' }, T0 + 7000)
  assert.equal(q.items[0].rateFrom, null)
})

// A 10-minute note takes longer than STUCK_MS to cross: every chunk ack moves `since`, so it is not stuck.
test('a long transfer that keeps acking chunks is never released as stuck', () => {
  let q = step(withNotes('a'), 'a', { type: 'transferring' }, T0)
  let now = T0
  for (let i = 0; i < 40; i++) {
    now += 20000
    q = step(q, 'a', { type: 'progress' }, now)
    q = Q.releaseStuck(q, now - Q.STUCK_MS, now)
  }
  assert.ok(now - T0 > Q.STUCK_MS)
  assert.ok(Q.STUCK_MS > CHUNK_TIMEOUT_MS && Q.STUCK_MS > VOICE_FETCH_TIMEOUT_MS, 'stuck only after the slowest leg could have answered')
  assert.equal(stateOf(q, 'a'), 'transferring')
  assert.equal(Q.nextWait(q, now), Q.STUCK_MS)
  assert.equal(stateOf(Q.releaseStuck(q, now + 1, now + 1), 'a'), 'recorded', 'silence past STUCK_MS is stuck')
})

test('read survives junk, clearFailed returns their files, summary counts', () => {
  assert.deepEqual(Q.read(undefined), Q.empty())
  assert.deepEqual(Q.read({ oops: 1 }), Q.empty())
  const q = withNotes('a', 'b')
  assert.deepEqual(Q.read(JSON.parse(JSON.stringify(q))), q)
  const withFailure = { ...q, items: [{ ...q.items[0], state: 'failed' }, q.items[1]] }
  assert.deepEqual(Q.summary(withFailure), { pending: 1, failed: 1, pause: null })
  const r = Q.clearFailed(withFailure)
  assert.deepEqual(r.remove, ['a.opus'])
  assert.deepEqual(r.queue.items.map((i) => i.id), ['b'])
})

test('read: a 0.2.x queue (Portuguese names) migrates; its notes still go out', () => {
  const old = {
    pausa: 'token',
    itens: [
      { id: 'a', arquivo: 'voz-a.opus', bytes: 9, criado: 1, estado: 'gravado', tentativas: 2, ultimoErro: 'x', proximaEm: 5 },
      { id: 'b', arquivo: 'voz-b.opus', bytes: 9, criado: 2, estado: 'falhou', tentativas: 0, ultimoErro: 'HTTP 422' },
    ],
  }
  const q = Q.read(old)
  assert.equal(q.pause, 'token')
  assert.deepEqual(q.items.map((i) => [i.file, i.state, i.attempts, i.lastError]), [['voz-a.opus', 'recorded', 2, 'x'], ['voz-b.opus', 'failed', 0, 'HTTP 422']])
  assert.equal(Q.next(Q.resume(q), T0).id, 'a')
  assert.equal(Q.read({ itens: [], pausa: 'crash' }).pause, null, 'the 0.2.x crash pause is dropped')
})

// --- the /estado poll must not wipe a failing BLE transfer's backoff ---

test('bridgeOk keeps the backoff of a note whose transfer failed on BLE, lifts the others', () => {
  let q = withNotes('a', 'b')
  q = step(step(q, 'a', { type: 'transferring' }), 'a', { type: 'failure', error: 'BLE: request timeout' })
  q = step(onPhone(q, 'b'), 'b', { type: 'result', status: 0, error: 'No network' })
  const after = Q.bridgeOk(q)
  assert.ok(after.items[0].retryAt > T0, 'BLE failure keeps its wait')
  assert.equal(after.items[1].retryAt, 0, 'a bridge-side failure goes at once')
  assert.ok(Q.resume(q).items.every((i) => i.retryAt === 0), 'a BLE reconnect lifts every wait')
})

// --- a note that can never cross stops costing a transfer every few minutes ---

test('MAX_ATTEMPTS failures the phone reported move a note to failed; BLE errors never do', () => {
  let q = withNotes('a')
  for (let i = 1; i < Q.MAX_ATTEMPTS; i++) q = step(step(q, 'a', { type: 'transferring' }), 'a', { type: 'failure', error: 'bad voice packet' })
  assert.equal(stateOf(q, 'a'), 'recorded', 'still retried before the limit')
  q = step(step(q, 'a', { type: 'transferring' }), 'a', { type: 'failure', error: 'bad voice packet' })
  assert.equal(stateOf(q, 'a'), 'failed')
  assert.equal(q.items[0].lastError, 'bad voice packet')
  let ble = withNotes('b')
  for (let i = 0; i < Q.MAX_ATTEMPTS * 2; i++) ble = step(step(ble, 'b', { type: 'transferring' }), 'b', { type: 'failure', error: 'BLE: timeout' })
  assert.equal(stateOf(ble, 'b'), 'recorded', 'a phone out of range is not a broken note')
  assert.equal(stateOf(Q.retryFailed(q), 'a'), 'recorded')
  assert.equal(Q.retryFailed(q).items[0].attempts, 0, 'a retry starts the count again')
})

// --- crash loop guard (0.2.1): TransferFile rebooted the T-Rex 3 and the resend on open did it again ---

test('onOpen: a note the watch was sending when it died is failed and never resent by itself; the rest goes on', () => {
  const q = Q.onOpen(step(withNotes('a', 'b'), 'a', { type: 'transferring' }), T0)
  assert.equal(stateOf(q, 'a'), 'failed')
  assert.equal(q.items[0].lastError, Q.CRASH)
  assert.equal(q.items[0].crashes, 1)
  assert.equal(stateOf(q, 'b'), 'recorded')
  assert.equal(q.pause, null)
  assert.equal(Q.next(q, T0).id, 'b', 'b is not held back by the crashed note')
  const noB = { ...q, items: q.items.filter((i) => i.id !== 'b') }
  assert.equal(Q.next(Q.bridgeOk(noB), T0 + 10 ** 9), null, 'a working /estado does not resend a')
  assert.equal(Q.next(Q.retryFailed(noB), T0).id, 'a', 'hold UP on the queue screen sends it again')
})

test('retryFailed: a note that crashed the app twice goes behind every other note', () => {
  let q = withNotes('bad', 'ok')
  for (let i = 0; i < 2; i++) q = Q.retryFailed(Q.onOpen(step(q, 'bad', { type: 'transferring' }), T0))
  assert.deepEqual(q.items.map((i) => i.id), ['ok', 'bad'])
  assert.equal(Q.next(q, T0).id, 'ok')
  const once = Q.retryFailed(Q.onOpen(step(withNotes('x', 'y'), 'x', { type: 'transferring' }), T0))
  assert.deepEqual(once.items.map((i) => i.id), ['x', 'y'], 'one crash keeps its place')
})

test('onOpen: a note the phone held (sending) is resent, no pause; the token pause stays', () => {
  const q = Q.onOpen(onPhone(withNotes('a'), 'a'), T0)
  assert.equal(stateOf(q, 'a'), 'recorded')
  assert.equal(q.pause, null)
  assert.equal(Q.onOpen({ ...withNotes('a'), pause: 'token' }, T0).pause, 'token')
  assert.equal(Q.clearFailed({ ...q, pause: 'token' }).queue.pause, 'token')
})

test('orphans: recordings on /data that no item knows', () => {
  const q = Q.add(Q.empty(), { id: 'a', file: 'voz-a.opus', bytes: 1 }, T0)
  assert.deepEqual(Q.orphans(q, ['voz-a.opus', 'voz-b.opus', 'other.txt', 'voz-c.opus.tmp', 'voz-.opus']), { recover: ['voz-b.opus'], remove: [] })
})

test('orphans: a file the user discarded is deleted again, never recovered', () => {
  const q = Q.add(Q.empty(), { id: 'a', file: 'voz-a.opus', bytes: 1 }, T0)
  assert.deepEqual(Q.orphans(q, ['voz-a.opus', 'voz-b.opus', 'voz-c.opus'], ['voz-c.opus', 'voz-gone.opus']), { recover: ['voz-b.opus'], remove: ['voz-c.opus'] })
})

test('a new note goes out at once past two older notes waiting out their backoff', () => {
  let q = withNotes('a', 'b')
  for (const id of ['a', 'b']) q = step(step(q, id, { type: 'transferring' }), id, { type: 'failure', error: 'x' })
  q = Q.add(q, { id: 'c', file: 'c.opus', bytes: 1 }, T0)
  assert.equal(Q.next(q, T0 + 1000).id, 'c')
  assert.equal(Q.nextWait(q, T0 + 1000), 0)
  const noC = { ...q, items: q.items.filter((i) => i.id !== 'c') }
  assert.equal(Q.nextWait(noC, T0 + 1000), Q.backoff(1) - 1000, 'the soonest backoff, not 0 and not null')
})

// --- createVoice with fakes ---

function mount(saved, { files = [], sizes = {}, stored = {} } = {}) {
  const mem = { ...stored, 'voice-queue': saved }
  const removed = []
  const sent = []
  const reports = []
  let now = T0
  const timers = []
  const voice = createVoice({
    report: (r) => reports.push(r),
    storage: { getItem: (k) => mem[k], setItem: (k, v) => (mem[k] = v) },
    remove: (f) => removed.push(f),
    sendFile: (item, onState) => sent.push({ id: item.id, onState }),
    files: () => files,
    fileSize: (f) => sizes[f] || 0,
    clock: {
      now: () => now,
      setTimeout: (fn, ms) => timers.push({ fn, at: now + ms }) - 1,
      clearTimeout: (i) => (timers[i] = null),
    },
  })
  const advance = (ms) => {
    now += ms
    timers.forEach((t, i) => t && t.at <= now && ((timers[i] = null), t.fn()))
  }
  const item = (id) => JSON.parse(mem['voice-queue']).items.find((i) => i.id === id)
  return { voice, mem, removed, sent, advance, item, reports }
}

test('createVoice: record, transfer, 2xx deletes and persists the empty queue', () => {
  const { voice, mem, removed, sent, item } = mount()
  const g = voice.newRecording()
  assert.equal(g.ok, true)
  assert.match(g.file, /^voz-.+\.opus$/)
  voice.enqueue({ id: g.id, file: g.file, bytes: 500 })
  assert.equal(sent.length, 1)
  assert.equal(item(g.id).state, 'transferring')
  assert.equal(voice.transferring(), true)
  sent[0].onState('transferred')
  assert.equal(item(g.id).state, 'sending')
  assert.deepEqual(removed, [])
  voice.onResult({ id: g.id, status: 200 })
  assert.deepEqual(removed, [g.file])
  assert.equal(JSON.parse(mem['voice-queue']).items.length, 0)
})

test('createVoice: a 0.2.x queue under the old key is picked up and sent', () => {
  const mem = { 'voz-fila': JSON.stringify({ itens: [{ id: 'a', arquivo: 'voz-a.opus', bytes: 1, estado: 'enviando', tentativas: 0 }], pausa: null }) }
  const sent = []
  const voice = createVoice({
    storage: { getItem: (k) => mem[k], setItem: (k, v) => (mem[k] = v) },
    remove: () => {},
    sendFile: (item) => sent.push(item.file),
    clock: { now: () => T0, setTimeout: () => 0, clearTimeout: () => {} },
  })
  voice.resume()
  assert.deepEqual(sent, ['voz-a.opus'])
})

test('createVoice: after a reboot mid-send the item is resent, then the next one', () => {
  const before = mount()
  before.voice.enqueue({ id: 'a', file: 'a.opus', bytes: 1 })
  before.voice.enqueue({ id: 'b', file: 'b.opus', bytes: 1 })
  before.sent[0].onState('transferred')
  assert.equal(before.sent.length, 1, 'b waits for a')
  const after = mount(before.mem['voice-queue'])
  assert.deepEqual(after.voice.pending().map((i) => i.state), ['recorded', 'recorded'])
  after.voice.resume()
  assert.equal(after.sent[0].id, 'a')
  after.sent[0].onState('transferred')
  after.voice.onResult({ id: 'a', status: 200 })
  assert.equal(after.sent[1].id, 'b')
})

test('createVoice: a failed transfer retries after the backoff; progress keeps it in transit', () => {
  const { voice, sent, advance, item, reports, mem } = mount()
  voice.enqueue({ id: 'a', file: 'a.opus', bytes: 1 })
  const before = reports.length
  assert.equal(item('a').percent, 0, 'a new transfer starts at 0%')
  const writes = mem['voice-queue']
  for (let i = 0; i < 40; i++) sent[0].onState('progress', i * 2)
  assert.equal(item('a').state, 'transferring')
  assert.equal(voice.pending()[0].percent, 78, 'the last ack\'s percent, for the screens')
  assert.equal(mem['voice-queue'], writes, 'chunk acks are kept in memory, not written to flash')
  assert.equal(reports.length, before, 'chunk acks do not report the queue to the phone')
  sent[0].onState('error', 'BLE: timeout')
  assert.equal(item('a').state, 'recorded')
  advance(1000)
  assert.equal(sent.length, 1)
  advance(Q.backoff(1))
  assert.equal(sent.length, 2)
})

test('createVoice: 422 shows as failed and clearFailed deletes its file', () => {
  const { voice, sent, removed } = mount()
  voice.enqueue({ id: 'a', file: 'a.opus', bytes: 1 })
  sent[0].onState('transferred')
  voice.onResult({ id: 'a', status: 422, error: 'sem fala' })
  assert.equal(voice.failed().length, 1)
  assert.equal(voice.pending().length, 0)
  assert.deepEqual(removed, [])
  voice.clearFailed()
  assert.deepEqual(removed, ['a.opus'])
})

test('createVoice: a full queue refuses to record', () => {
  const { voice } = mount()
  for (let i = 0; i < Q.CAPACITY; i++) voice.enqueue({ id: 'i' + i, file: 'x', bytes: 1 })
  assert.equal(voice.newRecording().ok, false)
  assert.equal(voice.pending().length, Q.CAPACITY)
})

test('createVoice: died mid-send, reopened: no send until retryFailed; a new recording goes out', () => {
  const before = mount()
  before.voice.enqueue({ id: 'a', file: 'a.opus', bytes: 1 })
  const after = mount(before.mem['voice-queue'])
  assert.equal(after.item('a').state, 'failed')
  after.voice.bridgeOk()
  after.advance(10 ** 9)
  assert.equal(after.sent.length, 0)
  after.voice.enqueue({ id: 'c', file: 'c.opus', bytes: 1 })
  assert.deepEqual(after.sent.map((e) => e.id), ['c'])
  after.sent[0].onState('transferred')
  after.voice.onResult({ id: 'c', status: 200 })
  after.voice.retryFailed()
  assert.deepEqual(after.sent.map((e) => e.id), ['c', 'a'])
})

test('createVoice: a clean exit mid-send (onClose) resends by itself on the next open', () => {
  const before = mount()
  before.voice.enqueue({ id: 'a', file: 'a.opus', bytes: 1 })
  before.voice.onClose()
  const after = mount(before.mem['voice-queue'])
  assert.equal(after.item('a').state, 'recorded')
  after.voice.resume()
  assert.deepEqual(after.sent.map((e) => e.id), ['a'])
})

test('createVoice: a note kept mid-flush waits before its first send', () => {
  const { voice, sent, advance } = mount()
  voice.enqueue({ id: 'a', file: 'a.opus', bytes: 1, wait: 3000 })
  assert.equal(sent.length, 0)
  advance(2999)
  assert.equal(sent.length, 0)
  advance(100)
  assert.deepEqual(sent.map((s) => s.id), ['a'])
})

test('createVoice: a note queued after the save cap carries why as its last error', () => {
  const { voice, item } = mount()
  voice.enqueue({ id: 'a', file: 'a.opus', bytes: 82, warning: 'file still growing at 3 s' })
  assert.equal(item('a').lastError, 'file still growing at 3 s')
  voice.enqueue({ id: 'b', file: 'b.opus', bytes: 82 })
  assert.equal(item('b').lastError, null)
})

test('createVoice: a recording orphaned by a reboot joins the queue on open; an empty one is deleted', () => {
  const { voice, removed, item } = mount(undefined, { files: ['voz-k1-abc.opus', 'voz-k2-def.opus', 'x.txt'], sizes: { 'voz-k1-abc.opus': 4000 } })
  assert.equal(item('k1-abc').file, 'voz-k1-abc.opus')
  assert.equal(item('k1-abc').bytes, 4000)
  assert.match(item('k1-abc').lastError, /recovered/)
  assert.deepEqual(removed, ['voz-k2-def.opus'])
  assert.equal(voice.pending().length, 1)
})

// A Recorder still flushing after stop() can write a discarded note again; it used to be sent as "recovered".
test('createVoice: a discarded note the Recorder wrote again is deleted on open, not sent; its tombstone then goes', () => {
  const first = mount()
  first.voice.discard('voz-k3-ghi.opus')
  assert.deepEqual(first.removed, ['voz-k3-ghi.opus'])
  const emptyListing = mount(first.mem['voice-queue'], { stored: first.mem })
  assert.deepEqual(JSON.parse(emptyListing.mem['voice-discarded']), ['voz-k3-ghi.opus'], 'an empty listing (maybe a failed readdir) prunes nothing')
  const files = ['voz-k3-ghi.opus', 'voz-k1-abc.opus']
  const sizes = { 'voz-k3-ghi.opus': 9000, 'voz-k1-abc.opus': 4000 }
  const reopened = mount(first.mem['voice-queue'], { files, sizes, stored: first.mem })
  assert.deepEqual(reopened.removed, ['voz-k3-ghi.opus'])
  assert.equal(reopened.item('k3-ghi'), undefined, 'a discarded note never joins the queue')
  assert.equal(reopened.item('k1-abc').bytes, 4000, 'a real orphan is still recovered')
  assert.deepEqual(JSON.parse(reopened.mem['voice-discarded']), ['voz-k3-ghi.opus'], 'kept while the file was on /data')
  const later = mount(reopened.mem['voice-queue'], { files: ['voz-k1-abc.opus'], stored: reopened.mem })
  assert.deepEqual(JSON.parse(later.mem['voice-discarded']), [], 'the tombstone goes once the file is gone')
})

test('createVoice: the tombstone list keeps only the last CAPACITY discards', () => {
  const { voice, mem } = mount()
  for (let n = 0; n <= Q.CAPACITY; n++) voice.discard('voz-d' + n + '.opus')
  const kept = JSON.parse(mem['voice-discarded'])
  assert.equal(kept.length, Q.CAPACITY)
  assert.equal(kept[kept.length - 1], 'voz-d' + Q.CAPACITY + '.opus')
})

// Every step() and every 30 s /estado made a new queue object, so each one rewrote LocalStorage and redrew home.
test('createVoice: a step or /estado that changes nothing writes nothing and calls no listener', () => {
  const writes = []
  const voice = createVoice({
    storage: { getItem: () => null, setItem: (k, v) => writes.push(v) },
    remove: () => {},
    sendFile: () => {},
    clock: { now: () => T0, setTimeout: () => 0, clearTimeout: () => {} },
  })
  voice.enqueue({ id: 'a', file: 'a.opus', bytes: 1 })
  const before = writes.length
  let changes = 0
  voice.onChange(() => changes++)
  voice.bridgeOk()
  voice.bridgeOk()
  assert.equal(writes.length, before, 'no LocalStorage write')
  assert.equal(changes, 0, 'no redraw')
  voice.retryFailed()
  voice.onResult({ id: 'a', status: 200 })
  assert.equal(writes.length, before + 1, 'a real change is still written')
  assert.equal(changes, 1)
})
