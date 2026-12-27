// One xterm.js instance wired to one window's WebSocket at a time. Only the
// visible window holds a socket, so 30 agents cost the tablet one terminal.
import { Terminal } from '/lib/xterm/xterm.mjs';
import { FitAddon } from '/lib/xterm/addon-fit.mjs';
import { wireUploads } from './uploads.js';

// The look of Ghostty's defaults on this machine (`ghostty +show-config
// --default`): JetBrains Mono 13, its background and foreground, and the 16
// ANSI colours. Colours 16–255 are the standard xterm cube both share.
const GHOSTTY = {
  background: '#282c34', foreground: '#ffffff', cursor: '#ffffff', cursorAccent: '#282c34',
  black: '#1d1f21', red: '#cc6666', green: '#b5bd68', yellow: '#f0c674',
  blue: '#81a2be', magenta: '#b294bb', cyan: '#8abeb7', white: '#c5c8c6',
  brightBlack: '#666666', brightRed: '#d54e53', brightGreen: '#b9ca4a', brightYellow: '#e7c547',
  brightBlue: '#7aa6da', brightMagenta: '#c397d8', brightCyan: '#70c0b1', brightWhite: '#eaeaea',
};

// Settings → Theme. Graphite is the default; Ghostty is its stock look
// (`ghostty +show-config --default`): JetBrains Mono 13, embedded, and its 16
// ANSI colours. Colours 16–255 are the standard xterm cube both share.
const LOOKS = {
  graphite: {
    cursorBlink: true, cursorStyle: 'block', fontFamily: 'ui-monospace, "Cascadia Mono", Menlo, monospace', fontSize: 14,
    theme: { background: '#181818' },
  },
  ghostty: {
    cursorBlink: false, cursorStyle: 'block', fontFamily: '"JetBrains Mono", ui-monospace, Menlo, monospace', fontSize: 13,
    theme: {
      background: '#282c34', foreground: '#ffffff', cursor: '#ffffff', cursorAccent: '#282c34',
      black: '#1d1f21', red: '#cc6666', green: '#b5bd68', yellow: '#f0c674',
      blue: '#81a2be', magenta: '#b294bb', cyan: '#8abeb7', white: '#c5c8c6',
      brightBlack: '#666666', brightRed: '#d54e53', brightGreen: '#b9ca4a', brightYellow: '#e7c547',
      brightBlue: '#7aa6da', brightMagenta: '#c397d8', brightCyan: '#70c0b1', brightWhite: '#eaeaea',
    },
  },
};

// Switched with a finger, the soft keyboard stays closed until the terminal
// itself is tapped. A mouse or a keyboard still hands the keys to the terminal
// at once, and so does a finger once a hardware keyboard has shown up (a tablet
// with one): there no soft keyboard pops up to hide the agent.
let lastInput = matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse'; // no keyboard popping up at load
let hardwareKeyboard = false;
addEventListener('pointerdown', (e) => (lastInput = e.pointerType), true);
addEventListener('keydown', (e) => {
  lastInput = 'key';
  // A soft keyboard sends letters and Enter too, but not these.
  if (e.altKey || e.ctrlKey || e.metaKey || e.key === 'Escape') hardwareKeyboard = true;
}, true);
const byTouch = () => lastInput === 'touch' && !hardwareKeyboard;

// Retry fast after a blip, then back off so a host that is down (or a tablet
// that lost signal) is not hammered. Reset on every successful connection.
const RETRY_MS = [500, 1000, 2000, 4000, 8000];
// A handshake that hangs (a phone back from sleep, a changed network) can take
// minutes to fail by itself; give up on it and retry instead.
const CONNECT_MS = 5000;

export function createTerminal({ onStatus, isShortcut = () => false, look = 'graphite', fontSize = null }) {
  // The device's own text size, if it picked one, wins over the theme's.
  const lookOf = (name) => ({ ...(LOOKS[name] ?? LOOKS.graphite), ...(fontSize && { fontSize }) });
  const term = new Terminal({
    // The history lives in tmux (copy mode), so xterm's own stays empty. With
    // any scrollback, fit reserves 14px on the right for a scrollbar that never
    // shows: an empty strip, and text off-centre against the left margin.
    scrollback: 0,
    ...lookOf(look),
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(document.getElementById('terminal'));
  wireClipboard(term);
  wireLinks(term);

  let socket = null;
  let windowId = null;
  let failures = 0;
  let retryTimer = 0;
  let ctrlArmed = false;
  // Keys typed while the socket is still connecting (a slow tailnet handshake,
  // a reconnect) wait here and go out in order once it opens.
  let pending = [];
  // While an agent is being created, keys typed wait for its terminal instead
  // of reaching the one still on screen (a slow host made that a real race).
  let held = false;
  const encoder = new TextEncoder();

  function send(text) {
    if (ctrlArmed && text.length === 1) {
      text = ctrlOf(text);
      setCtrl(false);
    }
    sendBytes(encoder.encode(text));
  }

  function sendBytes(bytes) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(bytes);
    else if (socket || held) pending.push(bytes);
  }

  // hold: the next connect is for keys typed from now on; until then they queue.
  function hold() {
    remember();
    held = true;
    const old = socket;
    socket = null; // before close(), so its onclose does not reconnect
    windowId = null;
    pending = [];
    old?.close();
  }

  function sendResize() {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
    }
  }

  // Last screen of each window, kept in memory. On a switch it is painted at
  // once, so the page shows the agent instead of a blank terminal until tmux
  // redraws; tmux's redraw then replaces it. Text only, capped, never stored.
  const screens = new Map();
  const SCREENS_MAX = 40;

  function remember() {
    if (!windowId) return;
    screens.delete(windowId); // re-insert: the Map keeps the most recent last
    screens.set(windowId, screenLines(term).join('\r\n'));
    if (screens.size > SCREENS_MAX) screens.delete(screens.keys().next().value);
  }

  function connect(id) {
    if (id !== windowId) remember();
    clearTimeout(retryTimer); // a pending retry would close the socket opened now
    socket?.close();
    if (id !== windowId && !held) pending = []; // keys typed for another window stay there
    held = false;
    windowId = id;
    term.reset();
    if (!id) return;
    const last = screens.get(id);
    if (last) term.write(`\x1b[2m${last}\x1b[0m\x1b[H`); // dimmed: it is a picture until the redraw

    // The PTY is born at this size, so tmux never shrinks the window to 80x24
    // and redraws the agent twice on every switch.
    fit.fit();
    const size = `cols=${term.cols}&rows=${term.rows}`;
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/windows/${encodeURIComponent(id)}/tty?${size}`);
    ws.binaryType = 'arraybuffer';
    const giveUp = setTimeout(() => ws.readyState === WebSocket.CONNECTING && ws.close(), CONNECT_MS);
    ws.onopen = () => {
      clearTimeout(giveUp);
      failures = 0;
      onStatus('');
      fit.fit();
      sendResize();
      // Answers to the dead client's queries mean nothing to this one, which
      // would take them for typed text ("1;2c0;276;0c" at the agent's prompt).
      pending.filter((bytes) => !isReply(bytes)).forEach((bytes) => ws.send(bytes));
      pending = [];
      // Not from the finder or a menu: a reconnect there sent the rest of the
      // typed name, and its Enter, to the agent. A modal dialog keeps its own focus.
      if (!byTouch() && !document.activeElement?.closest('input, textarea, [popover]')) term.focus();
    };
    ws.onmessage = (e) => term.write(new Uint8Array(e.data));
    ws.onclose = () => {
      clearTimeout(giveUp);
      if (socket !== ws || windowId !== id) return; // superseded by another window
      onStatus('Reconnecting…');
      const wait = RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)];
      retryTimer = setTimeout(() => windowId === id && connect(id), wait);
    };
    socket = ws;
  }

  // The host answers again: try now, not after the backoff (up to 8 s).
  function retry() {
    if (!windowId || socket?.readyState <= WebSocket.OPEN) return; // connecting (CONNECT_MS covers a hang) or open
    failures = 0;
    connect(windowId);
  }

  function setCtrl(on) {
    ctrlArmed = on;
    document.querySelector('[data-mod="ctrl"]').setAttribute('aria-pressed', String(on));
  }

  // App shortcuts win over the terminal. xterm sends ESC-prefixed bytes for
  // Alt+2 or Alt+Down, which the shell would act on; returning false keeps them
  // off the wire and lets the event reach the page's own keydown handler.
  // Ctrl+V is let through to the browser, whose native paste event xterm turns
  // into a (bracketed) paste. Sent as the ^V byte instead, Claude Code would try
  // to read an image from the host's clipboard, which is not the viewer's.
  // Apple devices paste with Cmd+V, which xterm already leaves to the browser;
  // there Ctrl+V fires no paste at all, so it stays ^V, as in Terminal.app.
  const isPaste = (e) => !APPLE && e.type === 'keydown' && e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'v';
  // Shift+Enter (or Option/Alt+Enter) is "new line" in Claude Code's prompt.
  // xterm.js sends a plain \r for it, which submits. ESC CR is Meta+Enter: what
  // Claude Code's /terminal-setup binds Shift+Enter to in VS Code and others,
  // and tmux forwards it with extended-keys off, the default.
  const isNewline = (e) => e.key === 'Enter' && (e.shiftKey || e.altKey) && !e.ctrlKey && !e.metaKey;
  term.attachCustomKeyEventHandler((e) => {
    if (!isNewline(e)) return !isShortcut(e) && !isPaste(e);
    if (e.type === 'keydown') {
      e.preventDefault();
      send('\x1b\r');
    }
    return false;
  });
  term.onData(send);
  term.onBinary((data) => sendBytes(Uint8Array.from(data, (c) => c.charCodeAt(0))));
  term.onResize(sendResize);
  new ResizeObserver(() => fit.fit()).observe(document.getElementById('stage'));

  wireKeyBar({ send, paste: (text) => term.paste(text), toggleCtrl: () => setCtrl(!ctrlArmed), focus: () => byTouch() || term.focus(), onStatus });
  const screen = document.getElementById('terminal');
  wireTouchHold(screen, wireCopySheet(term, onStatus));
  wireTouchScroll(screen, term, () => document.getElementById('copy-sheet').open);
  wireWheel(term);
  wireUploads({ send, paste: (text) => term.paste(text), windowId: () => windowId, onStatus });

  // By touch, the soft keyboard stays as it was: down after tapping a tab, up
  // (into the terminal) after typing in the finder.
  const focus = () => (!byTouch() || document.activeElement?.matches('input, textarea')) && term.focus();
  const setLook = (name) => {
    term.options = lookOf(name);
    fit.fit();
  };
  // fit changes cols and rows, and onResize tells tmux: the agent redraws to the new size.
  const setFontSize = (px) => {
    fontSize = px;
    term.options = { fontSize: px };
    fit.fit();
  };
  return { connect, hold, retry, focus, setLook, setFontSize, get fontSize() { return term.options.fontSize; }, get windowId() { return windowId; } };
}

// tmux 3.5+ asks the terminal on attach: device attributes (DA1, DA2) and the
// colours (OSC 10/11). These are xterm's answers, never keystrokes.
const REPLY = /^\x1b(\[[?>][\d;]*c|\]1[01];rgb:[\da-f/]+(\x1b\\|\x07))$/;
export const isReply = (bytes) => REPLY.test(new TextDecoder().decode(bytes));

const KEYS = {
  esc: '\x1b', tab: '\t', enter: '\r', 'ctrl-c': '\x03',
  up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D',
};

// On-screen keys for what a tablet keyboard lacks. Buttons don't steal focus,
// so the soft keyboard stays up while you tap them.
function wireKeyBar({ send, paste, toggleCtrl, focus, onStatus }) {
  const bar = document.getElementById('keys');
  bar.addEventListener('pointerdown', (e) => e.preventDefault());
  bar.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.key) send(KEYS[b.dataset.key]);
    if (b.dataset.mod === 'ctrl') toggleCtrl();
    if (b.dataset.action === 'paste') {
      try {
        paste(await navigator.clipboard.readText()); // bracketed, like Ctrl+V: a "\n" must not run the line
      } catch {
        onStatus('Clipboard needs HTTPS and permission');
      }
    }
    focus();
  });
}

// The history lives in tmux, not in xterm, so a finger drag has to become the
// mouse wheel that tmux understands. xterm turns wheel events into the mouse
// sequences tmux enters copy mode on, so we synthesise wheel events: one per
// row of travel, so the text keeps up with the finger. Line mode, not pixels:
// xterm damps small pixel deltas and dropped about two wheels in three.
// Needs `set -g mouse on` in tmux, like wheel scrolling anywhere.
// With tmux mouse on, a drag selects in tmux copy mode, and tmux hands the
// copied text out as OSC 52 ("52;c;<base64>"). Write-only on purpose: a "?"
// query would let any program read the user's clipboard, so it is swallowed.
function wireClipboard(term) {
  term.parser.registerOscHandler(52, (data) => {
    const b64 = data.slice(data.indexOf(';') + 1);
    if (b64 === '?') return true;
    try {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      navigator.clipboard?.writeText(new TextDecoder().decode(bytes)).catch(() => {});
    } catch {} // malformed base64: ignore, never echo anything back
    return true;
  });
}

// ⌘-click (Ctrl-click off Apple) opens a URL, as in Ghostty. Plain-text
// URLs are found here; OSC 8 links arrive through linkHandler. Only http(s):
// the text comes from programs in the terminal.
const URL_RE = /https?:\/\/[^\s<>"'`]*[^\s<>"'`.,;:!?)\]}]/g;
// On the host itself the host opens it, in the default browser, not in the
// Chrome app showing this page. Anywhere else (the phone) it opens right here.
const ON_HOST = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
function openLink(e, url) {
  if (!(APPLE ? e.metaKey : e.ctrlKey) || !/^https?:\/\//.test(url)) return;
  const here = () => window.open(url, '_blank', 'noopener');
  if (!ON_HOST) return here();
  fetch('/api/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) })
    .then((r) => r.ok || here(), here);
}
function wireLinks(term) {
  term.options.linkHandler = { activate: openLink };
  term.registerLinkProvider({
    provideLinks(y, done) {
      const line = term.buffer.active.getLine(y - 1);
      if (!line) return done(undefined);
      const { text, colOf } = cellText(line);
      const links = [...text.matchAll(URL_RE)].map((m) => ({
        text: m[0],
        range: { start: { x: colOf[m.index], y }, end: { x: colOf[m.index + m[0].length - 1], y } },
        activate: openLink,
      }));
      done(links.length ? links : undefined);
    },
  });
}

// The line as a string, and the 1-based column of each of its characters (a
// wide character, like an emoji before the URL, takes two columns).
function cellText(line) {
  let text = '';
  const colOf = [];
  for (let x = 0; x < line.length; x++) {
    const cell = line.getCell(x);
    if (!cell || cell.getWidth() === 0) continue;
    const chars = cell.getChars() || ' ';
    text += chars;
    for (let i = 0; i < chars.length; i++) colOf.push(x + 1);
  }
  return { text, colOf };
}

// Scroll at Ghostty's pace (mouse-scroll-multiplier precision:1): one
// wheel step per line height of trackpad or finger travel. xterm sends at most
// one step per event, whatever its size, and keeps 30% of events under 50px,
// so a swipe barely moved and a fast flick sent only a few steps.
function wireWheel(term) {
  let carry = 0;
  let replaying = false;
  term.attachCustomWheelEventHandler((e) => {
    if (replaying || e.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || e.shiftKey) return true;
    const cell = term.element.querySelector('.xterm-rows > div')?.getBoundingClientRect().height || term.options.fontSize; // no row drawn yet
    carry += e.deltaY / cell;
    const steps = Math.trunc(carry);
    carry -= steps;
    replaying = true;
    // A line-mode event of 1 is one step in xterm, with no pixel maths applied.
    const at = { clientX: e.clientX, clientY: e.clientY, bubbles: true, cancelable: true, deltaMode: WheelEvent.DOM_DELTA_LINE };
    for (let i = 0; i < Math.abs(steps); i++) e.target.dispatchEvent(new WheelEvent('wheel', { ...at, deltaY: Math.sign(steps) }));
    replaying = false;
    e.preventDefault();
    return false;
  });
}

// The rows on screen as text, trailing blanks trimmed.
function screenLines(term) {
  const buf = term.buffer.active;
  return Array.from({ length: term.rows }, (_, y) => buf.getLine(buf.viewportY + y)?.translateToString(true) ?? '');
}

// The screen as copied text: a row wrapped only for width joins the next one,
// so a long URL or command copies whole on a narrow phone.
function screenText(term) {
  const buf = term.buffer.active;
  let text = '';
  for (let y = 0; y < term.rows; y++) {
    const joined = y < term.rows - 1 && buf.getLine(buf.viewportY + y + 1)?.isWrapped;
    text += (buf.getLine(buf.viewportY + y)?.translateToString(!joined) ?? '') + (joined ? '' : '\n');
  }
  return text.trimEnd();
}

// Xterm's text can't be selected by touch (user-select: none, a drag
// scrolls, and tmux redraws it under the finger), so a hold opens a frozen copy
// of the screen that the phone selects and copies natively.
function wireCopySheet(term, onStatus) {
  const sheet = document.getElementById('copy-sheet');
  const pre = sheet.querySelector('pre');
  sheet.addEventListener('click', async (e) => {
    const action = e.target.closest('button')?.value;
    if (action === 'close') return sheet.close();
    if (action !== 'all') return;
    try {
      await navigator.clipboard.writeText(pre.textContent);
      sheet.close();
    } catch {
      onStatus('Clipboard needs HTTPS and permission');
    }
  });
  return () => {
    pre.textContent = screenText(term); // set by programs: text only
    sheet.showModal();
  };
}

// A finger held still. Less travel than a row, so a drag scrolls first.
const HOLD_MS = 500;
const HOLD_PX = 10;
function wireTouchHold(el, onHold) {
  let timer = 0;
  let start = null;
  const cancel = () => { clearTimeout(timer); start = null; };
  el.addEventListener('touchstart', (e) => {
    cancel();
    if (e.touches.length !== 1) return;
    start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    timer = setTimeout(() => { start = null; onHold(); }, HOLD_MS);
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (start && Math.hypot(e.touches[0].clientX - start.x, e.touches[0].clientY - start.y) > HOLD_PX) cancel();
  }, { passive: true });
  el.addEventListener('touchend', cancel);
  el.addEventListener('touchcancel', cancel);
}

function wireTouchScroll(el, term, paused) {
  let lastY = null;
  el.addEventListener('touchstart', (e) => {
    lastY = e.touches.length === 1 ? e.touches[0].clientY : null;
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (lastY === null || e.touches.length !== 1 || paused()) return; // the finger that opened the copy sheet
    e.preventDefault(); // keep the page from bouncing instead
    const y = e.touches[0].clientY;
    const target = term.element.querySelector('.xterm-screen');
    const rowPx = target.clientHeight / term.rows;
    const lines = Math.trunc((y - lastY) / rowPx);
    if (!lines) return;
    lastY += lines * rowPx;
    const at = { clientX: e.touches[0].clientX, clientY: y, bubbles: true, cancelable: true };
    for (let i = 0; i < Math.abs(lines); i++) {
      // Finger down = content down = look back in history = wheel up.
      target.dispatchEvent(new WheelEvent('wheel', { ...at, deltaY: lines > 0 ? -1 : 1, deltaMode: WheelEvent.DOM_DELTA_LINE }));
    }
  }, { passive: false });
  el.addEventListener('touchend', () => { lastY = null; });
}

// Mac, and iPad/iPhone (iPadOS Safari says "MacIntel"): Cmd pastes, Option is Alt.
export const APPLE = /Mac|iPhone|iPad|iPod/.test(navigator.platform);

// shortcutOf names a key event the way the shortcut table does: "Ctrl+Shift+K".
// Digits go by physical key: Option+1 on an Apple keyboard types "¡", not "1".
// So do letters Alt turns into something else: Option+N is "˜", a dead key.
// A layout's own letters (AZERTY, Dvorak) stay as typed.
export function shortcutOf(e) {
  const key = /^Digit\d$/.test(e.code) ? e.code.slice(5) : e.altKey && !/^[a-z]$/i.test(e.key) && /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta', key].filter(Boolean).join('+');
}

// Ctrl+letter is the letter's code minus 64: Ctrl+C = 0x03.
export function ctrlOf(ch) {
  const c = ch.toUpperCase().charCodeAt(0);
  return c >= 64 && c <= 95 ? String.fromCharCode(c - 64) : ch;
}
