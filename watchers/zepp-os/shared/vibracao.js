// Which pulses each screen event plays, without @zos/* so node --test covers it; app.js plays them.
// On a T-Rex 3 the watch kept vibrating after an error (STRONG_REMINDER, started and never stopped).
// So every plan is finite and ends in stop(): only the scenes below reach the motor, each pulse is
// cut at its ceiling, and STRONG_REMINDER becomes short pulses timed by the app, not by the firmware.

// How long each scene may run before the app calls stop(), ms. The docs give 20 ms for SHORT_* and
// 600 ms for DURATION; NOTIFICATION is "two short vibrations" with no length, so it gets the most.
const TETO_MS = { SHORT_STRONG: 250, SHORT_MIDDLE: 250, NOTIFICATION: 800, DURATION: 700 }
// Three, so an error never feels like the two pulses of NOTIFICATION ("done").
const SEQUENCIA = { STRONG_REMINDER: ['SHORT_STRONG', 'SHORT_STRONG', 'SHORT_STRONG'] }
export const MAX_MS = 1300

// cena: a VIBRATOR_SCENE_* name without the prefix. → { pulsos: [{ cena, aos }], fim }: start each
// pulse at `aos` ms (after a stop()), stop() at `fim`. An unknown scene (CALL, TIMER...) plays nothing.
export function planoVibracao(cena) {
  const tem = (obj) => Object.prototype.hasOwnProperty.call(obj, cena) // 'toString' is in every object
  const cenas = tem(SEQUENCIA) ? SEQUENCIA[cena] : tem(TETO_MS) ? [cena] : []
  let aos = 0
  const pulsos = cenas.map((c) => {
    const pulso = { cena: c, aos }
    aos += TETO_MS[c]
    return pulso
  })
  return { pulsos, fim: aos }
}
