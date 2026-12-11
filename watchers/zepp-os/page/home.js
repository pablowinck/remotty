import * as hmUI from '@zos/ui'
import { push } from '@zos/router'
import { setScrollMode, getSwiperIndex, SCROLL_MODE_SWIPER } from '@zos/page'
import { cancel, getAllAlarms } from '@zos/alarm'
import { LocalStorage } from '@zos/storage'
import { BasePage } from '@zeppos/zml/base-page'
import { questionPending, relevantTabs, tabLine, counts, queueBadge, fontSize, statusText, coldStartText, noteError, sendingText, transferLight } from '../shared/screens'
import { timeAgo } from '../shared/status'
import { VERSION } from '../shared/version'
import { keyAction, screenAt, ARMED_MS } from '../shared/keys'
import { errorText, parseStored, fill } from '../shared/text'
import { COLOR, text, fullScreen, arc, dot, setProps, show, keepLit, releaseLit, KEY_NAMES, EVENT_NAMES } from '../shared/ui'
import { CHUNK_TIMEOUT_MS } from '../shared/packet'
import { t } from '../shared/i18n'

const ROWS = 5
const TAB_COLOR = { esperando: COLOR.amber, alerta: COLOR.red }
const TALK_GUARD_MS = 1000
// The queue runs only while the app is open, and the system exits it 10 s after the screen goes off:
// the screen stays on while a note crosses BLE, re-armed by every chunk ack, so a stalled link lets it
// go off within two chunk timeouts.
const TRANSFER_LIT_MS = 2 * CHUNK_TIMEOUT_MS
const app = () => getApp()._options

// Three screens in a vertical swiper: home (reply), tabs, queue. A tap anywhere records;
// UP/DOWN clicks keep the system's paging, but the first one on a pending question names its hold. Holds: yes/no on home while a question waits,
// retry/clear the failed notes on the queue (shared/keys.js keyAction).
Page(
  BasePage({
    build() {
      this.stored = new LocalStorage()
      this.voice = app().voice()
      // An older version armed alarms; drop them. shortcut: remove with device:os.alarm once no 0.2.x watch is left.
      getAllAlarms().forEach((alarm) => cancel(alarm))
      setScrollMode({ mode: SCROLL_MODE_SWIPER, options: { height: 480, count: 3 } })
      this.buildHome(0)
      this.buildTabs(480)
      this.buildQueue(960)
      // A page indicator by the right edge, the only cue that UP/DOWN page: each screen draws its own three
      // dots, its own one white. Radius 6 and grey, not 4 and dark grey: 0.3.2's were lost outdoors.
      ;[0, 1, 2].forEach((s) => [0, 1, 2].forEach((i) => dot(456, s * 480 + 216 + i * 24, i === s ? COLOR.white : COLOR.grey)))
      // A red dot under "Talk", the record mark; a dim one at the foot of tabs and queue, where a tap records too.
      ;[0, 1, 2].forEach((s) => dot(240, s * 480 + 452, s ? COLOR.dimRed : COLOR.red))
      this.releaseKeys = app().keys((key, ev) => this.onKey(key, ev))
      this.stopQueue = this.voice.onChange(() => this.drawQueue())
      this.last = this.read('ultimo-estado')
      this.draw()
      this.refresh()
      this.timer = setInterval(() => this.refresh(), 30000)
    },

    buildHome(y) {
      fullScreen(y, () => this.talk())
      this.status = text(120, y + 40, 240, 34, 24, COLOR.grey, t('Reading…'))
      this.yesArc = arc(y, 195, 225, COLOR.amber)
      this.noArc = arc(y, 135, 165, COLOR.grey)
      // Just "yes"/"no" by the arc: the hint must fit left of the reply on a round edge.
      this.yesHint = text(40, y + 112, 70, 34, 24, COLOR.amber, t('Yes'))
      this.noHint = text(40, y + 330, 70, 34, 24, COLOR.grey, t('No'))
      this.reply = text(60, y + 80, 360, 260, 32, COLOR.white, '')
      this.counts = text(90, y + 350, 300, 36, 28, COLOR.white, '')
      text(160, y + 400, 160, 32, 24, COLOR.red, t('Talk'))
    },

    buildTabs(y) {
      fullScreen(y, () => this.talk())
      text(140, y + 34, 200, 34, 24, COLOR.grey, t('Tabs'))
      this.rows = []
      for (let i = 0; i < ROWS; i++) this.rows.push(text(60, y + 84 + i * 56, 360, 52, 28, COLOR.white, '', { align_h: hmUI.align.LEFT }))
      this.tabsFooter = text(80, y + 376, 320, 34, 24, COLOR.grey, '')
    },

    buildQueue(y) {
      fullScreen(y, () => this.talk())
      text(140, y + 34, 200, 34, 24, COLOR.grey, t('Queue'))
      this.queuePending = text(60, y + 100, 360, 44, 32, COLOR.white, '')
      this.queueFailed = text(60, y + 150, 360, 44, 32, COLOR.red, '')
      this.queueError = text(60, y + 205, 360, 60, 24, COLOR.grey, '')
      this.queueStatus = text(60, y + 270, 360, 32, 24, COLOR.grey, '')
      this.retryArc = arc(y, 195, 225, COLOR.white)
      this.clearArc = arc(y, 135, 165, COLOR.red)
      this.clearHint = text(80, y + 320, 320, 60, 24, COLOR.grey, t('Hold UP to retry · DOWN to clear'))
      text(170, y + 400, 140, 32, 24, COLOR.grey, 'v' + VERSION)
    },

    // A large note moving over BLE makes the 15 s 'state' request time out: that is a busy link, not
    // a missing phone, so skip the poll until the transfer is done.
    refresh() {
      if (this.voice.transferring()) return
      this.request({ method: 'state' }, { timeout: 15000 })
        .then((r) => (r.error ? this.failed(r.error) : this.arrived(r)))
        .catch((e) => this.failed('BLE: ' + errorText(e)))
    },

    arrived(state) {
      this.last = state
      this.error = null
      this.stored.setItem('ultimo-estado', JSON.stringify(state))
      this.draw()
      // The bridge answers again: send the voice notes that waited on it.
      this.voice.bridgeOk()
    },

    // The last reply stays on screen, greyed: an error never replaces it.
    failed(error) {
      this.error = error
      this.draw()
    },

    draw() {
      const state = this.last || { resposta: null, abas: [] }
      this.drawReply(state.resposta)
      this.drawTabs(state.abas)
      this.drawQueue()
    },

    read(key) {
      return parseStored(this.stored.getItem(key, null))
    },

    pending() {
      return Boolean(this.last) && questionPending(this.last.resposta, this.read('respondido'))
    },

    // The yes/no arcs stay while the question waits, even after a failed answer: the hold still works.
    drawReply(reply) {
      const question = this.pending()
      const body = reply ? reply.texto : this.last ? t('No reply yet') : coldStartText(this.error, t)
      const color = this.error ? COLOR.grey : question ? COLOR.amber : COLOR.white
      // 115 + 300: at y=80 the circle's right edge is at x≈419, so the top corners stay on the glass.
      const box = question ? { x: 115, w: 300 } : { x: 60, w: 360 }
      setProps(this.reply, { ...box, y: 80, h: 260, text: body, color, text_size: fontSize(body) })
      ;[this.yesArc, this.noArc, this.yesHint, this.noHint].forEach((w) => show(w, question))
      this.drawStatus()
    },

    drawStatus() {
      const when = this.last && this.last.resposta ? timeAgo(this.last.resposta.quando, Date.now(), t) : ''
      const sending = sendingText(this.voice.pending(), t)
      const line = sending || (this.error ? statusText(this.error, t) : when)
      this.status.setProperty(hmUI.prop.TEXT, this.flash || line)
      this.status.setProperty(hmUI.prop.COLOR, this.flash ? this.flashColor : this.error && !sending ? COLOR.red : COLOR.grey)
      // The queue badge sits with the tab counts, where the round screen is wide enough for both.
      const badge = queueBadge({ pending: this.voice.pending().length, failed: this.voice.failed().length, pause: this.voice.pause() }, t)
      const tabs = this.last ? counts(this.last.abas, t) : ''
      this.counts.setProperty(hmUI.prop.TEXT, [tabs, badge].filter(Boolean).join('   '))
    },

    drawTabs(tabs) {
      const r = relevantTabs(tabs, ROWS)
      this.rows.forEach((row, i) => {
        const tab = r.shown[i]
        row.setProperty(hmUI.prop.TEXT, tab ? tabLine(tab) : '')
        if (tab) row.setProperty(hmUI.prop.COLOR, TAB_COLOR[tab.estado] || COLOR.white)
      })
      if (!r.shown.length && this.last) setProps(this.rows[1], { text: t('Nobody needs you'), color: COLOR.grey })
      const parts = [r.more ? '+' + r.more : '', r.idle ? fill(t('%d idle'), r.idle) : ''].filter(Boolean)
      this.tabsFooter.setProperty(hmUI.prop.TEXT, parts.join(' · '))
    },

    drawQueue() {
      const pending = this.voice.pending()
      const failed = this.voice.failed()
      if (this.before && pending.length < this.before.p && failed.length === this.before.f) this.flashStatus(t('Sent'))
      this.before = { p: pending.length, f: failed.length }
      const pendingText = pending.length ? fill(t('%d waiting'), pending.length) : failed.length ? '' : t('Queue empty')
      this.queuePending.setProperty(hmUI.prop.TEXT, pendingText)
      this.queueFailed.setProperty(hmUI.prop.TEXT, failed.length ? fill(t('%d failed'), failed.length) : '')
      const lastError = failed.length ? failed[failed.length - 1].lastError : pending.map((i) => i.lastError).filter(Boolean).pop()
      const why = this.voice.pause() === 'token' ? t('Paused: wrong token, fix it in the Zepp app') : lastError ? noteError(lastError, t) : ''
      this.queueError.setProperty(hmUI.prop.TEXT, why)
      const bridge = this.error ? statusText(this.error, t) : this.last ? t('Connected') : ''
      this.queueStatus.setProperty(hmUI.prop.TEXT, sendingText(pending, t) || bridge)
      ;[this.retryArc, this.clearArc, this.clearHint].forEach((w) => show(w, failed.length > 0))
      this.light()
      this.drawStatus()
    },

    // Not while the recording page is on top: it holds its own 10-minute screen-on, which this would cut.
    light() {
      const action = transferLight({ transferring: this.voice.transferring(), lit: this.lit, covered: app().globalData.talkOpen })
      if (action === 'keep') keepLit(TRANSFER_LIT_MS)
      if (action === 'release') releaseLit()
      if (action) this.lit = action === 'keep'
    },

    // A word in the status line for 2 s: green for "sent" (the only place green appears), amber to ask.
    flashStatus(value, color = COLOR.green) {
      this.flash = value
      this.flashColor = color
      if (this.flashTimer) clearTimeout(this.flashTimer)
      this.flashTimer = setTimeout(() => {
        this.flash = null
        this.drawStatus()
      }, 2000)
    },

    // A double tap must not open two recording pages (two Recorders on one microphone).
    talk() {
      const now = Date.now()
      if (now - (this.talkedAt || 0) < TALK_GUARD_MS) return
      this.talkedAt = now
      push({ url: 'page/talk' })
    },

    onKey(key, ev) {
      const now = Date.now()
      const action = keyAction({
        screen: screenAt(getSwiperIndex()), key: KEY_NAMES[key], event: EVENT_NAMES[ev], questionPending: this.pending(),
        hasFailed: this.voice.failed().length > 0, armedAt: this.armed || null, now,
        transferring: this.voice.transferring(), backAt: this.backAt || null, hinted: this.hinted(),
      })
      if (action === 'talk') this.talk()
      else if (action === 'hint-yes' || action === 'hint-no') this.hint(action)
      else if (action === 'confirm-leave') this.confirmLeave(now)
      else if (action === 'yes' || action === 'no') this.answer(action === 'yes' ? 'sim' : 'não')
      else if (action === 'retry') this.retry()
      else if (action === 'arm') this.arm(now)
      else if (action === 'clear') this.clear()
      return Boolean(action)
    },

    // Once per question: the `quando` it was given for.
    hinted() {
      return Boolean(this.last && this.last.resposta) && this.hintedFor === this.last.resposta.quando
    },

    hint(action) {
      this.hintedFor = this.last.resposta.quando
      this.flashStatus(action === 'hint-yes' ? t('Hold UP: yes') : t('Hold DOWN: no'), COLOR.amber)
      this.drawStatus()
    },

    // The system's BACK (a second one) leaves the app and stops the note mid-transfer until the next open.
    confirmLeave(now) {
      this.backAt = now
      app().vibrate('SHORT_STRONG')
      this.flashStatus(t('BACK again to exit'), COLOR.amber)
      this.drawStatus()
    },

    // The only way a failed note is sent again: a note that crashed the app mid-send never resends by itself.
    retry() {
      this.disarm()
      app().vibrate('NOTIFICATION')
      this.voice.retryFailed()
    },

    // The first DOWN hold only vibrates and asks; a second within 5 s clears.
    arm(now) {
      this.armed = now
      app().vibrate('SHORT_STRONG')
      this.clearHint.setProperty(hmUI.prop.TEXT, t('Hold DOWN again to clear'))
      // Past ARMED_MS the next hold only arms again: the hint goes back with the arming.
      if (this.armTimer) clearTimeout(this.armTimer)
      this.armTimer = setTimeout(() => this.disarm(), ARMED_MS)
    },

    clear() {
      this.disarm()
      this.voice.clearFailed()
      app().vibrate('NOTIFICATION')
    },

    disarm() {
      if (this.armTimer) clearTimeout(this.armTimer)
      this.armed = null
      this.clearHint.setProperty(hmUI.prop.TEXT, t('Hold UP to retry · DOWN to clear'))
    },

    // The wire words stay Portuguese: they are what POST /resposta types into the agent. One answer in
    // flight at a time: a second hold before the first one returns would type it twice.
    answer(word) {
      if (this.answering) return true
      const when = this.last.resposta.quando
      this.answering = true
      app().vibrate('SHORT_STRONG')
      this.request({ method: 'reply', params: { text: word } }, { timeout: 15000 })
        .then((r) => {
          if (r.error) return this.refused(r.error)
          this.stored.setItem('respondido', JSON.stringify(when))
          app().vibrate('NOTIFICATION')
          this.flashStatus(word === 'sim' ? t('Sent: yes') : t('Sent: no'))
          this.draw()
        })
        .catch((e) => this.refused('BLE: ' + errorText(e)))
        .then(() => (this.answering = false))
      return true
    },

    refused(error) {
      app().vibrate('STRONG_REMINDER')
      this.failed(error)
    },

    onDestroy() {
      if (this.releaseKeys) this.releaseKeys()
      if (this.stopQueue) this.stopQueue()
      if (this.timer) clearInterval(this.timer)
      if (this.flashTimer) clearTimeout(this.flashTimer)
      if (this.armTimer) clearTimeout(this.armTimer)
      if (this.lit) releaseLit()
      // home is the bottom page: leaving it leaves the app, and no vibration may outlive it.
      app().stopVibration()
    },
  }),
)
