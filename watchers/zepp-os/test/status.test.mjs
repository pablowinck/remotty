import { test } from 'node:test'
import assert from 'node:assert/strict'
import { statusDe, haQuanto, linhaStatus, linhaFila } from '../shared/status.js'

const T = 1_000_000_000

test('statusDe: tab count when ok, the reason when not', () => {
  assert.deepEqual(statusDe({ abas: [{}, {}] }, T), { ok: true, mensagem: 'OK, 2 tabs', quando: T })
  assert.equal(statusDe({ abas: [] }, T).ok, true)
  assert.deepEqual(statusDe({ status: 401, erro: 'bridge HTTP 401' }, T), { ok: false, mensagem: 'HTTP 401: wrong token', quando: T })
  assert.equal(statusDe({ status: 502 }, T).mensagem, 'HTTP 502')
  assert.equal(statusDe({ erro: 'Network request failed' }, T).mensagem, 'No network: Network request failed')
  assert.equal(statusDe({ erro: 'Set the token in the Zepp app' }, T).mensagem, 'Set the token in the Zepp app')
  assert.equal(statusDe({}, T).ok, false)
})

test('haQuanto', () => {
  assert.equal(haQuanto(T, T + 59_000), 'just now')
  assert.equal(haQuanto(T, T + 60_000), '1 min ago')
  assert.equal(haQuanto(T, T + 3 * 60_000 + 5000), '3 min ago')
  assert.equal(haQuanto(T, T + 2 * 3600_000), '2 h ago')
  assert.equal(haQuanto(T, T + 3 * 86400_000), '3 d ago')
  assert.equal(haQuanto(T + 5000, T), 'just now', 'a clock ahead of the phone is not negative')
})

test('linhaStatus: green ok, red error, grey before the first test', () => {
  const ok = linhaStatus(JSON.stringify(statusDe({ abas: [{}] }, T)), T + 120_000)
  assert.deepEqual(ok, { texto: 'OK, 1 tabs (2 min ago)', cor: '#1b7f3a' })
  const erro = linhaStatus(JSON.stringify(statusDe({ status: 401 }, T)), T)
  assert.equal(erro.cor, '#c0392b')
  assert.match(erro.texto, /^HTTP 401: wrong token/)
  assert.equal(linhaStatus(undefined, T).texto, 'Not tested yet')
  assert.equal(linhaStatus('{bad', T).texto, 'Not tested yet')
})

test('linhaFila: pending, failed, paused', () => {
  assert.equal(linhaFila(undefined), null)
  assert.deepEqual(linhaFila(JSON.stringify({ pendentes: 0, falhados: 0, pausa: null })), { texto: '0 voice notes pending', cor: '#1b7f3a' })
  assert.equal(linhaFila({ pendentes: 2, falhados: 0, pausa: null }).cor, '#888888')
  const ruim = linhaFila({ pendentes: 3, falhados: 1, pausa: 'token' })
  assert.equal(ruim.texto, '3 voice notes pending / 1 failed / paused: wrong token')
  assert.equal(ruim.cor, '#c0392b')
})
