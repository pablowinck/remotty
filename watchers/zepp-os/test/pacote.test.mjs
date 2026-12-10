import { test } from 'node:test'
import assert from 'node:assert/strict'
import { embrulharVoz, abrirVoz } from '../shared/pacote.js'

const audio = new Uint8Array([0, 0, 0, 3, 0, 0, 0, 0, 0xf8, 0xff, 0xfe]).buffer

test('the voice packet carries the id and the recording byte for byte', () => {
  const pacote = embrulharVoz('mj1x-abc123', audio)
  assert.equal(pacote.byteLength, 1 + 11 + audio.byteLength)
  const r = abrirVoz(pacote)
  assert.equal(r.id, 'mj1x-abc123')
  assert.deepEqual(new Uint8Array(r.audio), new Uint8Array(audio))
  const longo = 'x'.repeat(64)
  assert.equal(abrirVoz(embrulharVoz(longo, audio)).id, longo)
})

test('a bad id or an empty recording is refused on both ends', () => {
  assert.throws(() => embrulharVoz('bad id', audio), /invalid voice id/)
  assert.throws(() => embrulharVoz('x'.repeat(65), audio), /invalid voice id/)
  assert.throws(() => abrirVoz(embrulharVoz('a', new ArrayBuffer(0))), /bad voice packet/)
  assert.throws(() => abrirVoz(new Uint8Array([5, 97]).buffer), /bad voice packet/)
  assert.throws(() => abrirVoz(new ArrayBuffer(0)), /bad voice packet/)
})
