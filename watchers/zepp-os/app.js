import { BaseApp } from '@zeppos/zml/base-app'
import { LocalStorage } from '@zos/storage'
import { rmSync, statSync, readdirSync, openSync, readSync, closeSync, O_RDONLY } from '@zos/fs'
import { onKey, offKey } from '@zos/interaction'
import { Vibrator, VIBRATOR_SCENE_SHORT_STRONG, VIBRATOR_SCENE_SHORT_MIDDLE, VIBRATOR_SCENE_NOTIFICATION, VIBRATOR_SCENE_DURATION } from '@zos/sensor'
import { createVoice } from './shared/voice'
import { createKeys } from './shared/keys'
import { vibrationPlan } from './shared/vibration'
import { sendChunks, CHUNK_TIMEOUT_MS } from './shared/packet'
import { errorText } from './shared/text'

// BaseApp keeps this same object and fills messaging in onCreate.
const globalData = {}

function fileSize(file) {
  try {
    const info = statSync({ path: file })
    return (info && info.size) || 0
  } catch (e) {
    return 0
  }
}

// The app's /data root; the docs only show subdirectories, so both spellings are tried.
function dataFiles() {
  for (const path of ['.', '']) {
    try {
      const names = readdirSync({ path })
      if (names) return names
    } catch (e) {
      // try the next spelling
    }
  }
  return []
}

// Not TransferFile: sendFile rebooted the T-Rex 3 (0.2.0). Not one request either: a 10-minute note is
// ~1.2 MB (shared/packet.js). The file is read one chunk at a time and its size taken now, not at queue
// time: a note kept when its page died may have grown since.
function sendFile(item, onState) {
  const total = fileSize(item.file)
  const fd = openSync({ path: item.file, flag: O_RDONLY })
  const read = (offset, length) => {
    const buffer = new ArrayBuffer(length)
    const got = readSync({ fd, buffer, options: { position: offset } })
    // sendChunks refuses a short read; a firmware that returns no count keeps the whole buffer.
    return typeof got === 'number' && got < length ? buffer.slice(0, Math.max(got, 0)) : buffer
  }
  // A Buffer, not the ArrayBuffer: ZML's request takes a plain object (an ArrayBuffer too) for JSON-RPC.
  const request = (packet) => globalData.messaging.request(Buffer.from(packet), { timeout: CHUNK_TIMEOUT_MS })
  sendChunks({ id: item.id, total, read, request, onProgress: (offset) => onState('progress', Math.floor((offset * 100) / total)) })
    .then(() => onState('transferred'))
    .catch((e) => onState('error', errorText(e)))
    .then(() => {
      try {
        closeSync(fd)
      } catch (e) {
        // the handle goes with the app anyway
      }
    })
}

// The voice queue lives in the App so it survives page changes; pages call getApp()._options.voice().
// Created on first use, not in onCreate: the App Service shares this App and has 600 ms per run.
function voice() {
  if (globalData.voice) return globalData.voice
  globalData.voice = createVoice({
    storage: new LocalStorage(),
    remove: (file) => rmSync({ path: file }),
    sendFile,
    files: dataFiles,
    fileSize,
    clock: { setTimeout, clearTimeout, now: () => Date.now() },
    // The phone shows the queue on the Settings page.
    report: (summary) => globalData.messaging.call({ method: 'voice.queue', params: summary }).catch(() => {}),
  })
  return globalData.voice
}

const keys = createKeys({ onKey, offKey })
let vibrator = null
let vibrationTimers = []
const MODE = {
  SHORT_STRONG: VIBRATOR_SCENE_SHORT_STRONG,
  SHORT_MIDDLE: VIBRATOR_SCENE_SHORT_MIDDLE,
  NOTIFICATION: VIBRATOR_SCENE_NOTIFICATION,
  DURATION: VIBRATOR_SCENE_DURATION,
}

function stopVibration() {
  vibrationTimers.forEach((t) => clearTimeout(t))
  vibrationTimers = []
  try {
    if (vibrator) vibrator.stop()
  } catch (e) {
    // nothing is vibrating
  }
}

function pulse(scene) {
  try {
    vibrator.stop()
    vibrator.start({ mode: MODE[scene] })
  } catch (e) {
    // a watch without a motor still works
  }
}

// scene: 'SHORT_STRONG', 'NOTIFICATION', 'STRONG_REMINDER', 'WARNING'...; the screens speak in vibrations
// (README, "Vibrations"). The plan is finite and always ends in stop(): a scene the firmware repeats stops anyway.
function vibrate(scene) {
  stopVibration()
  const { pulses, end } = vibrationPlan(scene)
  if (!pulses.length) return
  try {
    vibrator = vibrator || new Vibrator()
  } catch (e) {
    return // a watch without a motor still works
  }
  pulse(pulses[0].scene)
  pulses.slice(1).forEach((p) => vibrationTimers.push(setTimeout(() => pulse(p.scene), p.at)))
  vibrationTimers.push(setTimeout(stopVibration, end))
}

App(
  BaseApp({
    globalData,
    voice,
    keys,
    vibrate,
    stopVibration,
    onBleChanged(connected) {
      if (connected && globalData.voice) globalData.voice.resume()
    },
    onDestroy() {
      stopVibration()
      if (globalData.voice) globalData.voice.onClose()
    },
    onCall(msg) {
      if (msg && msg.method === 'voice.result' && globalData.voice) globalData.voice.onResult(msg.params || {})
    },
  }),
)
