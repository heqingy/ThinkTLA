// Crawl the static build from its first page: every internal link must load, and every #fragment
// must be an id on its page. Works under a base path too.
// Usage: node scripts/check-links.mjs [http://localhost:3124 | http://localhost:3125/ThinkTLA]
const start = (process.argv[2] ?? 'http://localhost:3124').replace(/\/$/, '')
const origin = new URL(start).origin
const base = new URL(start).pathname.replace(/\/$/, '')
const cache = new Map()
const get = async (path) => {
  if (!cache.has(path)) {
    const r = await fetch(origin + path).catch(() => ({ ok: false, status: 'ERR' }))
    const html = r.ok ? await r.text() : ''
    cache.set(path, { ok: r.ok, status: r.status, html, ids: new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])) })
  }
  return cache.get(path)
}
const visited = new Set()
const queue = [base + '/']
const bad = []
let links = 0
while (queue.length) {
  const path = queue.shift()
  if (visited.has(path)) continue
  visited.add(path)
  const page = await get(path)
  if (!page.ok) {
    bad.push(`${path}: ${page.status}`)
    continue
  }
  for (const m of page.html.matchAll(/<a\s[^>]*href="([^"]+)"/g)) {
    const href = m[1].replace(/&amp;/g, '&')
    if (/^(https?:|mailto:|data:|blob:|javascript:)/.test(href)) continue
    links++
    const [p, hash] = href.split('#')
    const target = p === '' ? path : p.replace(/\/$/, '') || '/'
    if (p !== '' && !target.startsWith(base + '/') && target !== base) bad.push(`${path} → ${href}: outside ${base || '/'}`)
    const t = await get(target)
    if (!t.ok) bad.push(`${path} → ${href}: ${t.status}`)
    else if (hash && !t.ids.has(decodeURIComponent(hash))) bad.push(`${path} → ${href}: no #${hash}`)
    if (t.ok && !/\.\w+$/.test(target) && !visited.has(target)) queue.push(target)
  }
}
console.log(`pages ${visited.size}, internal links ${links}, broken ${bad.length}`)
for (const b of bad) console.log('  ' + b)
process.exit(bad.length ? 1 : 0)
