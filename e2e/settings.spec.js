import { test, expect, pair, typeInTerminal } from './fixtures.js';

// The key bar is this device's own: a touch screen starts with every key, a
// mouse and keyboard with none. The microphone and attach are always there.
const shownKeys = (page) => page.locator('#keys button:visible').evaluateAll((bs) => bs.map((b) => b.textContent || b.getAttribute('aria-label')));
const FIXED = ['Attach a photo or file', 'Record a voice note'];

async function openSettings(page, section = 'Key bar') {
  if (await page.locator('#menu').isVisible()) await page.locator('#menu').click(); // narrow: Settings is in the drawer
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  await page.getByRole('tab', { name: section }).click();
}

test.describe('with a mouse and keyboard', () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

  test('only the microphone and attach show until a key is turned on, and the choice survives a reload', async ({ page, host }) => {
    await pair(page, host);
    expect(await shownKeys(page)).toEqual(FIXED);
    // Icon-only buttons have no text to give them height: they must still be
    // a key's size, with the icon inside, not a flat pill it spills out of.
    for (const name of FIXED) {
      const box = await page.getByRole('button', { name }).boundingBox();
      expect(box.height, name).toBeGreaterThanOrEqual(32);
      expect(box.width, name).toBeGreaterThanOrEqual(box.height);
    }
    // The bar starts on the left, under the start of the terminal.
    const bar = await page.locator('#keys').boundingBox();
    const first = await page.getByRole('button', { name: FIXED[0] }).boundingBox();
    expect(first.x - bar.x).toBeLessThan(20);
    expect(bar.width).toBeGreaterThan(400); // anchor: the bar spans the stage, so a right-aligned key would be far
    await openSettings(page);
    await expect(page.getByRole('switch')).toHaveCount(10); // anchor: every key is listed
    await page.getByRole('switch', { name: /Escape/ }).check();
    await page.getByRole('switch', { name: /Interrupt/ }).check();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(await shownKeys(page)).toEqual(['Esc', '^C', ...FIXED]);

    await page.reload();
    await expect(page.locator('#stage')).toBeInViewport();
    expect(await shownKeys(page)).toEqual(['Esc', '^C', ...FIXED]);
    // The key turned on is a real key: ^C stops what runs.
    await typeInTerminal(page, 'sleep 300 && echo nao-$((1+1))-devia\n');
    await page.getByRole('button', { name: '^C' }).click();
    await typeInTerminal(page, 'echo parou-$((3+4))\n');
    await expect.poll(() => host.capture(host.windows()[0].id)).toContain('parou-7');
    expect(host.capture(host.windows()[0].id)).not.toContain('nao-2-devia');
  });

  test('Alt+Down on a key moves it later in the bar, and Reset brings back the defaults', async ({ page, host }) => {
    await pair(page, host);
    await openSettings(page);
    for (const k of [/Escape/, /Tab/]) await page.getByRole('switch', { name: k }).check();
    await page.getByRole('switch', { name: /Escape/ }).focus();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(page.getByRole('switch', { name: /Escape/ })).toBeFocused(); // keeps the keyboard on the moved key
    await expect(page.locator('#key-settings li').first()).toHaveAttribute('data-id', 'tab');
    expect(await shownKeys(page)).toEqual(['Tab', 'Esc', ...FIXED]);

    await page.getByRole('button', { name: 'Reset to defaults' }).click();
    await expect(page.locator('#key-settings li').first()).toHaveAttribute('data-id', 'esc');
    expect(await shownKeys(page)).toEqual(FIXED);
    // An order made by hand is not lost to a slip: Undo brings it back, then reset again.
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('#key-settings li').first()).toHaveAttribute('data-id', 'tab');
    expect(await shownKeys(page)).toEqual(['Tab', 'Esc', ...FIXED]);
    await page.getByRole('button', { name: 'Reset to defaults' }).click();
    expect(await shownKeys(page)).toEqual(FIXED);
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.locator('#stage')).toBeInViewport();
    expect(await shownKeys(page)).toEqual(FIXED);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });

  test('every key shows by default; hiding one and dragging another persists', async ({ page, host }) => {
    await pair(page, host);
    const all = await shownKeys(page);
    expect(all).toHaveLength(12);
    expect(all.slice(0, 2)).toEqual(['Esc', 'Tab']);
    await openSettings(page);
    await page.getByRole('switch', { name: /Paste/ }).tap();
    // Drag Enter's grip above Esc.
    const grip = (id) => page.locator(`#key-settings li[data-id="${id}"] .grip`);
    const from = await grip('enter').boundingBox();
    const to = await page.locator('#key-settings li[data-id="esc"]').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const x = from.x + from.width / 2;
    const at = (y) => ({ touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', ...at(from.y + from.height / 2) });
    for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', ...at(from.y + from.height / 2 + ((to.y + 5 - from.y - from.height / 2) * i) / 12) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('#key-settings li').first()).toHaveAttribute('data-id', 'enter');
    await page.getByRole('button', { name: 'Done' }).tap();

    await page.reload();
    await expect(page.locator('#stage')).toBeInViewport();
    const now = await shownKeys(page);
    expect(now[0]).toBe('Enter');
    expect(now).not.toContain('Paste');
    expect(now.slice(-2)).toEqual(FIXED);
    expect(now).toHaveLength(11);
  });
});

// Graphite until the device picks Ghostty: then the terminal takes Ghostty's
// font and colours, the page its panels, and the choice survives a reload.
test('the theme is graphite by default, and Ghostty is a choice that sticks', async ({ page, host }) => {
  await pair(page, host);
  const look = () => page.evaluate(() => ({
    bg: getComputedStyle(document.querySelector('#terminal .xterm-scrollable-element')).backgroundColor,
    font: getComputedStyle(document.querySelector('#terminal .xterm-rows')).fontFamily,
    page: getComputedStyle(document.body).backgroundColor,
    meta: document.querySelector('meta[name="theme-color"]').content,
  }));
  await typeInTerminal(page, 'echo tema-$((6*7))\n');
  await expect(page.locator('#terminal .xterm-rows')).toContainText('tema-42'); // anchor: a live terminal
  expect(await look()).toMatchObject({ bg: 'rgb(24, 24, 24)', page: 'rgb(24, 24, 24)', meta: '#181818' });
  expect((await look()).font).not.toContain('JetBrains');

  await openSettings(page, 'Appearance');
  await expect(page.getByRole('radio', { name: 'Graphite' })).toBeChecked();
  await page.getByRole('radio', { name: 'Ghostty' }).check();
  await expect.poll(async () => (await look()).bg).toBe('rgb(40, 44, 52)'); // #282c34
  expect(await look()).toMatchObject({ page: 'rgb(40, 44, 52)', meta: '#282c34' });
  expect((await look()).font).toContain('JetBrains Mono');
  await expect(page.locator('#terminal .xterm-rows')).toContainText('tema-42'); // same session, repainted

  await page.reload();
  await expect(page.locator('#terminal .xterm-rows')).toContainText('tema-42');
  expect((await look()).bg).toBe('rgb(40, 44, 52)');
  expect(await page.evaluate(() => document.fonts.check('13px "JetBrains Mono"'))).toBe(true); // the embedded font, loaded
});

// For a big or a small monitor: the device picks the terminal's text size, tmux
// gets the new columns (the agent redraws to fit), and the size outlives a
// theme switch and a reload.
test('the terminal font size is a per-device choice that sticks', async ({ page, host }) => {
  await pair(page, host);
  const px = () => page.evaluate(() => getComputedStyle(document.querySelector('#terminal .xterm-rows')).fontSize);
  const width = () => Number(host.tmux('display-message', '-p', '-t', host.windows()[0].id, '#{window_width}').trim());
  await typeInTerminal(page, 'echo fonte-$((6*7))\n');
  await expect(page.locator('#terminal .xterm-rows')).toContainText('fonte-42'); // anchor: a live terminal
  expect(await px()).toBe('14px'); // graphite's own
  const before = width();

  await openSettings(page, 'Appearance');
  const slider = page.getByLabel('Terminal font');
  await expect(slider).toHaveValue('14');
  await slider.fill('20');
  await expect(page.locator('#font-size-value')).toHaveText('20 px');
  await expect.poll(px).toBe('20px');
  await expect.poll(width).toBeLessThan(before); // bigger letters, fewer columns on the host
  await expect(page.locator('#terminal .xterm-rows')).toContainText('fonte-42');

  await page.getByRole('radio', { name: 'Ghostty' }).check();
  await expect.poll(async () => (await page.evaluate(() => getComputedStyle(document.querySelector('#terminal .xterm-rows')).fontFamily))).toContain('JetBrains Mono');
  expect(await px()).toBe('20px'); // the theme does not take it back to 13

  await page.reload();
  await expect(page.locator('#terminal .xterm-rows')).toContainText('fonte-42');
  expect(await px()).toBe('20px');
  await openSettings(page, 'Appearance');
  await expect(page.getByLabel('Terminal font')).toHaveValue('20');
});
