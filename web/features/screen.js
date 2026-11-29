// The screen of a tablet propped next to the keyboard: it stays on while remotty
// is open, as for a video, and Settings can take the page full screen.
//
// The browser drops a wake lock whenever the page is hidden (another app, the
// screen off), so it is asked for again each time the page shows. A desktop
// keeps its own sleep: a monitor that never sleeps was not asked for.
export function keepScreenAwake() {
  if (!navigator.wakeLock || !matchMedia('(pointer: coarse)').matches) return;
  let lock = null;
  const ask = async () => {
    if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    try {
      lock = await navigator.wakeLock.request('screen');
    } catch {
      lock = null; // refused (battery saver): the screen dims as usual
    }
  };
  document.addEventListener('visibilitychange', ask);
  ask();
}

// Installed from Edge on Android the manifest already opens it full screen
// (display_override). In a browser tab, or where the manifest was not honoured,
// this switch hides the system bars; the browser leaves full screen on its own
// when the app goes to the background, and the switch follows.
export function wireFullscreen() {
  const row = document.getElementById('fullscreen-row');
  const toggle = document.getElementById('fullscreen');
  if (!document.fullscreenEnabled || matchMedia('(display-mode: fullscreen)').matches) return;
  row.hidden = false;
  const show = () => (toggle.checked = Boolean(document.fullscreenElement));
  document.addEventListener('fullscreenchange', show);
  toggle.addEventListener('change', async () => {
    try {
      if (toggle.checked) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      else await document.exitFullscreen();
    } catch {}
    show();
  });
  show();
}
