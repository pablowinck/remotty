import { test } from 'node:test';
import assert from 'node:assert/strict';
import { starsResponse } from '../api/stars.js';

const github = (status, body) => async () => new Response(JSON.stringify(body), { status });

test('the star count comes back from GitHub, cached an hour at the CDN', async () => {
  const res = await starsResponse(github(200, { stargazers_count: 42 }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { stars: 42 });
  assert.match(res.headers.get('cache-control'), /s-maxage=3600/);
});

test('a GitHub error or a broken body gives no number, cached briefly', async () => {
  for (const fake of [github(403, { message: 'rate limit' }), github(500, { stargazers_count: 7 }), github(200, { message: 'x' }), async () => { throw new Error('down'); }]) {
    const res = await starsResponse(fake);
    assert.equal(res.status, 502);
    assert.equal((await res.json()).stars, undefined);
    assert.match(res.headers.get('cache-control'), /s-maxage=60\b/);
  }
});

test('the GitHub call carries a timeout, so a hang ends in the no-number answer', async () => {
  let signal;
  await starsResponse(async (_, init) => { signal = init.signal; return new Response('{}'); });
  assert.ok(signal instanceof AbortSignal);
});
