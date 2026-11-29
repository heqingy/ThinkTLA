// The file preview dialog, in a real browser: open and close it from the agentic chapter's file
// links, check the marked lines, the page's scroll position and focus, expand and restore, the
// folder-viewer handoff, reduced motion, a phone, and that the CDC page's SpecLinks still open its
// viewer (no dialog).
//
// Usage: node scripts/check-preview.mjs [http://localhost:3124 | single] [--shots <dir>]
//   single: dist-single/think-tla.html from disk, with the network blocked.
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'

const arg = process.argv[2] ?? 'http://localhost:3124'
const single = arg === 'single'
const shotsAt = process.argv.indexOf('--shots')
const shots = shotsAt > 0 ? process.argv[shotsAt + 1].replace(/\/?$/, '/') : null
const singleUrl = 'file://' + fileURLToPath(new URL('../dist-single/think-tla.html', import.meta.url))
const page = (path) => (single ? `${singleUrl}#${path}` : `${arg}${path}`)

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
let failures = 0
const check = (ok, what, extra = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? `: ${extra}` : ''}`)
}

async function open(ctxOpts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, ...ctxOpts })
  if (single) await ctx.route(/^https?:/, (r) => r.abort())
  const p = await ctx.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  return { ctx, p, errors }
}

const dialogOpen = (p) => p.evaluate(() => !!document.querySelector('dialog.fpv')?.open)
const scroll = (p) => p.evaluate(() => [Math.round(scrollX), Math.round(scrollY)].join(','))
const settle = (p) => p.waitForTimeout(350)

async function chapter(p) {
  await p.goto(page('/agentic'), { waitUntil: single ? 'load' : 'networkidle' })
  await p.waitForSelector('.tf .tf-file')
  await settle(p)
}

// ---------- The agentic chapter ----------
{
  const { ctx, p, errors } = await open()
  await chapter(p)
  const tf = p.locator('.tf').first()
  await tf.scrollIntoViewIfNeeded()
  await settle(p)
  if (shots) await tf.screenshot({ path: shots + 'light-file-boxes.png' })

  // A core function: the file, with the function's body marked and in view.
  const coreBox = tf.locator('.tf-file', { hasText: 'check_and_withdraw' })
  const before = await scroll(p)
  await coreBox.click()
  await p.waitForSelector('dialog.fpv[open] .tla-line')
  await settle(p)
  check(await dialogOpen(p), 'clicking check_and_withdraw opens the dialog')
  check((await scroll(p)) === before, 'opening does not scroll the page', `${before} → ${await scroll(p)}`)
  const info = await p.evaluate(() => {
    const d = document.querySelector('dialog.fpv')
    const pane = d.querySelector('.fpv-code')
    const marked = [...d.querySelectorAll('.tla-line.is-mark')].map((l) => Number(l.dataset.line))
    const first = d.querySelector('[data-line="58"]')
    const pr = pane.getBoundingClientRect()
    const lr = first?.getBoundingClientRect()
    return {
      path: d.querySelector('.fpv-path')?.textContent,
      where: d.querySelector('.fpv-where')?.textContent,
      marked: [marked[0], marked[marked.length - 1]],
      line58: first?.querySelector('.tla-src')?.textContent?.trim().slice(0, 40),
      visible: !!lr && lr.top >= pr.top && lr.bottom <= pr.bottom,
      focus: document.activeElement === pane,
    }
  })
  check(info.path === 'variants/python-sqlite-json/core.py', 'it shows core.py', info.path)
  check(info.marked[0] === 58 && info.marked[1] > 58 && info.marked[1] < 69, 'the function body is marked, from line 58', `${info.marked.join('–')}; ${info.where}`)
  check(/^def check_and_withdraw/.test(info.line58 ?? ''), 'line 58 is the function', info.line58)
  check(info.visible, 'line 58 is in view')
  check(info.focus, 'focus moves into the file')
  if (shots) await p.screenshot({ path: shots + 'light-modal.png' })

  await p.keyboard.press('Escape')
  await settle(p)
  check(!(await dialogOpen(p)), 'Esc closes it')
  check((await scroll(p)) === before, 'closing leaves the page where it was', `${before} → ${await scroll(p)}`)
  const back = await p.evaluate(() => document.activeElement?.getAttribute('aria-label'))
  check(back === 'Open variants/python-sqlite-json/core.py, line 58', 'focus goes back to the file box', back)

  // The keyboard: Enter on a box opens it; the backdrop closes it.
  await tf.locator('.tf-file', { hasText: 'context.md' }).focus()
  const b2 = await scroll(p)
  await p.keyboard.press('Enter')
  await p.waitForSelector('dialog.fpv[open]')
  await settle(p)
  check((await p.locator('.fpv-path').textContent()) === 'context.md', 'Enter on a file box opens it')
  await p.mouse.click(8, 450)
  await settle(p)
  check(!(await dialogOpen(p)), 'a click on the backdrop closes it')
  check((await scroll(p)) === b2, 'and the page stays put', `${b2} → ${await scroll(p)}`)

  // Expand to full screen, restore, close.
  await coreBox.click()
  await p.waitForSelector('dialog.fpv[open]')
  await settle(p)
  const normal = await p.locator('dialog.fpv .fpv-box').boundingBox()
  await p.getByRole('button', { name: 'Expand' }).click()
  await settle(p)
  const big = await p.locator('dialog.fpv .fpv-box').boundingBox()
  const how = await p.evaluate(() => (document.fullscreenElement?.matches('.fpv-box') ? 'Fullscreen API' : document.querySelector('dialog.fpv.is-full') ? 'overlay' : 'none'))
  check(Math.round(big.width) >= 1360 && Math.round(big.height) >= 900, 'Expand fills the screen', `${Math.round(normal.width)}×${Math.round(normal.height)} → ${Math.round(big.width)}×${Math.round(big.height)} (${how})`)
  if (shots) await p.screenshot({ path: shots + 'light-modal-expanded.png' })
  await p.getByRole('button', { name: 'Restore' }).click()
  await settle(p)
  const restored = await p.locator('dialog.fpv .fpv-box').boundingBox()
  check(Math.round(restored.width) === Math.round(normal.width) && (await dialogOpen(p)), 'Restore goes back, still open', `${Math.round(restored.width)}×${Math.round(restored.height)}`)
  await p.getByRole('button', { name: 'Expand' }).click()
  await settle(p)
  await p.keyboard.press('Escape')
  await settle(p)
  const afterEsc = await p.locator('dialog.fpv .fpv-box').boundingBox()
  check((await dialogOpen(p)) && Math.round(afterEsc.width) === Math.round(normal.width), 'Esc in full screen restores first')
  await p.keyboard.press('Escape')
  await settle(p)
  check(!(await dialogOpen(p)) && (await scroll(p)) === before, 'the next Esc closes, page unmoved', await scroll(p))

  // The spec action: its whole step is marked.
  const spec = await p.evaluate(() => document.querySelector('.tf .tf-file[aria-label^="Open spec/WireTransferFixed.tla, line"]')?.getAttribute('aria-label'))
  await tf.locator('.tf-file', { hasText: 'CheckAndWithdraw:' }).click()
  await p.waitForSelector('dialog.fpv[open] .tla-line.is-mark')
  const specMarked = await p.evaluate(() => [...document.querySelectorAll('dialog.fpv .tla-line.is-mark')].map((l) => Number(l.dataset.line)))
  check(specMarked[0] === 30 && specMarked.at(-1) === 34, 'the spec action marks its step', `${spec}: ${specMarked[0]}–${specMarked.at(-1)}`)
  await p.keyboard.press('Escape')
  await settle(p)

  // CodeRef in the matrix, and its hover state.
  const ref = p.locator('.ag-matrix .ag-coderef .spf-link').first()
  await ref.scrollIntoViewIfNeeded()
  await ref.hover()
  await settle(p)
  const hoverBg = await ref.evaluate((a) => getComputedStyle(a).backgroundColor)
  check(hoverBg !== 'rgba(0, 0, 0, 0)', 'a CodeRef tints on hover', hoverBg)
  if (shots) {
    const box = await ref.boundingBox()
    await p.screenshot({ path: shots + 'light-coderef-hover.png', clip: { x: box.x - 140, y: box.y - 60, width: box.width + 420, height: box.height + 120 } })
  }
  const b3 = await scroll(p)
  await ref.click()
  await p.waitForSelector('dialog.fpv[open] .tla-line.is-mark')
  const refMarked = await p.evaluate(() => [...document.querySelectorAll('dialog.fpv .tla-line.is-mark')].length)
  check(refMarked > 1, 'a CodeRef opens the dialog with the function marked', `${refMarked} lines`)
  await p.keyboard.press('Escape')
  await settle(p)
  check((await scroll(p)) === b3, 'closing from a CodeRef leaves the page where it was')

  // The folder viewer, one button away.
  await coreBox.scrollIntoViewIfNeeded()
  await coreBox.click()
  await p.waitForSelector('dialog.fpv[open]')
  await p.getByRole('button', { name: /Show in the folder viewer/ }).click()
  await p.waitForTimeout(1200)
  const viewer = await p.evaluate(() => {
    const v = document.getElementById('files-agentic-transfer')
    return { top: Math.round(v.getBoundingClientRect().top), file: v.querySelector('.spf-file-name')?.textContent, mark: v.querySelector('.tla-line.is-mark')?.dataset.line }
  })
  check(!(await dialogOpen(p)) && viewer.file === 'variants/python-sqlite-json/core.py' && viewer.top < 200, '"Show in the folder viewer" closes it and opens the file there', JSON.stringify(viewer))

  check(errors.length === 0, 'no page errors', errors.join('; '))
  await ctx.close()
}

// ---------- Dark mode, reduced motion ----------
{
  const { ctx, p } = await open({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await chapter(p)
  await p.evaluate(() => {
    document.documentElement.classList.add('dark')
    document.documentElement.style.colorScheme = 'dark'
  })
  const tf = p.locator('.tf').first()
  await tf.scrollIntoViewIfNeeded()
  await settle(p)
  if (shots) await tf.screenshot({ path: shots + 'dark-file-boxes.png' })
  await tf.locator('.tf-file', { hasText: 'check_and_withdraw' }).click()
  await p.waitForSelector('dialog.fpv[open] .tla-line')
  await settle(p)
  const anim = await p.evaluate(() => getComputedStyle(document.querySelector('dialog.fpv')).animationName)
  check(anim === 'none', 'reduced motion: no zoom', anim)
  if (shots) await p.screenshot({ path: shots + 'dark-modal.png' })
  await ctx.close()
}

// ---------- Where the Fullscreen API isn't allowed: the dialog fills the window instead ----------
{
  const { ctx, p } = await open()
  await ctx.addInitScript(() => {
    Element.prototype.requestFullscreen = () => Promise.reject(new Error('not allowed here'))
  })
  await chapter(p)
  const box = p.locator('.tf .tf-file', { hasText: 'check_and_withdraw' })
  await box.scrollIntoViewIfNeeded()
  await settle(p)
  const before = await scroll(p)
  await box.click()
  await p.waitForSelector('dialog.fpv[open]')
  await p.getByRole('button', { name: 'Expand' }).click()
  await settle(p)
  const big = await p.locator('dialog.fpv').boundingBox()
  check(Math.round(big.width) === 1360 && Math.round(big.height) === 900 && (await p.locator('dialog.fpv.is-full').count()) === 1, 'fallback: Expand fills the window', `${Math.round(big.width)}×${Math.round(big.height)}`)
  await p.keyboard.press('Escape')
  await settle(p)
  check((await dialogOpen(p)) && (await p.locator('dialog.fpv.is-full').count()) === 0, 'fallback: Esc restores first')
  await p.getByRole('button', { name: 'Expand' }).click()
  await settle(p)
  await p.getByRole('button', { name: 'Close' }).click()
  await settle(p)
  const left = await p.evaluate(() => document.documentElement.classList.contains('has-overlay'))
  check(!(await dialogOpen(p)) && !left && (await scroll(p)) === before, 'fallback: closing while expanded restores the page', `has-overlay ${left}, scroll ${await scroll(p)}`)
  await ctx.close()
}

// ---------- A phone ----------
{
  const { ctx, p } = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  await chapter(p)
  const box = p.locator('.tf .tf-file', { hasText: 'context.md' })
  await box.scrollIntoViewIfNeeded()
  await settle(p)
  const before = await scroll(p)
  await box.click()
  await p.waitForSelector('dialog.fpv[open] .tla-line')
  await settle(p)
  const d = await p.locator('dialog.fpv').boundingBox()
  check(Math.round(d.width) === 390 && Math.round(d.height) === 844, 'on a phone the dialog fills the screen', `${Math.round(d.width)}×${Math.round(d.height)}`)
  if (shots) await p.screenshot({ path: shots + 'phone-modal.png' })
  await p.getByRole('button', { name: 'Close' }).click()
  await settle(p)
  check(!(await dialogOpen(p)) && (await scroll(p)) === before, 'the close button closes it, page unmoved')
  await ctx.close()
}

// ---------- The CDC page: its SpecLinks still open the viewer ----------
{
  const { ctx, p, errors } = await open()
  await p.goto(page('/advanced/cdc-cache'), { waitUntil: single ? 'load' : 'networkidle' })
  await settle(p)
  const link = p.locator('article .spf-link', { hasText: 'CdcCache.cfg' }).first()
  await link.scrollIntoViewIfNeeded()
  await link.click()
  await p.waitForTimeout(1200)
  const r = await p.evaluate(() => {
    const v = document.getElementById('files-cdc')
    return {
      dialog: !!document.querySelector('dialog.fpv[open]'),
      top: v && Math.round(v.getBoundingClientRect().top),
      inView: !!v && v.getBoundingClientRect().top >= 0 && v.getBoundingClientRect().top < innerHeight,
      selected: v?.querySelector('[role=tab][aria-selected=true]')?.textContent?.trim(),
    }
  })
  check(!r.dialog && r.selected?.startsWith('CdcCache.cfg') && r.inView, 'CDC: a SpecLink opens its file in the viewer, no dialog', JSON.stringify(r))
  check(errors.length === 0, 'CDC: no page errors', errors.join('; '))
  await ctx.close()
}

await browser.close()
console.log(failures ? `${failures} failed` : 'all passed')
process.exit(failures ? 1 : 0)
