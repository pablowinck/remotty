// The recording page's rules, without @zos/* so node --test covers them. Everything sized by the note's
// length derives from MAX_RECORDING_MS: the queue's byte budget, the warning, the screen-on time.
import { BACK_AGAIN_MS } from './keys.js'

export const MAX_RECORDING_MS = 10 * 60 * 1000
export const WARN_BEFORE_MS = 30000
export const WARN_AT_MS = MAX_RECORDING_MS - WARN_BEFORE_MS
export const SHORT_MS = 1000
// A double tap opens the page and lands its second tap on the stop button: ignore taps this early.
export const STOP_GUARD_MS = 600
// Longer than this, leaving the page keeps the note: one stray BACK or swipe must not lose minutes of speech.
export const KEEP_MS = 10000
// The T-Rex 3 records SILK wideband in 60 ms Opus packets, about 2 KB/s with the Zepp container.
export const BYTES_PER_S = 2200
export const NOTE_MAX_BYTES = (MAX_RECORDING_MS / 1000) * BYTES_PER_S

// ms since the page opened, by the wall clock: one set back reads negative, and must not block every stop.
export function ignoreStop(ms) {
  return ms >= 0 && ms < STOP_GUARD_MS
}

// The recording's length, summed tick by tick: the wall clock can jump (time sync from the phone), so
// a step back counts 0 and a step forward at most MAX_STEP_MS. A late tick (up to 5 s) still counts whole.
export const MAX_STEP_MS = 5000
export function stepElapsed(elapsed, lastAt, now) {
  return elapsed + Math.min(Math.max(now - lastAt, 0), MAX_STEP_MS)
}

export function recordingEnd(ms) {
  if (ms < SHORT_MS) return 'short'
  if (ms >= MAX_RECORDING_MS) return 'limit'
  if (ms >= WARN_AT_MS) return 'warn'
  return 'ok'
}

// The page is going away mid-recording (system BACK, swipe, kill): keep the note or drop a stray tap.
export function onLeave(ms) {
  return ms > KEEP_MS ? 'keep' : 'discard'
}

// BACK on the recording page: 'confirm' (ask again), 'discard', or 'leave' (the system leaves the page and
// onDestroy keeps whatever is held). A note being saved was already sent by the user's stop, so BACK keeps
// it: "stop, then BACK home" lost a 9-minute note (0.3.1). Mid-recording a note past KEEP_MS takes a second
// BACK within BACK_AGAIN_MS. recordingMs: null when no recording runs.
export function backAction({ recordingMs, saving, backAt, now }) {
  if (saving || recordingMs === null) return 'leave'
  if (onLeave(recordingMs) === 'discard') return 'discard'
  return backAt !== null && now - backAt <= BACK_AGAIN_MS ? 'discard' : 'confirm'
}

export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

// Counts up, then down for the last WARN_BEFORE_MS, so the end of a long note can be read at a glance.
export function clockText(ms) {
  return recordingEnd(ms) === 'warn' ? clock(MAX_RECORDING_MS - ms + 999) : clock(ms)
}

export const READ_MS = 200
export const SAVE_CAP_MS = 3000

// After recorder.stop(): is the file finished? The Recorder flushes after stop() returns, so reading
// it at once sent 60 ms of a note several seconds long (0.2.1). Ready once the STOP event came and two
// stat()s taken after it agree on a non-empty size. readings: [{ at, bytes }], oldest first, one per
// READ_MS; stoppedAt: Date.now() of the STOP event, or null; since: when stop() was called.
export function fileReady({ readings, stoppedAt, since, now }) {
  if (now - since >= SAVE_CAP_MS) return 'cap'
  if (stoppedAt === null) return 'wait'
  const after = readings.filter((r) => r.at > stoppedAt).slice(-2)
  if (after.length < 2 || !after[1].bytes) return 'wait'
  return after[0].bytes === after[1].bytes ? 'ready' : 'wait'
}

// ms before the queue may send a saved note. On 'cap' the Recorder may still be flushing, and the
// sender takes the file's size when it starts: sending at once cut a long note short.
export function queueWait(r) {
  return r === 'cap' ? SAVE_CAP_MS : 0
}

// A recording with no sound for QUIET_STOP_WINDOWS windows of 10 s in a row (shared/packet.js silentWindows)
// stops by itself: a stray touch or a covered mic no longer keeps the screen on for 10 minutes. Nothing
// heard at all: the bridge would answer 422, so it is discarded; speech earlier: it is kept and sent.
export const SILENCE_CHECK_MS = 10000
export const QUIET_STOP_WINDOWS = 6
// state: { run, heard }; quiet: one boolean per new window, oldest first.
export function trackSilence({ run, heard }, quiet) {
  for (const q of quiet) {
    run = q ? run + 1 : 0
    heard = heard || !q
  }
  return { run, heard }
}

// → null (go on), 'stop' (queue what was said) or 'discard' (nothing heard). tailQuiet: the frames after the
// last whole window are silent too, so a word just begun is not cut.
export function silenceAction({ run, heard }, tailQuiet) {
  if (run < QUIET_STOP_WINDOWS || !tailQuiet) return null
  return heard ? 'stop' : 'discard'
}
