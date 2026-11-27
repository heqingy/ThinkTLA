import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  checkInvariant,
  checkSettles,
  crashSafe,
  exploreStuck,
  stuckSpec,
  type StuckState,
  type Version,
} from './stuck-transition.ts'

// Expected numbers come from TLC 1.8.0 on public/specs/StuckTransition*.tla
// (distinct states, states generated, verdict of Settles, with the fair controller).
const TLC: { version: Version; crashes: number; distinct: number; generated: number; settles: boolean }[] = [
  { version: 'split', crashes: 0, distinct: 5, generated: 6, settles: true },
  { version: 'split', crashes: 1, distinct: 13, generated: 17, settles: false },
  { version: 'split', crashes: 2, distinct: 21, generated: 28, settles: false },
  { version: 'split', crashes: 3, distinct: 29, generated: 39, settles: false },
  { version: 'atomic', crashes: 0, distinct: 4, generated: 5, settles: true },
  { version: 'atomic', crashes: 1, distinct: 9, generated: 12, settles: true },
  { version: 'atomic', crashes: 2, distinct: 14, generated: 19, settles: true },
  { version: 'atomic', crashes: 3, distinct: 19, generated: 26, settles: true },
]

for (const c of TLC) {
  test(`${c.version}, ${c.crashes} crashes: ${c.distinct} distinct, ${c.generated} generated, Settles ${c.settles ? 'holds' : 'violated'}`, () => {
    const ex = exploreStuck(c.version, c.crashes)
    assert.equal(ex.nodes.length, c.distinct)
    assert.equal(ex.generated, c.generated)
    assert.equal(checkSettles(ex, 'fair').ok, c.settles)
  })
}

test('split spec, one crash: TLC\'s counterexample is Init, Boot, Begin, SetWork, Boot, then stutter', () => {
  const ex = exploreStuck('split', 1)
  const r = checkSettles(ex, 'fair')
  assert.equal(r.ok, false)
  const pcs = r.prefix.map((id) => ex.nodes[id].state.pc)
  assert.deepEqual(pcs, ['Boot', 'Begin', 'SetWork', 'Boot', 'Done'])
  const last = ex.nodes[r.loop[0]].state
  assert.equal(last.status, 'Starting')
  assert.equal(last.work, 'none')
  assert.equal(last.crashes, 1)
  // The stuck state has no step at all: the controller has returned.
  assert.equal(ex.edges.filter((e) => e.from === r.loop[0]).length, 0)
})

test('without fairness the split spec fails and so does the atomic one (the controller may just stop)', () => {
  assert.equal(checkSettles(exploreStuck('split', 2), 'none').ok, false)
  assert.equal(checkSettles(exploreStuck('atomic', 2), 'none').ok, false)
})

test('the split version has no stuck state without a crash', () => {
  assert.equal(checkSettles(exploreStuck('split', 0), 'fair').ok, true)
})

test('CrashSafe: split fails after one crash at SetWork (6 generated, 6 distinct, 1 left on queue)', () => {
  const r = checkInvariant(stuckSpec('split', 1), crashSafe)
  assert.equal(r.ok, false)
  assert.equal(r.generated, 6)
  assert.equal(r.distinct, 6)
  assert.equal(r.left, 1)
  assert.equal(r.trace.length, 4)
  const bad: StuckState = r.trace[3]
  assert.deepEqual(bad, { status: 'Starting', work: 'none', crashes: 1, pc: 'Boot' })
})

test('CrashSafe holds for the atomic version (9 distinct, 12 generated with one crash)', () => {
  const r = checkInvariant(stuckSpec('atomic', 1), crashSafe)
  assert.equal(r.ok, true)
  assert.equal(r.distinct, 9)
  assert.equal(r.generated, 12)
})

test('CrashSafe with two crashes: split stops at the same 6 states; atomic has 14 distinct, 19 generated', () => {
  const bad = checkInvariant(stuckSpec('split', 2), crashSafe)
  assert.deepEqual([bad.generated, bad.distinct, bad.left], [6, 6, 1])
  const good = checkInvariant(stuckSpec('atomic', 2), crashSafe)
  assert.deepEqual([good.ok, good.distinct, good.generated], [true, 14, 19])
})
