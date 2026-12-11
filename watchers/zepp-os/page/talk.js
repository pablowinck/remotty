import * as hmUI from '@zos/ui'
import { back } from '@zos/router'
import { create, id, codec } from '@zos/media'
import { statSync, openSync, readSync, closeSync, O_RDONLY } from '@zos/fs'
import { KEY_SELECT, KEY_BACK, KEY_EVENT_CLICK } from '@zos/interaction'
import { BasePage } from '@zeppos/zml/base-page'
import { MAX_RECORDING_MS, BYTES_PER_S, READ_MS, SAVE_CAP_MS, recordingEnd, onLeave, backAction, clock, clockText, fileReady, queueWait, ignoreStop, stepElapsed, SILENCE_CHECK_MS, trackSilence, silenceAction } from '../shared/recording'
import { silentWindows } from '../shared/packet'
import { COLOR, text, fullScreen, arc, keepLit, releaseLit } from '../shared/ui'
import { t } from '../shared/i18n'
import { BACK_AGAIN_MS } from '../shared/keys'

const app = () => getApp()._options
// The screen stays on for the whole recording: the docs (setWakeUpRelaunch) say the system exits a mini
// app 10 s after its screen goes off, which would cut the note there (README, "Decisions"). The battery
// cost is kept down by a 1 s tick instead of 0.2.x's 250 ms; the tick reads the clock, so a late one
// still stops the note at the limit, and adds up the steps, so a clock set back or forward does not.
const LIT_MS = MAX_RECORDING_MS + 5000
const TICK_MS = 1000
// At most three 10 s windows per silence check (~22 KB each): a Recorder that flushes in bursts is
// read over several checks instead of in one large buffer.
const SILENCE_READ_BYTES = 64 * 1024
const recordHint = () => t('Tap: send') + '\n' + t('BACK: discard')

// Opened by a tap: it records at once. A tap or SELECT stops it, waits for the file to be saved and
// queues it (shared/voice.js sends it). BACK discards a short note; a longer one needs BACK twice, and
// leaving the page any other way (BACK while saving included) keeps it. A ring fills over MAX_RECORDING_MS; the warning turns it
// amber and the clock counts down.
Page(
  BasePage({
    build() {
      app().globalData.talkOpen = true
      this.builtAt = Date.now()
      fullScreen(0, () => this.stop())
      arc(0, 0, 360, COLOR.ring, 12)
      this.ring = arc(0, 270, 270, COLOR.red, 12)
      this.title = text(90, 120, 300, 40, 28, COLOR.red, t('Recording'))
      this.clock = text(120, 170, 240, 90, 72, COLOR.white, '0:00')
      // The limit, so 10:00 is no surprise when the 9:30 cue plays.
      this.limit = text(190, 252, 100, 30, 24, COLOR.grey, clock(MAX_RECORDING_MS))
      this.hint = text(90, 280, 300, 80, 24, COLOR.grey, recordHint())
      this.releaseKeys = app().keys((key, ev) => this.onKey(key, ev))
      this.record()
    },

    record() {
      this.voice = app().voice()
      const slot = this.voice.newRecording()
      if (!slot.ok) return this.fail(t('Queue full'), t('Send or clear notes first'))
      // Held before start(): a START that reports false may come before start() returns.
      this.recording = slot
      try {
        this.recorder = create(id.RECORDER)
        this.listen()
        this.recorder.setFormat(codec.OPUS, { target_file: 'data://' + slot.file })
        this.recorder.start()
      } catch (e) {
        this.recording = null
        return this.fail(t('Mic unavailable'), t('Check app permissions'))
      }
      if (!this.recording) return
      this.elapsed = 0
      this.lastAt = Date.now()
      this.silence = { run: 0, heard: false, readFrom: 0, checkedMs: 0 }
      keepLit(LIT_MS)
      app().vibrate('SHORT_STRONG')
      this.timer = setInterval(() => this.tick(), TICK_MS)
    },

    // In its own try: without the STOP event the save still ends at the 3 s cap, so recording goes on.
    listen() {
      this.stoppedAt = null
      try {
        this.recorder.addEventListener(this.recorder.event.START, (ok) => this.onStart(ok))
        this.recorder.addEventListener(this.recorder.event.STOP, () => (this.stoppedAt = Date.now()))
      } catch (e) {
        // stoppedAt stays null: fileReady waits out the cap
      }
    },

    // START reports a boolean; undefined says nothing, false means the microphone never started.
    onStart(ok) {
      if (ok !== false || !this.recording) return
      this.voice.discard(this.close().file)
      this.fail(t('Mic unavailable'), t('Check app permissions'))
    },

    // The recording's length so far (shared/recording.js stepElapsed).
    measure() {
      const now = Date.now()
      this.elapsed = stepElapsed(this.elapsed, this.lastAt, now)
      this.lastAt = now
      return this.elapsed
    },

    tick() {
      const ms = this.measure()
      const end = recordingEnd(ms)
      if (end === 'limit') return this.stop('LIMIT')
      if (ms - this.silence.checkedMs >= SILENCE_CHECK_MS && this.checkSilence(ms)) return
      if (end === 'warn' && !this.warned) {
        this.warned = true
        app().vibrate('WARNING')
        this.ring.setProperty(hmUI.prop.COLOR, COLOR.amber)
        this.clock.setProperty(hmUI.prop.COLOR, COLOR.amber)
      }
      this.ring.setProperty(hmUI.prop.END_ANGLE, 270 + Math.round((360 * ms) / MAX_RECORDING_MS))
      this.clock.setProperty(hmUI.prop.TEXT, clockText(ms))
    },

    // Reads the frames written since the last check (shared/recording.js trackSilence). → true if it
    // ended the recording. A Recorder that writes nothing until STOP leaves no windows: the note goes on.
    checkSilence(ms) {
      const s = this.silence
      s.checkedMs = ms
      const size = fileSize(this.recording.file)
      const unread = size - s.readFrom
      if (unread <= 0) return false
      const length = Math.min(unread, SILENCE_READ_BYTES)
      const { span, quiet, tailQuiet } = silentWindows(readSlice(this.recording.file, s.readFrom, length))
      s.readFrom += span
      Object.assign(s, trackSilence(s, quiet))
      // Bytes left unread may hold speech: act only once the read reached the end of the file.
      const action = silenceAction(s, tailQuiet && length === unread)
      if (action === 'discard') this.nothingRecorded(this.close().file, t('No sound heard'))
      else if (action === 'stop') this.stop('LIMIT', t('Stopped: silence'))
      return Boolean(action)
    },

    onKey(key, ev) {
      if (ev !== KEY_EVENT_CLICK) return false
      if (key === KEY_SELECT) {
        this.stop()
        return true
      }
      if (key !== KEY_BACK) return false
      const now = Date.now()
      const recordingMs = this.recording ? this.measure() : null
      const action = backAction({ recordingMs, saving: Boolean(this.saving), backAt: this.backAt ?? null, now })
      // If the system leaves the page even on 'confirm', onDestroy keeps the note.
      if (action === 'confirm') {
        this.backAt = now
        app().vibrate('SHORT_STRONG')
        this.hint.setProperty(hmUI.prop.TEXT, t('BACK again to discard'))
        // Past BACK_AGAIN_MS the next BACK only asks again: the hint must not promise a discard.
        if (this.backHint) clearTimeout(this.backHint)
        this.backHint = setTimeout(() => this.recording && this.hint.setProperty(hmUI.prop.TEXT, recordHint()), BACK_AGAIN_MS)
        return true
      }
      if (action === 'discard') this.discard()
      // The system's own BACK leaves the page: calling back() too could pop the home screen as well,
      // where a JS app may not intercept the click (README, "Limits").
      return false
    },

    // Stop, wait for the file, queue; under 1 s it was a stray tap, thrown away. Taps while saving do nothing,
    // nor the second tap of the double tap that opened the page (STOP_GUARD_MS).
    // done: the vibration once queued; 'LIMIT' says "cut at the limit", unlike a stop the user made.
    // headline: why it stopped by itself, held on screen 1 s after queueing, so a silence stop and
    // the 10:00 limit (same cue) read apart.
    stop(done = 'NOTIFICATION', headline = null) {
      if (this.saving) return
      if (ignoreStop(Date.now() - this.builtAt)) return
      if (!this.recording) return back()
      const ms = this.measure()
      const recording = this.close()
      if (recordingEnd(ms) === 'short') return this.drop(recording.file, 'DURATION')
      this.saving = { ...recording, done, headline }
      this.readings = []
      this.stopCalledAt = Date.now()
      this.title.setProperty(hmUI.prop.TEXT, headline || t('Saving…'))
      this.title.setProperty(hmUI.prop.COLOR, COLOR.grey)
      this.hint.setProperty(hmUI.prop.TEXT, '')
      this.limit.setProperty(hmUI.prop.TEXT, '')
      this.timer = setInterval(() => this.check(), READ_MS)
    },

    // The Recorder writes the file after stop() returns: queue it only once fileReady says so.
    check() {
      const now = Date.now()
      this.readings.push({ at: now, bytes: fileSize(this.saving.file) })
      const r = fileReady({ readings: this.readings, stoppedAt: this.stoppedAt, since: this.stopCalledAt, now })
      if (r === 'wait') return
      const { id: voiceId, file, done, headline } = this.saving
      this.stopSaving()
      const bytes = this.readings[this.readings.length - 1].bytes
      if (!bytes) return this.nothingRecorded(file)
      const warning = r === 'cap' ? (this.stoppedAt === null ? 'no STOP event in 3 s' : 'file still growing at 3 s') : undefined
      this.voice.enqueue({ id: voiceId, file, bytes, warning, wait: queueWait(r) })
      app().vibrate(done)
      if (headline) this.leaving = setTimeout(back, 1000)
      else back()
    },

    nothingRecorded(file, headline = t('Nothing recorded')) {
      this.voice.discard(file)
      app().vibrate('STRONG_REMINDER')
      this.hint.setProperty(hmUI.prop.TEXT, '')
      this.limit.setProperty(hmUI.prop.TEXT, '')
      this.title.setProperty(hmUI.prop.TEXT, headline)
      this.title.setProperty(hmUI.prop.COLOR, COLOR.red)
      this.leaving = setTimeout(back, 1500)
    },

    stopSaving() {
      if (this.timer) clearInterval(this.timer)
      this.timer = null
      this.saving = null
    },

    discard() {
      const recording = this.recording ? this.close() : this.saving
      if (!recording) return
      this.stopSaving()
      this.voice.discard(recording.file)
      app().vibrate('DURATION')
    },

    // The page goes without a stop (system BACK, swipe, kill). A note longer than KEEP_MS is queued as it
    // is: the file is read only when it is sent, long after the Recorder flushed it. A shorter one goes.
    keep() {
      if (this.saving) {
        const { id: voiceId, file } = this.saving
        this.stopSaving()
        return this.enqueueAsIs(voiceId, file, 'saving cut short: page closed')
      }
      if (!this.recording) return
      const ms = this.measure()
      if (onLeave(ms) === 'discard') return this.discard()
      const { id: voiceId, file } = this.close()
      this.enqueueAsIs(voiceId, file, 'page closed while recording', ms)
    },

    // The size is a guess until send time (app.js reads it then), and the send waits out the save cap:
    // the Recorder may still be flushing the file.
    enqueueAsIs(voiceId, file, warning, ms = 0) {
      const bytes = Math.max(fileSize(file), Math.round((ms / 1000) * BYTES_PER_S), 1)
      this.voice.enqueue({ id: voiceId, file, bytes, warning, wait: SAVE_CAP_MS })
    },

    drop(file, vibration) {
      this.voice.discard(file)
      app().vibrate(vibration)
      back()
    },

    // Stops the recorder and the screen-on; returns the recording, which this page no longer holds.
    close() {
      const recording = this.recording
      this.recording = null
      if (this.timer) clearInterval(this.timer)
      this.timer = null
      if (this.backHint) clearTimeout(this.backHint)
      try {
        this.recorder.stop()
      } catch (e) {
        // the file is checked by size next, up to the 3 s cap
      }
      releaseLit()
      return recording
    },

    // A short headline where the clock was, and the way out under it.
    fail(headline, detail) {
      app().vibrate('STRONG_REMINDER')
      this.title.setProperty(hmUI.prop.TEXT, '')
      text(60, 150, 360, 110, 32, COLOR.red, headline + '\n' + detail)
      this.clock.setProperty(hmUI.prop.TEXT, '')
      this.limit.setProperty(hmUI.prop.TEXT, '')
      this.hint.setProperty(hmUI.prop.TEXT, t('Tap to go back'))
    },

    // No stopVibration() here: "queued" and "discarded" vibrate right before the page goes, and
    // app.js stops every pulse on its own timer anyway.
    onDestroy() {
      app().globalData.talkOpen = false
      if (this.leaving) clearTimeout(this.leaving)
      this.keep()
      if (this.releaseKeys) this.releaseKeys()
      // Reports of the Recorder locking up on the GTR4 when a page leaves without releasing it.
      if (this.recorder && this.recorder.destroy) this.recorder.destroy()
    },
  }),
)

function fileSize(file) {
  try {
    const info = statSync({ path: file })
    return (info && info.size) || 0
  } catch (e) {
    return 0
  }
}

// → bytes [offset, offset + length) of file; empty if it cannot be read (a read that fails mid-recording
// only skips that silence check).
function readSlice(file, offset, length) {
  const buffer = new ArrayBuffer(length)
  let fd = null
  try {
    fd = openSync({ path: file, flag: O_RDONLY })
    const got = readSync({ fd, buffer, options: { position: offset } })
    return new Uint8Array(buffer, 0, typeof got === 'number' ? Math.max(0, Math.min(got, length)) : length)
  } catch (e) {
    return new Uint8Array(0)
  } finally {
    try {
      if (fd !== null) closeSync(fd)
    } catch (e) {
      // the handle goes with the page
    }
  }
}
