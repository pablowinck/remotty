// middleware.js against a fake fetch (no network): Markdown for agents, HTML for browsers, a Markdown 404.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import middleware from '../middleware.js';

const FILES = { '/index.md': '# home', '/about.md': '# about', '/blog/index.md': '# blog', '/llms.txt': '# remotty', '/privacy': '<!doctype html>' };
globalThis.fetch = async (url, init) => {
  // Vercel answers 304/206 to a conditional or partial request, and `new Response(_, {status: 304})` throws.
  if (init.headers.get('if-none-match')) return new Response(null, { status: 304 });
  if (init.headers.get('range')) return new Response('# t', { status: 206 });
  const body = FILES[new URL(url).pathname];
  return new Response(init.method === 'HEAD' ? null : body ?? 'not found', { status: body ? 200 : 404 });
};
const call = (path, headers = {}, host = 'remotty.tech') => middleware(new Request(`https://${host}${path}`, { headers }));
const MD = { accept: 'text/markdown' };

test('a browser gets the static HTML; POST and the subrequest pass untouched', async () => {
  assert.equal(await call('/', { accept: 'text/html' }), undefined);
  assert.equal(await call('/', { 'user-agent': 'Googlebot/2.1', accept: 'text/html' }), undefined);
  assert.equal(await call('/', { ...MD, 'x-remotty-md-pass': '1' }), undefined);
  assert.equal(await middleware(new Request('https://remotty.tech/', { method: 'POST', headers: MD, body: '{}' })), undefined);
});

test('an agent gets the Markdown twin, by Accept or by User-Agent', async () => {
  let r = await call('/', MD);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/markdown/);
  assert.match(r.headers.get('vary'), /Accept/);
  assert.equal(await r.text(), '# home');
  assert.equal(r.headers.get('x-robots-tag'), null);
  assert.equal(await (await call('/about', { 'user-agent': 'Mozilla/5.0 (compatible; ClaudeBot/1.0)' })).text(), '# about');
  assert.equal(await (await call('/blog', MD)).text(), '# blog');
  r = await call('/', { ...MD, 'if-none-match': '"x"', range: 'bytes=0-2' });
  assert.equal(r.status, 200, 'a conditional revisit gets the twin, not a 500');
  assert.equal((await call('/', MD, 'remotty-site.vercel.app')).headers.get('x-robots-tag'), 'noindex, nofollow');
});

test('a file without a twin passes through; a missing path is a Markdown 404', async () => {
  assert.equal(await call('/llms.txt', MD), undefined);
  assert.equal(await call('/privacy', MD), undefined);
  const r = await call('/nothing-here', MD);
  assert.equal(r.status, 404);
  assert.match(await r.text(), /llms\.txt/);
});

test('a path starting with // stays on the site; it never names the host the middleware fetches', async () => {
  const hosts = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => (hosts.push(new URL(url).host), real(url, init));
  try {
    const r = await call('//elsewhere.example/x', MD);
    assert.equal(r.status, 404, 'answered by the site, as any missing path');
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(hosts, ['remotty.tech', 'remotty.tech']);
});
