// The star count for the hero's GitHub button. The page may not call another origin (no request leaves it), so this
// function asks GitHub and the CDN keeps the answer an hour: one GitHub call per hour, far under its 60/h anonymous limit.
const REPO = 'https://api.github.com/repos/pablowinck/remotty';

export async function starsResponse(fetchImpl = fetch) {
  try {
    const res = await fetchImpl(REPO, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'remotty.tech' }, signal: AbortSignal.timeout(3000) });
    const stars = res.ok ? (await res.json()).stargazers_count : undefined;
    if (Number.isInteger(stars)) return json({ stars }, 200, 'public, s-maxage=3600, stale-while-revalidate=86400');
  } catch {} // GitHub down or slow: the button still links, without a number
  return json({ error: 'unavailable' }, 502, 'public, s-maxage=60');
}

function json(body, status, cache) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': cache } });
}

export const GET = () => starsResponse();
