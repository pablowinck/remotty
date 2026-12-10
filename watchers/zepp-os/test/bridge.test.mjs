import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readConfig, buildRequest, parseState, VOICE_FETCH_TIMEOUT_MS, REPLY_MAX_CHARS } from '../shared/bridge.js'

const configFrom = (values) => readConfig((k) => values[k])
const CFG = { url: 'https://bridge.example:8443', token: 'tk' }

test('readConfig: checks URL and token, strips trailing slash and quotes', () => {
  assert.deepEqual(configFrom({ url: ' https://bridge.example:8443/ ', token: '"tk"' }), CFG)
  assert.ok(configFrom({ url: 'bridge.example', token: 'tk' }).error)
  assert.ok(configFrom({ url: 'https://x.example', token: '  ' }).error)
  assert.ok(configFrom({}).error)
})

test('buildRequest: GET /estado with Bearer', () => {
  assert.deepEqual(buildRequest(CFG, 'estado'), {
    url: 'https://bridge.example:8443/estado',
    method: 'GET',
    headers: { Authorization: 'Bearer tk' },
  })
})

test('buildRequest: POST /resposta takes only sim/não', () => {
  const r = buildRequest(CFG, 'resposta', 'não')
  assert.equal(r.method, 'POST')
  assert.equal(r.url, 'https://bridge.example:8443/resposta')
  assert.equal(r.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(r.body), { texto: 'não' })
  assert.throws(() => buildRequest(CFG, 'resposta', 'talvez'))
})

test('buildRequest: POST /voz is raw binary, refuses empty', () => {
  const audio = new Uint8Array([1, 2, 3]).buffer
  const r = buildRequest(CFG, 'voz', audio)
  assert.equal(r.headers['Content-Type'], 'audio/opus')
  assert.equal(r.body, audio)
  assert.throws(() => buildRequest(CFG, 'voz', new ArrayBuffer(0)))
  assert.equal(r.headers['X-Voz-Id'], undefined, 'no id, no header (old callers)')
})

test('buildRequest: POST /voz carries X-Voz-Id and an upload-sized timeout', () => {
  const r = buildRequest(CFG, 'voz', new Uint8Array([1]).buffer, 'mf0abc-1x2y3z')
  assert.equal(r.headers['X-Voz-Id'], 'mf0abc-1x2y3z')
  assert.equal(r.timeout, VOICE_FETCH_TIMEOUT_MS)
  assert.ok(r.timeout >= 60000, 'uploading a 10-minute note over a mobile link, plus remotty send (15 s)')
  assert.throws(() => buildRequest(CFG, 'voz', new Uint8Array([1]).buffer, 'a\r\nX-Evil: 1'))
  assert.throws(() => buildRequest(CFG, 'voz', new Uint8Array([1]).buffer, ''))
})

test('parseState: string or object, null reply, invalid tab dropped', () => {
  const body = {
    resposta: { texto: 'done', quando: '2026-12-10T12:00:00Z' },
    abas: [{ id: '@3', nome: 'build', estado: 'esperando' }, null, { id: '@4' }],
  }
  const s = parseState(JSON.stringify(body))
  assert.deepEqual(s.resposta, { texto: 'done', quando: '2026-12-10T12:00:00Z' })
  assert.deepEqual(s.abas, [{ id: '@3', nome: 'build', estado: 'esperando' }])
  assert.equal(s.resposta.pergunta, undefined, 'no field, no key: the watch reads the text')
  const p = parseState({ resposta: { texto: 'x', quando: 't', pergunta: true }, abas: [] })
  assert.equal(p.resposta.pergunta, true)
  assert.equal(parseState({ resposta: { texto: 'x', pergunta: 'yes' }, abas: [] }).resposta.pergunta, undefined)
  assert.equal(parseState({ resposta: null, abas: [] }).resposta, null)
  assert.throws(() => parseState({ resposta: null }), /no abas/)
  assert.throws(() => parseState('<html>'))
})

// Any bridge may answer: a 5,000-character reply overflowed the home screen's box, an empty one left it blank.
test('parseState: reply cut to REPLY_MAX_CHARS with …, blank reply is none, question read before the cut', () => {
  const reply = (resposta) => parseState({ resposta, abas: [] }).resposta
  assert.equal(REPLY_MAX_CHARS, 200)
  const fits = 'a'.repeat(REPLY_MAX_CHARS)
  assert.deepEqual(reply({ texto: ' ' + fits + '\n', quando: 't' }), { texto: fits, quando: 't' })
  const long = reply({ texto: 'é'.repeat(5000) + ' (sim/não)', quando: 't' })
  assert.equal(Array.from(long.texto).length, REPLY_MAX_CHARS)
  assert.equal(long.texto, 'é'.repeat(REPLY_MAX_CHARS - 1) + '…')
  assert.equal(long.pergunta, true, 'the cut "(sim/não)" still reads as a question')
  assert.equal(reply({ texto: 'b'.repeat(REPLY_MAX_CHARS + 1) }).pergunta, false)
  assert.equal(reply({ texto: 'b'.repeat(REPLY_MAX_CHARS + 1), pergunta: true }).pergunta, true, 'the bridge wins')
  assert.equal(reply({ texto: '  \n ', quando: 't' }), null)
  assert.equal(reply({ texto: '' }), null)
})
