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
