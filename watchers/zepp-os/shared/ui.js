// Widgets of the watch screens (needs @zos/ui, so node --test does not import it).
import * as hmUI from '@zos/ui'
import { setPageBrightTime, resetPageBrightTime, pauseDropWristScreenOff, pausePalmScreenOff, resetDropWristScreenOff, resetPalmScreenOff } from '@zos/display'
import { KEY_UP, KEY_DOWN, KEY_SELECT, KEY_BACK } from '@zos/interaction'
import { KEY_EVENT_CLICK, KEY_EVENT_LONG_PRESS } from '@zos/interaction'

// AMOLED: black background, few colours, each with one meaning (README, "Screens").
export const COLOR = { white: 0xffffff, grey: 0x8a8a8a, amber: 0xffb020, red: 0xff3b30, dimRed: 0x7a1c18, green: 0x30d158, ring: 0x222222 }

// Text never takes a tap: the screen-sized button under it does.
export function text(x, y, w, h, size, color, value, extra = {}) {
  const widget = hmUI.createWidget(hmUI.widget.TEXT, {
    x, y, w, h, color, text_size: size, text: value,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text_style: hmUI.text_style.WRAP, ...extra,
  })
  widget.setEnable(false)
  return widget
}

// The whole screen is one button (the owner's rule: a tap on the watch means "talk").
export function fullScreen(y, click_func) {
  return hmUI.createWidget(hmUI.widget.BUTTON, {
    x: 0, y, w: 480, h: 480, radius: 0, text: '', normal_color: 0x000000, press_color: 0x1a1a1a, click_func,
  })
}

// 0° is three o'clock, clockwise: UP sits near 210°, DOWN near 150°, SELECT near 330°, BACK near 30°.
export function arc(y, start_angle, end_angle, color, line_width = 8) {
  const widget = hmUI.createWidget(hmUI.widget.ARC, { x: 4, y: y + 4, w: 472, h: 472, start_angle, end_angle, color, line_width })
  widget.setEnable(false)
  return widget
}

export function dot(x, y, color) {
  const widget = hmUI.createWidget(hmUI.widget.CIRCLE, { center_x: x, center_y: y, radius: 6, color })
  widget.setEnable(false)
  return widget
}

// The docs (setWakeUpRelaunch) say the system exits a mini app 10 s after its screen goes off: a page
// that must keep running (recording, a note crossing BLE) keeps it on for `ms`. Applies to the page shown.
export function keepLit(ms) {
  try {
    setPageBrightTime({ brightTime: ms })
    pauseDropWristScreenOff({ duration: ms })
    pausePalmScreenOff({ duration: ms })
  } catch (e) {
    // the page goes on with the screen off
  }
}

export function releaseLit() {
  try {
    resetPageBrightTime()
    resetDropWristScreenOff()
    resetPalmScreenOff()
  } catch (e) {
    // page destruction resets the bright time anyway
  }
}

export function setProps(widget, props) {
  widget.setProperty(hmUI.prop.MORE, props)
}

export function show(widget, visible) {
  widget.setProperty(hmUI.prop.VISIBLE, visible)
}

// The names shared/keys.js keyAction reads.
export const KEY_NAMES = { [KEY_UP]: 'UP', [KEY_DOWN]: 'DOWN', [KEY_SELECT]: 'SELECT', [KEY_BACK]: 'BACK' }
export const EVENT_NAMES = { [KEY_EVENT_CLICK]: 'click', [KEY_EVENT_LONG_PRESS]: 'long' }
