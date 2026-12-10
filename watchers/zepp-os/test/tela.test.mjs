import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ehPergunta, perguntaPendente, abasRelevantes, linhaAba, contagens, seloFila,
  tamanhoFonte, fimDaGravacao, tempo, statusDoErro, arquivoPronto, LEITURA_MS, TETO_SALVAR_MS,
} from '../shared/tela.js'
import { haQuanto } from '../shared/status.js'

test('ehPergunta: "(sim/não)" at the end only', () => {
  assert.equal(ehPergunta('Faço merge do PR 412? (sim/não)'), true)
  assert.equal(ehPergunta('Apago a aba? (sim/nao)'), true)
  assert.equal(ehPergunta('Subo? ( SIM / NÃO ).  '), true)
  assert.equal(ehPergunta('Subo? (Sim/Não)?'), true)
  assert.equal(ehPergunta('Respondi (sim/não) ontem e já subiu.'), false, 'in the middle is not a question')
  assert.equal(ehPergunta('Faço merge do PR 412 e depois subo em HML e…'), false, 'cut by the hook at 200')
  assert.equal(ehPergunta('Tudo certo.'), false)
  assert.equal(ehPergunta(undefined), false)
})

test('perguntaPendente: until that very reply is answered; the bridge field wins', () => {
  const r = { texto: 'Subo? (sim/não)', quando: 't1' }
  assert.equal(perguntaPendente(r, null), true)
  assert.equal(perguntaPendente(r, 't1'), false, 'answered: hints go away with the same quando')
  assert.equal(perguntaPendente(r, 't0'), true)
  assert.equal(perguntaPendente({ texto: 'Pronto.', quando: 't1' }, null), false)
  assert.equal(perguntaPendente({ texto: 'Subo em HML e faço…', quando: 't2', pergunta: true }, null), true)
  assert.equal(perguntaPendente({ texto: 'Subo? (sim/não)', quando: 't2', pergunta: false }, null), false)
  assert.equal(perguntaPendente(null, null), false)
})

const aba = (nome, estado) => ({ id: '@' + nome, nome, estado })

test('abasRelevantes: idle hidden and counted, waiting > bell > busy, then name', () => {
  const abas = [
    aba('zeta', 'ocupada'), aba('ociosa1', 'ociosa'), aba('beta', 'esperando'),
    aba('deploy', 'alerta'), aba('alfa', 'esperando'), aba('ociosa2', 'ociosa'), aba('nova', 'xpto'),
  ]
  const r = abasRelevantes(abas, 5)
  assert.deepEqual(r.visiveis.map((a) => a.nome), ['alfa', 'beta', 'deploy', 'zeta', 'nova'])
  assert.deepEqual(r.visiveis.map((a) => a.icone), ['?', '?', '!', '…', '•'])
  assert.equal(r.mais, 0)
  assert.equal(r.ociosas, 2)
  const cheio = abasRelevantes(abas, 2)
  assert.deepEqual(cheio.visiveis.map((a) => a.nome), ['alfa', 'beta'])
  assert.equal(cheio.mais, 3)
  const so = abasRelevantes(Array.from({ length: 47 }, (_, i) => aba('t' + i, 'ociosa')))
  assert.deepEqual(so, { visiveis: [], mais: 0, ociosas: 47 })
})

test('linhaAba: icon and a name cut at 18', () => {
  assert.equal(linhaAba({ nome: 'build', icone: '?' }), '?  build')
  assert.equal(linhaAba({ nome: 'a'.repeat(18), icone: '!' }), '!  ' + 'a'.repeat(18))
  assert.equal(linhaAba({ nome: 'a'.repeat(19), icone: '!' }), '!  ' + 'a'.repeat(17) + '…')
})

test('contagens', () => {
  assert.equal(contagens([aba('a', 'esperando'), aba('b', 'esperando'), aba('c', 'alerta'), aba('d', 'ocupada'), aba('e', 'ociosa')]), '? 2   ! 1   … 1')
  assert.equal(contagens([aba('a', 'ocupada')]), '… 1')
  assert.equal(contagens([aba('a', 'ociosa'), aba('b', 'ociosa')]), 'all 2 idle')
  assert.equal(contagens([]), 'no tabs')
})

test('seloFila', () => {
  assert.equal(seloFila({ pendentes: 0, falhados: 0, pausa: null }), '')
  assert.equal(seloFila({ pendentes: 2, falhados: 0, pausa: null }), '2↑')
  assert.equal(seloFila({ pendentes: 0, falhados: 1, pausa: null }), '!1')
  assert.equal(seloFila({ pendentes: 2, falhados: 1, pausa: null }), '2↑ !1')
  assert.equal(seloFila({ pendentes: 2, falhados: 0, pausa: 'token' }), 'paused 2↑')
})

test('haQuanto: ms or the bridge ISO quando', () => {
  const agora = Date.parse('2026-12-10T12:00:00Z')
  assert.equal(haQuanto('2026-12-10T11:59:30Z', agora), 'just now')
  assert.equal(haQuanto('2026-12-10T12:00:20Z', agora), 'just now', 'phone clock ahead')
  assert.equal(haQuanto('2026-12-10T11:57:00Z', agora), '3 min ago')
  assert.equal(haQuanto('2026-12-10T10:00:00Z', agora), '2 h ago')
  assert.equal(haQuanto('2026-12-08T12:00:00Z', agora), '2 d ago')
  assert.equal(haQuanto('', agora), '')
  assert.equal(haQuanto('ontem', agora), '')
  assert.equal(haQuanto(agora - 120_000, agora), '2 min ago')
})

test('tamanhoFonte: 32, 28, then 24 (the floor)', () => {
  assert.equal(tamanhoFonte('a'.repeat(100)), 32)
  assert.equal(tamanhoFonte('a'.repeat(101)), 28)
  assert.equal(tamanhoFonte('a'.repeat(150)), 28)
  assert.equal(tamanhoFonte('a'.repeat(151)), 24)
  assert.equal(tamanhoFonte('a'.repeat(400)), 24)
  assert.equal(tamanhoFonte(null), 32)
})

test('fimDaGravacao and tempo', () => {
  assert.equal(fimDaGravacao(999), 'curta')
  assert.equal(fimDaGravacao(1000), 'ok')
  assert.equal(fimDaGravacao(59999), 'ok')
  assert.equal(fimDaGravacao(60000), 'limite')
  assert.equal(tempo(7400), '0:07')
  assert.equal(tempo(60000), '1:00')
  assert.equal(tempo(-5), '0:00')
})

test('statusDoErro', () => {
  assert.equal(statusDoErro('BLE: timeout'), 'no phone')
  assert.equal(statusDoErro('bridge HTTP 401'), 'wrong token')
  assert.equal(statusDoErro('Set the token in the Zepp app'), 'set up in the Zepp app')
  assert.equal(statusDoErro('bridge HTTP 502'), 'bridge HTTP 502')
  assert.equal(statusDoErro('bridge HTTP 403'), 'bridge HTTP 403', 'only 401 is the token')
  assert.equal(statusDoErro('Network request failed'), 'bridge down')
  assert.equal(statusDoErro(undefined), 'bridge down')
})

// 0.2.2: the T-Rex 3 sent 82 bytes (one 60 ms packet) of a note several seconds long, read right after stop().
test('arquivoPronto: only after STOP and two equal non-empty sizes read after it', () => {
  const t = 1000
  const lido = (...bytes) => bytes.map((b, i) => ({ em: t + (i + 1) * LEITURA_MS, bytes: b }))
  const pronto = (leituras, parouEm, agora = t + 1000) => arquivoPronto({ leituras, parouEm, inicio: t, agora })
  assert.equal(pronto(lido(82, 82), null), 'esperar', 'no STOP event yet, even with a steady size')
  assert.equal(pronto(lido(82, 82), t), 'pronto')
  assert.equal(pronto(lido(82, 4000), t), 'esperar', 'still growing')
  assert.equal(pronto(lido(82, 4000, 9000, 9000), t), 'pronto', 'the last two agree')
  assert.equal(pronto(lido(82), t), 'esperar', 'one reading is not two')
  assert.equal(pronto(lido(0, 0), t), 'esperar', 'an empty file is not finished')
  assert.equal(pronto(lido(9000, 9000, 9000), t + 2 * LEITURA_MS + 1), 'esperar', 'readings before STOP do not count')
  assert.equal(pronto(lido(9000, 9000, 9000, 9000), t + 2 * LEITURA_MS + 1), 'pronto')
})

test('arquivoPronto: the cap queues whatever there is, at exactly 3 s', () => {
  const t = 1000
  const leituras = [{ em: t + 200, bytes: 82 }, { em: t + 400, bytes: 4000 }]
  assert.equal(arquivoPronto({ leituras, parouEm: null, inicio: t, agora: t + TETO_SALVAR_MS - 1 }), 'esperar')
  assert.equal(arquivoPronto({ leituras, parouEm: null, inicio: t, agora: t + TETO_SALVAR_MS }), 'estourou')
  assert.equal(arquivoPronto({ leituras, parouEm: t, inicio: t, agora: t + TETO_SALVAR_MS }), 'estourou')
  assert.equal(TETO_SALVAR_MS, 3000)
})
