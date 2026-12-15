// Screenshots of the real UI for the site (site/media/). Not a test: run with
//   node e2e/site-shots.mjs   (after go build -o bin/remotty ./cmd/remotty)
// Same private world as the e2e fixture (its own tmux socket, state dir and HOME), but with real agents in it:
// Claude Code and Codex work on two tiny repos, then a lead Claude drives them through `remotty mcp`.
// Needs ANTHROPIC_AUTH_TOKEN (and ANTHROPIC_BASE_URL if you use a router) and OPENAI_API_KEY; costs a few cents.
import { chromium, devices } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { BIN, startHost, pair } from './fixtures.js';

const OUT = resolve(import.meta.dirname, '..', 'site', 'media');
const which = (cmd) => execFileSync('sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8' }).trim();
const CLAUDE = which('claude');
const GO = which('go');
// A router alias (a name Claude Code does not know) prints a warning on screen unless CLAUDE_CODE_MAX_CONTEXT_TOKENS is set.
const MODEL = process.env.SHOTS_CLAUDE_MODEL || 'sonnet';
const CODEX = 'npx -y @openai/codex@0.177.4';

// Display order of the sidebar, so Alt+N (the Nth agent as shown) opens the right one.
const FOLDERS = ['shop', 'api', 'lead'];
const AGENTS = [
  { name: 'cart-bug', folder: 'shop', repo: 'shop', claude: 'The test in cart_test.go fails. Find the bug in cart.go, fix it, run go test, and stop.' },
  { name: 'cart-tests', folder: 'shop', repo: 'shop', claude: 'Before you change anything, use AskUserQuestion to ask me one question: should the cart also get a test for an empty cart? Options: "Yes, add it" and "No, leave it". Then do what I pick, run go test, and stop.' },
  { name: 'readme', folder: 'shop', repo: 'shop', claude: 'Write a README.md with one short paragraph on what this package does. Then stop.' },
  { name: 'version', folder: 'api', repo: 'api', codex: 'Add a /version route to server.py that returns the short git commit. Keep it tiny. Then stop.' },
];
const LEAD = { name: 'orchestrator', folder: 'lead', repo: 'shop', claude: 'Use the remotty tools. List the agents. One is waiting on a question: read its screen and answer it so the empty-cart test gets added, then wait for it to finish. End with one line per agent on what it shipped.' };

const SHOP = {
  'go.mod': 'module shop\n\ngo 1.24\n',
  'cart.go': 'package cart\n\ntype Item struct {\n\tName  string\n\tCents int\n\tQty   int\n}\n\n// Total is the price of the cart in cents.\nfunc Total(items []Item) int {\n\tsum := 0\n\tfor _, it := range items {\n\t\tsum += it.Cents\n\t}\n\treturn sum\n}\n',
  'cart_test.go': 'package cart\n\nimport "testing"\n\nfunc TestTotal(t *testing.T) {\n\tgot := Total([]Item{{"tea", 350, 2}, {"cake", 500, 1}})\n\tif got != 1200 {\n\t\tt.Fatalf("Total = %d, want 1200", got)\n\t}\n}\n',
};
const API = {
  'server.py': 'from http.server import BaseHTTPRequestHandler, HTTPServer\n\n\nclass Health(BaseHTTPRequestHandler):\n    def do_GET(self):\n        self.send_response(200)\n        self.end_headers()\n        self.wfile.write(b"ok")\n\n\nHTTPServer(("127.0.0.1", 8080), Health).serve_forever()\n',
};

function repo(dir, files) {
  mkdirSync(dir, { recursive: true });
  for (const [f, body] of Object.entries(files)) writeFileSync(join(dir, f), body);
  const git = (...a) => execFileSync('git', ['-c', 'user.name=demo', '-c', 'user.email=demo@example.com', ...a], { cwd: dir });
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'first version');
}

// Each agent gets its own config dir: trusted repos, the attention hooks (`remotty hooks install`, as a user would),
// remotty's MCP server for the lead. Secrets go in a 0600 file the launcher sources, never in a tmux command line.
function setup(dir, host) {
  const claudeDir = join(dir, 'claude'), codexDir = join(dir, 'codex');
  repo(join(dir, 'shop'), SHOP);
  repo(join(dir, 'api'), API);
  mkdirSync(claudeDir); mkdirSync(codexDir);
  const trusted = Object.fromEntries(['shop', 'api'].map((r) => [join(dir, r), { hasTrustDialogAccepted: true }]));
  writeFileSync(join(claudeDir, '.claude.json'), JSON.stringify({
    hasCompletedOnboarding: true, theme: 'dark', bypassPermissionsModeAccepted: true, projects: trusted,
    mcpServers: { remotty: { type: 'stdio', command: BIN, args: ['mcp', '-tmux-socket', host.socket] } },
  }));
  writeFileSync(join(codexDir, 'config.toml'), `[tui]\nscreen_reader_detection_done = true\n\n[projects."${join(dir, 'api')}"]\ntrust_level = "trusted"\n`);
  const env = {
    HOME: dir, CLAUDE_CONFIG_DIR: claudeDir, CODEX_HOME: codexDir, GOCACHE: join(dir, 'gocache'), GOTOOLCHAIN: 'local',
    PATH: [dirname(GO), dirname(process.execPath), '/usr/bin', '/bin'].join(':'), npm_config_cache: join(process.env.HOME, '.npm'),
    // A router's model aliases too, or --model sonnet resolves to an id the router may not serve.
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(ANTHROPIC_(BASE_URL|AUTH_TOKEN|API_KEY|MODEL|DEFAULT_\w+_MODEL)|CLAUDE_CODE_MAX_CONTEXT_TOKENS)$/.test(k))),
  };
  writeFileSync(join(dir, 'agent.env'), Object.entries(env).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join('\n') + '\n', { mode: 0o600 });
  writeFileSync(join(dir, 'run'), '#!/bin/bash\nset -a; . "$(dirname "$0")/agent.env"; set +a\n"$@"\nexec bash --norc --noprofile\n', { mode: 0o755 });
  execFileSync(BIN, ['hooks', 'install'], { env: { ...host.env, CLAUDE_CONFIG_DIR: claudeDir } });
  execFileSync('sh', ['-c', `. "${dir}/agent.env"; export HOME CODEX_HOME PATH npm_config_cache; ${CODEX} login --with-api-key`], { input: process.env.OPENAI_API_KEY || '', stdio: ['pipe', 'ignore', 'inherit'] });
}

const quote = (s) => `'${s.replaceAll("'", `'\\''`)}'`;
const command = (dir, a) => a.claude
  ? `${dir}/run ${CLAUDE} --model ${MODEL} --dangerously-skip-permissions ${quote(a.claude)}`
  : `${dir}/run ${CODEX} --dangerously-bypass-approvals-and-sandbox ${quote(a.codex)}`;

function launch(dir, host, a, first) {
  const cwd = join(dir, a.repo);
  if (first) host.tmux('respawn-window', '-k', '-t', '=main:0', '-c', cwd, command(dir, a));
  else host.tmux('new-window', '-d', '-t', '=main:', '-n', a.name, '-c', cwd, command(dir, a));
  if (first) host.tmux('rename-window', '-t', '=main:0', a.name);
  const id = host.windows().find((w) => w.name === a.name).id;
  host.tmux('set-option', '-w', '-t', id, 'automatic-rename', 'off');
  host.tmux('set-option', '-w', '-t', id, '@remotty-folder', a.folder);
  return id;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(what, ok, ms = 240_000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 2000))) if (ok()) return;
  throw new Error(`timed out waiting for ${what}`);
}

// An agent that failed (no login, no credit, API error) also settles: never ship that screen.
const FAILED = /Not logged in|Credit balance|API Error|Please run \/login|401|invalid api key/i;
function assertWorked(host, id, name) {
  const screen = host.capture(id);
  if (FAILED.test(screen)) throw new Error(`${name} failed:\n${screen.split('\n').filter((l) => FAILED.test(l)).join('\n')}`);
}

// Claude Code is done (or asks) once its hook lights the tab; Codex has no hook, so its screen says so.
const settled = (host, id, a) => a.claude
  ? () => host.tmux('show-options', '-wqv', '-t', id, '@remotty-attention').trim() !== ''
  : () => /Worked for/.test(host.capture(id));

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
// terminalOnly shoots just the terminal, for the MCP scene.
async function shoot(browser, host, name, device, agent, fontSize, { crop, terminalOnly } = {}) {
  const ctx = await browser.newContext({ ...device, colorScheme: 'dark' });
  await ctx.addInitScript((px) => localStorage.setItem('remotty.font-size', String(px)), fontSize);
  const page = await ctx.newPage();
  await pair(page, host, name);
  await page.keyboard.press(`Alt+${[...AGENTS, LEAD].findIndex((a) => a.name === agent) + 1}`);
  await page.waitForTimeout(2500); // the agent redraws for the new size
  const png = terminalOnly ? await page.locator('#terminal').screenshot() : await page.screenshot();
  writeFileSync(join(OUT, `${name}.webp`), await toWebp(browser, png));
  if (crop) writeFileSync(join(OUT, `${name}-crop.webp`), await toWebp(browser, await page.screenshot({ clip: crop })));
  await ctx.close();
}

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'remotty-shots-')));
const host = await startHost(dir, ['-origin', 'http://localhost:0']);
const browser = await chromium.launch();
try {
  setup(dir, host);
  host.tmux('set-option', '-g', 'focus-events', 'on'); // else Claude Code prints a hint about it under its prompt
  host.tmux('set-option', '-t', '=main:', '@remotty-folders', FOLDERS.join('\n'));
  // One at a time: Claude Code instances starting together on one config dir sometimes read it mid-write and come up
  // "Not logged in". A failed one gets one more try.
  const ids = [];
  for (const [i, a] of AGENTS.entries()) { ids.push(launch(dir, host, a, i === 0)); await sleep(4000); }
  await Promise.all(AGENTS.map((a, i) => until(a.name, settled(host, ids[i], a))));
  for (const [i, a] of AGENTS.entries()) {
    if (!FAILED.test(host.capture(ids[i]))) continue;
    host.tmux('set-option', '-wqu', '-t', ids[i], '@remotty-attention');
    host.tmux('respawn-window', '-k', '-t', ids[i], '-c', join(dir, a.repo), command(dir, a));
    await until(a.name, settled(host, ids[i], a));
  }
  AGENTS.forEach((a, i) => assertWorked(host, ids[i], a.name));
  // Sizes match site/index.html's width/height: about the pixels the site draws them at, on a 2x screen.
  // Crops for phones and portrait tablets, full height so each still reads as the device: the folders with their
  // amber and green dots beside the fix; on the tablet, the Codex reply above the key bar, without the sidebar.
  await shoot(browser, host, 'desktop', { viewport: { width: 1100, height: 688 }, deviceScaleFactor: 1.5 }, 'cart-bug', 16,
    { crop: { x: 0, y: 0, width: 590, height: 688 } });
  await shoot(browser, host, 'tablet', { ...devices['Galaxy Tab S9 landscape'], deviceScaleFactor: 1.25 }, 'version', 17,
    { crop: { x: 240, y: 0, width: 624, height: 640 } });
  await shoot(browser, host, 'phone', { ...devices['Pixel 7'], deviceScaleFactor: 2 }, 'cart-tests', 14);
  // Then the lead answers that question through `remotty mcp`, and the site shows its screen.
  const lead = launch(dir, host, LEAD, false);
  await until('the lead', settled(host, lead, LEAD), 360_000);
  assertWorked(host, lead, LEAD.name);
  await shoot(browser, host, 'mcp', { viewport: { width: 1100, height: 760 }, deviceScaleFactor: 1.5 }, LEAD.name, 15, { terminalOnly: true });
  await shoot(browser, host, 'mcp-phone', { ...devices['Pixel 7'], deviceScaleFactor: 2 }, LEAD.name, 12, { terminalOnly: true });
  console.log(`shots in ${OUT}`);
} finally {
  await browser.close();
  host.proc.kill();
  try { host.tmux('kill-server'); } catch {}
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); // tmux may still be writing as it exits
}
