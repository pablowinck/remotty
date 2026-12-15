import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rateResponse } from '../api/rate.js';

// An in-memory Blob store with the two calls the function uses; list pages two at a time to exercise the cursor.
function fakeStore() {
  const paths = [];
  return {
    paths,
    async put(pathname, _body, opts) {
      assert.equal(opts.access, 'private');
      paths.push(`${pathname.replace(/\.txt$/, '')}-${paths.length}.txt`);
    },
    async list({ prefix, cursor = 0 }) {
      const all = paths.filter((p) => p.startsWith(prefix)), from = Number(cursor);
      const blobs = all.slice(from, from + 2).map((pathname) => ({ pathname }));
      return { blobs, hasMore: from + 2 < all.length, cursor: String(from + 2) };
    },
  };
}
const post = (stars, origin = 'https://remotty.tech', slug = 'a-post') =>
  new Request(`https://remotty.tech/api/rate?slug=${slug}`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ stars }) });
const get = (slug = 'a-post') => new Request(`https://remotty.tech/api/rate?slug=${slug}`);

test('votes are counted per post and averaged across pages of the listing', async () => {
  const store = fakeStore();
  for (const s of [5, 4, 4, 1, 5]) assert.equal((await rateResponse(post(s), store)).status, 201);
  await rateResponse(post(2, undefined, 'other-post'), store);
  const res = await rateResponse(get(), store);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { count: 5, average: 3.8 });
  assert.match(res.headers.get('cache-control'), /s-maxage=60/);
});

test('a post without votes says so, with no average', async () => {
  assert.deepEqual(await (await rateResponse(get(), fakeStore())).json(), { count: 0, average: null });
});

test('bad stars, a foreign origin or a bad slug are refused and store nothing', async () => {
  const store = fakeStore();
  for (const s of [0, 6, 2.5, '5', null]) assert.equal((await rateResponse(post(s), store)).status, 400, `stars ${s}`);
  assert.equal((await rateResponse(post(5, 'https://evil.example'), store)).status, 403);
  assert.equal((await rateResponse(post(5, null), store)).status, 403);
  for (const slug of ['../x', 'A', 'a/b', '']) assert.equal((await rateResponse(get(encodeURIComponent(slug)), store)).status, 400, slug);
  assert.deepEqual(store.paths, []);
  assert.equal((await rateResponse(post(5), store)).status, 201); // the same store does take a good vote
});

test('a store that fails answers 502, not a crash', async () => {
  const down = { put: async () => { throw new Error('down'); }, list: async () => { throw new Error('down'); } };
  assert.equal((await rateResponse(get(), down)).status, 502);
  assert.equal((await rateResponse(post(3), down)).status, 502);
});
