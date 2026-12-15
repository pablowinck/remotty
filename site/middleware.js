// Vercel Routing Middleware (runs before the static files): whoever asks for Accept: text/markdown, or is a known AI
// agent by User-Agent, gets the page's Markdown twin; a path that does not exist gets a 404 in Markdown. Browsers
// (Accept: text/html) are untouched. vercel.json cannot rewrite "/" because index.html wins before rewrites.
export const config = { matcher: ['/((?!media/).*)'] };

const PASS = 'x-remotty-md-pass'; // marks the subrequest so it does not loop
const TWINS = { '/': '/index.md', '/index.html': '/index.md', '/blog': '/blog/index.md', '/blog/index.html': '/blog/index.md' };
const NOT_FOUND = `# Not found (404)

This address does not exist on remotty.tech. remotty shows your tmux windows in a browser tab.

- Home in Markdown: https://remotty.tech/index.md
- Guide for agents: https://remotty.tech/llms.txt
- Sitemap: https://remotty.tech/sitemap.xml
- Source and docs: https://github.com/pablowinck/remotty
`;

// Agents that read for a user get Markdown even when they ask for HTML; ordinary crawlers (Googlebot) do not.
const AGENT_UA = /ChatGPT-User|GPTBot|OAI-SearchBot|Claude-User|ClaudeBot|Claude-SearchBot|Perplexity-User|PerplexityBot/i;
export const wantsMarkdown = (accept, ua, mode) =>
  /(^|,)\s*text\/markdown/i.test(accept || '') || AGENT_UA.test(ua || '') || mode === 'agent';

function markdown(body, status, host) {
  const headers = { 'content-type': 'text/markdown; charset=utf-8', vary: 'Accept, User-Agent', 'x-content-type-options': 'nosniff' };
  if (host !== 'remotty.tech') headers['x-robots-tag'] = 'noindex, nofollow'; // same rule as vercel.json
  return new Response(body, { status, headers });
}

// "/about" → "/about.md", "/blog/x" → "/blog/x.md"; a path with an extension other than .md has no twin.
const twinOf = (path) => TWINS[path] ?? (path.endsWith('.md') ? path : /\.[a-z0-9]+$/i.test(path) ? null : `${path.replace(/\/$/, '')}.md`);

export default async function middleware(request) {
  const url = new URL(request.url);
  const h = request.headers;
  if (!['GET', 'HEAD'].includes(request.method)) return;
  if (h.get(PASS) || !wantsMarkdown(h.get('accept'), h.get('user-agent'), url.searchParams.get('mode'))) return;
  const sub = new Headers(h);
  sub.set(PASS, '1');
  // A conditional or partial request comes back 304/206, and `new Response` with 304 throws: drop them.
  for (const k of ['if-none-match', 'if-modified-since', 'range', 'if-range']) sub.delete(k);
  sub.set('accept', 'text/markdown');
  const twin = twinOf(url.pathname);
  if (twin) {
    const res = await fetch(new URL(twin, url), { headers: sub });
    if (res.ok) return markdown(await res.text(), 200, url.hostname);
  }
  // No twin: let the static file through if it exists (llms.txt, robots.txt), else a Markdown 404.
  sub.set('accept', '*/*');
  const res = await fetch(new URL(url.pathname, url), { method: 'HEAD', headers: sub });
  if (res.status === 404) return markdown(NOT_FOUND, 404, url.hostname);
}
