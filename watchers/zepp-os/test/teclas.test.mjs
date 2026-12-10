import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarTeclas } from '../shared/teclas.js'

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
