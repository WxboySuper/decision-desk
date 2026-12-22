// Renders docs/legal/*.md into static pages served at /privacy and /terms (public/<name>/index.html).
// Run: node scripts/build-legal.mjs   (the output is committed; there is no markdown dependency)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function inline(text) {
  let t = esc(text);
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
  t = t.replace(/“|”/g, m => m); // keep typographic quotes as written
  return t;
}
function render(md) {
  const out = []; let list = false, para = [];
  const flush = () => { if (para.length) { out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; } };
  const close = () => { if (list) { out.push('</ul>'); list = false; } };
  for (const raw of md.split('\n')) {
    const line = raw.replace(/\s+$/, '');
    const hard = / {2,}$/.test(raw);
    if (!line) { flush(); close(); continue; }
    let m;
    if ((m = line.match(/^(#{1,3}) (.*)$/))) { flush(); close(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
    if ((m = line.match(/^- (.*)$/))) { flush(); if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    if (line === '---') { flush(); close(); out.push('<hr>'); continue; }
    para.push(line + (hard ? '' : ''));
  }
  flush(); close();
  return out.join('\n');
}
const PAGE = (title, body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Decision Desk</title>
<style>
:root{color-scheme:light dark}
body{font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:46rem;margin:0 auto;padding:1.5rem 1rem 4rem}
h1{font-size:1.8rem}h2{font-size:1.2rem;margin-top:2rem}h3{font-size:1rem}
a{color:#2563eb}code{background:rgba(127,127,127,.18);padding:.05em .3em;border-radius:4px}
nav{display:flex;gap:1rem;margin-bottom:1.5rem;font-size:.95rem}
hr{border:0;border-top:1px solid rgba(127,127,127,.35);margin:2rem 0}
</style></head><body>
<nav><a href="/">← Decision Desk</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav>
${body}
</body></html>
`;
for (const [name, title] of [['privacy', 'Privacy Policy'], ['terms', 'Terms of Service']]) {
  const md = readFileSync(new URL(`../docs/legal/${name}.md`, import.meta.url), 'utf8');
  mkdirSync(new URL(`../public/${name}/`, import.meta.url), { recursive: true });
  writeFileSync(new URL(`../public/${name}/index.html`, import.meta.url), PAGE(title, render(md)));
}
console.log('legal pages written');
