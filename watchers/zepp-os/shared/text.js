// Small helpers shared by the watch, the side service and the Settings page. Pure, for node --test.

export function errorText(e) {
  return String((e && e.message) || e)
}

// LocalStorage and settingsStorage hand back the JSON string, an object or nothing, depending on the firmware.
export function parseStored(value) {
  if (!value) return null
  try {
    return typeof value === 'string' ? JSON.parse(value) : value
  } catch (e) {
    return null
  }
}

// getText has no parameters: catalog entries carry %d (".po": "%d min ago" / "há %d min").
export function fill(template, n) {
  return String(template).replace('%d', String(n))
}

// Pure modules take the page's translator; node --test passes none and reads the English msgid.
export const identity = (s) => s
