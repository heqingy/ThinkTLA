// The static build in a browser: every page loads with no failed request, every old URL in
// lib/moved.ts lands on the right page and section, and search finds a page. Works under a base
// path: serve with `node scripts/serve.mjs 3125 --base /ThinkTLA` after building with
// PAGES_BASE_PATH=/ThinkTLA.
// Usage: node scripts/check-redirects.mjs [http://localhost:3124 | http://localhost:3125/ThinkTLA]
import { chromium } from 'playwright-core'

const site = (process.argv[2] ?? 'http://localhost:3124').replace(/\/$/, '')
const base = new URL(site).pathname.replace(/\/$/, '')
const PAGES = ['/', '/what', '/counter/model', '/counter/pluscal', '/counter/property', '/counter/check', '/counter/fix', '/counter/fairness', '/wire-transfer', '/why', '/agentic', '/advanced', '/advanced/stuck-transition', '/advanced/split-brain-restart', '/advanced/cdc-cache', '/advanced/lossy-network', '/advanced/orphan-cleanup', '/advanced/blue-eyed-islanders', '/run-tlc', '/next', '/acknowledgements']
// Old URL → where it must land (page and heading).
const REDIRECTS = [
  ['/advanced/wire-transfer', '/wire-transfer'],
  ['/advanced/wire-transfer#the-race', '/wire-transfer#the-race'],
  ['/advanced/agentic-development', '/agentic'],
  ['/advanced/agentic-development#run-it-yourself', '/agentic#reproduce-it-then-apply-it-to-your-project'],
  ['/counter/run-tlc', '/run-tlc'],
  ['/counter/run-tlc#beyond-tlc', '/next#tools'],
  ['/counter/run-tlc#what-each-spec-reports', '/run-tlc#what-each-spec-reports'],
  ['/next#advanced-examples', '/advanced'],
  ['/advanced#tla-practice', '/agentic'],
  ['/advanced#coming-chapters', '/next#coming-chapters'],
  ['/#about-me', '/acknowledgements#about-the-author'],
]

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } })
const p = await ctx.newPage()
let failures = 0
const check = (ok, what) => {
  if (!ok) failures++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
}

// Every page, and every request it makes.
const failed = []
p.on('response', (r) => r.status() >= 400 && failed.push(`${r.status()} ${r.url()}`))
// Prefetches cut short by the next navigation are aborted, not missing.
p.on('requestfailed', (r) => r.failure()?.errorText !== 'net::ERR_ABORTED' && failed.push(`failed ${r.url()}: ${r.failure()?.errorText}`))
for (const path of PAGES) {
  await p.goto(site + path, { waitUntil: 'networkidle' })
}
check(failed.length === 0, `${PAGES.length} pages, no failed requests${failed.length ? `: ${failed.slice(0, 5).join(', ')}` : ''}`)

// The redirects.
for (const [from, to] of REDIRECTS) {
  await p.goto('about:blank')
  await p.goto(site + from, { waitUntil: 'networkidle' })
  await p.waitForTimeout(400)
  const got = await p.evaluate((b) => {
    const path = location.pathname.slice(b.length).replace(/\/$/, '') || '/'
    const id = location.hash.slice(1)
    const el = id ? document.getElementById(decodeURIComponent(id)) : null
    return { at: path + location.hash, h1: document.querySelector('article h1, main h1, h1')?.textContent?.trim(), top: el ? Math.round(el.getBoundingClientRect().top) : null, h: innerHeight }
  }, base)
  // A section near the end can't scroll to the top; otherwise it should be near it.
  const ok = got.at === to && (got.top === null || (got.top >= 0 && got.top < 220))
  check(ok, `${from.padEnd(48)} → ${got.at} (${got.h1}${got.top === null ? '' : `, heading at ${got.top}px`})`)
}

// Search finds a page, and its result links into the site.
await p.goto(site + '/', { waitUntil: 'networkidle' })
const box = p.getByPlaceholder(/Search/).first()
await box.click()
await box.fill('watermelon')
const first = p.locator('[role=option] a, .nextra-search-results a, [role=listbox] a').first()
await first.waitFor({ timeout: 8000 }).catch(() => {})
const href = (await first.getAttribute('href').catch(() => null)) ?? ''
check(href.startsWith(`${base}/why`), `search "watermelon" finds Why precise specs matter: ${href || 'no result'}`)

await browser.close()
console.log(failures ? `${failures} failed` : 'all passed')
process.exit(failures ? 1 : 0)
