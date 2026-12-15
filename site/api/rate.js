// "Was this helpful?" stars under each blog post. The page may not call another origin, so the vote comes here and is
// kept in a private Vercel Blob store, one blob per vote (no read-modify-write, so two votes never overwrite each
// other). Nothing about the voter is stored: the pathname holds the post's slug, the stars and a random suffix.
// The count is shown on the page only; posts carry no AggregateRating, since Google gives BlogPosting no review stars.
// shortcut: Origin stops cross-site browsers, not a script that forges it; add a Vercel Firewall rate limit on /api/rate if spam shows.
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ORIGIN = 'https://remotty.tech';
const blob = () => import('@vercel/blob'); // loaded on Vercel only; the tests pass a fake store

export async function rateResponse(req, store) {
  const url = new URL(req.url);
  const slug = url.searchParams.get('slug') ?? '';
  if (!SLUG.test(slug) || slug.length > 80) return json({ error: 'bad slug' }, 400);
  try {
    if (req.method === 'POST') return await vote(req, slug, store);
    return json(await tally(slug, store), 200, 'public, s-maxage=60');
  } catch {
    return json({ error: 'unavailable' }, 502);
  }
}

async function vote(req, slug, store) {
  if (req.headers.get('origin') !== ORIGIN) return json({ error: 'wrong origin' }, 403); // no cross-site votes
  const stars = (await req.json().catch(() => ({}))).stars;
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return json({ error: 'stars must be 1 to 5' }, 400);
  await store.put(`ratings/${slug}/${stars}.txt`, '1', { access: 'private', addRandomSuffix: true, contentType: 'text/plain' });
  return json(await tally(slug, store), 201);
}

// shortcut: lists every vote blob on each GET (1000 per page, CDN-cached 60 s); keep a running total past ~10k votes.
async function tally(slug, store) {
  let count = 0, sum = 0, cursor;
  do {
    const page = await store.list({ prefix: `ratings/${slug}/`, cursor, limit: 1000 });
    for (const { pathname } of page.blobs) {
      const stars = Number(pathname.split('/')[2]?.[0]);
      if (stars >= 1 && stars <= 5) { count++; sum += stars; }
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return { count, average: count ? Math.round((sum / count) * 10) / 10 : null };
}

function json(body, status, cache = 'no-store') {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': cache } });
}

export const GET = async (req) => rateResponse(req, await blob());
export const POST = async (req) => rateResponse(req, await blob());
