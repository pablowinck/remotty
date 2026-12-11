import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createKeys, keyAction, screenAt, ARMED_MS, BACK_AGAIN_MS } from '../shared/keys.js'

function fake() {
  const calls = []
  let current = null
  const take = createKeys({
    onKey: ({ callback }) => { current = callback; calls.push('on') },
    offKey: () => { current = null; calls.push('off') },
  })
  return { take, calls, current: () => current }
}

test('createKeys: the pushed page takes the keys and the page below gets them back', () => {
  const k = fake()
  const home = () => 'home'
  const talk = () => 'talk'
  const releaseHome = k.take(home)
  assert.equal(k.current(), home)
  const releaseTalk = k.take(talk)
  assert.equal(k.current(), talk)
  releaseTalk()
  assert.equal(k.current(), home, 'home answers keys again after talk closes')
  releaseTalk()
  assert.equal(k.current(), home, 'a second release changes nothing')
  releaseHome()
  assert.equal(k.current(), null)
  assert.deepEqual(k.calls, ['on', 'on', 'off', 'on', 'off'])
})

const T = 1_000_000
const action = (o) => keyAction({ screen: 'home', key: 'UP', event: 'long', questionPending: false, hasFailed: false, armedAt: null, now: T, ...o })

test('keyAction: yes/no only on the home screen while a question waits', () => {
  assert.equal(action({ questionPending: true }), 'yes')
  assert.equal(action({ questionPending: true, key: 'DOWN' }), 'no')
  assert.equal(action({ questionPending: true, event: 'click', hinted: true }), null, 'a click, once hinted, is system paging')
  assert.equal(action({}), null, 'no question, no answer')
  assert.equal(action({ screen: 'tabs', questionPending: true }), null)
  assert.equal(action({ screen: 'queue', questionPending: true, key: 'DOWN' }), null, 'no "não" leaks to the queue screen')
  assert.equal(action({ screen: 'queue', questionPending: true, hasFailed: true }), 'retry', 'UP on the queue is retry even with a question')
})

// Yes/no is a hold: the obvious click on UP would page away from the question, so the first one says so.
test('keyAction: the first UP/DOWN click on a pending question hints the hold, later clicks page', () => {
  const click = { questionPending: true, event: 'click' }
  assert.equal(action({ ...click }), 'hint-yes')
  assert.equal(action({ ...click, key: 'DOWN' }), 'hint-no')
  assert.equal(action({ ...click, hinted: true }), null, 'hinted once: paging again')
  assert.equal(action({ ...click, questionPending: false }), null, 'no question: paging')
  assert.equal(action({ ...click, screen: 'tabs' }), null, 'only on home')
  assert.equal(action({ ...click, key: 'SELECT' }), 'talk')
  assert.equal(action({ ...click, key: 'BACK', transferring: true }), 'confirm-leave')
})

test('keyAction: SELECT click records on any screen, SELECT hold does nothing', () => {
  for (const screen of ['home', 'tabs', 'queue']) assert.equal(action({ screen, key: 'SELECT', event: 'click' }), 'talk')
  assert.equal(action({ screen: 'queue', key: 'SELECT', hasFailed: true }), null)
})

test('keyAction: on the queue screen, hold UP retries and hold DOWN clears, only with failed notes', () => {
  const q = { screen: 'queue', hasFailed: true }
  assert.equal(action({ ...q }), 'retry')
  assert.equal(action({ ...q, hasFailed: false }), null, 'nothing to retry')
  assert.equal(action({ ...q, key: 'DOWN', hasFailed: false, armedAt: T }), null, 'nothing to clear')
  assert.equal(action({ ...q, event: 'click' }), null)
  assert.equal(action({ screen: 'tabs', hasFailed: true }), null)
})

test('keyAction: clearing takes a second DOWN hold within 5 s', () => {
  const down = { screen: 'queue', key: 'DOWN', hasFailed: true }
  assert.equal(action({ ...down }), 'arm', 'the first hold only arms')
  assert.equal(action({ ...down, armedAt: T - 1000 }), 'clear')
  assert.equal(action({ ...down, armedAt: T - ARMED_MS }), 'clear', 'at exactly 5 s it still clears')
  assert.equal(action({ ...down, armedAt: T - ARMED_MS - 1 }), 'arm', 'past 5 s it arms again')
})

test('keyAction: BACK leaves at once, but mid-transfer only a second BACK within 3 s leaves', () => {
  const back = { key: 'BACK', event: 'click' }
  for (const screen of ['home', 'tabs', 'queue']) assert.equal(action({ ...back, screen }), null, 'no transfer: the system leaves')
  assert.equal(action({ ...back, transferring: true }), 'confirm-leave', 'the first BACK only asks')
  assert.equal(action({ ...back, transferring: true, backAt: T - 1000 }), null, 'the second one leaves')
  assert.equal(action({ ...back, transferring: true, backAt: T - BACK_AGAIN_MS }), null, 'at exactly 3 s it still leaves')
  assert.equal(action({ ...back, transferring: true, backAt: T - BACK_AGAIN_MS - 1 }), 'confirm-leave', 'past 3 s it asks again')
  assert.equal(action({ ...back, event: 'long', transferring: true }), null, 'a BACK hold is the system\'s')
})

// getSwiperIndex() counts from 1: 0.3.3 read it from 0, so holds acted one screen off (retry/clear on tabs).
test('screenAt: the 1-based swiper index names home, tabs, queue; anything else is no screen', () => {
  assert.deepEqual([1, 2, 3].map(screenAt), ['home', 'tabs', 'queue'])
  for (const i of [0, 4, undefined]) assert.equal(screenAt(i), null, String(i))
  assert.equal(keyAction({ screen: screenAt(2), key: 'UP', event: 'long', questionPending: true, hasFailed: true, armedAt: null, now: 0 }), null, 'no hold acts on tabs')
})
