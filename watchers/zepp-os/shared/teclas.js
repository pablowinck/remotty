// onKey holds one listener for the whole app (the docs: a second registration replaces the first).
// A page takes the keys in build and gives them back in onDestroy; the page below gets its own
// listener again, so the home screen keeps its keys after the talk page closes. Pure: app.js
// passes the real onKey/offKey.
export function criarTeclas({ onKey, offKey }) {
  const pilha = []
  return function tomar(callback) {
    pilha.push(callback)
    onKey({ callback })
    return function soltar() {
      const i = pilha.lastIndexOf(callback)
      if (i < 0) return
      pilha.splice(i, 1)
      offKey()
      if (pilha.length) onKey({ callback: pilha[pilha.length - 1] })
    }
  }
}

export const ARMADO_MS = 5000

// What a key does on the home page's three screens (tela: 'inicio' | 'abas' | 'fila'). tecla and
// evento come from ui.js nomeTecla ('UP', 'long'). Clicks of UP/DOWN stay the system's paging (null).
// Yes/no only on the home screen, retry/clear only on the queue screen: a question pending while
// the owner clears the queue must not get an answer. Clearing takes two holds within ARMADO_MS.
// Returns 'falar' | 'sim' | 'não' | 'reenviar' | 'armar' | 'limpar' | null.
export function acaoDaTecla({ tela, tecla, evento, perguntaPendente, temFalhados, armadoEm, agora }) {
  if (tecla === 'SELECT' && evento === 'click') return 'falar'
  if (evento !== 'long') return null
  if (tela === 'inicio') return perguntaPendente ? { UP: 'sim', DOWN: 'não' }[tecla] || null : null
  if (tela !== 'fila' || !temFalhados) return null
  if (tecla === 'UP') return 'reenviar'
  if (tecla !== 'DOWN') return null
  return armadoEm !== null && agora - armadoEm <= ARMADO_MS ? 'limpar' : 'armar'
}
