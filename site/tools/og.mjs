// media/og.png (1200×630), the link preview: rendered from og.html with the same fonts and colours as the site.
//   node site/tools/og.mjs      (Playwright from e2e/node_modules; rerun after changing og.html)
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(join(import.meta.dirname, '..', '..', 'e2e', 'package.json'))('@playwright/test');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(pathToFileURL(join(import.meta.dirname, 'og.html')).href);
await page.screenshot({ path: join(import.meta.dirname, '..', 'media', 'og.png') });
await browser.close();
