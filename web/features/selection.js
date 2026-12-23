// Several agents picked at once, to move or close them together. sessions.js
// starts it (an agent held still, or ⋯ › Select) and draws the rows; the bar
// under the list says how many are picked and acts on them.
const SAME_TAP_MS = 400;

export function createSelection({ onChange, onDone, onMove, onClose }) {
  const bar = document.getElementById('select-bar');
  const count = document.getElementById('select-count');
  let picked = null; // a Set of window ids while selecting
  let held = { id: null, at: 0 };

  function showBar() {
    bar.hidden = !picked;
    document.getElementById('tabs-foot').hidden = Boolean(picked);
    if (!picked) return;
    count.textContent = `${picked.size} selected`;
    bar.querySelectorAll('[value="move"], [value="close"]').forEach((b) => (b.disabled = !picked.size));
  }

  function start(id) {
    picked = new Set([id]);
    held = { id, at: performance.now() };
    showBar();
    onChange();
  }

  function end() {
    picked = null;
    showBar();
  }

  function toggle(id) {
    // The click of the very finger that held this agent must not unpick it.
    if (id === held.id && performance.now() - held.at < SAME_TAP_MS) return;
    if (!picked.delete(id)) picked.add(id);
    showBar();
  }

  function cancel() {
    end();
    onChange();
    onDone();
  }

  bar.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (button?.value === 'done') cancel();
    if (button?.value === 'move') onMove([...picked], button.getBoundingClientRect());
    if (button?.value === 'close') onClose([...picked]);
  });
  // Esc in the terminal belongs to the program there.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && picked && !e.target.closest?.('#terminal, [popover], dialog')) cancel();
  });

  return {
    start,
    end,
    toggle,
    on: () => picked !== null,
    has: (id) => Boolean(picked?.has(id)),
    // An agent that ended elsewhere is no longer picked.
    keep(ids) {
      if (!picked) return;
      picked = new Set([...picked].filter((id) => ids.includes(id)));
      showBar();
    },
  };
}
