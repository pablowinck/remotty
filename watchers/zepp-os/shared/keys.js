// onKey holds one listener for the whole app (the docs: a second registration replaces the first).
// A page takes the keys in build and gives them back in onDestroy; the page below gets its own
// listener again, so the home screen keeps its keys after the talk page closes. Pure: app.js
// passes the real onKey/offKey.
export function createKeys({ onKey, offKey }) {
  const stack = []
  return function take(callback) {
    stack.push(callback)
    onKey({ callback })
    return function release() {
      const i = stack.lastIndexOf(callback)
      if (i < 0) return
      stack.splice(i, 1)
      offKey()
      if (stack.length) onKey({ callback: stack[stack.length - 1] })
    }
  }
}

export const ARMED_MS = 5000
// A second BACK within this leaves the app mid-transfer, like the recording page's discard.
export const BACK_AGAIN_MS = 3000

// The home page's swiper screens, top to bottom. getSwiperIndex() counts from 1 (its typings and docs);
// on_page counts from 0. An index outside them (undefined: not a swiper) is no screen, so no hold acts.
const SCREENS = ['home', 'tabs', 'queue']
export function screenAt(swiperIndex) {
  return SCREENS[swiperIndex - 1] || null
}

// What a key does on the home page's three screens (screen: 'home' | 'tabs' | 'queue'). key and
// event are names ('UP', 'long'). Clicks of UP/DOWN stay the system's paging (null).
// Yes/no only on the home screen, retry/clear only on the queue screen: a question pending while
// the owner clears the queue must not get an answer. Clearing takes two holds within ARMED_MS.
// BACK leaves the app, which stops a note crossing BLE (it resumes on the next open): while one is
// transferring, the first BACK only asks, and one within BACK_AGAIN_MS of it leaves.
// A question answers on a hold, so the first UP/DOWN click on it ('hint-yes' / 'hint-no') says so
// instead of paging away from it; once `hinted`, clicks page again.
// Returns 'talk' | 'yes' | 'no' | 'hint-yes' | 'hint-no' | 'retry' | 'arm' | 'clear' | 'confirm-leave' | null.
export function keyAction({ screen, key, event, questionPending, hasFailed, armedAt, now, transferring = false, backAt = null, hinted = false }) {
  if (key === 'SELECT' && event === 'click') return 'talk'
  if (key === 'BACK' && event === 'click') return transferring && !(backAt !== null && now - backAt <= BACK_AGAIN_MS) ? 'confirm-leave' : null
  if (event === 'click' && screen === 'home' && questionPending && !hinted) return { UP: 'hint-yes', DOWN: 'hint-no' }[key] || null
  if (event !== 'long') return null
  if (screen === 'home') return questionPending ? { UP: 'yes', DOWN: 'no' }[key] || null : null
  if (screen !== 'queue' || !hasFailed) return null
  if (key === 'UP') return 'retry'
  if (key !== 'DOWN') return null
  return armedAt !== null && now - armedAt <= ARMED_MS ? 'clear' : 'arm'
}
