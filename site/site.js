// With reduced motion the devices are a plain list (stacked.css) and nothing here watches the scroll.
const animated = !matchMedia('(prefers-reduced-motion: reduce)').matches;

// Copy buttons: writeText runs inside the click, before any await, or Safari refuses it.
for (const box of document.querySelectorAll('[data-copy]')) {
  const button = box.querySelector('button');
  const status = box.querySelector('[role=status]');
  const code = box.querySelector('code');
  button.addEventListener('click', () => {
    navigator.clipboard.writeText(code.textContent).then(
      () => flash(button, status, 'Copied', 'Install command copied.'),
      () => {
        getSelection().selectAllChildren(code);
        flash(button, status, 'Selected', 'Could not copy. The command is selected: press Ctrl+C or ⌘C.');
      },
    );
  });
}

function flash(button, status, label, message) {
  button.textContent = label;
  status.textContent = message;
  setTimeout(() => { button.textContent = 'Copy'; status.textContent = ''; }, 2500);
}

if (animated) wireStage();

// Whichever step crosses the middle of the viewport picks the device shown. The device before and after it are
// rendered too (class near) so they fade in, and their lazy image loads only then.
function wireStage() {
  const figures = [...document.querySelectorAll('.device')];
  const links = [...document.querySelectorAll('.picker a')];
  const status = document.querySelector('[data-device-status]');
  let current = null; // the first step reached renders its neighbours: none of their images load on the hero
  const show = (name) => {
    if (name === current) return;
    current = name;
    const at = figures.findIndex((f) => f.dataset.device === name);
    figures.forEach((f, i) => {
      f.classList.toggle('is-on', i === at);
      f.classList.toggle('near', Math.abs(i - at) <= 1);
      f.inert = i !== at; // hidden from screen readers and Tab while faded out
    });
    links.forEach((a, i) => (i === at ? a.setAttribute('aria-current', 'step') : a.removeAttribute('aria-current')));
    status.textContent = figures[at].querySelector('figcaption').textContent;
  };
  figures.forEach((f, i) => (f.inert = i !== 0));
  const watcher = new IntersectionObserver(
    (entries) => entries.filter((e) => e.isIntersecting).forEach((e) => show(e.target.dataset.step)),
    { rootMargin: '-50% 0px -50% 0px' },
  );
  document.querySelectorAll('.step').forEach((s) => watcher.observe(s));
}
