import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarTeclas, acaoDaTecla, ARMADO_MS } from '../shared/teclas.js'

function fake() {
  const chamadas = []
  let atual = null
  const tomar = criarTeclas({
    onKey: ({ callback }) => { atual = callback; chamadas.push('on') },
    offKey: () => { atual = null; chamadas.push('off') },
  })
  return { tomar, chamadas, atual: () => atual }
}

test('criarTeclas: the pushed page takes the keys and the page below gets them back', () => {
  const k = fake()
  const home = () => 'home'
  const talk = () => 'talk'
  const soltarHome = k.tomar(home)
  assert.equal(k.atual(), home)
  const soltarTalk = k.tomar(talk)
  assert.equal(k.atual(), talk)
  soltarTalk()
  assert.equal(k.atual(), home, 'home answers keys again after talk closes')
  soltarTalk()
  assert.equal(k.atual(), home, 'a second release changes nothing')
  soltarHome()
  assert.equal(k.atual(), null)
  assert.deepEqual(k.chamadas, ['on', 'on', 'off', 'on', 'off'])
})

const T = 1_000_000
const acao = (o) => acaoDaTecla({ tela: 'inicio', tecla: 'UP', evento: 'long', perguntaPendente: false, temFalhados: false, armadoEm: null, agora: T, ...o })

test('acaoDaTecla: yes/no only on the home screen while a question waits', () => {
  assert.equal(acao({ perguntaPendente: true }), 'sim')
  assert.equal(acao({ perguntaPendente: true, tecla: 'DOWN' }), 'não')
  assert.equal(acao({ perguntaPendente: true, evento: 'click' }), null, 'a click is system paging')
  assert.equal(acao({}), null, 'no question, no answer')
  assert.equal(acao({ tela: 'abas', perguntaPendente: true }), null)
  assert.equal(acao({ tela: 'fila', perguntaPendente: true, tecla: 'DOWN' }), null, 'no "não" leaks to the queue screen')
  assert.equal(acao({ tela: 'fila', perguntaPendente: true, temFalhados: true }), 'reenviar', 'UP on the queue is retry even with a question')
})

test('acaoDaTecla: SELECT click records on any screen, SELECT hold does nothing', () => {
  for (const tela of ['inicio', 'abas', 'fila']) assert.equal(acao({ tela, tecla: 'SELECT', evento: 'click' }), 'falar')
  assert.equal(acao({ tela: 'fila', tecla: 'SELECT', temFalhados: true }), null)
})

test('acaoDaTecla: on the queue screen, hold UP retries and hold DOWN clears, only with failed notes', () => {
  const fila = { tela: 'fila', temFalhados: true }
  assert.equal(acao({ ...fila }), 'reenviar')
  assert.equal(acao({ ...fila, temFalhados: false }), null, 'nothing to retry')
  assert.equal(acao({ ...fila, tecla: 'DOWN', temFalhados: false, armadoEm: T }), null, 'nothing to clear')
  assert.equal(acao({ ...fila, evento: 'click' }), null)
  assert.equal(acao({ tela: 'abas', temFalhados: true }), null)
})

test('acaoDaTecla: clearing takes a second DOWN hold within 5 s', () => {
  const baixo = { tela: 'fila', tecla: 'DOWN', temFalhados: true }
  assert.equal(acao({ ...baixo }), 'armar', 'the first hold only arms')
  assert.equal(acao({ ...baixo, armadoEm: T - 1000 }), 'limpar')
  assert.equal(acao({ ...baixo, armadoEm: T - ARMADO_MS }), 'limpar', 'at exactly 5 s it still clears')
  assert.equal(acao({ ...baixo, armadoEm: T - ARMADO_MS - 1 }), 'armar', 'past 5 s it arms again')
})
