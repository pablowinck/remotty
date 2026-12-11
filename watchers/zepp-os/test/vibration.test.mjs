import { test } from 'node:test'
import assert from 'node:assert/strict'
import { vibrationPlan, MAX_MS } from '../shared/vibration.js'

const USED = ['SHORT_STRONG', 'NOTIFICATION', 'DURATION', 'STRONG_REMINDER', 'WARNING', 'LIMIT']

test('every scene the screens use ends in a stop within MAX_MS', () => {
  for (const scene of USED) {
    const { pulses, end } = vibrationPlan(scene)
    assert.ok(pulses.length > 0, scene + ' vibrates')
    assert.ok(end > pulses[pulses.length - 1].at, scene + ': the stop comes after the last pulse')
    assert.ok(end <= MAX_MS, scene + ' stops by ' + MAX_MS + ' ms, not ' + end)
  }
})

test('STRONG_REMINDER is three timed short pulses, never the firmware scene', () => {
  const { pulses, end } = vibrationPlan('STRONG_REMINDER')
  assert.deepEqual(pulses, [
    { scene: 'SHORT_STRONG', at: 0 },
    { scene: 'SHORT_STRONG', at: 250 },
    { scene: 'SHORT_STRONG', at: 500 },
  ])
  assert.equal(end, 750)
})

test('one pulse for a plain scene, stopped at its ceiling', () => {
  assert.deepEqual(vibrationPlan('DURATION'), { pulses: [{ scene: 'DURATION', at: 0 }], end: 700 })
  assert.deepEqual(vibrationPlan('SHORT_STRONG'), { pulses: [{ scene: 'SHORT_STRONG', at: 0 }], end: 250 })
})

// SHORT_MIDDLE: no screen plays it, and app.js has no mode for it.
test('scenes that repeat until stop() (CALL, TIMER), unused or unknown ones never reach the motor', () => {
  for (const scene of ['CALL', 'TIMER', 'DURATION_LONG', 'SHORT_MIDDLE', undefined, 'toString', '__proto__']) {
    assert.deepEqual(vibrationPlan(scene), { pulses: [], end: 0 }, String(scene))
  }
})

test('the 30 s warning and the limit cue differ from every other cue', () => {
  const shape = (scene) => JSON.stringify(vibrationPlan(scene).pulses.map((p) => p.scene))
  const others = ['SHORT_STRONG', 'NOTIFICATION', 'DURATION', 'STRONG_REMINDER'].map(shape)
  assert.deepEqual(vibrationPlan('WARNING').pulses, [{ scene: 'SHORT_STRONG', at: 0 }, { scene: 'SHORT_STRONG', at: 600 }])
  assert.deepEqual(vibrationPlan('LIMIT').pulses, [{ scene: 'DURATION', at: 0 }, { scene: 'NOTIFICATION', at: 700 }])
  for (const cue of ['WARNING', 'LIMIT']) assert.ok(!others.includes(shape(cue)), cue)
  assert.deepEqual(vibrationPlan('PAUSE'), { pulses: [], end: 0 }, 'a pause alone never plays')
})
