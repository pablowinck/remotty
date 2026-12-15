document.documentElement.classList.add('js');

// Copy buttons: writeText runs inside the click, before any await, or Safari refuses it.
for (const box of document.querySelectorAll('[data-copy]')) {
  const button = box.querySelector('button');
  button.addEventListener('click', () => {
    navigator.clipboard.writeText(box.querySelector('code').textContent).then(
      () => flash(button, 'Copied'),
      () => getSelection().selectAllChildren(box.querySelector('code')),
    );
  });
}

function flash(button, label) {
  const before = button.textContent;
  button.textContent = label;
  setTimeout(() => (button.textContent = before), 1500);
}

// The device stage: whichever step crosses the middle of the viewport picks the device shown.
const devices = new Map([...document.querySelectorAll('.device')].map((d) => [d.dataset.device, d]));
const show = (name) => devices.forEach((d, key) => d.classList.toggle('is-on', key === name));
const watcher = new IntersectionObserver(
  (entries) => entries.filter((e) => e.isIntersecting).forEach((e) => show(e.target.dataset.step)),
  { rootMargin: '-50% 0px -50% 0px' },
);
document.querySelectorAll('.step').forEach((s) => watcher.observe(s));
