// Which pulses each screen event plays, without @zos/* so node --test covers it; app.js plays them.
// On a T-Rex 3 the watch kept vibrating after an error (STRONG_REMINDER, started and never stopped).
// So every plan is finite and ends in stop(): only the scenes below reach the motor, each pulse is
// cut at its ceiling, and STRONG_REMINDER becomes short pulses timed by the app, not by the firmware.

// How long each scene may run before the app calls stop(), ms. The docs give 20 ms for SHORT_* and
// 600 ms for DURATION; NOTIFICATION is "two short vibrations" with no length, so it gets the most.
// PAUSE is silence between two pulses of a sequence.
const CEILING_MS = { SHORT_STRONG: 250, SHORT_MIDDLE: 250, NOTIFICATION: 800, DURATION: 700, PAUSE: 350 }
const SEQUENCES = {
  // Three, so an error never feels like the two pulses of NOTIFICATION ("done").
  STRONG_REMINDER: ['SHORT_STRONG', 'SHORT_STRONG', 'SHORT_STRONG'],
  // 30 s left: two strong pulses apart, unlike any other cue, to be felt through a sleeve.
  WARNING: ['SHORT_STRONG', 'PAUSE', 'SHORT_STRONG'],
  // Cut at the limit: long then "done", so it never reads as a stop the user made.
  LIMIT: ['DURATION', 'NOTIFICATION'],
}
export const MAX_MS = 1500

// scene: a VIBRATOR_SCENE_* name without the prefix, or a sequence above. → { pulses: [{ scene, at }], end }:
// start each pulse at `at` ms (after a stop()), stop() at `end`. An unknown scene (CALL, TIMER...) plays nothing.
export function vibrationPlan(scene) {
  const has = (obj) => Object.prototype.hasOwnProperty.call(obj, scene) // 'toString' is in every object
  const scenes = has(SEQUENCES) ? SEQUENCES[scene] : has(CEILING_MS) && scene !== 'PAUSE' ? [scene] : []
  let at = 0
  const pulses = []
  scenes.forEach((s) => {
    if (s !== 'PAUSE') pulses.push({ scene: s, at })
    at += CEILING_MS[s]
  })
  return { pulses, end: at }
}
