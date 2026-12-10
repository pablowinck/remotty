// Watch -> phone voice note: one ZML request with a binary body, the transport of the open source
// amazfit_audio_recorder (MIT). 0.2.0 used TransferFile and the T-Rex 3 rebooted on sendFile.
// Layout: 1 byte id length, the id in ASCII, then the recording exactly as the Recorder wrote it.
import { VOZ_ID } from './bridge.js'

export function embrulharVoz(id, audio) {
  if (!VOZ_ID.test(id)) throw new Error('invalid voice id: ' + id)
  const bytes = new Uint8Array(1 + id.length + audio.byteLength)
  bytes[0] = id.length
  for (let i = 0; i < id.length; i++) bytes[1 + i] = id.charCodeAt(i)
  bytes.set(new Uint8Array(audio), 1 + id.length)
  return bytes.buffer
}

// pacote: the ArrayBuffer ZML hands the side service's onRequest. Returns { id, audio: ArrayBuffer }.
export function abrirVoz(pacote) {
  const bytes = new Uint8Array(pacote)
  const n = bytes[0] || 0
  const id = String.fromCharCode(...bytes.subarray(1, 1 + n))
  if (!VOZ_ID.test(id) || bytes.length <= 1 + n) throw new Error('bad voice packet')
  return { id, audio: pacote.slice(1 + n) }
}
