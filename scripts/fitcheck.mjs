// Report each widget frame's height against the window, before and after running it.
// Usage: node scripts/fitcheck.mjs [baseUrl] [height]
import { chromium } from 'playwright-core'

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:3123'
const H = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 900)
const pages = ['/', '/what', '/counter/model', '/counter/pluscal', '/counter/property', '/counter/check', '/counter/fix', '/counter/fairness', '/wire-transfer', '/why', '/agentic', '/advanced', '/advanced/stuck-transition', '/advanced/split-brain-restart', '/advanced/cdc-cache', '/advanced/lossy-network', '/advanced/orphan-cleanup', '/advanced/blue-eyed-islanders', '/run-tlc', '/next', '/acknowledgements']
const budget = H - 64

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1360, height: H } })
let over = 0
for (const path of pages) {
  await page.goto(base + path, { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
  // A widget inside a collapsed <details> on the page counts too: open those (not the ones inside widgets).
  await page.evaluate(() =>
    document.querySelectorAll('details').forEach((d) => {
      if (!d.closest('.fit-frame') && d.querySelector('.fit-frame')) d.open = true
    }),
  )
  await page.waitForTimeout(200)
  const frames = page.locator('.fit-frame')
  const n = await frames.count()
  for (let i = 0; i < n; i++) {
    const f = frames.nth(i)
    const name = ((await f.locator('.fit-bar-title').innerText()) || '').slice(0, 48)
    const before = (await f.boundingBox()).height
    // Run whatever the widget runs, then skip to the end, to see its tallest state.
    for (const label of ['Run it 200 times in CI', 'Run TLC', 'Play: both read first', 'Check all 20 behaviors']) {
      const b = f.getByRole('button', { name: label, exact: true })
      if (await b.count()) await b.first().click()
    }
    const skip = f.getByRole('button', { name: 'Skip to the result' })
    if (await skip.count()) await skip.first().click()
    await page.waitForTimeout(5500)
    const after = (await f.boundingBox()).height
    const flag = Math.max(before, after) > budget ? '  <-- taller than the window' : ''
    if (flag) over++
    console.log(`${path.padEnd(18)} ${String(Math.round(before)).padStart(5)} → ${String(Math.round(after)).padStart(5)}  ${name}${flag}`)
  }
}
console.log(`budget: ${budget}px of a ${H}px window; frames over budget: ${over}`)
await browser.close()
