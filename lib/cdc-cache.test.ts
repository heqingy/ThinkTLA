import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkAll, exploreCdc, type CdcResult, type Fix } from './cdc-cache.ts'
import { CDC_ALGORITHM, CDC_CFG_FIXED, CDC_CFG_NAIVE } from './cdc-cache-sources.ts'

// Expected results come from TLC 1.8.0 on public/specs/CdcCache.tla, with Fix set in each run.
// "depth" is TLC's: its depth counts the initial states as level 1.

const TLC: Record<Fix, { distinct: number; generated: number; depth: number; visible: boolean; fresh: boolean; notAhead: boolean; neverBack: boolean }> = {
  naive: { distinct: 27, generated: 53, depth: 8, visible: true, fresh: true, notAhead: false, neverBack: false },
  monotone: { distinct: 22, generated: 40, depth: 8, visible: true, fresh: true, notAhead: false, neverBack: true },
  wait: { distinct: 16, generated: 27, depth: 8, visible: true, fresh: true, notAhead: true, neverBack: false },
  both: { distinct: 16, generated: 27, depth: 8, visible: true, fresh: true, notAhead: true, neverBack: true },
  readthrough: { distinct: 281, generated: 549, depth: 16, visible: true, fresh: true, notAhead: true, neverBack: false },
  readcas: { distinct: 234, generated: 459, depth: 16, visible: true, fresh: true, notAhead: true, neverBack: true },
}

const results = new Map<Fix, CdcResult>()
const get = (f: Fix) => {
  if (!results.has(f)) results.set(f, checkAll(f))
  return results.get(f)!
}

for (const fix of Object.keys(TLC) as Fix[]) {
  test(`${fix}: state space and verdicts match TLC`, () => {
    const r = get(fix)
    const want = TLC[fix]
    assert.equal(r.distinct, want.distinct, 'distinct states')
    assert.equal(r.generated, want.generated, 'states generated')
    assert.equal(r.depth + 1, want.depth, 'depth')
    assert.equal(r.visible, want.visible, '(a) Visible')
    assert.equal(r.fresh, want.fresh, '(d) Fresh')
    assert.equal(r.notAhead, want.notAhead, '(b) CacheNotAhead')
    assert.equal(r.neverBack, want.neverBack, '(c) CacheNeverGoesBack')
  })
}

const labels = (fix: Fix, trace: number[] | null) => {
  if (!trace) return null
  const ex = exploreCdc(fix)
  return trace.slice(1).map((id) => ex.nodes[id].via!.label)
}

test('naive: the shortest violation of (b) is append, then CDC pushes it before the table has it', () => {
  assert.deepEqual(labels('naive', get('naive').traceB), ['Append1', 'Push1'])
})

test('naive: (c) goes back in four steps: the poll copies the table over the newer cache value', () => {
  assert.deepEqual(labels('naive', get('naive').traceC), ['Append1', 'Push1', 'Poll'])
  const ex = exploreCdc('naive')
  const trace = get('naive').traceC!
  const before = ex.nodes[trace[trace.length - 2]].state
  const after = ex.nodes[trace[trace.length - 1]].state
  assert.equal(before.cache, 1)
  assert.equal(after.cache, 0)
})

test('monotone: (b) still fails in the same two steps; only (c) is fixed', () => {
  assert.deepEqual(labels('monotone', get('monotone').traceB), ['Append1', 'Push1'])
  assert.equal(get('monotone').traceC, null)
})

test('wait for visibility: (c) still fails, in six steps', () => {
  assert.deepEqual(labels('wait', get('wait').traceC), ['Append1', 'Append2', 'Commit1', 'Commit2', 'Poll', 'Push1'])
  assert.equal(get('wait').traceB, null)
})

test('read-through: the read and the install are separate steps, so an older read can be installed late', () => {
  assert.deepEqual(labels('readthrough', get('readthrough').traceC), [
    'Append1', 'Push1', 'ReadTable1', 'Commit1', 'Poll', 'PollRead', 'PollInstall', 'Install1',
  ])
  assert.equal(get('readthrough').traceB, null)
})

test('read-through with install-if-newer: no counterexample to any property', () => {
  assert.equal(get('readcas').traceB, null)
  assert.equal(get('readcas').traceC, null)
  assert.equal(get('readcas').fresh, true)
})

test('the fixes that hold both properties have no counterexample', () => {
  for (const f of ['both', 'readcas'] as Fix[]) {
    assert.equal(get(f).traceB, null, `${f} (b)`)
    assert.equal(get(f).traceC, null, `${f} (c)`)
  }
})

test('the spec on disk declares the same Fix values and properties', () => {
  const spec = readFileSync(new URL('../public/specs/CdcCache.tla', import.meta.url), 'utf8')
  for (const name of ['CacheNotAhead', 'CacheNeverGoesBack', 'Visible', 'Fresh', 'Stale', 'InstallRT', 'OnPush']) {
    assert.ok(spec.includes(name), `spec defines ${name}`)
  }
  for (const f of Object.keys(TLC)) assert.ok(spec.includes(`"${f}"`), f)
})

test('the code shown on the page is copied from the downloadable spec and configurations', () => {
  const dir = new URL('../public/specs/', import.meta.url)
  const spec = readFileSync(new URL('CdcCache.tla', dir), 'utf8')
  assert.ok(spec.includes(CDC_ALGORITHM), 'algorithm text')
  assert.equal(CDC_CFG_NAIVE.trim(), readFileSync(new URL('CdcCache.cfg', dir), 'utf8').trim())
  assert.equal(CDC_CFG_FIXED.trim(), readFileSync(new URL('CdcCacheFixed.cfg', dir), 'utf8').trim())
})
