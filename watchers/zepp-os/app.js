import { BaseApp } from '@zeppos/zml/base-app'
import { LocalStorage } from '@zos/storage'
import { rmSync } from '@zos/fs'
import { onKey, offKey } from '@zos/interaction'
import { Vibrator } from '@zos/sensor'
import { criarVoz } from './shared/voz'
import { criarTeclas } from './shared/teclas'

// BaseApp keeps this same object and fills messaging and fileTransferLib in onCreate.
const globalData = {}

// The voice queue lives in the App so it survives page changes; pages call getApp()._options.voz().
// Created on first use, not in onCreate: the App Service shares this App and has 600 ms per run.
function voz() {
  if (globalData.voz) return globalData.voz
  globalData.voz = criarVoz({
    storage: new LocalStorage(),
    apagar: (arquivo) => rmSync({ path: arquivo }),
    enviarArquivo: (item, aoEstado) => {
      const task = globalData.fileTransferLib.sendFile('data://' + item.arquivo, { kind: 'voice', id: item.id })
      task.on('change', (ev) => aoEstado((ev && ev.data && ev.data.readyState) || task.readyState))
    },
    relogio: { setTimeout, clearTimeout, agora: () => Date.now() },
    // The phone shows the queue on the Settings page.
    avisar: (resumo) => globalData.messaging.call({ method: 'voice.queue', params: resumo }).catch(() => {}),
  })
  return globalData.voz
}

const teclas = criarTeclas({ onKey, offKey })
let vibrador = null

// mode: a VIBRATOR_SCENE_* of @zos/sensor; the screens speak in vibrations (README, "Vibrations").
function vibrar(mode) {
  try {
    vibrador = vibrador || new Vibrator()
    vibrador.start({ mode })
  } catch (e) {
    // a watch without a motor still works
  }
}

App(
  BaseApp({
    globalData,
    voz,
    teclas,
    vibrar,
    onBleChanged(connected) {
      if (connected && globalData.voz) globalData.voz.enviarPendentes()
    },
    onCall(msg) {
      if (msg && msg.method === 'voice.result' && globalData.voz) globalData.voz.aoResultado(msg.params || {})
    },
  }),
)
