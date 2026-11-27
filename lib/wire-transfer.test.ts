import { test } from 'node:test'
import assert from 'node:assert/strict'
import { explore } from './checker.ts'
import {
  checkEventuallyConserved,
  inFlight,
  invariantRun,
  moneyConserved,
  moneyWithInFlight,
  noOverdrafts,
  wireSpec,
  type WireState,
} from './wire-transfer.ts'

// Every count below is from TLC 1.8.0 on public/specs/WireTransfer.tla and
// WireTransferFixed.tla (pcal.trans -nocfg, then tla2tools.jar with the .cfg files).

test('split (buggy) spec: EventuallyConserved holds on the full graph: 117 distinct, 197 generated, depth 9 (TLC levels)', () => {
  const ex = explore(wireSpec('split'))
  assert.equal(ex.nodes.length, 117)
  assert.equal(ex.generated, 197)
  // TLC's "depth" counts levels from 1 (the initial states), so it is max depth + 1.
  assert.equal(Math.max(...ex.nodes.map((n) => n.depth)) + 1, 9)
  assert.equal(checkEventuallyConserved(ex).ok, true)
})

test('split (buggy) spec: NoOverdrafts stops at 70 distinct, 107 generated, 22 left on the queue', () => {
  const r = invariantRun(wireSpec('split'), noOverdrafts)
  assert.equal(r.violated, true)
  assert.equal(r.distinct, 70)
  assert.equal(r.generated, 107)
  assert.equal(r.left, 22)
  // TLC's trace: 6 steps, both checks before either withdrawal, Alice ends at -1.
  assert.equal(r.trace.length, 7)
  const steps = r.trace.slice(1).map((id) => r.states[id])
  const labels = r.trace.slice(1).map((_, i) => {
    const prev = r.states[r.trace[i]]
    const cur = r.states[r.trace[i + 1]]
    return cur.amount.join() !== prev.amount.join() ? 'Start' : cur.ok.join() !== prev.ok.join() ? 'Check' : cur.alice !== prev.alice ? 'Withdraw' : 'Deposit'
  })
  assert.deepEqual(labels, ['Start', 'Check', 'Start', 'Check', 'Withdraw', 'Withdraw'])
  const last = steps.at(-1)!
  assert.equal(last.alice, -1)
  assert.equal(last.bob, 0)
  assert.equal(noOverdrafts(last), false)
  assert.equal(moneyConserved(last), false)
})

test('split (buggy) spec: MoneyConserved stops at 14 distinct, 18 generated, 7 left; the shortest trace is 3 steps', () => {
  const r = invariantRun(wireSpec('split'), moneyConserved)
  assert.equal(r.violated, true)
  assert.equal(r.distinct, 14)
  assert.equal(r.generated, 18)
  assert.equal(r.left, 7)
  assert.equal(r.trace.length, 4)
  const last: WireState = r.states[r.trace.at(-1)!]
  assert.equal(last.alice, 1)
  assert.equal(last.bob, 0)
  assert.deepEqual(last.pc, ['Deposit', 'Start'])
})

test('atomic (fixed) spec: NoOverdrafts holds on the full graph: 61 distinct, 104 generated, depth 7 (TLC levels)', () => {
  const ex = explore(wireSpec('atomic'))
  assert.equal(ex.nodes.length, 61)
  assert.equal(ex.generated, 104)
  assert.equal(Math.max(...ex.nodes.map((n) => n.depth)) + 1, 7)
  assert.ok(ex.nodes.every((n) => noOverdrafts(n.state)))
  const held = invariantRun(wireSpec('atomic'), noOverdrafts)
  assert.equal(held.violated, false)
  assert.equal(held.generated, 104)
  assert.equal(held.distinct, 61)
  assert.equal(held.left, 0)
  assert.equal(checkEventuallyConserved(ex).ok, true)
})

test('atomic (fixed) spec: MoneyConserved still fails (money in flight), at 6 distinct, 6 generated, 3 left', () => {
  const r = invariantRun(wireSpec('atomic'), moneyConserved)
  assert.equal(r.violated, true)
  assert.equal(r.distinct, 6)
  assert.equal(r.generated, 6)
  assert.equal(r.left, 3)
  assert.equal(r.trace.length, 3)
})

test('the verdicts of the browser model match TLC for every config', () => {
  const split = explore(wireSpec('split'))
  const atomic = explore(wireSpec('atomic'))
  assert.equal(invariantRun(wireSpec('split'), noOverdrafts).violated, true) // WireTransfer.cfg
  assert.equal(invariantRun(wireSpec('split'), moneyConserved).violated, true) // WireTransferMoney.cfg
  assert.equal(checkEventuallyConserved(split).ok, true) // WireTransferEventually.cfg
  assert.equal(invariantRun(wireSpec('atomic'), noOverdrafts).violated, false) // WireTransfer.cfg on the fixed spec
  assert.equal(invariantRun(wireSpec('atomic'), moneyConserved).violated, true) // WireTransferMoney.cfg on the fixed spec
  assert.equal(checkEventuallyConserved(atomic).ok, true) // WireTransferEventually.cfg on the fixed spec
})

test('in-flight invariant holds on every reachable state of both specs (no fairness needed): 117 and 61 distinct', () => {
  const split = invariantRun(wireSpec('split'), moneyWithInFlight)
  assert.equal(split.violated, false)
  assert.equal(split.distinct, 117)
  assert.equal(split.generated, 197)
  assert.equal(split.left, 0)
  const atomic = invariantRun(wireSpec('atomic'), moneyWithInFlight)
  assert.equal(atomic.violated, false)
  assert.equal(atomic.distinct, 61)
  assert.equal(atomic.generated, 104)
  assert.equal(atomic.left, 0)
})

test('InFlight is the withdrawn amount of transfers awaiting deposit, not Total minus the balances', () => {
  const base: WireState = { alice: 1, bob: 0, amount: [1, 2], ok: [true, false], pc: ['Deposit', 'Deposit'] }
  // Transfer 1 withdrew 1 and has not deposited; transfer 2 failed its check, so nothing is in flight for it.
  assert.equal(inFlight(base), 1)
  assert.equal(moneyWithInFlight(base), true)
  // A withdrawal that has not happened yet (pc Check) is not in flight.
  assert.equal(inFlight({ ...base, pc: ['Check', 'Deposit'], ok: [false, false] }), 0)
  // A wrong balance is caught: money vanished without being in flight.
  assert.equal(moneyWithInFlight({ ...base, alice: 0 }), false)
})
