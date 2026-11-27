// Screenshot pages (and a few interaction states) with system Chrome.
// Usage: node scripts/shoot.mjs [baseUrl] [--dark] [--mobile] [--only=name]
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const base = args.find((a) => a.startsWith('http')) ?? 'http://localhost:3123'
const dark = args.includes('--dark')
const mobile = args.includes('--mobile')
const only = args.find((a) => a.startsWith('--only='))?.slice(7)
const out = fileURLToPath(new URL('../screenshots/', import.meta.url))
mkdirSync(out, { recursive: true })

const shots = [
  { name: 'about', path: '/' },
  { name: 'why', path: '/why' },
  { name: 'why-ct', path: '/why', act: async (p) => { await p.locator('.ct').getByRole('button', { name: 'Show all' }).click(); await p.waitForTimeout(700) }, clip: '.ct' },
  { name: 'why-wm', path: '/why', clip: '.wm' },
  { name: 'why-sdd', path: '/why', clip: '.sdd' },
  { name: 'why-sdd-direct', path: '/why', act: async (p) => { await p.locator('.sdd').getByRole('radio', { name: 'Straight from words to code' }).click(); await p.waitForTimeout(600) }, clip: '.sdd' },
  { name: 'intro', path: '/what' },
  {
    name: 'fs-tvc-zoom',
    path: '/what',
    act: async (p) => {
      const f = p.locator('.tvc-frame')
      await f.getByRole('button', { name: 'Full screen' }).click()
      await p.waitForTimeout(500)
      await f.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(3300)
    },
  },
  {
    name: 'fs-tvc-done',
    path: '/what',
    act: async (p) => {
      const f = p.locator('.tvc-frame')
      await f.getByRole('button', { name: 'Full screen' }).click()
      await p.waitForTimeout(500)
      await f.getByRole('button', { name: 'Run it 200 times in CI' }).click()
      await f.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(600)
      await f.getByRole('button', { name: 'Skip to the result' }).click()
      await p.waitForTimeout(2600)
    },
  },
  {
    name: 'fs-beh',
    path: '/counter/property',
    act: async (p) => {
      const f = p.locator('.beh')
      await f.getByRole('button', { name: 'Full screen' }).click()
      await p.waitForTimeout(4200)
    },
  },
  { name: 'hero-mid', path: '/what', act: async (p) => p.waitForTimeout(3300), clip: '.lu' },
  { name: 'hero-end', path: '/what', act: async (p) => p.waitForTimeout(8600), clip: '.lu' },
  {
    name: 'hero-serial',
    path: '/what',
    act: async (p) => {
      await p.getByRole('radio', { name: 'One after the other' }).click()
      await p.waitForTimeout(8600)
    },
    clip: '.lu',
  },
  {
    name: 'tvc-test',
    path: '/what',
    act: async (p) => {
      await p.getByRole('button', { name: 'Run it 200 times in CI' }).click()
      await p.waitForTimeout(2800)
    },
    clip: '.tvc',
  },
  {
    name: 'tvc-both',
    path: '/what',
    act: async (p) => {
      await p.getByRole('button', { name: 'Run it 200 times in CI' }).click()
      await p.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(800)
      await p.getByRole('button', { name: 'Skip to the result' }).click()
      await p.getByRole('button', { name: 'Run TLC again' }).click()
      await p.waitForTimeout(500)
      await p.getByRole('button', { name: 'Skip to the result' }).click()
      await p.waitForTimeout(2600)
    },
    clip: '.tvc',
  },
  {
    name: 'tvc-mid',
    path: '/what',
    act: async (p) => {
      await p.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(1900)
    },
    clip: '.tvc',
  },
  {
    name: 'zoom-a',
    path: '/what',
    act: async (p) => {
      await p.locator('.is-check').scrollIntoViewIfNeeded()
      await p.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(2100)
    },
    clip: '.is-check',
  },
  {
    name: 'zoom-b',
    path: '/what',
    act: async (p) => {
      await p.locator('.is-check').scrollIntoViewIfNeeded()
      await p.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(3700)
    },
    clip: '.is-check',
  },
  {
    name: 'zoom-out',
    path: '/what',
    act: async (p) => {
      await p.locator('.is-check').scrollIntoViewIfNeeded()
      await p.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(5300)
    },
    clip: '.is-check',
  },
  {
    name: 'zoom-seen',
    path: '/what',
    act: async (p) => {
      await p.locator('.is-check').scrollIntoViewIfNeeded()
      await p.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(13100)
    },
    clip: '.is-check',
  },
  {
    name: 'zoom-fast',
    path: '/what',
    act: async (p) => {
      await p.locator('.is-check').scrollIntoViewIfNeeded()
      await p.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(18500)
    },
    clip: '.is-check',
  },
  { name: 'model', path: '/counter/model' },
  {
    name: 'model-race',
    path: '/counter/model',
    act: async (p) => {
      await p.getByRole('button', { name: 'Play: both read first' }).click()
      await p.waitForTimeout(5200)
    },
    clip: '.tla-lab:has(.il)',
  },
  {
    name: 'model-abstract',
    path: '/counter/model',
    act: async (p) => {
      await p.locator('.tla-switch').first().click()
      await p.waitForTimeout(800)
    },
    clip: '.tla-lab:has(.abs)',
  },
  { name: 'pluscal', path: '/counter/pluscal' },
  {
    name: 'pluscal-step',
    path: '/counter/pluscal',
    act: async (p) => {
      await p.getByRole('button', { name: 'Run read(1)' }).click()
      await p.waitForTimeout(700)
      await p.getByRole('button', { name: 'Run read(2)' }).click()
      await p.waitForTimeout(900)
    },
    clip: '.tla-lab:has(.il)',
  },
  { name: 'property', path: '/counter/property' },
  {
    name: 'probe-a',
    path: '/counter/property',
    act: async (p) => {
      const lab = p.locator('.inv')
      await lab.scrollIntoViewIfNeeded()
      await lab.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(1500)
    },
    clip: '.inv',
  },
  {
    name: 'probe-b',
    path: '/counter/property',
    act: async (p) => {
      const lab = p.locator('.inv')
      await lab.scrollIntoViewIfNeeded()
      await lab.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(4500)
    },
    clip: '.inv',
  },
  {
    name: 'probe-c',
    path: '/counter/property',
    act: async (p) => {
      const lab = p.locator('.inv')
      await lab.scrollIntoViewIfNeeded()
      await lab.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(5900)
    },
    clip: '.inv',
  },
  {
    name: 'fs-check',
    path: '/counter/check',
    act: async (p) => {
      const lab = p.locator('.mc').first()
      await lab.getByRole('button', { name: 'Full screen' }).click()
      await p.waitForTimeout(500)
      await lab.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(800)
      await lab.getByRole('button', { name: 'Skip to the result' }).click()
      await p.waitForTimeout(900)
    },
  },
  {
    name: 'view-check',
    path: '/counter/check',
    act: async (p) => {
      const lab = p.locator('.mc').first()
      await lab.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(800)
      await lab.getByRole('button', { name: 'Skip to the result' }).click()
      await p.waitForTimeout(900)
      await lab.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 70))
      await p.waitForTimeout(400)
    },
    viewport: true,
  },
  {
    name: 'inv-zoom',
    path: '/counter/property',
    act: async (p) => {
      const lab = p.locator('.inv')
      await lab.scrollIntoViewIfNeeded()
      await lab.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(3300)
    },
    clip: '.inv',
  },
  {
    name: 'inv-done',
    path: '/counter/property',
    act: async (p) => {
      const lab = p.locator('.inv')
      await lab.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(400)
      await lab.getByRole('button', { name: 'Skip to the result' }).click()
      await p.waitForTimeout(800)
    },
    clip: '.inv',
  },
  {
    name: 'beh-1',
    path: '/counter/property',
    act: async (p) => {
      const lab = p.locator('.beh')
      await lab.scrollIntoViewIfNeeded()
      await p.waitForTimeout(3800)
      await lab.getByRole('button', { name: 'Next behavior' }).click()
      await p.waitForTimeout(3800)
    },
    clip: '.beh',
  },
  {
    name: 'fair-lock-weak',
    path: '/counter/property',
    act: async (p) => {
      const lab = p.locator('.fair')
      await lab.scrollIntoViewIfNeeded()
      await lab.getByRole('radio', { name: 'Thread 1 keeps taking a lock' }).click()
      await lab.getByRole('radio', { name: 'fair', exact: true }).click()
      await p.waitForTimeout(700)
    },
    clip: '.fair',
  },
  {
    name: 'fair-simple-none',
    path: '/counter/property',
    act: async (p) => {
      const lab = p.locator('.fair')
      await lab.scrollIntoViewIfNeeded()
      await p.waitForTimeout(500)
    },
    clip: '.fair',
  },
  {
    name: 'fair-lock-strong',
    path: '/counter/property',
    act: async (p) => {
      const lab = p.locator('.fair')
      await lab.scrollIntoViewIfNeeded()
      await lab.getByRole('radio', { name: 'Thread 1 keeps taking a lock' }).click()
      await lab.getByRole('radio', { name: 'fair+' }).click()
      await p.waitForTimeout(700)
    },
    clip: '.fair',
  },
  { name: 'check', path: '/counter/check' },
  {
    name: 'check-run',
    path: '/counter/check',
    act: async (p) => {
      await p.getByRole('button', { name: 'Run TLC' }).first().click()
      await p.waitForTimeout(4800)
    },
    clip: '.mc >> nth=0',
  },
  {
    name: 'check-n4',
    path: '/counter/check',
    act: async (p) => {
      const mc = p.locator('.mc').nth(1)
      await mc.getByRole('radio', { name: 'N = 4' }).click()
      await mc.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(4800)
    },
    clip: '.mc >> nth=1',
  },
  {
    name: 'check-unfair',
    path: '/counter/check',
    act: async (p) => {
      const mc = p.locator('.mc').nth(1)
      await mc.locator('.tla-switch').click()
      await mc.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(3000)
    },
    clip: '.mc >> nth=1',
  },
  { name: 'fix', path: '/counter/fix' },
  {
    name: 'fix-run',
    path: '/counter/fix',
    act: async (p) => {
      const mc = p.locator('.mc').first()
      await mc.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(4600)
      await mc.locator('.tla-switch').nth(0).click()
      await mc.locator('.tla-switch').nth(1).click()
      await mc.getByRole('button', { name: 'Run TLC' }).click()
      await p.waitForTimeout(2600)
    },
    clip: '.mc >> nth=0',
  },
  { name: 'run-tlc', path: '/counter/run-tlc' },
  { name: 'next', path: '/next' },
]

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const ctx = await browser.newContext({
  viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 900 },
  deviceScaleFactor: mobile ? 2 : 1,
  colorScheme: dark ? 'dark' : 'light',
})
const errors = []
for (const s of shots) {
  if (only && !s.name.startsWith(only)) continue
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`${s.name}: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && errors.push(`${s.name}: console: ${m.text()}`))
  await page.goto(base + s.path, { waitUntil: 'networkidle' })
  await page.waitForTimeout(400)
  if (s.act) await s.act(page)
  const file = `${out}${s.name}${dark ? '-dark' : ''}${mobile ? '-m' : ''}.png`
  if (s.clip) await page.locator(s.clip).screenshot({ path: file })
  else await page.screenshot({ path: file, fullPage: !s.viewport && !s.name.startsWith('fs-') })
  console.log('wrote', file)
  await page.close()
}
await browser.close()
if (errors.length) {
  console.log('ERRORS:\n' + errors.join('\n'))
  process.exitCode = 1
}
