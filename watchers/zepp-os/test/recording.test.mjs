import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_RECORDING_MS, WARN_AT_MS, KEEP_MS, NOTE_MAX_BYTES, READ_MS, SAVE_CAP_MS,
  recordingEnd, onLeave, backAction, clock, clockText, fileReady, queueWait, ignoreStop, stepElapsed, STOP_GUARD_MS, MAX_STEP_MS,
  SILENCE_CHECK_MS, QUIET_STOP_WINDOWS, trackSilence, silenceAction,
} from '../shared/recording.js'
import { BACK_AGAIN_MS } from '../shared/keys.js'

test('10-minute limit, warning 30 s before it', () => {
  assert.equal(MAX_RECORDING_MS, 600000)
  assert.equal(WARN_AT_MS, MAX_RECORDING_MS - 30000)
  assert.equal(recordingEnd(999), 'short')
  assert.equal(recordingEnd(1000), 'ok')
  assert.equal(recordingEnd(569999), 'ok')
  assert.equal(recordingEnd(570000), 'warn')
  assert.equal(recordingEnd(599999), 'warn')
  assert.equal(recordingEnd(600000), 'limit')
  assert.ok(NOTE_MAX_BYTES >= 1.2e6 && NOTE_MAX_BYTES <= 1.4e6, 'a 10-minute note at ~2 KB/s')
})

test('leaving the page keeps a note past KEEP_MS, drops a shorter one', () => {
  assert.equal(onLeave(KEEP_MS), 'discard')
  assert.equal(onLeave(KEEP_MS + 1), 'keep')
})

// 0.3.1: "stop, then BACK to go home" deleted a 9-minute note while it was being saved.
test('backAction: BACK while saving keeps the note; a long recording asks before discarding', () => {
  const T = 1e6
  const back = (o) => backAction({ recordingMs: null, saving: false, backAt: null, now: T, ...o })
  assert.equal(back({ saving: true }), 'leave', 'a stopped note being saved is kept')
  assert.equal(back({ saving: true, backAt: T - 1 }), 'leave', 'even on a second BACK')
  assert.equal(back({}), 'leave', 'nothing held: the system leaves')
  assert.equal(back({ recordingMs: KEEP_MS }), 'discard')
  assert.equal(back({ recordingMs: KEEP_MS + 1 }), 'confirm')
  assert.equal(back({ recordingMs: KEEP_MS + 1, backAt: T - BACK_AGAIN_MS }), 'discard', 'second BACK at exactly 3 s')
  assert.equal(back({ recordingMs: KEEP_MS + 1, backAt: T - BACK_AGAIN_MS - 1 }), 'confirm', 'past 3 s it asks again')
})

test('clock counts up, then down for the last 30 s', () => {
  assert.equal(clock(7400), '0:07')
  assert.equal(clock(600000), '10:00')
  assert.equal(clock(-5), '0:00')
  assert.equal(clockText(569999), '9:29')
  assert.equal(clockText(570000), '0:30')
  assert.equal(clockText(599001), '0:01')
  assert.equal(clockText(599999), '0:01')
})

// 0.2.2: the T-Rex 3 sent 82 bytes (one 60 ms packet) of a note several seconds long, read right after stop().
test('fileReady: only after STOP and two equal non-empty sizes read after it', () => {
  const t = 1000
  const read = (...bytes) => bytes.map((b, i) => ({ at: t + (i + 1) * READ_MS, bytes: b }))
  const ready = (readings, stoppedAt, now = t + 1000) => fileReady({ readings, stoppedAt, since: t, now })
  assert.equal(ready(read(82, 82), null), 'wait', 'no STOP event yet, even with a steady size')
  assert.equal(ready(read(82, 82), t), 'ready')
  assert.equal(ready(read(82, 4000), t), 'wait', 'still growing')
  assert.equal(ready(read(82, 4000, 9000, 9000), t), 'ready', 'the last two agree')
  assert.equal(ready(read(82), t), 'wait', 'one reading is not two')
  assert.equal(ready(read(0, 0), t), 'wait', 'an empty file is not finished')
  assert.equal(ready(read(9000, 9000, 9000), t + 2 * READ_MS + 1), 'wait', 'readings before STOP do not count')
  assert.equal(ready(read(9000, 9000, 9000, 9000), t + 2 * READ_MS + 1), 'ready')
})

test('fileReady: the cap queues whatever there is, at exactly 3 s', () => {
  const t = 1000
  const readings = [{ at: t + 200, bytes: 82 }, { at: t + 400, bytes: 4000 }]
  assert.equal(fileReady({ readings, stoppedAt: null, since: t, now: t + SAVE_CAP_MS - 1 }), 'wait')
  assert.equal(fileReady({ readings, stoppedAt: null, since: t, now: t + SAVE_CAP_MS }), 'cap')
  assert.equal(fileReady({ readings, stoppedAt: t, since: t, now: t + SAVE_CAP_MS }), 'cap')
  assert.equal(SAVE_CAP_MS, 3000)
})

// 0.3.2: a note queued on 'cap' was sent at once, its size taken while the Recorder still flushed it.
test('queueWait: a note saved on the cap waits out the flush before it is sent', () => {
  assert.equal(queueWait('cap'), SAVE_CAP_MS)
  assert.equal(queueWait('ready'), 0)
})

// A double tap opens the page and its second tap would stop (and drop) the new note.
test('ignoreStop: taps right after the page opens do not stop it', () => {
  assert.equal(ignoreStop(STOP_GUARD_MS - 1), true)
  assert.equal(ignoreStop(STOP_GUARD_MS), false)
  assert.equal(ignoreStop(0), true)
  assert.equal(ignoreStop(-1), false, 'a clock set back never blocks the stop')
  assert.ok(STOP_GUARD_MS < 1000, 'shorter than the stray-tap discard, so a real stop still works')
})

// A time sync can move the watch's clock mid-recording.
test('stepElapsed: a clock set back counts 0, a jump forward at most MAX_STEP_MS', () => {
  assert.equal(stepElapsed(5000, 1e6, 1e6 + 1000), 6000, 'a normal tick')
  assert.equal(stepElapsed(5000, 1e6, 1e6 + MAX_STEP_MS), 5000 + MAX_STEP_MS, 'a late tick counts whole')
  assert.equal(stepElapsed(5000, 1e6, 1e6 + 3600e3), 5000 + MAX_STEP_MS, 'an hour forward does not hit the limit')
  assert.equal(stepElapsed(5000, 1e6, 1e6 - 3600e3), 5000, 'an hour back does not run past it')
})

// A stray touch or a covered mic kept the screen on for up to 10 minutes, then sent 1.3 MB the bridge refused.
test('trackSilence / silenceAction: six silent windows in a row stop; nothing heard is discarded', () => {
  const start = { run: 0, heard: false }
  const quiet = (n) => Array(n).fill(true)
  const act = (state) => silenceAction(state, true)
  assert.equal(act(trackSilence(start, quiet(QUIET_STOP_WINDOWS - 1))), null, 'under a minute goes on')
  assert.equal(act(trackSilence(start, quiet(QUIET_STOP_WINDOWS))), 'discard', 'a minute of nothing')
  assert.equal(silenceAction(trackSilence(start, quiet(QUIET_STOP_WINDOWS)), false), null, 'a word just begun is not cut')
  const spoke = trackSilence(start, [false, ...quiet(QUIET_STOP_WINDOWS - 1)])
  assert.equal(act(spoke), null, 'the spoken window breaks the run')
  assert.equal(act(trackSilence(spoke, [true])), 'stop', 'speech then a minute of nothing is sent')
  assert.equal(act(trackSilence(start, [...quiet(5), false, ...quiet(5)])), null, 'a word every minute keeps it going')
  assert.deepEqual(trackSilence(start, []), start, 'no new window changes nothing')
  assert.equal(QUIET_STOP_WINDOWS * SILENCE_CHECK_MS, 60000)
})
