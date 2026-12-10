// The voice queue as the watch screens use it. Pure apart from what is injected, so node --test
// runs it with fakes; app.js wires LocalStorage, rmSync, the binary request and setTimeout.
import * as F from './voz-fila.js'

const CHAVE = 'voz-fila'

function mensagem(e) {
  return String((e && e.message) || e)
}

// storage: getItem/setItem. apagar(arquivo). enviarArquivo(item, aoEstado('transferred' | 'error', erro?)):
// 'transferred' once the phone holds the bytes.
// relogio: { setTimeout, clearTimeout, agora }. avisar(resumo) after every change.
export function criarVoz({ storage, apagar, enviarArquivo, relogio, avisar = () => {} }) {
  const ouvintes = []
  let fila = F.ler(storage.getItem(CHAVE))
  let timer = null

  function salvar(nova) {
    if (nova === fila) return
    fila = nova
    storage.setItem(CHAVE, JSON.stringify(fila))
    avisar(F.resumo(fila))
    ouvintes.forEach((fn) => fn(fila))
  }

  function aplicar(id, evento) {
    const r = F.transicao(fila, id, evento, relogio.agora())
    // Saved before the delete: a crash in between leaves an orphan file, never a lost recording.
    salvar(r.fila)
    if (r.apagar) apagarSemErro(r.apagar)
  }

  function apagarSemErro(arquivo) {
    try {
      apagar(arquivo)
    } catch (e) {
      // an orphan file only costs space; the item is already gone
    }
  }

  function programar() {
    if (timer !== null) relogio.clearTimeout(timer)
    timer = null
    const espera = F.proximaEspera(fila, relogio.agora())
    if (espera !== null) timer = relogio.setTimeout(andar, espera + 50)
  }

  function andar() {
    timer = null
    const agora = relogio.agora()
    salvar(F.soltarPresos(fila, agora - F.PRESO_MS, agora))
    const item = F.proximo(fila, agora)
    if (item) iniciar(item)
    programar()
  }

  function iniciar(item) {
    aplicar(item.id, { tipo: 'transferindo' })
    const aoEstado = (estado, erro) => {
      if (estado === 'transferred') aplicar(item.id, { tipo: 'transferido' })
      else depois(item.id, { tipo: 'falha', erro: erro || 'transfer ' + estado })
    }
    try {
      enviarArquivo(item, aoEstado)
    } catch (e) {
      depois(item.id, { tipo: 'falha', erro: mensagem(e) })
    }
  }

  function depois(id, evento) {
    aplicar(id, evento)
    programar()
  }

  salvar(F.aoAbrir(fila, relogio.agora()))

  return {
    novaGravacao() {
      const pode = F.podeGravar(fila)
      if (!pode.ok) return pode
      const id = F.novoId(relogio.agora(), Math.random())
      return { ok: true, id, arquivo: 'voz-' + id + '.opus' }
    },
    enfileirar({ id, arquivo, bytes, aviso }) {
      salvar(F.adicionar(fila, { id, arquivo, bytes, aviso }, relogio.agora()))
      andar()
    },
    pendentes: () => fila.itens.filter((i) => i.estado !== 'falhou'),
    falhados: () => fila.itens.filter((i) => i.estado === 'falhou'),
    pausa: () => fila.pausa,
    item: (id) => fila.itens.find((i) => i.id === id) || null,
    // The "Send pending" button, a BLE reconnect, a working /estado: skip the backoff and the 401 pause.
    enviarPendentes() {
      salvar(F.retomar(fila))
      andar()
    },
    // voice.result from the side service: { id, status, error }.
    aoResultado({ id, status, error }) {
      depois(id, { tipo: 'resposta', status: Number(status) || 0, erro: error || null })
      andar()
    },
    reenviarFalhados() {
      salvar(F.reenviarFalhados(fila))
      andar()
    },
    // App onDestroy: a clean exit mid-send is not a crash, so next start resends it by itself.
    aoFechar() {
      if (timer !== null) relogio.clearTimeout(timer)
      timer = null
      salvar(F.soltarPresos(fila, Infinity, relogio.agora()))
    },
    limparFalhados() {
      const r = F.limparFalhados(fila)
      salvar(r.fila)
      r.apagar.forEach(apagarSemErro)
    },
    aoMudar(fn) {
      ouvintes.push(fn)
      return () => ouvintes.splice(ouvintes.indexOf(fn), 1)
    },
  }
}
