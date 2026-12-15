// "Was this helpful?" under a blog post: shows the readers' average from /api/rate and sends one vote per browser.
// The box stays hidden without JavaScript or when the function is down, so a dead widget never shows.
const box = document.querySelector('[data-rate]');
if (box) wire(box);

function wire(box) {
  const slug = box.dataset.rate, key = `rated:${slug}`, status = box.querySelector('[role=status]');
  const buttons = [...box.querySelectorAll('button[data-stars]')];
  const show = (d) => { status.textContent = d.count ? `${d.average} out of 5 from ${d.count} ${d.count === 1 ? 'reader' : 'readers'}.` : 'No ratings yet.'; };
  const lock = (stars) => buttons.forEach((b) => { b.disabled = true; b.setAttribute('aria-pressed', String(Number(b.dataset.stars) <= stars)); });
  const voted = Number(read(key));
  if (voted) lock(voted);
  fetch(`/api/rate?slug=${slug}`).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => {
    if (!d) return;
    show(d);
    box.hidden = false;
  });
  for (const b of buttons) b.addEventListener('click', () => {
    const stars = Number(b.dataset.stars);
    lock(stars);
    fetch(`/api/rate?slug=${slug}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ stars }) })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => { write(key, stars); show(d); status.textContent = `Thanks. ${status.textContent}`; })
      .catch(() => { buttons.forEach((x) => { x.disabled = false; x.removeAttribute('aria-pressed'); }); status.textContent = 'Could not save the rating. Try again later.'; });
  });
}

// Private windows and blocked storage throw: the widget still works, it just forgets the vote.
function read(k) { try { return localStorage.getItem(k); } catch { return null; } }
function write(k, v) { try { localStorage.setItem(k, String(v)); } catch {} }
