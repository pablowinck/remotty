import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planoVibracao, MAX_MS } from '../shared/vibracao.js'

const USADAS = ['SHORT_STRONG', 'SHORT_MIDDLE', 'NOTIFICATION', 'DURATION', 'STRONG_REMINDER']

test('every scene the screens use ends in a stop within 1.3 s', () => {
  for (const cena of USADAS) {
    const { pulsos, fim } = planoVibracao(cena)
    assert.ok(pulsos.length > 0, cena + ' vibrates')
    assert.ok(fim > pulsos[pulsos.length - 1].aos, cena + ': the stop comes after the last pulse')
    assert.ok(fim <= MAX_MS, cena + ' stops by ' + MAX_MS + ' ms, not ' + fim)
  }
})

test('STRONG_REMINDER is three timed short pulses, never the firmware scene', () => {
  const { pulsos, fim } = planoVibracao('STRONG_REMINDER')
  assert.deepEqual(pulsos, [
    { cena: 'SHORT_STRONG', aos: 0 },
    { cena: 'SHORT_STRONG', aos: 250 },
    { cena: 'SHORT_STRONG', aos: 500 },
  ])
  assert.equal(fim, 750)
})

test('one pulse for a plain scene, stopped at its ceiling', () => {
  assert.deepEqual(planoVibracao('DURATION'), { pulsos: [{ cena: 'DURATION', aos: 0 }], fim: 700 })
  assert.deepEqual(planoVibracao('SHORT_STRONG'), { pulsos: [{ cena: 'SHORT_STRONG', aos: 0 }], fim: 250 })
})

test('scenes that repeat until stop() (CALL, TIMER) or unknown ones never reach the motor', () => {
  for (const cena of ['CALL', 'TIMER', 'DURATION_LONG', undefined, 'toString', '__proto__']) {
    assert.deepEqual(planoVibracao(cena), { pulsos: [], fim: 0 }, String(cena))
  }
})
