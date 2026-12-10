import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_RECORDING_MS, WARN_AT_MS, KEEP_MS, NOTE_MAX_BYTES, READ_MS, SAVE_CAP_MS,
  recordingEnd, onLeave, clock, clockText, fileReady,
} from '../shared/recording.js'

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
