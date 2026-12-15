// The site's gate (run by scripts/check.sh): every page findable and consistent, nothing loaded from another origin,
// the Markdown twins current. The blog agent publishes alone, so a post missing from the sitemap or llms.txt must fail here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PAGES, posts, toMarkdown, twin } from './md.mjs';

const SITE = join(import.meta.dirname, '..');

export function problems(dir = SITE) {
  const read = (f) => readFileSync(join(dir, f), 'utf8');
  const sitemap = read('sitemap.xml'), index = read('blog/index.html'), llms = read('llms.txt');
  const lastmod = (url) => sitemap.match(new RegExp(`<loc>${url}</loc><lastmod>([\\d-]+)</lastmod>`))?.[1];
  const slugs = posts((d) => readdirSync(join(dir, d)));
  const out = [];
  const pages = PAGES(slugs);
  for (const [file, md, url] of pages) {
    const html = read(file), e = (m) => out.push(`${file}: ${m}`);
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
    const desc = html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? '';
    if (!title || title.length > 60) e(`title has ${title.length} chars (1–60)`);
    if (desc.length < 70 || desc.length > 160) e(`description has ${desc.length} chars (70–160)`);
    if (!html.includes(`<link rel="canonical" href="${url}">`)) e('canonical is not its URL');
    if (!html.includes(`<meta property="og:url" content="${url}">`)) e('og:url is not its URL');
    if ((html.match(/<h1[\s>]/g) || []).length !== 1) e('needs exactly one h1');
    if (!lastmod(url)) e('not in sitemap.xml');
    for (const [, src] of html.matchAll(/<(?:script|img|source|iframe)[^>]*\ssrc="([^"]*)"|<link[^>]*rel="(?:stylesheet|icon|preload|modulepreload|manifest)"[^>]*href="([^"]*)"/g))
      if (src && /^(https?:)?\/\//.test(src)) e(`loads ${src} from another origin`);
    for (const ld of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g))
      try { JSON.parse(ld[1]); } catch { e('JSON-LD does not parse'); }
    if (md && read(md) !== twin(html, url)) e(`${md} is stale: run node tools/md.mjs`);
    if (md && !html.includes(`<link rel="alternate" type="text/markdown" href="/${md}">`)) e('no Markdown alternate link in <head>');
  }
  for (const slug of slugs) {
    const url = `https://remotty.tech/blog/${slug}`, html = read(`blog/${slug}.html`), e = (m) => out.push(`blog/${slug}: ${m}`);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) e('slug must be lowercase words joined by -');
    if (/TITLE|DESCRIPTION|YYYY-MM-DD|SLUG/.test(html)) e('a placeholder from _modelo.html is left');
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] ?? '{}');
    if (ld['@type'] !== 'BlogPosting' || ld.mainEntityOfPage !== url) e('JSON-LD is not a BlogPosting of this URL');
    if (lastmod(url) !== ld.dateModified) e(`sitemap lastmod ${lastmod(url)} ≠ dateModified ${ld.dateModified}`);
    if ((lastmod('https://remotty.tech/blog') ?? '') < ld.dateModified) e('the /blog lastmod is older than this post');
    if (!index.includes(`href="/blog/${slug}"`)) e('no card in blog/index.html');
    if (!index.includes(`"url": "${url}"`)) e('not in the blogPost list of blog/index.html\'s JSON-LD');
    if (!llms.includes(`(${url})`)) e('not in llms.txt');
  }
  for (const [, path] of sitemap.matchAll(/<loc>https:\/\/remotty\.tech\/([^<]*)<\/loc>/g)) {
    const file = path === '' ? 'index.html' : `${path}.html`;
    if (!existsSync(join(dir, path === 'blog' ? 'blog/index.html' : file))) out.push(`sitemap.xml lists /${path}, which has no page`);
  }
  for (const [, url] of llms.matchAll(/\]\((https:\/\/remotty\.tech\/[^)]*)\)/g)) {
    const md = url.match(/^https:\/\/remotty\.tech\/(.+\.md)$/)?.[1];
    if (md ? !existsSync(join(dir, md)) : !lastmod(url)) out.push(`llms.txt links ${url}, which ${md ? 'has no file' : 'is not in the sitemap'}`);
  }
  const css = read('style.css');
  if (/url\(\s*['"]?(https?:)?\/\//.test(css) || /@import/.test(css)) out.push('style.css loads something from another origin');
  return out;
}

test('every page is consistent, findable and loads nothing from another origin', () => {
  assert.deepEqual(problems(), []);
});

// Each sabotage must fail the check above, or it passes only because it sees nothing.
test('the check fails on each kind of broken page', () => {
  const slug = posts((d) => readdirSync(join(SITE, d)))[0];
  const edit = (file, from, to) => (d) => {
    const f = join(d, file), s = readFileSync(f, 'utf8');
    assert.ok(from.test(s), `sabotage did not match in ${file}: ${from}`);
    writeFileSync(f, s.replace(from, to));
  };
  const cases = {
    'post missing from the sitemap': edit('sitemap.xml', new RegExp(`<url><loc>[^<]*/blog/${slug}</loc>[^\\n]*\\n`), ''),
    'post missing from the blog JSON-LD': edit('blog/index.html', new RegExp(`"url": "https://remotty\\.tech/blog/${slug}"`), '"url": "x"'),
    'post without a card': edit('blog/index.html', new RegExp(`href="/blog/${slug}"`), 'href="/x"'),
    'old lastmod': edit('sitemap.xml', new RegExp(`(/blog/${slug}</loc><lastmod>)[\\d-]+`), '$12020-01-01'),
    'wrong canonical': edit('about.html', /rel="canonical" href="https:\/\/remotty\.tech\/about"/, 'rel="canonical" href="https://remotty.tech/"'),
    'post missing from llms.txt': edit('llms.txt', new RegExp(`\\(https://remotty\\.tech/blog/${slug}\\)`), '(x)'),
    'a script from a CDN': edit('index.html', /<script type="module" src="\/site\.js">/, '<script type="module" src="https://cdn.example.com/x.js">'),
    'a stale Markdown twin': edit('index.html', /<h2 id="security-title">[^<]*/, '<h2 id="security-title">Changed'),
    'a page without its Markdown alternate': edit('privacy.html', /<link rel="alternate" type="text\/markdown"[^>]*>/, ''),
    'llms.txt links a missing Markdown twin': edit('llms.txt', /\(https:\/\/remotty\.tech\/about\.md\)/, '(https://remotty.tech/gone.md)'),
    'a CSS import': edit('style.css', /^/, '@import url("https://fonts.example.com/a.css");\n'),
  };
  for (const [name, sabotage] of Object.entries(cases)) {
    const dir = mkdtempSync(join(tmpdir(), 'site-'));
    cpSync(SITE, dir, { recursive: true, filter: (p) => !p.includes('node_modules') });
    sabotage(dir);
    assert.notDeepEqual(problems(dir), [], `${name} passed the check`);
  }
});

test('the Markdown twin numbers an ordered list and dashes the rest', () => {
  const md = toMarkdown('<main><ol><li>Install</li><li>Serve</li></ol><ul><li>Note</li></ul><ol><li>Again</li></ol></main>');
  assert.match(md, /^1\. Install\n2\. Serve$/m);
  assert.match(md, /^- Note$/m);
  assert.match(md, /^1\. Again$/m);
});

test('the Markdown twin keeps a table as a Markdown table, header first', () => {
  const md = toMarkdown('<main><table><caption>Options</caption><thead><tr><th>Tool</th><th>Needs</th></tr></thead><tbody><tr><th>ssh</th><td>an app</td></tr><tr><th>web</th><td>a <code>browser</code></td></tr></tbody></table><p>After</p></main>');
  assert.match(md, /^Options\n\n\| Tool \| Needs \|\n\| --- \| --- \|\n\| ssh \| an app \|\n\| web \| a `browser` \|$/m);
  assert.match(md, /^After$/m);
});

test('the Markdown twin keeps an image with an alt and drops a decorative one', () => {
  const md = toMarkdown('<main><figure><img src="/media/a.webp" alt="A real session"><img src="/icon.svg" alt=""><figcaption>Cap</figcaption></figure></main>');
  assert.match(md, /!\[A real session\]\(https:\/\/remotty\.tech\/media\/a\.webp\)/);
  assert.doesNotMatch(md, /icon\.svg/);
  assert.match(md, /Cap/);
});
