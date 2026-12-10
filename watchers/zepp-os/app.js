import { BaseApp } from '@zeppos/zml/base-app'
import { LocalStorage } from '@zos/storage'
import { rmSync } from '@zos/fs'
import { onKey, offKey } from '@zos/interaction'
import { Vibrator, VIBRATOR_SCENE_SHORT_STRONG, VIBRATOR_SCENE_SHORT_MIDDLE, VIBRATOR_SCENE_NOTIFICATION, VIBRATOR_SCENE_DURATION } from '@zos/sensor'
import { criarVoz } from './shared/voz'
import { criarTeclas } from './shared/teclas'
import { planoVibracao } from './shared/vibracao'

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
let timersVibracao = []
const MODO = {
  SHORT_STRONG: VIBRATOR_SCENE_SHORT_STRONG,
  SHORT_MIDDLE: VIBRATOR_SCENE_SHORT_MIDDLE,
  NOTIFICATION: VIBRATOR_SCENE_NOTIFICATION,
  DURATION: VIBRATOR_SCENE_DURATION,
}

function pararVibracao() {
  timersVibracao.forEach((t) => clearTimeout(t))
  timersVibracao = []
  try {
    if (vibrador) vibrador.stop()
  } catch (e) {
    // nothing is vibrating
  }
}

function pulso(cena) {
  try {
    vibrador.stop()
    vibrador.start({ mode: MODO[cena] })
  } catch (e) {
    // a watch without a motor still works
  }
}

// cena: 'SHORT_STRONG', 'NOTIFICATION', 'STRONG_REMINDER'...; the screens speak in vibrations (README,
// "Vibrations"). The plan is finite and always ends in stop(): a scene the firmware repeats stops anyway.
function vibrar(cena) {
  pararVibracao()
  const { pulsos, fim } = planoVibracao(cena)
  if (!pulsos.length) return
  try {
    vibrador = vibrador || new Vibrator()
  } catch (e) {
    return // a watch without a motor still works
  }
  pulso(pulsos[0].cena)
  pulsos.slice(1).forEach((p) => timersVibracao.push(setTimeout(() => pulso(p.cena), p.aos)))
  timersVibracao.push(setTimeout(pararVibracao, fim))
}

App(
  BaseApp({
    globalData,
    voz,
    teclas,
    vibrar,
    pararVibracao,
    onBleChanged(connected) {
      if (connected && globalData.voz) globalData.voz.enviarPendentes()
    },
    onDestroy() {
      pararVibracao()
    },
    onCall(msg) {
      if (msg && msg.method === 'voice.result' && globalData.voz) globalData.voz.aoResultado(msg.params || {})
    },
  }),
)
