import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  isQuestion, questionPending, relevantTabs, tabLine, counts, queueBadge,
  fontSize, errorKind, statusText, coldStartText, noteError, sendingText, transferLight,
} from '../shared/screens.js'
import { timeAgo } from '../shared/status.js'
import { CRASH } from '../shared/voice-queue.js'

test('isQuestion: "(sim/não)" at the end only', () => {
  assert.equal(isQuestion('Faço merge do PR 412? (sim/não)'), true)
  assert.equal(isQuestion('Apago a aba? (sim/nao)'), true)
  assert.equal(isQuestion('Subo? ( SIM / NÃO ).  '), true)
  assert.equal(isQuestion('Subo? (Sim/Não)?'), true)
  assert.equal(isQuestion('Respondi (sim/não) ontem e já subiu.'), false, 'in the middle is not a question')
  assert.equal(isQuestion('Faço merge do PR 412 e depois subo em HML e…'), false, 'cut by the hook at 200')
  assert.equal(isQuestion('Tudo certo.'), false)
  assert.equal(isQuestion(undefined), false)
})

test('questionPending: until that very reply is answered; the bridge field wins', () => {
  const r = { texto: 'Subo? (sim/não)', quando: 't1' }
  assert.equal(questionPending(r, null), true)
  assert.equal(questionPending(r, 't1'), false, 'answered: hints go away with the same quando')
  assert.equal(questionPending(r, 't0'), true)
  assert.equal(questionPending({ texto: 'Pronto.', quando: 't1' }, null), false)
  assert.equal(questionPending({ texto: 'Subo em HML e faço…', quando: 't2', pergunta: true }, null), true)
  assert.equal(questionPending({ texto: 'Subo? (sim/não)', quando: 't2', pergunta: false }, null), false)
  assert.equal(questionPending(null, null), false)
})

const tab = (nome, estado) => ({ id: '@' + nome, nome, estado })

test('relevantTabs: idle hidden and counted, waiting > bell > busy, then name', () => {
  const tabs = [
    tab('zeta', 'ocupada'), tab('ociosa1', 'ociosa'), tab('beta', 'esperando'),
    tab('deploy', 'alerta'), tab('alfa', 'esperando'), tab('ociosa2', 'ociosa'), tab('nova', 'xpto'),
  ]
  const r = relevantTabs(tabs, 5)
  assert.deepEqual(r.shown.map((a) => a.nome), ['alfa', 'beta', 'deploy', 'zeta', 'nova'])
  assert.deepEqual(r.shown.map((a) => a.icon), ['?', '?', '!', '…', '•'])
  assert.equal(r.more, 0)
  assert.equal(r.idle, 2)
  const full = relevantTabs(tabs, 2)
  assert.deepEqual(full.shown.map((a) => a.nome), ['alfa', 'beta'])
  assert.equal(full.more, 3)
  const allIdle = relevantTabs(Array.from({ length: 47 }, (_, i) => tab('t' + i, 'ociosa')))
  assert.deepEqual(allIdle, { shown: [], more: 0, idle: 47 })
})

test('tabLine: icon and a name cut at 18', () => {
  assert.equal(tabLine({ nome: 'build', icon: '?' }), '?  build')
  assert.equal(tabLine({ nome: 'a'.repeat(18), icon: '!' }), '!  ' + 'a'.repeat(18))
  assert.equal(tabLine({ nome: 'a'.repeat(19), icon: '!' }), '!  ' + 'a'.repeat(17) + '…')
  assert.equal(tabLine({ nome: 'a'.repeat(16) + '🚀🚀🚀', icon: '!' }), '!  ' + 'a'.repeat(16) + '🚀…', 'an emoji at the cut stays whole')
  assert.equal(tabLine({ nome: '🚀'.repeat(18), icon: '!' }), '!  ' + '🚀'.repeat(18), '18 emoji fit')
})

test('counts, through the translator', () => {
  assert.equal(counts([tab('a', 'esperando'), tab('b', 'esperando'), tab('c', 'alerta'), tab('d', 'ocupada'), tab('e', 'ociosa')]), '? 2   ! 1   … 1')
  assert.equal(counts([tab('a', 'ocupada')]), '… 1')
  assert.equal(counts([tab('a', 'ociosa'), tab('b', 'ociosa')]), 'All 2 idle')
  assert.equal(counts([]), 'No tabs')
  const pt = { 'All %d idle': 'Todas as %d ociosas' }
  assert.equal(counts([tab('a', 'ociosa')], (k) => pt[k] || k), 'Todas as 1 ociosas')
})

test('queueBadge', () => {
  assert.equal(queueBadge({ pending: 0, failed: 0, pause: null }), '')
  assert.equal(queueBadge({ pending: 2, failed: 0, pause: null }), '2↑')
  assert.equal(queueBadge({ pending: 0, failed: 1, pause: null }), '!1')
  assert.equal(queueBadge({ pending: 2, failed: 1, pause: null }), '2↑ !1')
  assert.equal(queueBadge({ pending: 2, failed: 0, pause: 'token' }), 'Paused 2↑')
})

test('timeAgo: ms or the bridge ISO quando', () => {
  const now = Date.parse('2026-12-10T12:00:00Z')
  assert.equal(timeAgo('2026-12-10T11:59:30Z', now), 'Just now')
  assert.equal(timeAgo('2026-12-10T12:00:20Z', now), 'Just now', 'phone clock ahead')
  assert.equal(timeAgo('2026-12-10T11:57:00Z', now), '3 min ago')
  assert.equal(timeAgo('2026-12-10T10:00:00Z', now), '2 h ago')
  assert.equal(timeAgo('2026-12-08T12:00:00Z', now), '2 d ago')
  assert.equal(timeAgo('', now), '')
  assert.equal(timeAgo('ontem', now), '')
  assert.equal(timeAgo(now - 120_000, now), '2 min ago')
})

test('fontSize: 32, 28, then 24 (the floor)', () => {
  assert.equal(fontSize('a'.repeat(100)), 32)
  assert.equal(fontSize('a'.repeat(101)), 28)
  assert.equal(fontSize('a'.repeat(150)), 28)
  assert.equal(fontSize('a'.repeat(151)), 24)
  assert.equal(fontSize('a'.repeat(400)), 24)
  assert.equal(fontSize(null), 32)
  assert.equal(fontSize('🚀'.repeat(100)), 32, 'an emoji counts once')
})

test('errorKind and the short status line (fits the curved top edge)', () => {
  const cases = {
    'BLE: timeout': ['phone', 'No phone'], 'bridge HTTP 401': ['token', 'Wrong token'],
    'Set the token in the Zepp app': ['setup', 'Set up in Zepp app'], 'bridge HTTP 502': ['bridge', 'Computer error'],
    'bridge HTTP 403': ['refused', 'Computer refused'], 'bridge HTTP 422': ['silent', 'Note was silent'],
    'Network request failed': ['network', 'Computer offline'], undefined: ['network', 'Computer offline'],
  }
  for (const [error, [kind, line]] of Object.entries(cases)) {
    const e = error === 'undefined' ? undefined : error
    assert.equal(errorKind(e), kind, String(error))
    assert.equal(statusText(e), line)
    assert.ok(line.length <= 18, line)
    assert.doesNotMatch(line, /bridge/i, 'an outcome, not the architecture')
  }
})

test('coldStartText: a first run says what to do', () => {
  assert.match(coldStartText('Set the bridge URL in the Zepp app'), /Settings/)
  assert.equal(coldStartText('BLE: x'), 'Phone not connected')
  assert.equal(coldStartText('bridge HTTP 502'), '')
})

test('noteError: words, never a raw error, on the queue screen', () => {
  assert.equal(noteError('bridge HTTP 422'), statusText('bridge HTTP 422'), 'the queue line and the status line name a 422 alike')
  assert.equal(noteError('HTTP 401'), 'Wrong token, fix in Zepp app')
  assert.equal(noteError('BLE: request id=3 timeout in 30000ms'), 'Phone not reachable')
  assert.equal(noteError(CRASH), 'App closed while sending')
  assert.equal(noteError('no STOP event in 3 s'), 'Saved, may be cut short')
  assert.equal(noteError('file still growing at 3 s'), 'Saved, may be cut short')
  assert.equal(noteError('page closed while recording'), 'Saved, may be cut short')
  assert.equal(noteError('recovered after a crash'), 'Recovered after a crash')
  assert.equal(noteError('HTTP 503'), 'Computer error, will retry')
  assert.equal(noteError('bridge HTTP 403'), 'Not delivered')
  assert.equal(noteError('no answer'), 'No answer, will retry')
  assert.equal(noteError('bad voice packet'), 'Phone could not send it')
})

test('sendingText: the percent of the note crossing BLE, nothing when none is', () => {
  assert.equal(sendingText([]), '')
  assert.equal(sendingText([{ state: 'recorded', percent: 50 }]), '', 'a note waiting is not sending')
  assert.equal(sendingText([{ state: 'recorded' }, { state: 'transferring', percent: 45 }]), 'Sending 45%')
  assert.equal(sendingText([{ state: 'transferring' }]), 'Sending 0%', 'before the first ack')
  assert.equal(sendingText([{ state: 'transferring', percent: 7 }], (k) => ({ 'Sending %d%': 'Enviando %d%' })[k] || k), 'Enviando 7%')
})

test('sendingText: minutes left from the rate between the first ack and the last', () => {
  const at = 1_000_000
  const moving = (percent, since, from) => [{ state: 'transferring', percent, since, rateFrom: from }]
  assert.equal(sendingText(moving(10, at, { percent: 10, at })), 'Sending 10%', 'one ack: no rate yet')
  // 10% -> 40% in 3 min: 60% left takes 6 min.
  assert.equal(sendingText(moving(40, at + 180000, { percent: 10, at })), 'Sending 40% · 6m')
  // A resumed note starts at the phone's 50%: only what crossed since counts. 50 -> 60 in 1 min: 4 min.
  assert.equal(sendingText(moving(60, at + 60000, { percent: 50, at })), 'Sending 60% · 4m')
  assert.equal(sendingText(moving(99, at + 990000, { percent: 0, at })), 'Sending 99% · 1m', 'never "0m"')
  // 10% -> 40% in 100 s: 60% left is 200 s, 3.3 min, shown as 4.
  assert.equal(sendingText(moving(40, at + 100000, { percent: 10, at })), 'Sending 40% · 4m', 'a partial minute rounds up')
  assert.equal(sendingText(moving(40, at, { percent: 10, at })), 'Sending 40%', 'no time elapsed: no rate')
  assert.equal(sendingText(moving(10, at + 5000, { percent: 10, at })), 'Sending 10%', 'a second ack with no gain: no rate, not "Infinitym"')
  const pt = (k) => ({ 'Sending %d% · %dm': 'Enviando %d% · %dm' })[k] || k
  assert.equal(sendingText(moving(40, at + 180000, { percent: 10, at }), pt), 'Enviando 40% · 6m')
})

test('transferLight: home keeps the screen on while a note crosses, never over the recording page', () => {
  assert.equal(transferLight({ transferring: true, lit: false, covered: false }), 'keep')
  assert.equal(transferLight({ transferring: true, lit: true, covered: false }), 'keep', 're-armed by every chunk ack')
  assert.equal(transferLight({ transferring: false, lit: true, covered: false }), 'release')
  assert.equal(transferLight({ transferring: false, lit: false, covered: false }), null, 'nothing to release')
  assert.equal(transferLight({ transferring: true, lit: false, covered: true }), null, 'the recording page holds its own')
  assert.equal(transferLight({ transferring: false, lit: true, covered: true }), null, 'a release would cut the recording\'s')
})
