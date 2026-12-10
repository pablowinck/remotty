import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as F from '../shared/voz-fila.js'
import { criarVoz } from '../shared/voz.js'

const T0 = 1_000_000
const com = (...ids) => ids.reduce((f, id) => F.adicionar(f, { id, arquivo: id + '.opus', bytes: 1000 }, T0), F.vazia())
const estado = (fila, id) => fila.itens.find((i) => i.id === id)?.estado
const passo = (fila, id, evento, agora = T0) => F.transicao(fila, id, evento, agora)

test('happy path: gravado -> transferindo -> enviando -> entregue deletes the file', () => {
  let f = com('a')
  assert.equal(estado(f, 'a'), 'gravado')
  f = passo(f, 'a', { tipo: 'transferindo' }).fila
  assert.equal(estado(f, 'a'), 'transferindo')
  const t = passo(f, 'a', { tipo: 'transferido' })
  assert.equal(estado(t.fila, 'a'), 'enviando')
  assert.equal(t.apagar, null)
  const r = passo(t.fila, 'a', { tipo: 'resposta', status: 200 })
  assert.equal(r.fila.itens.length, 0)
  assert.equal(r.apagar, 'a.opus')
})

test('the file stays until the bridge answers 2xx: transfer done, no network, 5xx', () => {
  let f = passo(com('a'), 'a', { tipo: 'transferindo' }).fila
  const t = passo(f, 'a', { tipo: 'transferido' })
  assert.equal(t.apagar, null)
  for (const status of [0, 500, 502, 503, 408, 429]) {
    const r = passo(t.fila, 'a', { tipo: 'resposta', status })
    assert.equal(r.apagar, null, 'status ' + status)
    assert.equal(estado(r.fila, 'a'), 'gravado', 'status ' + status)
    assert.equal(r.fila.itens[0].tentativas, 1)
    assert.equal(r.fila.itens[0].ultimoErro, 'HTTP ' + status)
    assert.ok(r.fila.itens[0].proximaEm > T0)
  }
})

test('a failed transfer goes back to gravado with the error kept', () => {
  const f = passo(com('a'), 'a', { tipo: 'transferindo' }).fila
  const r = passo(f, 'a', { tipo: 'falha', erro: 'transfer error' })
  assert.equal(estado(r.fila, 'a'), 'gravado')
  assert.equal(r.fila.itens[0].ultimoErro, 'transfer error')
  assert.equal(r.apagar, null)
})

test('a definitive 4xx is falhou, not retried, file kept for the user', () => {
  for (const status of [400, 413, 415, 422]) {
    const f = passo(passo(com('a'), 'a', { tipo: 'transferindo' }).fila, 'a', { tipo: 'transferido' }).fila
    const r = passo(f, 'a', { tipo: 'resposta', status, erro: 'sem fala' })
    assert.equal(estado(r.fila, 'a'), 'falhou', 'status ' + status)
    assert.equal(r.apagar, null)
    assert.equal(F.proximo(r.fila, T0 + 10 ** 9), null, 'falhou is never picked again')
  }
})

test('401 pauses the whole queue until retomar', () => {
  let f = passo(passo(com('a', 'b'), 'a', { tipo: 'transferindo' }).fila, 'a', { tipo: 'transferido' }).fila
  f = passo(f, 'a', { tipo: 'resposta', status: 401 }).fila
  assert.equal(f.pausa, 'token')
  assert.equal(estado(f, 'a'), 'gravado')
  assert.equal(F.proximo(f, T0 + 10 ** 9), null)
  assert.equal(F.proximo(F.retomar(f), T0).id, 'a')
})

test('one at a time, oldest ready first; one in backoff does not hold the next back', () => {
  let f = com('a', 'b')
  assert.equal(F.proximo(f, T0).id, 'a')
  f = passo(f, 'a', { tipo: 'transferindo' }).fila
  assert.equal(F.proximo(f, T0), null, 'nothing while a is in transit')
  f = passo(f, 'a', { tipo: 'falha', erro: 'x' }).fila
  assert.equal(F.proximo(f, T0 + 1000).id, 'b', 'b goes while a waits out its backoff')
  assert.equal(F.proximo(f, T0 + F.atraso(1)).id, 'a', 'a ready again: oldest first')
  assert.equal(F.proximo(F.retomar(f), T0).id, 'a', 'retomar skips the backoff')
})

test('backoff grows and is capped', () => {
  assert.equal(F.atraso(1), 5000)
  assert.equal(F.atraso(2), 10000)
  assert.ok(F.atraso(3) > F.atraso(2))
  assert.equal(F.atraso(50), 5 * 60 * 1000)
})

test('late or repeated events do nothing', () => {
  const f = com('a')
  assert.equal(passo(f, 'a', { tipo: 'resposta', status: 200 }).fila, f, '2xx for a gravado item')
  assert.equal(passo(f, 'a', { tipo: 'transferido' }).fila, f)
  assert.equal(passo(f, 'zz', { tipo: 'transferindo' }).fila, f)
  const t = passo(f, 'a', { tipo: 'transferindo' }).fila
  assert.equal(passo(t, 'a', { tipo: 'transferindo' }).fila, t)
})

test('capacity: refuses the 21st item and above the byte limit, never drops old ones', () => {
  let f = F.vazia()
  for (let i = 0; i < F.CAPACIDADE - 1; i++) f = F.adicionar(f, { id: 'i' + i, arquivo: 'x', bytes: 10 }, T0)
  assert.equal(F.podeGravar(f).ok, true)
  f = F.adicionar(f, { id: 'last', arquivo: 'x', bytes: 10 }, T0)
  assert.equal(F.podeGravar(f).ok, false)
  assert.equal(f.itens.length, F.CAPACIDADE)
  const grande = F.adicionar(F.vazia(), { id: 'g', arquivo: 'x', bytes: F.MAX_BYTES }, T0)
  assert.equal(F.podeGravar(grande).ok, false)
  assert.equal(F.podeGravar(F.adicionar(F.vazia(), { id: 'g', arquivo: 'x', bytes: F.MAX_BYTES - 1 }, T0)).ok, true)
})

test('soltarPresos sends back what lost its answer, keeps what is recent', () => {
  let f = passo(com('a'), 'a', { tipo: 'transferindo' }, T0).fila
  assert.equal(estado(F.soltarPresos(f, T0 - 1, T0), 'a'), 'transferindo')
  assert.equal(estado(F.soltarPresos(f, T0, T0), 'a'), 'gravado')
  assert.equal(estado(F.soltarPresos(f, Infinity, T0), 'a'), 'gravado')
  const falhou = { ...f, itens: [{ ...f.itens[0], estado: 'falhou' }] }
  assert.equal(estado(F.soltarPresos(falhou, Infinity, T0), 'a'), 'falhou')
})

test('ler survives junk, limparFalhados returns their files, resumo counts', () => {
  assert.deepEqual(F.ler(undefined), F.vazia())
  assert.deepEqual(F.ler('{oops'), F.vazia())
  const f = com('a', 'b')
  assert.deepEqual(F.ler(JSON.stringify(f)), f)
  const comFalha = { ...f, itens: [{ ...f.itens[0], estado: 'falhou' }, f.itens[1]] }
  assert.deepEqual(F.resumo(comFalha), { pendentes: 1, falhados: 1, pausa: null })
  const r = F.limparFalhados(comFalha)
  assert.deepEqual(r.apagar, ['a.opus'])
  assert.deepEqual(r.fila.itens.map((i) => i.id), ['b'])
})

// --- criarVoz with fakes ---

function montar(salvo) {
  const mem = { 'voz-fila': salvo }
  const apagados = []
  const enviados = []
  let agora = T0
  const timers = []
  const voz = criarVoz({
    storage: { getItem: (k) => mem[k], setItem: (k, v) => (mem[k] = v) },
    apagar: (a) => apagados.push(a),
    enviarArquivo: (item, aoEstado) => enviados.push({ id: item.id, aoEstado }),
    relogio: {
      agora: () => agora,
      setTimeout: (fn, ms) => timers.push({ fn, em: agora + ms }) - 1,
      clearTimeout: (i) => (timers[i] = null),
    },
  })
  const avancar = (ms) => {
    agora += ms
    timers.forEach((t, i) => t && t.em <= agora && ((timers[i] = null), t.fn()))
  }
  return { voz, mem, apagados, enviados, avancar }
}

test('criarVoz: record, transfer, 2xx deletes and persists the empty queue', () => {
  const { voz, mem, apagados, enviados } = montar()
  const g = voz.novaGravacao()
  assert.equal(g.ok, true)
  voz.enfileirar({ id: g.id, arquivo: g.arquivo, bytes: 500 })
  assert.equal(enviados.length, 1)
  assert.equal(voz.item(g.id).estado, 'transferindo')
  enviados[0].aoEstado('transferred')
  assert.equal(voz.item(g.id).estado, 'enviando')
  assert.deepEqual(apagados, [])
  voz.aoResultado({ id: g.id, status: 200 })
  assert.deepEqual(apagados, [g.arquivo])
  assert.equal(JSON.parse(mem['voz-fila']).itens.length, 0)
})

test('criarVoz: after a reboot mid-send the item is resent, then the next one', () => {
  const antes = montar()
  antes.voz.enfileirar({ id: 'a', arquivo: 'a.opus', bytes: 1 })
  antes.voz.enfileirar({ id: 'b', arquivo: 'b.opus', bytes: 1 })
  antes.enviados[0].aoEstado('transferred')
  assert.equal(antes.enviados.length, 1, 'b waits for a')
  const depois = montar(antes.mem['voz-fila'])
  assert.deepEqual(depois.voz.pendentes().map((i) => i.estado), ['gravado', 'gravado'])
  depois.voz.enviarPendentes()
  assert.equal(depois.enviados[0].id, 'a')
  depois.enviados[0].aoEstado('transferred')
  depois.voz.aoResultado({ id: 'a', status: 200 })
  assert.equal(depois.enviados[1].id, 'b')
})

test('criarVoz: a failed transfer retries after the backoff', () => {
  const { voz, enviados, avancar } = montar()
  voz.enfileirar({ id: 'a', arquivo: 'a.opus', bytes: 1 })
  enviados[0].aoEstado('error')
  assert.equal(voz.item('a').estado, 'gravado')
  avancar(1000)
  assert.equal(enviados.length, 1)
  avancar(F.atraso(1))
  assert.equal(enviados.length, 2)
})

test('criarVoz: 422 shows as falhou and limparFalhados deletes its file', () => {
  const { voz, enviados, apagados } = montar()
  voz.enfileirar({ id: 'a', arquivo: 'a.opus', bytes: 1 })
  enviados[0].aoEstado('transferred')
  voz.aoResultado({ id: 'a', status: 422, error: 'sem fala' })
  assert.equal(voz.falhados().length, 1)
  assert.equal(voz.pendentes().length, 0)
  assert.deepEqual(apagados, [])
  voz.limparFalhados()
  assert.deepEqual(apagados, ['a.opus'])
})

test('criarVoz: a full queue refuses to record', () => {
  const { voz } = montar()
  for (let i = 0; i < F.CAPACIDADE; i++) voz.enfileirar({ id: 'i' + i, arquivo: 'x', bytes: 1 })
  assert.equal(voz.novaGravacao().ok, false)
  assert.equal(voz.pendentes().length, F.CAPACIDADE)
})

// --- crash loop guard (0.2.1): TransferFile rebooted the T-Rex 3 and the resend on open did it again ---

test('aoAbrir: a note the watch was sending when it died is falhou and never resent by itself; the rest goes on', () => {
  const emVoo = passo(com('a', 'b'), 'a', { tipo: 'transferindo' }).fila
  const f = F.aoAbrir(emVoo, T0)
  assert.equal(estado(f, 'a'), 'falhou')
  assert.equal(f.itens[0].ultimoErro, F.CRASH)
  assert.equal(estado(f, 'b'), 'gravado')
  assert.equal(f.pausa, null)
  assert.equal(F.proximo(f, T0).id, 'b', 'b is not held back by the crashed note')
  const semB = { ...f, itens: f.itens.filter((i) => i.id !== 'b') }
  assert.equal(F.proximo(F.retomar(semB), T0 + 10 ** 9), null, 'a working /estado does not resend a')
  assert.equal(F.proximo(F.reenviarFalhados(semB), T0).id, 'a', 'hold UP on the queue screen sends it again')
})

test('aoAbrir: a note the phone held (enviando) is resent, no pause; a quiet queue is untouched', () => {
  const t = passo(passo(com('a'), 'a', { tipo: 'transferindo' }).fila, 'a', { tipo: 'transferido' }).fila
  const f = F.aoAbrir(t, T0)
  assert.equal(estado(f, 'a'), 'gravado')
  assert.equal(f.pausa, null)
  const token = { ...com('a'), pausa: 'token' }
  assert.equal(F.aoAbrir(token, T0).pausa, 'token')
})

test('limparFalhados keeps the token pause', () => {
  const caiu = F.aoAbrir(passo(com('a', 'b'), 'a', { tipo: 'transferindo' }).fila, T0)
  assert.equal(F.limparFalhados({ ...caiu, pausa: 'token' }).fila.pausa, 'token')
})

test('criarVoz: died mid-send, reopened: no send until reenviarFalhados', () => {
  const antes = montar()
  antes.voz.enfileirar({ id: 'a', arquivo: 'a.opus', bytes: 1 })
  assert.equal(antes.voz.item('a').estado, 'transferindo')
  const depois = montar(antes.mem['voz-fila'])
  assert.equal(depois.voz.item('a').estado, 'falhou')
  assert.equal(depois.voz.pausa(), null)
  depois.voz.enviarPendentes()
  depois.avancar(10 ** 9)
  assert.equal(depois.enviados.length, 0)
  depois.voz.reenviarFalhados()
  assert.deepEqual(depois.enviados.map((e) => e.id), ['a'])
})

test('criarVoz: a clean exit mid-send (aoFechar) resends by itself on the next open', () => {
  const antes = montar()
  antes.voz.enfileirar({ id: 'a', arquivo: 'a.opus', bytes: 1 })
  antes.voz.aoFechar()
  const depois = montar(antes.mem['voz-fila'])
  assert.equal(depois.voz.item('a').estado, 'gravado')
  assert.equal(depois.voz.pausa(), null)
  depois.voz.enviarPendentes()
  assert.deepEqual(depois.enviados.map((e) => e.id), ['a'])
})

test('criarVoz: the phone refusing the packet goes back with its error', () => {
  const { voz, enviados } = montar()
  voz.enfileirar({ id: 'a', arquivo: 'a.opus', bytes: 1 })
  enviados[0].aoEstado('error', 'bad voice packet')
  assert.equal(voz.item('a').estado, 'gravado')
  assert.equal(voz.item('a').ultimoErro, 'bad voice packet')
})

test('criarVoz: a note queued after the save cap carries why as its last error', () => {
  const { voz } = montar()
  voz.enfileirar({ id: 'a', arquivo: 'a.opus', bytes: 82, aviso: 'file still growing at 3 s' })
  assert.equal(voz.item('a').ultimoErro, 'file still growing at 3 s')
  voz.enfileirar({ id: 'b', arquivo: 'b.opus', bytes: 82 })
  assert.equal(voz.item('b').ultimoErro, null)
})

// --- head-of-line (0.2.3): "2 com falha e eu envio 1, ele não envia esse terceiro" ---

test('a new note goes out at once past two older notes waiting out their backoff', () => {
  let f = com('a', 'b')
  for (const id of ['a', 'b']) f = passo(passo(f, id, { tipo: 'transferindo' }).fila, id, { tipo: 'falha', erro: 'x' }).fila
  f = F.adicionar(f, { id: 'c', arquivo: 'c.opus', bytes: 1 }, T0)
  assert.equal(F.proximo(f, T0 + 1000).id, 'c')
  assert.equal(F.proximaEspera(f, T0 + 1000), 0)
  const semC = { ...f, itens: f.itens.filter((i) => i.id !== 'c') }
  assert.equal(F.proximaEspera(semC, T0 + 1000), F.atraso(1) - 1000, 'the soonest backoff, not 0 and not null')
  assert.equal(F.proximo(semC, T0 + F.atraso(1)).id, 'a', 'the oldest ready goes first')
})

test('criarVoz: died mid-send, reopened: the crashed note waits, a new recording goes out', () => {
  const antes = montar()
  antes.voz.enfileirar({ id: 'a', arquivo: 'a.opus', bytes: 1 })
  const depois = montar(antes.mem['voz-fila'])
  assert.equal(depois.voz.item('a').estado, 'falhou')
  depois.voz.enfileirar({ id: 'c', arquivo: 'c.opus', bytes: 1 })
  assert.deepEqual(depois.enviados.map((e) => e.id), ['c'])
})

test('ler: a crash pause persisted by 0.2.x reads as no pause, the token one stays', () => {
  assert.equal(F.ler(JSON.stringify({ itens: [], pausa: 'crash' })).pausa, null)
  assert.equal(F.ler({ itens: [], pausa: 'token' }).pausa, 'token')
})
