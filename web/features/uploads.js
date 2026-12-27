// Attach: send a photo or file to the host and type its path into the
// terminal, where an agent can read it ("look at /path/to/photo.png").
import { api } from './api.js';

export function wireUploads(deps) {
  const input = document.getElementById('attach-input');
  document.querySelector('[data-action="attach"]').addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const files = [...input.files];
    input.value = ''; // the same files can be picked again
    await attachAll(files, deps);
  });
  wireDrop(deps);
  wirePasteFiles(deps);
  wireRecorder(document.querySelector('[data-action="record"]'), deps);
}

// One at a time, so the paths reach the prompt in the order they were chosen.
async function attachAll(files, deps) {
  const target = deps.windowId();
  for (const file of files) await attach(file, file.name, target, deps);
}

// Files dragged from the desktop and dropped anywhere on the page attach like
// the picker. Only drags that carry files count: text dragged inside the page
// keeps its normal behaviour. The counter survives dragenter/dragleave firing
// on every child the pointer crosses.
function wireDrop(deps) {
  let depth = 0;
  const hasFiles = (e) => e.dataTransfer?.types.includes('Files');
  const showing = (on) => document.body.classList.toggle('dropping', on);
  document.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    depth++;
    showing(true);
  });
  document.addEventListener('dragleave', (e) => {
    if (hasFiles(e) && --depth <= 0) (depth = 0), showing(false);
  });
  document.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); // without it the browser opens the file instead of dropping
    e.dataTransfer.dropEffect = 'copy';
    showing(true);
  });
  document.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    showing(false);
    attachAll([...e.dataTransfer.files], deps);
  });
}

// Ctrl+V of a copied file (a WhatsApp voice note, a file from Explorer, a
// screenshot) attaches it like a drop. The terminal only takes text, so without
// this the paste did nothing. A paste that carries text stays a text paste:
// copying from Word or a web page brings an image along with the text.
// Capture phase: xterm stops the paste event on its textarea, so it never bubbles here.
function wirePasteFiles(deps) {
  document.addEventListener('paste', (e) => {
    const data = e.clipboardData;
    if (!data?.files.length || data.types.includes('text/plain')) return;
    e.preventDefault();
    e.stopPropagation(); // or xterm sends an empty paste, and Claude Code then attaches the clipboard's image again
    attachAll([...data.files], deps);
  }, true);
}

// uploads.MaxBytes on the host.
const MAX_BYTES = 50 << 20;

// upload saves the file on the host and returns its path, or null on failure.
// A file too big to copy is looked up on the host by name and size, so
// one dropped on the host itself keeps its own path.
async function upload(blob, name, { onStatus }) {
  const big = blob.size > MAX_BYTES;
  onStatus(big ? `Finding ${name} on the host…` : `Uploading ${name}…`);
  const q = `name=${encodeURIComponent(name)}`;
  try {
    const res = await (big ? fetch(`/api/uploads/find?${q}&size=${blob.size}`) : fetch(`/api/uploads?${q}`, { method: 'POST', body: blob }));
    if (!res.ok) throw new Error((await res.text()).trim() || res.statusText);
    return (await res.json()).path;
  } catch (e) {
    onStatus(`Upload failed: ${e.message}`);
    return null;
  }
}

// Paths of uploads are built by the host from safe characters only; a found one
// can hold spaces or parentheses, escaped as a desktop terminal does.
// Pasted, as a desktop terminal pastes a dropped file: Claude Code attaches a
// pasted image path as the image, and leaves a typed one as plain text.
// target is the agent on screen when the file was chosen: an upload takes
// seconds, and another agent may be open by the time it ends.
async function attach(blob, name, target, deps) {
  const path = await upload(blob, name, deps);
  if (!path) return;
  const text = path.replace(/[\s\\'"`$!&|;<>()[\]{}*?#]/g, '\\$&');
  if (target && target !== deps.windowId()) {
    try {
      await api('POST', `/api/windows/${encodeURIComponent(target)}/paste`, { text });
    } catch {
      return deps.onStatus(`Could not reach the agent you attached it to. The file is at ${path}`);
    }
  } else {
    deps.paste(text);
    deps.send(' ');
  }
  deps.onStatus('');
}

// Voice notes: tap to record, tap again to stop and upload, like an attachment.
// The path is typed at the prompt; what reads the audio is up to the harness.
// MediaRecorder picks the container the browser supports (WebM on Chrome and
// Android, MP4 on Safari); the file name carries the matching extension.
function wireRecorder(button, deps) {
  let recorder = null;
  let why = ''; // set when the phone, not the user, ended the note
  let started = 0;
  let opening = false; // a tap while iOS hands over the mic would start a second, unstoppable recorder
  const setRecording = (on) => button.setAttribute('aria-pressed', String(on));
  const cut = (reason) => {
    if (!recorder) return;
    why ||= reason;
    if (recorder.state === 'recording') recorder.stop();
  };
  // Locked by hand or switched away: the phone cuts the mic, so send what was said.
  document.addEventListener('visibilitychange', () => document.hidden && cut('the app left the screen'));

  button.addEventListener('click', async () => {
    if (recorder) return recorder.stop();
    if (opening) return;
    let stream;
    opening = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      deps.onStatus(e.name === 'NotAllowedError' ? 'Allow the microphone to record' : `No microphone: ${e.message}`);
      return;
    } finally {
      opening = false;
    }
    const chunks = [];
    const screen = keepScreenOn();
    why = '';
    started = Date.now();
    recorder = new MediaRecorder(stream);
    // A Home Screen app can get a mic iOS kills at once: on 2026-09-30 six notes
    // in a row came out empty and their paths were typed at the prompt anyway.
    stream.getAudioTracks().forEach((t) => (t.onended = () => cut('iOS cut the microphone')));
    recorder.onerror = () => cut('the recorder failed');
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      screen.then((lock) => lock?.release());
      stream.getTracks().forEach((t) => t.stop()); // release the mic (and its indicator) at once
      const type = recorder.mimeType || 'audio/webm';
      recorder = null;
      setRecording(false);
      const blob = new Blob(chunks, { type });
      if (!blob.size || (why && Date.now() - started < 500)) return deps.onStatus(nothingRecorded(why));
      const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
      const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
      attach(blob, `voice-${stamp}.${ext}`, deps.windowId(), deps);
    };
    recorder.start();
    setRecording(true);
    deps.onStatus('Recording… tap the mic again to send');
  });
}

// iOS keeps a dead mic until the app is closed, and sometimes until a restart.
function nothingRecorded(why) {
  return `Nothing recorded (${why || 'the microphone gave no sound'}). Close the app and open it again; if it keeps happening, restart the phone.`;
}

// A phone that dimmed and locked mid-note cut the mic and lost the note.
// Wake Lock: iOS 16.4+, and 18.4+ as a Home Screen app.
async function keepScreenOn() {
  try {
    return await navigator.wakeLock?.request('screen');
  } catch {
    return null; // refused (Low Power Mode, low battery): record anyway
  }
}
