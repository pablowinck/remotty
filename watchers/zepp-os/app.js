import { BaseApp } from '@zeppos/zml/base-app'
import { LocalStorage } from '@zos/storage'
import { rmSync, readFileSync } from '@zos/fs'
import { onKey, offKey } from '@zos/interaction'
import { Vibrator, VIBRATOR_SCENE_SHORT_STRONG, VIBRATOR_SCENE_SHORT_MIDDLE, VIBRATOR_SCENE_NOTIFICATION, VIBRATOR_SCENE_DURATION } from '@zos/sensor'
import { criarVoz } from './shared/voz'
import { criarTeclas } from './shared/teclas'
import { planoVibracao } from './shared/vibracao'
import { embrulharVoz } from './shared/pacote'

// BaseApp keeps this same object and fills messaging in onCreate.
const globalData = {}

// The voice queue lives in the App so it survives page changes; pages call getApp()._options.voz().
// Created on first use, not in onCreate: the App Service shares this App and has 600 ms per run.
function voz() {
  if (globalData.voz) return globalData.voz
  globalData.voz = criarVoz({
    storage: new LocalStorage(),
    apagar: (arquivo) => rmSync({ path: arquivo }),
    // Not TransferFile: sendFile rebooted the T-Rex 3 (0.2.0). ZML splits the request into 3518-byte BLE
    // messages itself; a 60 s note is a few hundred KB, the same one-request size amazfit_audio_recorder sends.
    enviarArquivo: (item, aoEstado) => {
      const audio = readFileSync({ path: item.arquivo })
      // A Buffer, not the ArrayBuffer: ZML's request takes a plain object (an ArrayBuffer too) for JSON-RPC.
      globalData.messaging
        .request(Buffer.from(embrulharVoz(item.id, audio)), { timeout: 120000 })
        .then((r) => (r && r.ok ? aoEstado('transferred') : aoEstado('error', (r && r.error) || 'phone refused')))
        .catch((e) => aoEstado('error', 'BLE: ' + ((e && e.message) || e)))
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
      if (globalData.voz) globalData.voz.aoFechar()
    },
    onCall(msg) {
      if (msg && msg.method === 'voice.result' && globalData.voz) globalData.voz.aoResultado(msg.params || {})
    },
  }),
)
