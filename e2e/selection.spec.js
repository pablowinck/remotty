import { test, expect, pair } from './fixtures.js';

// Several agents picked at once. The finger's way in is in reorder.spec.js,
// next to the drag that starts with the same hold.
const names = (host) => host.windows().map((w) => w.name);
const setup = (host) => {
  host.tmux('rename-window', '-t', host.windows()[0].id, 'um');
  for (const n of ['dois', 'tres', 'quatro']) host.tmux('new-window', '-d', '-t', '=main:', '-n', n);
};
const row = (page, name) => page.locator('#tab-list li', { has: page.locator('.name', { hasText: new RegExp(`^${name}$`) }) });
const folderOf = (host, name) => host.tmux('show-options', '-wqv', '-t', host.windows().find((w) => w.name === name).id, '@remotty-folder').trim();
const count = (page) => page.locator('#select-count');
const pick = async (page, name) => {
  await row(page, name).hover();
  await row(page, name).getByRole('button', { name: /Options/ }).click();
  await page.getByRole('menuitem', { name: 'Select' }).click();
  await expect(count(page)).toHaveText('1 selected');
};

test('the agents picked move to a folder together', async ({ page, host }) => {
  setup(host);
  host.tmux('set-option', '-t', '=main:', '@remotty-folders', 'billing');
  await pair(page, host);
  await pick(page, 'dois');
  await row(page, 'quatro').click();
  await row(page, 'tres').click();
  await row(page, 'tres').click(); // a second tap takes it back
  await expect(count(page)).toHaveText('2 selected');
  await page.waitForTimeout(2500); // the poll redraws the list: the picks survive it
  await expect(page.locator('#tab-list input:checked')).toHaveCount(2);

  await page.getByRole('button', { name: 'Move to…' }).click();
  await page.getByRole('menuitem', { name: 'billing' }).click();
  await expect.poll(() => folderOf(host, 'dois')).toBe('billing');
  await expect.poll(() => folderOf(host, 'quatro')).toBe('billing');
  expect([folderOf(host, 'um'), folderOf(host, 'tres')]).toEqual(['', '']);
  await expect(page.locator('#select-bar')).toBeHidden();
});

test('closing the open agent with others opens one that stays', async ({ page, host }) => {
  setup(host);
  await pair(page, host);
  await row(page, 'dois').click();
  await pick(page, 'dois');
  await row(page, 'tres').click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect.poll(() => names(host)).toEqual(['um', 'quatro']);
  await expect(page.locator('#tab-list li[aria-current="true"] .name')).toHaveText('quatro');
  await page.waitForTimeout(500);
  await page.keyboard.type('echo foco-$((6*7))\n'); // the keyboard is back on the terminal
  await expect.poll(() => host.capture(host.windows().find((w) => w.name === 'quatro').id)).toContain('foco-42');
});

test('closing every agent leaves a fresh one, and Undo brings them all back', async ({ page, host }) => {
  setup(host);
  await pair(page, host);
  const before = host.windows().map((w) => w.id);
  await pick(page, 'um');
  for (const n of ['dois', 'tres', 'quatro']) await row(page, n).click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect.poll(() => host.windows().filter((w) => before.includes(w.id)).length).toBe(0);
  await expect(page.locator('#tab-list li[aria-current="true"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => host.windows().map((w) => w.id).filter((id) => before.includes(id))).toEqual(before);
});

test('holding the mouse on a filtered agent selects it; Esc leaves without closing', async ({ page, host }) => {
  setup(host);
  await pair(page, host);
  await page.locator('#find').fill('tres');
  await expect(row(page, 'dois')).toHaveCount(0);
  await row(page, 'tres').hover();
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
  await expect(count(page)).toHaveText('1 selected');
  await page.locator('#find').press('Escape');
  await expect(page.locator('#select-bar')).toBeHidden();
  await expect(page.locator('#tabs-foot')).toBeVisible();
  expect(names(host)).toEqual(['um', 'dois', 'tres', 'quatro']);
});

test('an agent that ends elsewhere leaves the selection; with no folder, Move says so', async ({ page, host }) => {
  setup(host);
  await pair(page, host);
  await pick(page, 'dois');
  await row(page, 'tres').click();
  await expect(count(page)).toHaveText('2 selected');
  host.tmux('kill-window', '-t', host.windows().find((w) => w.name === 'tres').id);
  await expect(count(page)).toHaveText('1 selected');
  await page.getByRole('button', { name: 'Move to…' }).click();
  await expect(page.locator('#status')).toContainText('No folder yet');
});

test('Done, and closing agents other than the open one, give the keyboard back to the terminal', async ({ page, host }) => {
  setup(host);
  await pair(page, host);
  const um = host.windows()[0].id;
  await row(page, 'um').click();
  await pick(page, 'dois');
  await page.evaluate(() => document.addEventListener('focusin', (e) => (window.boxFocused ||= e.target.type === 'checkbox')));
  await row(page, 'tres').getByRole('checkbox').click(); // the box itself ticks too
  await expect(row(page, 'tres').getByRole('checkbox')).toBeChecked();
  expect(await page.evaluate(() => Boolean(window.boxFocused))).toBe(false); // it would raise a phone's keyboard
  await expect(count(page)).toHaveText('2 selected');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.keyboard.type('echo done-$((6*7))\n');
  await expect.poll(() => host.capture(um)).toContain('done-42');

  await pick(page, 'dois');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.keyboard.type('echo close-$((6*7))\n');
  await expect.poll(() => host.capture(um)).toContain('close-42');
  expect(names(host)).toEqual(['um', 'tres', 'quatro']);
});

// The list redraws every 2 s: landing mid-hold, that once detached the row held,
// so the drag died half started and the poll ran twice as often from then on.
test('a poll that answers while an agent is held does not break the hold', async ({ page, host }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  setup(host);
  await pair(page, host);
  await expect(row(page, 'dois')).toBeVisible();
  let answer;
  const gate = new Promise((r) => (answer = r));
  let asked = 0;
  await page.route('**/api/windows', async (route) => { asked++; await gate; await route.continue(); });
  await expect.poll(() => asked).toBeGreaterThan(0);
  await row(page, 'dois').hover();
  await page.evaluate(() => (window.heldRow = document.querySelectorAll('#tab-list li')[1]));
  await page.mouse.down();
  const answered = page.waitForResponse('**/api/windows');
  answer();
  await answered;
  await page.waitForTimeout(650);
  expect(await page.evaluate(() => window.heldRow.isConnected)).toBe(true);
  await page.mouse.up();
  await expect(count(page)).toHaveText('1 selected');
  expect(errors).toEqual([]);
});

test('a press let go outside the list is over: it selects nothing later', async ({ page, host }) => {
  setup(host);
  await pair(page, host);
  const b = await row(page, 'dois').boundingBox();
  const list = await page.locator('#tab-list').boundingBox();
  await page.mouse.move(list.x + list.width - 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(list.x + list.width + 3, b.y + b.height / 2); // under the 8 px that start a drag
  await page.mouse.up();
  await page.waitForTimeout(700);
  await expect(page.locator('#tab-list li.dragging')).toHaveCount(0);
  await expect(page.locator('#select-bar')).toBeHidden();
  host.tmux('rename-window', '-t', host.windows()[3].id, 'novo'); // anchor: the list still follows tmux
  await expect(row(page, 'novo')).toBeVisible();
});

test('a close that fails halfway says so, and Undo covers only what closed', async ({ page, host }) => {
  setup(host);
  await pair(page, host);
  const dois = host.windows()[1].id;
  await page.route(`**/api/windows/${encodeURIComponent(dois)}/close`, (route) => route.fulfill({ status: 500, body: 'tmux said no' }));
  await pick(page, 'dois');
  await row(page, 'tres').click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('#status')).toContainText('tmux said no');
  await expect.poll(() => names(host)).toEqual(['um', 'dois', 'quatro']);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => names(host).sort()).toEqual(['dois', 'quatro', 'tres', 'um']);
});
