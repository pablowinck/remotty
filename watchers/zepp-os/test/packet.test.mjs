import { test } from 'node:test'
import assert from 'node:assert/strict'
import { wrapChunk, openChunk, sendChunks, createAssembler, wholeFrames, CHUNK_BYTES } from '../shared/packet.js'
import { NOTE_MAX_BYTES } from '../shared/recording.js'

const audio = new Uint8Array([0, 0, 0, 3, 0, 0, 0, 0, 0xf8, 0xff, 0xfe]).buffer

test('a chunk carries the id, offset, total and the bytes as they are', () => {
  const packet = wrapChunk('mj1x-abc123', 70000, 1_300_000, audio)
  assert.equal(packet.byteLength, 1 + 11 + 8 + audio.byteLength)
  const r = openChunk(packet)
  assert.deepEqual([r.id, r.offset, r.total], ['mj1x-abc123', 70000, 1_300_000])
  assert.deepEqual(new Uint8Array(r.chunk), new Uint8Array(audio))
  const long = 'x'.repeat(64)
  assert.equal(openChunk(wrapChunk(long, 0, 11, audio)).id, long)
  assert.equal(openChunk(wrapChunk('a', 3_000_000_000, 4_000_000_000, audio)).offset, 3_000_000_000, 'no sign bit trouble')
})

test('a bad id, a short packet or a chunk past the total is refused on both ends', () => {
  assert.throws(() => wrapChunk('bad id', 0, 1, audio), /invalid voice id/)
  assert.throws(() => wrapChunk('x'.repeat(65), 0, 1, audio), /invalid voice id/)
  assert.throws(() => openChunk(new Uint8Array([5, 97]).buffer), /bad voice packet/)
  assert.throws(() => openChunk(new ArrayBuffer(0)), /bad voice packet/)
  assert.throws(() => openChunk(wrapChunk('a', 0, 0, new ArrayBuffer(0))), /bad voice packet/, 'total 0')
  assert.throws(() => openChunk(wrapChunk('a', 5, 12, audio)), /bad voice packet/, 'runs past the total')
})

// The phone side for the tests: the real assembler, behind a fake BLE request.
function phone({ dropAt = -1 } = {}) {
  const notes = createAssembler()
  const sizes = []
  let calls = 0
  const request = async (packet) => {
    if (calls++ === dropAt) throw new Error('request timeout')
    const part = openChunk(packet)
    sizes.push(part.chunk.byteLength)
    const got = notes.receive(part)
    if (got.audio) phone.audio = got.audio
    return { ok: true, next: got.next }
  }
  const phone = { request, sizes, notes, audio: null }
  return phone
}

const note = (n) => Uint8Array.from({ length: n }, (_, i) => (i * 7) & 255)
const reader = (bytes, reads) => (offset, length) => {
  reads.push(length)
  return bytes.slice(offset, offset + length).buffer
}

test('a 10-minute note crosses in chunks no larger than CHUNK_BYTES and arrives byte for byte', async () => {
  const bytes = note(NOTE_MAX_BYTES)
  const reads = []
  const p = phone()
  await sendChunks({ id: 'n1', total: bytes.length, read: reader(bytes, reads), request: p.request })
  assert.deepEqual(new Uint8Array(p.audio), bytes)
  assert.ok(Math.max(...reads) <= CHUNK_BYTES, 'the watch never reads the whole file at once')
  assert.ok(CHUNK_BYTES <= 64 * 1024, 'a request stays a few dozen BLE messages, not hundreds')
  assert.equal(p.sizes[0], 0, 'the first request asks what the phone already holds')
  assert.equal(reads.length, Math.ceil(bytes.length / CHUNK_BYTES))
})

test('a drop mid-note resumes where the phone stopped, not at 0', async () => {
  const bytes = note(5 * CHUNK_BYTES + 100)
  const p = phone({ dropAt: 3 })
  await assert.rejects(sendChunks({ id: 'n2', total: bytes.length, read: reader(bytes, []), request: p.request }), /^Error: BLE: request timeout/)
  const reads = []
  await sendChunks({ id: 'n2', total: bytes.length, read: reader(bytes, reads), request: p.request })
  assert.deepEqual(new Uint8Array(p.audio), bytes)
  assert.equal(reads.length, 4, 'only the 4 chunks the phone did not have (2 of 6 were acked before the drop)')
})

test('a note the phone already holds costs one empty request', async () => {
  const bytes = note(2 * CHUNK_BYTES)
  const p = phone()
  await sendChunks({ id: 'n3', total: bytes.length, read: reader(bytes, []), request: p.request })
  const reads = []
  const before = p.sizes.length
  await sendChunks({ id: 'n3', total: bytes.length, read: reader(bytes, reads), request: p.request })
  assert.deepEqual(reads, [])
  assert.equal(p.sizes.length - before, 1)
})

test('sendChunks: the phone refusing, a bad answer or an empty file fail with a reason', async () => {
  const bytes = note(10)
  const run = (request, total = 10) => sendChunks({ id: 'n', total, read: reader(bytes, []), request })
  await assert.rejects(run(async () => ({ ok: false, error: 'bad voice packet' })), /bad voice packet/)
  await assert.rejects(run(async () => ({ ok: true, next: 99 })), /bad phone answer/)
  await assert.rejects(run(async () => ({ ok: true, next: 0 })), /no progress/, 'a phone that never moves ends')
  await assert.rejects(run(async () => ({ ok: true, next: 10 }), 0), /empty file/)
})

test('the assembler restarts a note it does not know from 0 and keeps a bounded number', () => {
  const a = createAssembler(2)
  assert.deepEqual(a.receive({ id: 'x', offset: 4, total: 8, chunk: new ArrayBuffer(4) }), { next: 0 })
  assert.deepEqual(a.receive({ id: 'x', offset: 0, total: 8, chunk: new ArrayBuffer(4) }), { next: 4 })
  assert.deepEqual(a.receive({ id: 'x', offset: 0, total: 8, chunk: new ArrayBuffer(4) }), { next: 4 }, 'a repeated chunk is not added twice')
  a.receive({ id: 'y', offset: 0, total: 8, chunk: new ArrayBuffer(1) })
  a.receive({ id: 'z', offset: 0, total: 8, chunk: new ArrayBuffer(1) })
  assert.deepEqual(a.receive({ id: 'x', offset: 4, total: 8, chunk: new ArrayBuffer(4) }), { next: 0 }, 'the oldest note was dropped')
  const one = createAssembler(1)
  one.receive({ id: 'real', offset: 0, total: 8, chunk: new ArrayBuffer(4) })
  assert.deepEqual(one.receive({ id: 'junk', offset: 4, total: 8, chunk: new ArrayBuffer(4) }), { next: 0 })
  assert.deepEqual(one.receive({ id: 'real', offset: 4, total: 8, chunk: new ArrayBuffer(4) }).next, 8, 'a stray chunk never evicts a note')
  const resized = createAssembler()
  resized.receive({ id: 'r', offset: 0, total: 8, chunk: new ArrayBuffer(4) })
  assert.deepEqual(resized.receive({ id: 'r', offset: 0, total: 6, chunk: new ArrayBuffer(4) }), { next: 4 }, 'a new size starts over')
  assert.equal(resized.receive({ id: 'r', offset: 4, total: 6, chunk: new ArrayBuffer(2) }).audio.byteLength, 6)
})

// The watch can lose the voice.result of a 2xx and resend: it must not cross BLE again (~1.3 MB).
test('the assembler answers a delivered note at once, for the last 20 delivered', () => {
  const a = createAssembler()
  a.receive({ id: 'w', offset: 0, total: 2, chunk: new ArrayBuffer(2) })
  a.delivered('w')
  assert.deepEqual(a.receive({ id: 'w', offset: 0, total: 2, chunk: new ArrayBuffer(0) }), { next: 2, delivered: true })
  for (let i = 0; i < 19; i++) a.delivered('d' + i)
  assert.equal(a.receive({ id: 'w', offset: 0, total: 2, chunk: new ArrayBuffer(0) }).delivered, true, '20th newest still known')
  a.delivered('d19')
  assert.deepEqual(a.receive({ id: 'w', offset: 0, total: 2, chunk: new ArrayBuffer(0) }), { next: 0 }, 'the 21st is forgotten')
})

test('sendChunks refuses a short read instead of sending zeros', async () => {
  const bytes = note(CHUNK_BYTES + 10)
  const short = (offset, length) => bytes.slice(offset, offset + length - 1).buffer
  await assert.rejects(sendChunks({ id: 'sr', total: bytes.length, read: short, request: phone().request }), /short read/)
})

// A note kept when its page died may end mid-frame; the bridge refuses a frame running past the end.
test('wholeFrames cuts a trailing half frame and keeps a whole file', () => {
  const frame = [0, 0, 0, 3, 0, 0, 0, 0, 1, 2, 3]
  const two = new Uint8Array([...frame, ...frame]).buffer
  assert.equal(wholeFrames(two), 22)
  assert.equal(wholeFrames(new Uint8Array([...frame, ...frame.slice(0, 9)]).buffer), 11)
  assert.equal(wholeFrames(new Uint8Array([1, 2, 3]).buffer), 3, 'not the container: sent as is, the bridge says why')
})
