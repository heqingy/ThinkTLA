import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exploreOrphan, leadsToHolds, PROPERTIES, type Design } from './orphan-cleanup.ts'
import { traceTo } from './checker.ts'

// Expected numbers are TLC 1.8.0 runs of public/specs/OrphanCleanup.tla with the
// matching .cfg (generated = "states generated", distinct = "distinct states found",
// left = "states left on queue" when TLC stops at an error).

const RACE: Design = { doubleCheck: true, fix: 'none', grace: 0, maxAge: 0 }
const FIXED: Design = { doubleCheck: true, fix: 'epoch', grace: 0, maxAge: 0 }
const FILTER: Design = { doubleCheck: true, fix: 'filter', grace: 0, maxAge: 0 }
const FILTER_ATOMIC: Design = { doubleCheck: true, fix: 'filter', grace: 0, maxAge: 0, atomic: true }
const GRACE: Design = { doubleCheck: false, fix: 'none', grace: 2, maxAge: 2 }
const GRACE_BOUNDED: Design = { doubleCheck: false, fix: 'none', grace: 2, maxAge: 1 }
const GRACE_EPOCH: Design = { doubleCheck: false, fix: 'epoch', grace: 2, maxAge: 2 }
const RECHECK: Design = { doubleCheck: true, fix: 'epoch', grace: 2, maxAge: 2 }
const RECHECK_NO_GRACE: Design = { doubleCheck: true, fix: 'epoch', grace: 0, maxAge: 2 }
const GRACE_ONE: Design = { doubleCheck: false, fix: 'none', grace: 1, maxAge: 0 }

const holdsAll = (r: ReturnType<typeof exploreOrphan>, clock: 'strong' | 'weak' = 'strong') =>
  PROPERTIES.map((p) => leadsToHolds(r.ex, p.p, p.q, clock))

test('ownership race: TLC stops at the assert after 1222 distinct states', () => {
  const r = exploreOrphan(RACE)
  assert.ok(r.error)
  assert.equal(r.error.label, 'Kill')
  assert.equal(r.ex.nodes.length, 1222)
  assert.equal(r.ex.generated, 2556)
  assert.equal(r.left, 524)
  // The trace has eight states; the failing Kill is the step after them.
  const trace = traceTo(r.ex, r.error.node)
  assert.equal(trace.length, 8)
  const last = r.ex.nodes[r.error.node].state
  assert.equal(last.scans[0].pc, 'Kill')
  assert.equal(last.owner, 2, 'the container re-read sees owner 2; the machine re-read is one step later')
  assert.equal(last.ctrDB, 'Running')
  assert.equal(last.scans[0].rC, 'Absent')
  assert.equal(last.scans[0].cand, true)
})

test('epoch fence with separate re-reads: no error, 9066 distinct states, all four properties hold', () => {
  const r = exploreOrphan(FIXED)
  assert.equal(r.error, null)
  assert.equal(r.ex.nodes.length, 9066)
  assert.equal(r.ex.generated, 29643)
  assert.equal(r.left, 0)
  assert.deepEqual(holdsAll(r), [true, true, true, true])
})

test('machine filter with separate re-reads: a move away and back between the reads kills a healthy machine', () => {
  const r = exploreOrphan(FILTER)
  assert.ok(r.error)
  assert.equal(r.error.label, 'Kill')
  assert.equal(r.ex.nodes.length, 2401)
  assert.equal(r.ex.generated, 5361)
  assert.equal(r.left, 941)
  const path = traceTo(r.ex, r.error.node).map((id) => r.ex.nodes[id].via?.label)
  assert.deepEqual(path, [undefined, 'Snap', 'Create', 'ReadM', 'Move', 'Decide', 'ReCtr', 'Move', 'ReMach'])
  const last = r.ex.nodes[r.error.node].state
  assert.equal(last.owner, 1)
  assert.equal(last.epoch, 3, 'ownership came back: the epoch no longer shows the move')
  assert.equal(last.ctrDB, 'Running')
})

test('machine filter with one consistent re-read: no error, 8846 distinct states, all four properties hold', () => {
  const r = exploreOrphan(FILTER_ATOMIC)
  assert.equal(r.error, null)
  assert.equal(r.ex.nodes.length, 8846)
  assert.equal(r.ex.generated, 28716)
  assert.deepEqual(holdsAll(r), [true, true, true, true])
})

test('grace period without a re-check: a 2-tick snapshot is enough to kill a fresh machine', () => {
  const r = exploreOrphan(GRACE)
  assert.ok(r.error)
  assert.equal(r.error.label, 'Kill')
  assert.equal(r.ex.nodes.length, 7778)
  assert.equal(r.ex.generated, 22559)
  assert.equal(r.left, 3662)
  const last = r.ex.nodes[r.error.node].state
  assert.equal(last.ctrDB, 'Running')
  assert.equal(last.owner, 1, 'no ownership move: this bug does not need one')
})

test('the epoch fence does not fix the grace-period bug (same counts as without it)', () => {
  const r = exploreOrphan(GRACE_EPOCH)
  assert.ok(r.error)
  assert.equal(r.ex.nodes.length, 7778)
  assert.equal(r.ex.generated, 22559)
  assert.equal(r.left, 3662)
})

test('grace period with a staleness bound below the grace: verified, 32745 distinct states', () => {
  const r = exploreOrphan(GRACE_BOUNDED)
  assert.equal(r.error, null)
  assert.equal(r.ex.nodes.length, 32745)
  assert.equal(r.ex.generated, 137901)
  assert.deepEqual(holdsAll(r), [true, true, true, true])
})

test('re-check with the epoch fence and a grace period of 2 ticks: verified with a 2-tick bound, 75856 states', () => {
  const r = exploreOrphan(RECHECK)
  assert.equal(r.error, null)
  assert.equal(r.ex.nodes.length, 75856)
  assert.equal(r.ex.generated, 343364)
  assert.deepEqual(holdsAll(r), [true, true, true, true])
})

test('re-check with the epoch fence and no grace period: verified at the same staleness bound, 51405 states', () => {
  const r = exploreOrphan(RECHECK_NO_GRACE)
  assert.equal(r.error, null)
  assert.equal(r.ex.nodes.length, 51405)
  assert.equal(r.ex.generated, 219194)
  assert.deepEqual(holdsAll(r), [true, true, true, true])
})

test('clock fairness: fair+ on the clock keeps the liveness properties, plain fair does not', () => {
  const r = exploreOrphan(GRACE_ONE)
  assert.equal(r.error, null)
  assert.equal(r.ex.nodes.length, 8841)
  assert.equal(r.ex.generated, 29375)
  assert.deepEqual(holdsAll(r, 'strong'), [true, true, true, true])
  const weak = holdsAll(r, 'weak')
  assert.equal(weak[2], false, 'OrphanEventuallyKilled is violated with weak clock fairness')
})
