// Screenshots of the site at phone, tablet and desktop widths: the top, each device step and the end.
//   node site/tools/shots.mjs <url> <out-dir>      (Playwright from e2e/node_modules)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const { chromium } = createRequire(join(import.meta.dirname, '..', '..', 'e2e', 'package.json'))('@playwright/test');
const [url, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

const SIZES = { phone: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, tablet: { width: 1024, height: 768 }, desktop: { width: 1440, height: 900 } };
const browser = await chromium.launch();
const foreign = [];
for (const [size, opts] of Object.entries(SIZES)) {
  const { width, height, ...rest } = opts;
  const page = await browser.newPage({ viewport: { width, height }, colorScheme: 'dark', ...rest });
  page.on('request', (r) => { if (!r.url().startsWith(new URL(url).origin)) foreign.push(r.url()); });
  await page.goto(url, { waitUntil: 'networkidle' });
  const sections = await page.evaluate(() => [...document.querySelectorAll('.snap')].map((e) => e.getBoundingClientRect().top + scrollY));
  for (const [i, y] of sections.entries()) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(out, `${size}-${String(i).padStart(2, '0')}.png`) });
  }
  await page.close();
}
await browser.close();
if (foreign.length) { console.error('requests left the origin:', foreign); process.exit(1); }
console.log(`shots in ${out}`);
