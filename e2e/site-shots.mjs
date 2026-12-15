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
  { name: 'api-tests', folder: 'remotty', cmd: `cd ${REPO} && env -u TMUX -u TMUX_PANE ${GOENV} ${GO} test -count=1 ./features/access/ ./features/uploads/ ./features/terminal/ ./internal/... 2>&1 | cut -c1-70` },
  { name: 'history', folder: 'remotty', cmd: `cd ${REPO} && git log --oneline -12 | cut -c1-70` },
  { name: 'watch-app', folder: 'remotty', cmd: `cd ${REPO}/watchers/zepp-os && ${process.execPath} --test 2>&1 | tail -8 | cut -c1-30` },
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

async function shoot(browser, host, name, device, window) {
  const ctx = await browser.newContext({ ...device, colorScheme: 'dark' });
  const page = await ctx.newPage();
  await pair(page, host, name);
  // Alt+N opens the Nth agent in the list as shown (web/features/sessions.js).
  await page.keyboard.press(`Alt+${WINDOWS.findIndex((w) => w.name === window) + 1}`);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  await ctx.close();
}

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'remotty-shots-')));
const host = await startHost(dir, ['-origin', 'http://localhost:0']);
const browser = await chromium.launch();
try {
  seed(host);
  execFileSync('sleep', ['25']); // go test and node --test need a moment to print
  await shoot(browser, host, 'desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, 'api-tests');
  await shoot(browser, host, 'tablet', devices['Galaxy Tab S9 landscape'], 'history');
  await shoot(browser, host, 'phone', devices['Pixel 7'], 'watch-app');
  writeFileSync(join(OUT, 'mcp.json'), mcpListAgents(host));
  console.log(`shots in ${OUT}`);
} finally {
  await browser.close();
  host.proc.kill();
  try { host.tmux('kill-server'); } catch {}
  rmSync(dir, { recursive: true, force: true });
}
