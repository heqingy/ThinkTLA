import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ATOMIC,
  SPLIT,
  allSchedules,
  checkCounter,
  groups,
  realisticSchedule,
  replay,
  type Cuts,
} from './counter.ts'

test('labels follow the cuts', () => {
  assert.deepEqual(groups(SPLIT).map((g) => g.label), ['read', 'add', 'write'])
  assert.deepEqual(groups([false, true]).map((g) => g.label), ['read', 'write'])
  assert.deepEqual(groups([true, false]).map((g) => g.label), ['read', 'add'])
  assert.deepEqual(groups(ATOMIC).map((g) => g.label), ['atomicAdd'])
})

test('two threads: 20 orderings, only the 2 serial ones are correct', () => {
  const schedules = allSchedules(2)
  assert.equal(schedules.length, 20)
  const finals = schedules.map((s) => replay(2, s).at(-1)!.counter)
  assert.equal(finals.filter((c) => c === 2).length, 2)
  assert.equal(finals.filter((c) => c === 1).length, 18)
})

test('split labels violate <>[](counter = N); TLC-style trace has 6 steps', () => {
  const { ex, verdict } = checkCounter(2)
  assert.equal(verdict.ok, false)
  assert.equal(verdict.trace.length, 7)
  const last = ex.nodes[verdict.trace.at(-1)!].state
  assert.equal(last.counter, 1)
  assert.deepEqual(last.pc, ['Done', 'Done'])
  console.log('N=2 split: distinct', ex.nodes.length, 'generated', ex.generated, 'terminals', ex.terminals.length)
})

test('only the fully atomic version is correct', () => {
  const cutsList: Cuts[] = [SPLIT, [false, true], [true, false], ATOMIC]
  const ok = cutsList.map((c) => checkCounter(2, c).verdict.ok)
  assert.deepEqual(ok, [false, false, false, true])
  for (const n of [1, 2, 3, 4]) {
    const a = checkCounter(n, ATOMIC)
    const s = checkCounter(n, SPLIT)
    assert.equal(a.verdict.ok, true)
    assert.equal(s.verdict.ok, n === 1)
    console.log(`N=${n}: split distinct=${s.ex.nodes.length} generated=${s.ex.generated} depth=${Math.max(...s.ex.nodes.map((x) => x.depth))} | atomic distinct=${a.ex.nodes.length}`)
  }
})

test('without fairness, one thread runs and then the system stops (as TLC reports)', () => {
  const { ex, verdict } = checkCounter(2, ATOMIC, false)
  assert.equal(verdict.ok, false)
  assert.equal(verdict.trace.length, 2)
  assert.deepEqual(ex.nodes[verdict.trace[1]].state.pc, ['Done', 'atomicAdd'])
})

test('state counts match TLC 1.8.0 on the translated PlusCal', () => {
  // distinct states / states generated, from `java -jar tla2tools.jar` runs
  const expected: [number, Cuts, number, number][] = [
    [2, SPLIT, 22, 32],
    [3, SPLIT, 175, 305],
    [4, SPLIT, 1916, 3898],
    [2, ATOMIC, 5, 7],
    [3, ATOMIC, 16, 22],
    [4, ATOMIC, 65, 89],
    [2, [false, true], 13, 18],
    [2, [true, false], 13, 18],
  ]
  for (const [n, cuts, distinct, generated] of expected) {
    const { ex } = checkCounter(n, cuts)
    assert.equal(ex.nodes.length, distinct, `distinct N=${n} ${cuts}`)
    assert.equal(ex.generated, generated, `generated N=${n} ${cuts}`)
  }
})

test('realistic schedules are valid and mostly serial', () => {
  let seed = 7
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
  let lost = 0
  const runs = 10_000
  for (let i = 0; i < runs; i++) {
    const s = realisticSchedule(2, 0.02, rand)
    assert.equal(s.length, 6)
    assert.equal(s.filter((p) => p === 1).length, 3)
    if (replay(2, s).at(-1)!.counter !== 2) lost++
  }
  console.log('lost-update rate at preempt=0.02:', lost / runs)
  assert.ok(lost > 0 && lost / runs < 0.1)
})
