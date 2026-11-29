// After `next build`: a small static page at each retired URL that sends the reader to the page's
// new home, keeping the fragment, or mapping it when that section moved somewhere else. GitHub Pages
// can't run server redirects, so these are plain HTML: a script for the fragment, a meta refresh
// for readers without scripts, and rel=canonical. They carry no data-pagefind-body, so search skips
// them, and they aren't in content/, so the sidebar doesn't list them.
//
// URLs include the GitHub Pages base path (PAGES_BASE_PATH), the same as the site's.
// Usage: node scripts/redirect-stubs.mjs   (runs as part of `npm run build`)
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MOVED_PAGES, MOVED_SECTIONS } from '../lib/moved.ts'

const out = fileURLToPath(new URL('../out/', import.meta.url))
const base = process.env.PAGES_BASE_PATH || ''
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

for (const [from, to] of Object.entries(MOVED_PAGES)) {
  // This page's moved sections: fragment → "route#id".
  const sections = Object.fromEntries(
    Object.entries(MOVED_SECTIONS)
      .filter(([k]) => k.startsWith(`${from}#`))
      .map(([k, v]) => [k.slice(from.length + 1), v]),
  )
  const url = `${base}/${to}`
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Moved</title>
<meta name="robots" content="noindex">
<link rel="canonical" href="${esc(url)}">
<meta http-equiv="refresh" content="0; url=${esc(url)}">
<script>
(function () {
  var sections = ${JSON.stringify(sections)};
  var id = decodeURIComponent(location.hash.slice(1));
  var to = sections[id] || ${JSON.stringify(to)} + location.hash;
  location.replace(${JSON.stringify(base)} + "/" + to);
})();
</script>
</head>
<body>
<p>This page moved to <a href="${esc(url)}">${esc(url)}</a>.</p>
</body>
</html>
`
  const file = join(out, `${from}.html`)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, html)
  console.log(`redirect stub: /${from} → ${url}${Object.keys(sections).length ? ` (${Object.keys(sections).length} moved section${Object.keys(sections).length === 1 ? "" : "s"} mapped)` : ''}`)
}
