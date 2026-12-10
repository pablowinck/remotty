import { test } from 'node:test'
import assert from 'node:assert/strict'
import { statusOf, timeAgo, statusLine, queueLine } from '../shared/status.js'

const T = 1_000_000_000
const line = (result, now = T) => statusLine(JSON.stringify(statusOf(result, T)), now)

test('statusLine: connected with a tab count, or why it failed', () => {
  assert.deepEqual(line({ abas: [{}] }, T + 120_000), { text: 'Connected · 1 tab (2 min ago)', color: '#1b7f3a' })
  assert.equal(line({ abas: [{}, {}] }).text, 'Connected · 2 tabs (Just now)')
  assert.equal(line({ abas: [] }).text, 'Connected · 0 tabs (Just now)')
  const token = line({ status: 401, error: 'bridge HTTP 401' })
  assert.equal(token.color, '#c0392b')
  assert.match(token.text, /^Wrong token \(HTTP 401\)/)
  assert.match(line({ status: 502 }).text, /^Bridge error \(HTTP 502\)/)
  assert.match(line({ error: 'Network request failed' }).text, /^No network/)
  assert.match(line({ error: 'Set the token in the Zepp app' }).text, /^Set the bridge URL and token above/)
  assert.equal(statusLine(undefined, T).text, 'Not tested yet')
  assert.equal(statusLine('{bad', T).text, 'Not tested yet')
  assert.equal(statusLine(JSON.stringify({ ok: true, mensagem: 'OK, 1 tabs', quando: T }), T).text, 'Not tested yet', 'a 0.2.x value reads as untested')
})

test('statusLine: in the translator`s language', () => {
  const pt = { Connected: 'Conectado', '%d tabs': '%d abas', 'Just now': 'Agora' }
  assert.equal(statusLine(JSON.stringify(statusOf({ abas: [{}, {}] }, T)), T, (k) => pt[k] || k).text, 'Conectado · 2 abas (Agora)')
})

test('timeAgo', () => {
  assert.equal(timeAgo(T, T + 59_000), 'Just now')
  assert.equal(timeAgo(T, T + 60_000), '1 min ago')
  assert.equal(timeAgo(T, T + 3 * 60_000 + 5000), '3 min ago')
  assert.equal(timeAgo(T, T + 2 * 3600_000), '2 h ago')
  assert.equal(timeAgo(T, T + 3 * 86400_000), '3 d ago')
  assert.equal(timeAgo(T + 5000, T), 'Just now', 'a clock ahead of the phone is not negative')
})

test('queueLine: waiting, failed with the way to retry, paused; plurals', () => {
  assert.equal(queueLine(undefined), null)
  assert.deepEqual(queueLine(JSON.stringify({ pending: 0, failed: 0, pause: null })), { text: 'No voice notes waiting', color: '#1b7f3a' })
  assert.equal(queueLine({ pending: 1, failed: 0, pause: null }).text, '1 voice note waiting')
  assert.equal(queueLine({ pending: 2, failed: 0, pause: null }).color, '#888888')
  const bad = queueLine({ pending: 3, failed: 1, pause: 'token' })
  assert.equal(bad.text, '3 voice notes waiting / 1 failed: hold UP on the watch queue screen to retry / Paused: wrong token')
  assert.equal(bad.color, '#c0392b')
})
