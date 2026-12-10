import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readConfig, buildRequest, parseState, changed, tabLine, replyFromAction } from '../shared/bridge.js'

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

test('buildRequest: POST /voz carries X-Voz-Id and a long timeout', () => {
  const r = buildRequest(CFG, 'voz', new Uint8Array([1]).buffer, 'mf0abc-1x2y3z')
  assert.equal(r.headers['X-Voz-Id'], 'mf0abc-1x2y3z')
  assert.ok(r.timeout >= 300000, 'the bridge transcribes before it answers')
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
  assert.equal(parseState({ resposta: null, abas: [] }).resposta, null)
  assert.throws(() => parseState({ resposta: null }), /no abas/)
  assert.throws(() => parseState('<html>'))
})

test('changed: only when quando is set and differs', () => {
  const s = (quando) => ({ resposta: { texto: 'x', quando }, abas: [] })
  assert.equal(changed('t1', s('t2')), true)
  assert.equal(changed(null, s('t1')), true)
  assert.equal(changed('t1', s('t1')), false)
  assert.equal(changed('t1', s('')), false)
  assert.equal(changed('t1', { resposta: null, abas: [] }), false)
})

test('tabLine and replyFromAction', () => {
  assert.equal(tabLine({ nome: 'build', estado: 'alerta' }), '! build alerta')
  assert.equal(replyFromAction('sim'), 'sim')
  assert.equal(replyFromAction('nao'), 'não')
  assert.equal(replyFromAction('x'), null)
  assert.equal(replyFromAction(undefined), null)
})
