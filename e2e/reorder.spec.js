import { test, expect, pair } from './fixtures.js';

// Order is tmux's window index: a drop has to move the window on the host, so
// ssh and every other device see it, and Alt+N follows the new order.
const names = (host) => host.windows().map((w) => w.name);
const setup = (host) => {
  host.tmux('rename-window', '-t', host.windows()[0].id, 'um');
  for (const n of ['dois', 'tres']) host.tmux('new-window', '-d', '-t', '=main:', '-n', n);
};
const row = (page, name) => page.locator('#tab-list li', { has: page.locator('.name', { hasText: new RegExp(`^${name}$`) }) });

test('dragging a tab with the mouse reorders the windows in tmux', async ({ page, host }) => {
  setup(host);
  await pair(page, host);
  await expect(page.locator('#tab-list li')).toHaveCount(3);
  await row(page, 'dois').click(); // open another tab than the one dragged
  const from = await row(page, 'um').boundingBox();
  const to = await row(page, 'tres').boundingBox();
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, to.y + to.height * 0.8, { steps: 10 }); // lower half: after "tres"
  await expect(row(page, 'tres')).toHaveClass(/drop-after/); // the user sees where it lands
  await page.mouse.up();

  await expect.poll(() => names(host)).toEqual(['dois', 'tres', 'um']);
  await expect(page.locator('#tab-list .name')).toHaveText(['dois', 'tres', 'um']);
  // Releasing the drag is not a click: the tab that was open stays open.
  await expect(page.locator('#tab-list li[aria-current="true"] .name')).toHaveText('dois');
  // Indexes are closed up again, so Alt+1 is the new first agent.
  const idx = host.tmux('list-windows', '-t', '=main', '-F', '#{window_index}').trim().split('\n').map(Number);
  expect(idx).toEqual([idx[0], idx[0] + 1, idx[0] + 2]);
});

test('a click that does not travel opens the tab instead of dragging it', async ({ page, host }) => {
  setup(host);
  await pair(page, host);
  const b = await row(page, 'dois').boundingBox();
  await page.mouse.move(b.x + 20, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 23, b.y + b.height / 2 + 3); // a hand wobbles a few pixels
  await page.mouse.up();
  await expect(page.locator('#tab-list li[aria-current="true"] .name')).toHaveText('dois');
  await expect(page.locator('#tab-list li.dragging')).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(names(host)).toEqual(['um', 'dois', 'tres']);
});

test('Alt+Shift+Up moves the open agent one place up', async ({ page, host }) => {
  setup(host);
  await pair(page, host);
  await row(page, 'tres').click();
  await page.keyboard.press('Alt+Shift+ArrowUp');
  await expect.poll(() => names(host)).toEqual(['um', 'tres', 'dois']);
  await expect(page.locator('#tab-list li[aria-current="true"] .name')).toHaveText('tres'); // still open
});

test('Alt+Shift+Up follows the list as shown, into the folder above', async ({ page, host }) => {
  setup(host);
  const folderOf = (name) => host.tmux('show-options', '-wqv', '-t', host.windows().find((w) => w.name === name).id, '@remotty-folder').trim();
  host.tmux('set-option', '-t', '=main:', '@remotty-folders', 'a');
  host.tmux('set-option', '-w', '-t', host.windows()[2].id, '@remotty-folder', 'a');
  await pair(page, host);
  const agents = page.locator('#tab-list li:not(.folder) .name');
  await expect(agents).toHaveText(['tres', 'um', 'dois']); // folders first, so "um" shows below "tres"
  await row(page, 'um').click();
  await page.keyboard.press('Alt+Shift+ArrowUp');
  await expect.poll(() => folderOf('um')).toBe('a'); // like a drop beside "tres": it joins its folder
  expect(names(host)).toEqual(['dois', 'um', 'tres']);
  await expect(agents).toHaveText(['um', 'tres', 'dois']);
  await expect(row(page, 'um')).toHaveClass(/in-folder/);
  expect(folderOf('dois')).toBe(''); // the other loose one stays loose
});

test('Alt+Shift+Up next to a pinned agent pins it; Alt+Shift+Down out of Pinned unpins it', async ({ page, host }) => {
  setup(host);
  const pinnedOf = (name) => host.tmux('show-options', '-wqv', '-t', host.windows().find((w) => w.name === name).id, '@remotty-pinned').trim();
  host.tmux('set-option', '-w', '-t', host.windows()[0].id, '@remotty-pinned', '1');
  await pair(page, host);
  const agents = page.locator('#tab-list li[data-id] .name');
  await expect(agents).toHaveText(['um', 'dois', 'tres']);
  await row(page, 'dois').click();
  await page.keyboard.press('Alt+Shift+ArrowUp');
  await expect.poll(() => pinnedOf('dois')).toBe('1'); // like a drop beside "um": it joins Pinned
  await expect(page.locator('#tab-list li:nth-child(-n+3) .name')).toHaveText(['dois', 'um']);
  await page.keyboard.press('Alt+Shift+ArrowDown'); // still beside a pinned one: stays pinned
  await expect(page.locator('#tab-list li:nth-child(-n+3) .name')).toHaveText(['um', 'dois']);
  expect(pinnedOf('dois')).toBe('1');
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await expect.poll(() => pinnedOf('dois')).toBe('');
  expect(pinnedOf('um')).toBe('1'); // the other pinned one stays pinned
  await expect(agents).toHaveText(['um', 'tres', 'dois']); // like a drop after "tres", as across a folder's edge
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });

  const touch = async (page, points) => {
    const cdp = await page.context().newCDPSession(page);
    for (const [type, p, wait] of points) {
      await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
      if (wait) await page.waitForTimeout(wait);
    }
  };

  // As on iOS: hold one to start selecting, tap to add others, act on them all.
  test('holding a tab selects it, taps add others, Close closes them and Undo brings them back', async ({ page, host }) => {
    setup(host);
    await pair(page, host);
    await page.getByRole('button', { name: 'Agents' }).tap();
    await expect(page.locator('#tabs')).toBeInViewport({ ratio: 1 });
    const before = host.windows();
    const b = await row(page, 'dois').boundingBox();
    const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };

    // The holding finger's own click can come late (a busy phone): it must not unpick.
    await page.evaluate(() => document.addEventListener('pointerup', () => setTimeout(() => {
      document.querySelector('#tab-list li.selected').click();
      window.lateClick = true;
    }, 100), { once: true }));
    await touch(page, [['touchStart', at, 500], ['touchEnd', null]]);
    await page.waitForFunction(() => window.lateClick);
    await expect(page.locator('#select-count')).toHaveText('1 selected');
    await expect(row(page, 'dois').getByRole('checkbox')).toBeChecked();
    await page.waitForTimeout(450); // past the guard against the holding finger's own click
    await row(page, 'tres').tap();
    await expect(page.locator('#select-count')).toHaveText('2 selected');
    await expect(page.locator('#tabs')).toBeInViewport({ ratio: 1 }); // the tap picked it, it did not open it
    expect(names(host)).toEqual(['um', 'dois', 'tres']); // anchor: nothing closed yet

    await page.getByRole('button', { name: 'Close', exact: true }).tap();
    await expect.poll(() => names(host)).toEqual(['um']);
    await expect(page.locator('#select-bar')).toBeHidden();

    await page.getByRole('button', { name: 'Undo' }).tap();
    await expect.poll(() => host.windows()).toEqual(before); // the same windows, still running, in order
  });

  // The list stops polling while a row is held. A second finger landing on
  // another row took over the press, and the polling never came back.
  test('a second finger on the list while one holds a tab leaves the list live', async ({ page, host }) => {
    setup(host);
    await pair(page, host);
    await page.getByRole('button', { name: 'Agents' }).tap();
    await expect(page.locator('#tabs')).toBeInViewport({ ratio: 1 });
    const centre = async (name, id) => {
      const b = await row(page, name).boundingBox();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2, id };
    };
    const [one, two] = [await centre('dois', 1), await centre('tres', 2)];
    const cdp = await page.context().newCDPSession(page);
    const fingers = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await fingers('touchStart', [one]);
    await expect(page.locator('#tab-list li.dragging')).toHaveCount(1); // anchor: the hold took
    await fingers('touchStart', [one, two]);
    await fingers('touchEnd', [one]); // CDP lists the fingers that lift
    await fingers('touchEnd', []);
    await expect(page.locator('#tab-list li.dragging')).toHaveCount(0);
    await expect(page.locator('#select-count')).toHaveText('1 selected');
    await expect(row(page, 'dois').getByRole('checkbox')).toBeChecked(); // the held one, not the second
    host.tmux('rename-window', '-t', host.windows()[0].id, 'renomeado');
    await expect(row(page, 'renomeado')).toBeVisible();
  });

  test('lifting a second finger does not end the hold of the first', async ({ page, host }) => {
    setup(host);
    await pair(page, host);
    await page.getByRole('button', { name: 'Agents' }).tap();
    await expect(page.locator('#tabs')).toBeInViewport({ ratio: 1 });
    const b = await row(page, 'dois').boundingBox();
    const one = { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 };
    const cdp = await page.context().newCDPSession(page);
    const fingers = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await fingers('touchStart', [one]);
    await expect(page.locator('#tab-list li.dragging')).toHaveCount(1);
    const two = { x: one.x, y: one.y + 300, id: 2 }; // off the rows
    await fingers('touchStart', [one, two]);
    await fingers('touchEnd', [two]);
    await page.waitForTimeout(200);
    await expect(page.locator('#tab-list li.dragging')).toHaveCount(1); // still held
    await fingers('touchEnd', []);
    await expect(page.locator('#select-count')).toHaveText('1 selected'); // anchor: its own lift does end it
  });

  test('a quick tap on a tab opens it, without selecting', async ({ page, host }) => {
    setup(host);
    await pair(page, host);
    await page.getByRole('button', { name: 'Agents' }).tap();
    await expect(page.locator('#tabs')).toBeInViewport({ ratio: 1 });
    await row(page, 'tres').tap();
    await expect(page.locator('#tab-list li[aria-current="true"] .name')).toHaveText('tres');
    await expect(page.locator('#select-bar')).toBeHidden();
  });

  test('in the drawer, holding a tab, then sliding it, reorders; a plain swipe does not', async ({ page, host }) => {
    setup(host);
    await pair(page, host);
    await page.getByRole('button', { name: 'Agents' }).tap();
    await expect(page.locator('#tabs')).toBeInViewport({ ratio: 1 });
    const a = await row(page, 'um').boundingBox();
    const c = await row(page, 'tres').boundingBox();
    const x = a.x + 40;

    // A quick swipe down the list is a scroll, never a drag.
    await touch(page, [['touchStart', { x, y: a.y + 10 }], ['touchMove', { x, y: c.y + c.height - 5 }], ['touchEnd', null]]);
    await page.waitForTimeout(300);
    expect(names(host)).toEqual(['um', 'dois', 'tres']);

    // Hold still, then slide to the lower half of "tres".
    const steps = [...Array(8)].map((_, i) => ['touchMove', { x, y: a.y + 10 + ((c.y + c.height * 0.8 - a.y - 10) * (i + 1)) / 8 }, 20]);
    await touch(page, [['touchStart', { x, y: a.y + 10 }, 500], ...steps, ['touchEnd', null]]);
    await expect.poll(() => names(host)).toEqual(['dois', 'tres', 'um']);
  });
});

const folderOf = (host, name) => {
  const w = host.windows().find((x) => x.name === name);
  return host.tmux('show-options', '-wqv', '-t', w.id, '@remotty-folder').trim();
};
const dragTo = async (page, from, to, at) => {
  // The poll redraws the list: a row measured mid-redraw has no box yet, so ask again.
  const box = async (loc) => { let r = null; await expect.poll(async () => (r = await loc.boundingBox())).not.toBeNull(); return r; };
  const a = await box(from);
  const b = await box(to);
  await page.mouse.move(a.x + 20, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 20, b.y + b.height * at, { steps: 10 });
};

test('dragging a tab onto a folder puts it in, and beside a loose tab takes it out', async ({ page, host }) => {
  setup(host);
  host.tmux('set-option', '-t', '=main:', '@remotty-folders', 'billing');
  await pair(page, host);
  const header = page.locator('#tab-list li.folder');
  await expect(header).toHaveText(/billing/);

  await dragTo(page, row(page, 'dois'), header, 0.5);
  await expect(header).toHaveClass(/drop-into/); // the folder lights up as the target
  await page.mouse.up();
  await expect.poll(() => folderOf(host, 'dois')).toBe('billing');
  await expect(row(page, 'dois')).toHaveClass(/in-folder/);
  expect(folderOf(host, 'um')).toBe(''); // anchor: only the dragged one moved

  await dragTo(page, row(page, 'dois'), row(page, 'tres'), 0.8);
  await expect(row(page, 'tres')).toHaveClass(/drop-after/);
  await page.mouse.up();
  await expect.poll(() => folderOf(host, 'dois')).toBe('');
  await expect(row(page, 'dois')).not.toHaveClass(/in-folder/);
  await expect.poll(() => names(host)).toEqual(['um', 'tres', 'dois']);
});
