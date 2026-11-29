// Open dist-single/think-tla.html from disk with the network blocked,
// and check every page, search, a widget, and downloads.
// Usage: node scripts/check-single.mjs
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'

const file = fileURLToPath(new URL('../dist-single/think-tla.html', import.meta.url))
const out = fileURLToPath(new URL('../screenshots/single/', import.meta.url))
const url = 'file://' + file
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } })
const blocked = []
await ctx.route(/^https?:/, (r) => {
  blocked.push(r.request().url())
  r.abort()
})
const p = await ctx.newPage()
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

await p.goto(url)
await p.waitForSelector('article h1')
const fonts = await p.evaluate(async () => {
  await document.fonts.ready
  return ['Fira Sans', 'Fira Code', 'KaTeX_Main'].map((f) => `${f}: ${document.fonts.check(`16px "${f}"`)}`)
})
console.log('fonts', fonts.join(', '))

const routes = await p.$$eval('.sf-nav a', (as) => as.map((a) => a.getAttribute('href')))
for (const r of routes) {
  await p.goto(url + r)
  await p.waitForSelector('article h1')
  const info = await p.evaluate(() => ({
    h1: document.querySelector('article h1')?.textContent,
    widgets: document.querySelectorAll('.fit-frame').length,
    toc: document.querySelectorAll('.sf-toc li').length,
    badLinks: [...document.querySelectorAll('article a[href^="/"]')].map((a) => a.getAttribute('href')),
  }))
  console.log(r.padEnd(20), JSON.stringify(info))
}

// old routes and sections still work: each lands on its new page and heading, and the
// address bar shows the new fragment (lib/moved.ts)
for (const [from, to] of [
  ['#/advanced/wire-transfer', '#/wire-transfer'],
  ['#/advanced/agentic-development', '#/agentic'],
  ['#/counter/run-tlc', '#/run-tlc'],
  ['#/counter/run-tlc:beyond-tlc', '#/next:tools'],
  ['#/next:advanced-examples', '#/advanced'],
  ['#/advanced:tla-practice', '#/agentic'],
  ['#/advanced:coming-chapters', '#/next:coming-chapters'],
  ['#/:about-me', '#/acknowledgements:about-the-author'],
]) {
  await p.goto(url + '#/')
  await p.goto(url + from)
  await p.waitForSelector('article h1')
  await p.waitForTimeout(250)
  const got = await p.evaluate(() => {
    const id = location.hash.split(':')[1]
    const el = id ? document.getElementById(id) : null
    // The heading is in view (a section near the end can't scroll to the top).
    return { hash: location.hash, h1: document.querySelector('article h1')?.textContent, top: el ? Math.round(el.getBoundingClientRect().top) : null, h: innerHeight }
  })
  const ok = got.hash === to && (got.top === null || (got.top >= 0 && got.top < got.h - 40))
  console.log(`alias ${from.padEnd(34)} → ${got.hash.padEnd(36)} ${ok ? 'ok' : 'WRONG'} (${got.h1}${got.top === null ? '' : `, heading at ${got.top}px`})`)
  if (!ok) errors.push(`alias ${from} went to ${got.hash}`)
}

// search: type, pick with the keyboard, land on the heading
await p.goto(url + '#/')
await p.keyboard.press('/')
await p.keyboard.type('isolation level')
await p.waitForSelector('.sf-results li[role=option]')
const hits = await p.$$eval('.sf-results li[role=option] .sf-result-where', (els) => els.map((e) => e.textContent))
console.log('search "isolation level":', hits.slice(0, 4))
await p.screenshot({ path: out + 'search.png' })
await p.keyboard.press('Enter')
await p.waitForTimeout(300)
console.log('after Enter:', await p.evaluate(() => location.hash), 'heading top:', await p.evaluate(() => Math.round(document.getElementById('isolation-level').getBoundingClientRect().top)))
for (const q of ['fair+', 'compare and set', 'watermelon', 'stutering', 'zzzz']) {
  await p.fill('.sf-search input', q)
  await p.waitForTimeout(150)
  const r = await p.$$eval('.sf-results li', (els) => els.map((e) => e.querySelector('.sf-result-where')?.textContent ?? e.textContent))
  console.log(`search "${q}":`, r.slice(0, 3))
}
await p.keyboard.press('Escape')

// a widget runs, and the spec downloads are embedded
await p.goto(url + '#/counter/check')
await p.waitForSelector('.mc')
const lab = p.locator('.mc').first()
await lab.getByRole('button', { name: 'Run TLC', exact: true }).click()
await lab.getByRole('button', { name: 'Skip to the result' }).click()
await lab.locator('.trace').waitFor()
console.log('checker:', (await lab.locator('.mc-console').innerText()).split('\n')[0])
await p.screenshot({ path: out + 'check.png', fullPage: false })
await p.goto(url + '#/run-tlc')
await p.waitForSelector('article h1')
// The spec viewer shows the embedded files with no loading step, and downloads one file or a zip.
const viewer = p.locator('.spf').first()
console.log('viewer:', await viewer.getByRole('tab').count(), 'files,', await viewer.locator('.spf-code .tla-line').count(), 'lines shown')
const [download] = await Promise.all([p.waitForEvent('download'), viewer.locator('.spf-file').getByRole('button', { name: 'Download' }).click()])
console.log('download works:', download.suggestedFilename())
const [zipped] = await Promise.all([p.waitForEvent('download'), viewer.getByRole('button', { name: 'Download all (.zip)' }).click()])
console.log('zip works:', zipped.suggestedFilename())

// theme, home page, mobile
await p.goto(url + '#/')
await p.waitForSelector('article h1')
await p.screenshot({ path: out + 'home.png' })
await p.click('.sf-theme'); await p.click('.sf-theme')
await p.waitForTimeout(200)
console.log('dark:', await p.evaluate(() => document.documentElement.classList.contains('dark')))
await p.screenshot({ path: out + 'home-dark.png' })
const m = await ctx.newPage()
await m.setViewportSize({ width: 390, height: 844 })
await m.goto(url + '#/counter/pluscal')
await m.waitForSelector('article h1')
console.log('mobile overflow px:', await m.evaluate(() => document.documentElement.scrollWidth - innerWidth))
await m.screenshot({ path: out + 'mobile.png' })

console.log('network requests attempted:', blocked.length, blocked.slice(0, 3))
console.log('errors:', errors)
await b.close()
