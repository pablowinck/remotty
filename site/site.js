// With reduced motion or on a short screen (a phone on its side) the devices are a plain list (stacked.css, same query
// in index.html) and nothing here watches the scroll; both can change while the page is open, so the stage is wired
// and unwired as they do.
const stacked = matchMedia('(prefers-reduced-motion: reduce), (max-height: 600px)');

// Copy buttons: writeText runs inside the click, before any await, or Safari refuses it.
for (const box of document.querySelectorAll('[data-copy]')) {
  const button = box.querySelector('button');
  const status = box.querySelector('[role=status]');
  const code = box.querySelector('code');
  button.addEventListener('click', () => {
    navigator.clipboard.writeText(code.textContent).then(
      () => flash(button, status, 'Copied', `${box.dataset.copy} copied.`),
      () => {
        getSelection().selectAllChildren(code);
        flash(button, status, 'Selected', 'Could not copy. The command is selected: copy it from the menu, or press Ctrl+C or ⌘C.');
      },
    );
  });
}

// The star count comes through this site's own /api/stars (the page may not call GitHub itself). Without it the
// button still links to GitHub, just without a number. The count goes in the link's name too, after the visible words.
const stars = document.querySelector('[data-stars]');
if (stars) fetch('/api/stars').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => {
  if (!Number.isInteger(d?.stars)) return stars.remove();
  const n = d.stars.toLocaleString('en');
  stars.querySelector('b').textContent = n;
  stars.closest('a').setAttribute('aria-label', `Star on GitHub: remotty, ${n} ${d.stars === 1 ? 'star' : 'stars'}`);
  stars.hidden = false;
});

function flash(button, status, label, message) {
  button.textContent = label;
  status.textContent = message;
  setTimeout(() => { button.textContent = 'Copy'; status.textContent = ''; }, 2500);
}

const figures = [...document.querySelectorAll('.device')];
const links = [...document.querySelectorAll('.picker a')];
const status = document.querySelector('[data-device-status]');
let watcher = null;
let current = null; // no device is on until the first step is reached and its image decoded

// Whichever step crosses the middle of the viewport picks the device shown. The device before and after it are
// rendered too (class near) so they fade in, and their lazy image loads only then. The one going out keeps
// rendering (class leaving) until its fade ends, so a jump from the picker crossfades too. A device whose image has
// not arrived is rendered unseen first and shown once it decodes, so the fade never shows an empty frame.
function show(name) {
  if (name === current) return;
  current = name;
  const fig = figures.find((f) => f.dataset.device === name);
  const img = fig.querySelector('img');
  if (!img || img.complete) return swap(name);
  fig.classList.add('near');
  img.decode().catch(() => {}).then(() => current === name && swap(name));
}

function swap(name) {
  const was = figures.find((f) => f.classList.contains('is-on'));
  const at = figures.findIndex((f) => f.dataset.device === name);
  figures.forEach((f, i) => {
    f.classList.toggle('is-on', i === at);
    f.classList.toggle('near', Math.abs(i - at) <= 1);
    f.classList.toggle('leaving', f === was && i !== at);
    f.inert = i !== at; // hidden from screen readers and Tab while faded out
  });
  links.forEach((a, i) => (i === at ? a.setAttribute('aria-current', 'step') : a.removeAttribute('aria-current')));
  status.textContent = links[at].textContent;
}

function stop(e) {
  if (e.propertyName === 'opacity' && !e.target.classList.contains('is-on')) e.target.classList.remove('leaving');
}

// One wheel notch or short trackpad flick moves one section: mandatory snap alone sends anything under about
// two thirds of a screen back where it started. Touch and keys keep the native snap. Inside a section taller
// than the screen the wheel scrolls natively until its edge.
let wheelUntil = 0;
function onWheel(e) {
  if (e.ctrlKey || Math.abs(e.deltaY) < Math.abs(e.deltaX) || e.deltaY === 0) return;
  const now = performance.now();
  if (now < wheelUntil) { e.preventDefault(); wheelUntil = now + 250; return; } // the rest of the same gesture
  const tops = [...document.querySelectorAll('.snap')].map((el) => [el, el.getBoundingClientRect()]);
  const here = tops.filter(([, r]) => r.top <= 2).pop();
  if (e.deltaY > 0 ? here?.[1].bottom > innerHeight + 2 : here?.[1].top < -2) return;
  const to = e.deltaY > 0 ? tops.find(([, r]) => r.top > 2) : tops.filter(([, r]) => r.top < -2).pop();
  if (!to) return;
  e.preventDefault();
  wheelUntil = now + 700;
  scrollBy({ top: to[1].top, behavior: 'smooth' });
}

function wireStage() {
  addEventListener('wheel', onWheel, { passive: false });
  figures.forEach((f, i) => (f.inert = i !== figures.findIndex((g) => g.classList.contains('is-on'))));
  figures.forEach((f) => f.addEventListener('transitionend', stop));
  watcher = new IntersectionObserver(
    (entries) => entries.filter((e) => e.isIntersecting).forEach((e) => show(e.target.dataset.step)),
    { rootMargin: '-50% 0px -50% 0px' },
  );
  document.querySelectorAll('.step').forEach((s) => watcher.observe(s));
}

// The stacked list shows every device, so none may stay inert.
function unwireStage() {
  removeEventListener('wheel', onWheel);
  watcher?.disconnect();
  watcher = null;
  figures.forEach((f) => { f.inert = false; f.removeEventListener('transitionend', stop); f.classList.remove('leaving'); });
}

if (!stacked.matches) wireStage();
stacked.addEventListener('change', () => (stacked.matches ? unwireStage() : wireStage()));
