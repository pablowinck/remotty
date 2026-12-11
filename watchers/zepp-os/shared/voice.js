// The voice queue as the watch screens use it. Pure apart from what is injected, so node --test
// runs it with fakes; app.js wires LocalStorage, the file system, the chunked transfer and setTimeout.
import * as Q from './voice-queue.js'
import { errorText, parseStored } from './text.js'

const KEY = 'voice-queue'
const OLD_KEY = 'voz-fila' // 0.2.x
// Files the user discarded: the Recorder may write one again after stop(), and recoverOrphans must not send it.
const DISCARDED_KEY = 'voice-discarded'

// storage: getItem/setItem. remove(file). sendFile(item, onState('progress' | 'transferred' | 'error', detail?)):
// 'progress' with the percent the phone holds after every chunk ack, 'transferred' once it holds the whole
// note, 'error' with the error text.
// files() → names on /data; fileSize(name) → bytes (0 when missing).
// clock: { setTimeout, clearTimeout, now }. report(summary) after every change.
export function createVoice({ storage, remove, sendFile, clock, report = () => {}, files = () => [], fileSize = () => 0 }) {
  const listeners = []
  let queue = Q.read(parseStored(storage.getItem(KEY)) || parseStored(storage.getItem(OLD_KEY)))
  let timer = null

  let reported = ''
  // `queue` serialized (written or, after a chunk ack, only in memory); null until the first save.
  let saved = null

  // report goes over BLE to the phone: only when the summary changes, not on every chunk ack.
  // persist false: a chunk ack only moves `percent`/`since`, kept in memory (about 40 flash writes a
  // note otherwise); a crash that loses them is what onOpen/releaseStuck already handle.
  // An unchanged queue (every step and every 30 s /estado makes a new object) writes and redraws nothing.
  function save(updated, persist = true) {
    const json = JSON.stringify(updated)
    if (json === saved) return
    queue = updated
    saved = json
    if (persist) storage.setItem(KEY, json)
    const summary = JSON.stringify(Q.summary(queue))
    if (summary !== reported) report(JSON.parse(summary))
    reported = summary
    listeners.forEach((fn) => fn(queue))
  }

  function apply(id, event) {
    const r = Q.transition(queue, id, event, clock.now())
    // Saved before the delete: a crash in between leaves an orphan file, never a lost recording.
    save(r.queue, event.type !== 'progress')
    if (r.remove) removeQuietly(r.remove)
  }

  function removeQuietly(file) {
    try {
      remove(file)
    } catch (e) {
      // an orphan file only costs space; the item is already gone
    }
  }

  function schedule() {
    if (timer !== null) clock.clearTimeout(timer)
    timer = null
    const wait = Q.nextWait(queue, clock.now())
    if (wait !== null) timer = clock.setTimeout(step, wait + 50)
  }

  function step() {
    timer = null
    const now = clock.now()
    save(Q.releaseStuck(queue, now - Q.STUCK_MS, now))
    const item = Q.next(queue, now)
    if (item) start(item)
    schedule()
  }

  function start(item) {
    apply(item.id, { type: 'transferring' })
    const onState = (state, detail) => {
      if (state === 'progress') apply(item.id, { type: 'progress', percent: detail })
      else if (state === 'transferred') apply(item.id, { type: 'transferred' })
      else later(item.id, { type: 'failure', error: detail || 'transfer ' + state })
    }
    try {
      sendFile(item, onState)
    } catch (e) {
      later(item.id, { type: 'failure', error: errorText(e) })
    }
  }

  function later(id, event) {
    apply(id, event)
    schedule()
  }

  function discardedFiles() {
    const stored = parseStored(storage.getItem(DISCARDED_KEY))
    return Array.isArray(stored) ? stored : []
  }

  // A recording whose page died before it was queued (reboot, app killed) joins the queue now.
  function recoverOrphans() {
    let names = []
    try {
      names = files() || []
    } catch (e) {
      return
    }
    const discarded = discardedFiles()
    const found = Q.orphans(queue, names, discarded)
    found.remove.forEach(removeQuietly)
    // A tombstone goes once its file is no longer on /data; an empty listing may be a failed readdir.
    if (names.length) storage.setItem(DISCARDED_KEY, JSON.stringify(discarded.filter((f) => names.includes(f))))
    found.recover.forEach((file) => {
      const bytes = fileSize(file)
      if (!bytes) return removeQuietly(file)
      const id = file.slice(4, -5)
      save(Q.add(queue, { id, file, bytes, warning: 'recovered after a crash' }, clock.now()))
    })
  }

  save(Q.onOpen(queue, clock.now()))
  recoverOrphans()

  return {
    newRecording() {
      const room = Q.canRecord(queue)
      if (!room.ok) return room
      const id = Q.newId(clock.now(), Math.random())
      return { ok: true, id, file: 'voz-' + id + '.opus' }
    },
    // A recording thrown away (BACK, a stray tap, no sound): tombstoned before the delete, so a file the
    // Recorder writes again after stop() is deleted on the next open instead of sent.
    discard(file) {
      const discarded = discardedFiles()
      // The last CAPACITY only: an empty /data never prunes the list (it reads like a failed readdir).
      if (!discarded.includes(file)) storage.setItem(DISCARDED_KEY, JSON.stringify([...discarded, file].slice(-Q.CAPACITY)))
      removeQuietly(file)
    },
    enqueue({ id, file, bytes, warning, wait }) {
      save(Q.add(queue, { id, file, bytes, warning, wait }, clock.now()))
      step()
    },
    pending: () => queue.items.filter((i) => i.state !== 'failed'),
    failed: () => queue.items.filter((i) => i.state === 'failed'),
    pause: () => queue.pause,
    transferring: () => queue.items.some((i) => i.state === 'transferring'),
    // A BLE reconnect: skip every backoff and the 401 pause.
    resume() {
      save(Q.resume(queue))
      step()
    },
    // A working /estado: the bridge answers, BLE may still be failing (voice-queue.js bridgeOk).
    bridgeOk() {
      save(Q.bridgeOk(queue))
      step()
    },
    // voice.result from the side service: { id, status, error }.
    onResult({ id, status, error }) {
      later(id, { type: 'result', status: Number(status) || 0, error: error || null })
      step()
    },
    retryFailed() {
      save(Q.retryFailed(queue))
      step()
    },
    // App onDestroy: a clean exit mid-send is not a crash, so next start resends it by itself.
    onClose() {
      if (timer !== null) clock.clearTimeout(timer)
      timer = null
      save(Q.releaseStuck(queue, Infinity, clock.now()))
    },
    clearFailed() {
      const r = Q.clearFailed(queue)
      save(r.queue)
      r.remove.forEach(removeQuietly)
    },
    onChange(fn) {
      listeners.push(fn)
      return () => listeners.splice(listeners.indexOf(fn), 1)
    },
  }
}
