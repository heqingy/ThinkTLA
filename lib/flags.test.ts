import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkFlags } from './flags.ts'
import { checkCounter, SPLIT } from './counter.ts'
import { checkEventually } from './liveness.ts'

// Expected results come from TLC 1.8.0 on the same PlusCal (see flagsSource).
test('simple flags: only "no fairness" fails', () => {
  const none = checkFlags('simple', 'none')
  assert.equal(none.ex.nodes.length, 4)
  assert.equal(none.ex.generated, 6)
  assert.equal(none.result.ok, false)
  assert.equal(none.result.stutter, true)
  assert.equal(checkFlags('simple', 'weak').result.ok, true)
  assert.equal(checkFlags('simple', 'strong').result.ok, true)
})

test('lock flags: weak fairness lets Thread 2 starve, strong fairness does not', () => {
  const none = checkFlags('lock', 'none')
  assert.equal(none.ex.nodes.length, 6)
  assert.equal(none.ex.generated, 9)
  assert.equal(none.result.ok, false)
  assert.equal(none.result.stutter, true)

  const weak = checkFlags('lock', 'weak')
  assert.equal(weak.result.ok, false)
  assert.equal(weak.result.stutter, false)
  // TLC: take, give, "Back to state 2". Thread 1 cycles; Thread 2 never sets its flag.
  const loopStates = weak.result.loop.map((id) => weak.ex.nodes[id].state)
  assert.equal(loopStates.length, 2)
  assert.ok(loopStates.every((s) => !s.hasRun[1] && s.pc[1] === 'set'))
  assert.deepEqual(new Set(loopStates.map((s) => s.pc[0])), new Set(['take', 'give']))
  assert.equal(weak.result.prefix.length, 2)

  assert.equal(checkFlags('lock', 'strong').result.ok, true)
})

test('the counter: <>(counter = 2) under weak fairness fails only through the lost update', () => {
  // A sanity check that the general liveness checker agrees with the counter's special case.
  const { ex } = checkCounter(2, SPLIT)
  const r = checkEventually(ex, (s) => s.counter === 2, 'weak', [1, 2])
  assert.equal(r.ok, false)
  assert.equal(r.stutter, true)
  assert.equal(ex.nodes[r.loop[0]].state.counter, 1)
})
