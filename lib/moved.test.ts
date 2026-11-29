import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import GithubSlugger from 'github-slugger'
import { MOVED_PAGES, MOVED_SECTIONS, movedTo } from './moved.ts'

// The site's pages, read from content/, and every heading id each one has (as rehype-slug and
// Nextra make them, custom [#id]s included). The redirect table and every internal link must point
// at a real page and a real heading.

const content = fileURLToPath(new URL('../content/', import.meta.url))

function mdxFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name)
    if (statSync(abs).isDirectory()) mdxFiles(abs, out)
    else if (name.endsWith('.mdx')) out.push(abs)
  }
  return out
}

const routeOf = (file: string) => relative(content, file).replace(/\.mdx$/, '').replace(/(^|\/)index$/, '')

function headingIds(text: string): Set<string> {
  const slugger = new GithubSlugger()
  const ids = new Set<string>()
  let fenced = false
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) fenced = !fenced
    const m = !fenced && line.match(/^#{1,6}\s+(.*)$/)
    if (!m) continue
    const custom = m[1].match(/\s*\[#([^\]]+?)]\s*$/)
    if (custom) ids.add(custom[1])
    else {
      // The heading's text as rendered: no markdown emphasis, code ticks, or link targets.
      const plain = m[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').replace(/[“”]/g, '"')
      ids.add(slugger.slug(plain))
    }
  }
  return ids
}

const pages = new Map(mdxFiles(content).map((f) => [routeOf(f), { file: f, text: readFileSync(f, 'utf8') }]))
const ids = new Map([...pages].map(([r, p]) => [r, headingIds(p.text)]))

function assertLands(target: string, what: string) {
  const [route, id] = target.split('#')
  assert.ok(pages.has(route), `${what}: no page at /${route}`)
  if (id) assert.ok(ids.get(route)!.has(id), `${what}: /${route} has no #${id}`)
}

test('the redirect table is the one the reorganization agreed on', () => {
  assert.deepEqual(MOVED_PAGES, {
    'advanced/wire-transfer': 'wire-transfer',
    'advanced/agentic-development': 'agentic',
    'counter/run-tlc': 'run-tlc',
  })
  const cases: [string, string, string][] = [
    ['/advanced/wire-transfer', '', 'wire-transfer'],
    ['/advanced/wire-transfer', '#the-race', 'wire-transfer#the-race'],
    ['/advanced/agentic-development', '', 'agentic'],
    ['/counter/run-tlc', '', 'run-tlc'],
    ['/counter/run-tlc', '#beyond-tlc', 'next#tools'],
    ['/counter/run-tlc', '#what-each-spec-reports', 'run-tlc#what-each-spec-reports'],
    ['/next', '#advanced-examples', 'advanced'],
    ['/advanced', '#tla-practice', 'agentic'],
    ['/advanced', '#coming-chapters', 'next#coming-chapters'],
    ['/', '#about-me', 'acknowledgements#about-the-author'],
  ]
  for (const [route, hash, to] of cases) assert.equal(movedTo(route, hash), to, `${route}${hash}`)
  // Pages and sections that didn't move stay where they are.
  for (const [route, hash] of [['/next', '#learn-more'], ['/next', ''], ['/advanced', ''], ['/counter/model', ''], ['/', '']])
    assert.equal(movedTo(route, hash), null, `${route}${hash}`)
})

test('every redirect lands on a page and a heading that exist, and no retired page is left', () => {
  for (const from of Object.keys(MOVED_PAGES)) assert.ok(!pages.has(from), `/${from} is still a page`)
  for (const [from, to] of Object.entries(MOVED_PAGES)) assertLands(to, `/${from}`)
  for (const [from, to] of Object.entries(MOVED_SECTIONS)) assertLands(to, from)
})

test('every internal link in the pages points at a page and a heading that exist', () => {
  for (const [route, { text }] of pages) {
    const links = [...text.matchAll(/\]\((\/[^)\s]*|#[^)\s]+)\)|href="(\/[^"]*)"/g)].map((m) => m[1] ?? m[2])
    for (const href of links) {
      if (href.startsWith('/specs/')) continue
      const [path, id] = href.split('#')
      const target = path === '' ? route : path.replace(/^\//, '').replace(/\/$/, '')
      assert.equal(movedTo(target, id ? `#${id}` : ''), null, `/${route} links to the old ${href}`)
      assertLands(id ? `${target}#${id}` : target, `/${route} → ${href}`)
    }
  }
})
