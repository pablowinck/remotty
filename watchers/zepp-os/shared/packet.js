// Watch -> phone voice note, in chunks. Each chunk is one ZML request with a binary body, the transport
// of the open source amazfit_audio_recorder (MIT). 0.2.0 used TransferFile and the T-Rex 3 rebooted on
// sendFile. 0.2.x sent the whole note in one request: ZML pushes every 3518-byte BLE message of a request
// in one synchronous loop, and a 10-minute note (~1.2 MB, ~350 messages, 2-3 copies in the watch heap)
// is the kind of large transfer that rebooted the watch.
// Layout: 1 byte id length, the id in ASCII, the offset and the note's total size (4 bytes each, big
// endian), then that slice of the recording exactly as the Recorder wrote it.
import { VOICE_ID } from './bridge.js'
import { errorText } from './text.js'

export const CHUNK_BYTES = 32 * 1024 // ~10 BLE messages per request
export const CHUNK_TIMEOUT_MS = 30000

function putU32(bytes, at, n) {
  bytes[at] = (n >>> 24) & 255
  bytes[at + 1] = (n >>> 16) & 255
  bytes[at + 2] = (n >>> 8) & 255
  bytes[at + 3] = n & 255
}

function getU32(bytes, at) {
  return ((bytes[at] << 24) >>> 0) + (bytes[at + 1] << 16) + (bytes[at + 2] << 8) + bytes[at + 3]
}

export function wrapChunk(id, offset, total, chunk) {
  if (!VOICE_ID.test(id)) throw new Error('invalid voice id: ' + id)
  const head = 9 + id.length
  const bytes = new Uint8Array(head + chunk.byteLength)
  bytes[0] = id.length
  for (let i = 0; i < id.length; i++) bytes[1 + i] = id.charCodeAt(i)
  putU32(bytes, 1 + id.length, offset)
  putU32(bytes, 5 + id.length, total)
  bytes.set(new Uint8Array(chunk), head)
  return bytes.buffer
}

// packet: the ArrayBuffer ZML hands the side service's onRequest. → { id, offset, total, chunk }.
export function openChunk(packet) {
  const bytes = new Uint8Array(packet)
  const n = bytes[0] || 0
  const id = String.fromCharCode(...bytes.subarray(1, 1 + n))
  if (!VOICE_ID.test(id) || bytes.length < 9 + n) throw new Error('bad voice packet')
  const offset = getU32(bytes, 1 + n)
  const total = getU32(bytes, 5 + n)
  const chunk = packet.slice(9 + n)
  if (!total || offset + chunk.byteLength > total) throw new Error('bad voice packet')
  return { id, offset, total, chunk }
}

// Watch side. read(offset, length) → ArrayBuffer; request(packet) → Promise of the phone's
// { ok, next, error }. Each answer is awaited before the next chunk: the flow control ZML lacks.
// The phone says which offset it wants next, so a resend after a drop resumes where it stopped, and
// a note the phone already holds costs one empty request (it retries POST /voz from its copy).
export async function sendChunks({ id, total, read, request, onProgress = () => {} }) {
  if (!total) throw new Error('empty file')
  let offset = 0
  let length = 0 // the first request carries no audio: the phone answers with what it already holds
  for (let tries = Math.ceil(total / CHUNK_BYTES) * 2 + 2; tries > 0; tries--) {
    const chunk = length ? read(offset, length) : new ArrayBuffer(0)
    // A short read (the file shrank or is still being written) would send zeros as audio.
    if (chunk.byteLength !== length) throw new Error('short read: ' + chunk.byteLength + ' of ' + length)
    const packet = wrapChunk(id, offset, total, chunk)
    let answer
    try {
      answer = await request(packet)
    } catch (e) {
      throw new Error('BLE: ' + errorText(e))
    }
    if (!answer || !answer.ok) throw new Error((answer && answer.error) || 'phone refused')
    if (answer.next === total) return
    if (!(answer.next >= 0 && answer.next < total)) throw new Error('bad phone answer')
    offset = answer.next
    length = Math.min(CHUNK_BYTES, total - offset)
    onProgress(offset)
  }
  throw new Error('no progress')
}

// Phone side: rebuilds notes from chunks, at most `keep` at once (the oldest is dropped and the watch
// resends it from 0). The bytes stay until delivered(id), so a failed POST /voz is retried without BLE.
// The last DELIVERED_KEPT delivered ids are remembered: the watch may lose the voice.result and resend.
// receive(chunk) → { next, audio?, delivered? }: audio, an ArrayBuffer, whenever the note is complete;
// delivered: true for a note the bridge already took, answered at once with next = total.
const DELIVERED_KEPT = 20
export function createAssembler(keep = 4) {
  const notes = new Map()
  const done = []
  return {
    receive({ id, offset, total, chunk }) {
      if (done.includes(id)) return { next: total, delivered: true }
      let note = notes.get(id)
      if (!note || note.total !== total) {
        if (offset !== 0) return { next: 0 }
        note = { total, bytes: new Uint8Array(total), have: 0 }
        notes.delete(id)
        notes.set(id, note)
        if (notes.size > keep) notes.delete(notes.keys().next().value)
      }
      if (offset === note.have) {
        note.bytes.set(new Uint8Array(chunk), offset)
        note.have += chunk.byteLength
      }
      return note.have === total ? { next: total, audio: note.bytes.buffer } : { next: note.have }
    },
    delivered(id) {
      notes.delete(id)
      if (!done.includes(id)) done.push(id)
      if (done.length > DELIVERED_KEPT) done.shift()
    },
  }
}

// A note kept when its page died may end in half a frame, and the bridge refuses a frame that runs
// past the end. → the length of the whole frames (4-byte BE length, 4 bytes of flags, the packet).
export function wholeFrames(audio) {
  const bytes = new Uint8Array(audio)
  let at = 0
  while (at + 8 <= bytes.length) {
    const length = getU32(bytes, at)
    if (!length || at + 8 + length > bytes.length) break
    at += 8 + length
  }
  return at || bytes.length
}
