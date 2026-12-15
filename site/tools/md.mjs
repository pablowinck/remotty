// The Markdown twin of each page (index.md, about.md, blog/<slug>.md), made from the page itself so the two never
// diverge. middleware.js serves it to whoever asks for Accept: text/markdown. Run from site/ after editing a page:
//   node tools/md.mjs        (pages.test.mjs fails while a twin is stale)
import { readFileSync, writeFileSync } from 'node:fs';

const SKIP = new Set(['script', 'style', 'svg', 'button', 'nav', 'time']);
const BLOCK = new Set(['p', 'div', 'picture', 'section', 'article', 'aside', 'figure', 'figcaption', 'caption', 'footer', 'ul', 'ol', 'li', 'pre']);
const VOID = new Set(['img', 'br', 'source', 'hr', 'wbr', 'meta', 'link']);
const decode = (s) => s.replace(/&#8201;|&#8195;|&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&amp;/g, '&');

export function toMarkdown(html) {
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>')).replace(/<!--[\s\S]*?-->/g, '');
  const out = [];
  const open = []; // per open tag: true = skipped, with everything inside it
  const hrefs = [];
  const lists = []; // per open list: the last number given in an <ol>, or null in a <ul>
  const rows = []; // per open table: rows written so far (the header separator goes after the first)
  let cells = 0;
  let line = '';
  let pre = false;
  const skipping = () => open.includes(true);
  const flush = () => { const t = pre ? line.replace(/^\n+|\s+$/g, '') : line.replace(/\s+/g, ' ').trim(); if (t && t !== '-') out.push(t); line = ''; };
  for (const [, close, tag, attrs, text] of main.matchAll(/<(\/?)([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g)) {
    if (text !== undefined) { if (!skipping()) line += decode(text); continue; }
    if (tag === 'br' && !skipping()) { line += ' '; continue; }
    // An image with words in its alt is evidence (a real session on a device), so the twin keeps it; alt="" is decoration.
    if (tag === 'img' && !skipping()) {
      const alt = decode(attrs.match(/alt="([^"]*)"/)?.[1] ?? ''), src = attrs.match(/src="([^"]*)"/)?.[1];
      if (alt && src) line += `![${alt}](${new URL(src, 'https://remotty.tech/').href})`;
      continue;
    }
    if (VOID.has(tag) || attrs.endsWith('/')) continue;
    if (close) {
      if (open.pop() || skipping()) continue;
      if (tag === 'a') line += `](${hrefs.pop()})`;
      else if (tag === 'code' && !pre) line += '`';
      else if (tag === 'strong') line += '**';
      else if (tag === 'pre') { line += '\n```'; flush(); pre = false; out.push(''); }
      else if (tag === 'th' || tag === 'td') { line += ' |'; cells++; }
      else if (tag === 'tr') { flush(); if (++rows[rows.length - 1] === 1) out.push(`|${' --- |'.repeat(cells)}`); }
      else if (tag === 'table') { rows.pop(); out.push(''); }
      else if (/^h\d$/.test(tag) || BLOCK.has(tag)) { flush(); if (tag !== 'li') out.push(''); if (tag === 'ul' || tag === 'ol') lists.pop(); }
      continue;
    }
    const skip = SKIP.has(tag) || /aria-hidden="true"|data-nomd/.test(attrs);
    open.push(skip);
    if (skip || skipping()) continue;
    if (/^h\d$/.test(tag)) { flush(); line = `${'#'.repeat(Number(tag[1]))} `; }
    else if (tag === 'li') { flush(); line = lists.at(-1) == null ? '- ' : `${++lists[lists.length - 1]}. `; }
    else if (tag === 'pre') { flush(); pre = true; line = '```\n'; }
    else if (tag === 'table') { flush(); rows.push(0); }
    else if (tag === 'tr') { flush(); line = '|'; cells = 0; }
    else if (tag === 'th' || tag === 'td') line += ' ';
    else if (tag === 'a') { hrefs.push(new URL(attrs.match(/href="([^"]*)"/)?.[1] ?? '', 'https://remotty.tech/').href); line += '['; }
    else if (tag === 'code' && !pre) line += '`';
    else if (tag === 'strong') line += '**';
    else if (BLOCK.has(tag)) { flush(); if (tag === 'ul' || tag === 'ol') lists.push(tag === 'ol' ? 0 : null); }
  }
  flush();
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function twin(html, url) {
  const pick = (re) => decode(html.match(re)?.[1] ?? '');
  const md = toMarkdown(html);
  // A post's dates come from its JSON-LD (the <time> in the body is skipped), so agents reading the twin see them too.
  const dates = ['datePublished', 'dateModified'].map((k) => [k, pick(new RegExp(`"${k}": "([\\d-]+)"`))]).filter(([, v]) => v);
  return `---\ntitle: "${pick(/<title>(.*?)<\/title>/)}"\ndescription: "${pick(/<meta name="description" content="([^"]*)"/)}"\n` +
    `url: ${url}\n${dates.map(([k, v]) => `${k}: ${v}\n`).join('')}---\n\n${md.slice(md.search(/^# /m))}\n\n---\n\n` +
    '[Home](https://remotty.tech/) · [GitHub](https://github.com/pablowinck/remotty) · [llms.txt](https://remotty.tech/llms.txt)\n';
}

// Every page with a twin: the .html file, the .md beside it, its public URL.
export const PAGES = (posts) => [
  ['index.html', 'index.md', 'https://remotty.tech/'],
  ['about.html', 'about.md', 'https://remotty.tech/about'],
  ['privacy.html', 'privacy.md', 'https://remotty.tech/privacy'],
  ['contact.html', 'contact.md', 'https://remotty.tech/contact'],
  ['blog/index.html', 'blog/index.md', 'https://remotty.tech/blog'],
  ...posts.map((slug) => [`blog/${slug}.html`, `blog/${slug}.md`, `https://remotty.tech/blog/${slug}`]),
];

export const posts = (readdir) => readdir('blog').filter((f) => f.endsWith('.html') && !f.startsWith('_') && f !== 'index.html').map((f) => f.slice(0, -5));

if (import.meta.url === `file://${process.argv[1]}`) {
  const { readdirSync } = await import('node:fs');
  for (const [html, md, url] of PAGES(posts(readdirSync))) {
    const doc = twin(readFileSync(html, 'utf8'), url);
    if (/<\/?[a-z][^>]*>/i.test(doc.replace(/```[\s\S]*?```/g, ''))) throw new Error(`${md}: an HTML tag survived`);
    writeFileSync(md, doc);
    console.log(`${md}: ${doc.length} chars`);
  }
}
