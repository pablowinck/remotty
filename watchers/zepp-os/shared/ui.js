// Widgets of the watch screens (needs @zos/ui, so node --test does not import it).
import * as hmUI from '@zos/ui'
import { KEY_UP, KEY_DOWN, KEY_SELECT, KEY_BACK, KEY_HOME, KEY_SHORTCUT } from '@zos/interaction'
import { KEY_EVENT_CLICK, KEY_EVENT_LONG_PRESS, KEY_EVENT_DOUBLE_CLICK, KEY_EVENT_PRESS, KEY_EVENT_RELEASE } from '@zos/interaction'

// AMOLED: black background, few colours, each with one meaning (README, "Screens").
export const COR = { branco: 0xffffff, cinza: 0x8a8a8a, ambar: 0xffb020, vermelho: 0xff3b30, verde: 0x30d158, aro: 0x222222 }

// Text never takes a tap: the screen-sized button under it does.
export function texto(x, y, w, h, size, color, text, extra = {}) {
  const t = hmUI.createWidget(hmUI.widget.TEXT, {
    x, y, w, h, color, text_size: size, text,
    align_h: hmUI.align.CENTER_H, align_v: hmUI.align.CENTER_V, text_style: hmUI.text_style.WRAP, ...extra,
  })
  t.setEnable(false)
  return t
}

// The whole screen is one button (the owner's rule: a tap on the watch means "talk").
export function telaToda(y, click_func) {
  return hmUI.createWidget(hmUI.widget.BUTTON, {
    x: 0, y, w: 480, h: 480, radius: 0, text: '', normal_color: 0x000000, press_color: 0x1a1a1a, click_func,
  })
}

// 0° is three o'clock, clockwise: UP sits near 210°, DOWN near 150°, SELECT near 330°, BACK near 30°.
export function arco(y, start_angle, end_angle, color, line_width = 8) {
  const a = hmUI.createWidget(hmUI.widget.ARC, { x: 4, y: y + 4, w: 472, h: 472, start_angle, end_angle, color, line_width })
  a.setEnable(false)
  return a
}

export function mudar(widget, props) {
  widget.setProperty(hmUI.prop.MORE, props)
}

export function visivel(widget, sim) {
  widget.setProperty(hmUI.prop.VISIBLE, sim)
}

export const TECLAS = { [KEY_UP]: 'UP', [KEY_DOWN]: 'DOWN', [KEY_SELECT]: 'SELECT', [KEY_BACK]: 'BACK', [KEY_HOME]: 'HOME', [KEY_SHORTCUT]: 'SHORTCUT' }
export const EVENTOS = {
  [KEY_EVENT_CLICK]: 'click', [KEY_EVENT_LONG_PRESS]: 'long', [KEY_EVENT_DOUBLE_CLICK]: 'double',
  [KEY_EVENT_PRESS]: 'press', [KEY_EVENT_RELEASE]: 'release',
}

// For the queue screen's key readout: measuring the buttons on the real watch needs no log.
export function nomeTecla(key, ev) {
  return (TECLAS[key] || 'key ' + key) + ' ' + (EVENTOS[ev] || ev)
}
