// Screenshots of the real UI for the site (site/media/). Not a test: run with
//   node e2e/site-shots.mjs   (after go build -o bin/remotty ./cmd/remotty)
// Same private world as the e2e fixture: its own tmux socket, state dir and HOME.
import { chromium, devices } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BIN, startHost, pair } from './fixtures.js';

const OUT = resolve(import.meta.dirname, '..', 'site', 'media');
const REPO = resolve(import.meta.dirname, '..');
// The host's clean env has no go or node on PATH: call them by absolute path.
const GO = execFileSync('sh', ['-c', 'command -v go'], { encoding: 'utf8' }).trim();
const GOENV = `GOCACHE=${process.env.HOME}/.cache/go-build GOMODCACHE=${process.env.HOME}/go/pkg/mod GOFLAGS=-mod=mod`;

// Windows with real output: every line on screen comes from a command that ran.
const WINDOWS = [
// Enough lines to fill each screen (a mostly empty terminal reads as nothing at the site's sizes), cut to the width so no word wraps.
  { name: 'api-tests', folder: 'remotty', cmd: `cd ${REPO} && env -u TMUX -u TMUX_PANE ${GOENV} ${GO} test -count=1 -v ./features/access/ ./features/uploads/ 2>&1 | grep -E '^(--- |ok)' | tail -26` },
  { name: 'history', folder: 'remotty', cmd: `cd ${REPO} && git log --oneline -24 | cut -c1-64` },
  { name: 'watch-app', folder: 'remotty', cmd: `cd ${REPO}/watchers/zepp-os && ${process.execPath} --test 2>&1 | grep '^✔' | tail -26 | cut -c1-32` },
  { name: 'disk', folder: 'infra', cmd: 'df -h / /tmp | cut -c1-70' },
  { name: 'uptime', folder: 'infra', cmd: 'uptime' },
];

function seed(host) {
  host.tmux('rename-window', '-t', '=main:0', 'api-tests');
  for (const w of WINDOWS.slice(1)) host.tmux('new-window', '-d', '-t', '=main:', '-n', w.name);
  host.tmux('set-option', '-t', '=main:', '@remotty-folders', 'remotty\ninfra');
  for (const { id, name } of host.windows()) {
    const w = WINDOWS.find((x) => x.name === name);
    host.tmux('set-option', '-w', '-t', id, '@remotty-folder', w.folder);
    host.tmux('send-keys', '-t', id, `clear; ${w.cmd}`, 'Enter');
  }
  // Lit the way Claude Code's hooks light it: one tab asks, one is done.
  const id = (n) => host.windows().find((w) => w.name === n).id;
  host.tmux('send-keys', '-t', id('disk'), `"${BIN}" attention ask`, 'Enter');
  host.tmux('send-keys', '-t', id('uptime'), `"${BIN}" attention done`, 'Enter');
}

// What an agent gets back from `remotty mcp` for list_agents, on the same tmux: the MCP scene of the site.
function mcpListAgents(host) {
  const rpc = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'site', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_agents', arguments: {} } },
  ].map((m) => JSON.stringify(m)).join('\n') + '\n';
  const out = execFileSync(BIN, ['mcp', '-tmux-socket', host.socket], { input: rpc, env: host.env, encoding: 'utf8' });
  const reply = out.trim().split('\n').map((l) => JSON.parse(l)).find((m) => m.id === 2);
  return reply.result.content[0].text + '\n';
}

// The site shows WebP: a PNG screenshot re-encoded by the same Chromium, no image tool needed.
async function toWebp(browser, png) {
  const page = await browser.newPage();
  const url = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
    c.getContext('2d').drawImage(img, 0, 0);
    return c.toDataURL('image/webp', 0.86);
  }, `data:image/png;base64,${png.toString('base64')}`);
  await page.close();
  return Buffer.from(url.split(',')[1], 'base64');
}

// fontSize goes in through Settings' own storage key (web/features/settings.js): text big enough to read on the site.
// crop (CSS px) also writes <name>-crop.webp: the part a phone shows instead, the whole UI being unreadable at 358px.
async function shoot(browser, host, name, device, window, fontSize, crop) {
  const ctx = await browser.newContext({ ...device, colorScheme: 'dark' });
  await ctx.addInitScript((px) => localStorage.setItem('remotty.font-size', String(px)), fontSize);
  const page = await ctx.newPage();
  await pair(page, host, name);
  // Alt+N opens the Nth agent in the list as shown (web/features/sessions.js).
  await page.keyboard.press(`Alt+${WINDOWS.findIndex((w) => w.name === window) + 1}`);
  await page.waitForTimeout(1500);
  writeFileSync(join(OUT, `${name}.webp`), await toWebp(browser, await page.screenshot()));
  if (crop) writeFileSync(join(OUT, `${name}-crop.webp`), await toWebp(browser, await page.screenshot({ clip: crop })));
  await ctx.close();
}

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'remotty-shots-')));
const host = await startHost(dir, ['-origin', 'http://localhost:0']);
const browser = await chromium.launch();
try {
  seed(host);
  execFileSync('sleep', ['25']); // go test and node --test need a moment to print
  // Sizes match site/index.html's width/height: about the pixels the site draws them at, on a 2x screen.
  // Crops: the agent list with its amber and green dots; on the tablet, the key bar under the terminal.
  await shoot(browser, host, 'desktop', { viewport: { width: 1100, height: 688 }, deviceScaleFactor: 1.5 }, 'api-tests', 18,
    { x: 0, y: 0, width: 560, height: 350 });
  await shoot(browser, host, 'tablet', { ...devices['Galaxy Tab S9 landscape'], deviceScaleFactor: 1.25 }, 'history', 18,
    { x: 240, y: 240, width: 640, height: 400 });
  await shoot(browser, host, 'phone', { ...devices['Pixel 7'], deviceScaleFactor: 2 }, 'watch-app', 17);
  writeFileSync(join(OUT, 'mcp.json'), mcpListAgents(host));
  console.log(`shots in ${OUT}`);
} finally {
  await browser.close();
  host.proc.kill();
  try { host.tmux('kill-server'); } catch {}
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); // tmux may still be writing as it exits
}
