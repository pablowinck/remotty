import { test, expect, pair } from './fixtures.js';

// A tablet propped by the keyboard must not dim while agents work. A counting
// stub stands in for the Wake Lock, which headless Chromium would refuse.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__lock = { requested: 0, sentinels: [] };
    Object.defineProperty(navigator, 'wakeLock', {
      value: {
        request: async () => {
          window.__lock.requested++;
          const s = { released: false, release: async () => { s.released = true; } };
          window.__lock.sentinels.push(s);
          return s;
        },
      },
    });
  });
});
const requested = (page) => page.evaluate(() => window.__lock.requested);

test('on a tablet the screen stays on, and again after the app comes back', async ({ page, host }) => {
  await pair(page, host);
  await expect.poll(() => requested(page)).toBe(1);
  // Hidden, the browser drops the lock; showing the page again must ask anew.
  await page.evaluate(() => {
    window.__lock.sentinels[0].released = true;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => requested(page)).toBe(2);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // still held: no second lock
  await page.waitForTimeout(200);
  expect(await requested(page)).toBe(2);
});

test.describe('desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

  test('a desktop keeps its own screen sleep', async ({ page, host }) => {
    await pair(page, host);
    await expect(page.locator('#tab-list li[data-id]')).toHaveCount(1); // anchor: the app is up
    expect(await page.evaluate(() => typeof navigator.wakeLock.request)).toBe('function'); // anchor: the stub is there
    await page.waitForTimeout(300);
    expect(await requested(page)).toBe(0);
  });

  test('Settings → Appearance takes the page full screen and back', async ({ page, host }) => {
    await pair(page, host);
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('tab', { name: 'Appearance' }).click();
    const full = page.getByRole('switch', { name: /Full screen/ });
    await expect(full).not.toBeChecked();
    await full.click();
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
    await expect(full).toBeChecked();
    await page.evaluate(() => document.exitFullscreen()); // left by the browser (Esc, the app hidden): the switch follows
    await expect(full).not.toBeChecked();
    await full.click();
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
    await full.click();
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);
  });
});
