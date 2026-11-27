import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  CHECKS,
  checkEventuallyAlways,
  checkInvariantBfs,
  runCheck,
  replay,
  scheduleOf,
  splitSpec,
  holds,
  type Design,
} from './split-brain-restart.ts'
import { DIFF, SPEC } from './split-brain-restart-sources.ts'
import { explore } from './checker.ts'

// Expected numbers are TLC 1.8.0 runs on public/specs/SplitBrain*.tla (see the
// cfg files). TLC stops at the first violated invariant, so its "distinct" count
// for an invariant violation is the number found when it stopped.

test('original: CoordinatorProtected fails after 5 steps, TLC: 14 found, 4 left, 17 generated', () => {
  const r = runCheck('original', 'coordinatorProtected')
  assert.equal(r.ok, false)
  assert.equal(r.found, 14)
  assert.equal(r.queue, 4)
  assert.equal(r.generated, 17)
  assert.equal(r.trace.length, 6) // 5 steps
  assert.equal(r.trace.at(-1)!.done, true)
  assert.equal(holds('original', 'coordinatorProtected', r.trace.at(-1)!), false)
})

test('original: NoOutage fails after 6 steps, TLC: 21 found, 6 left, 27 generated', () => {
  const r = runCheck('original', 'noOutage')
  assert.equal(r.ok, false)
  assert.equal(r.found, 21)
  assert.equal(r.queue, 6)
  assert.equal(r.generated, 27)
  assert.equal(r.trace.length, 7) // 6 steps
  const last = r.trace.at(-1)!
  assert.equal(last.done, true)
  assert.deepEqual(last.workers, [])
})

test('the original run that loses the driver, step by step (TLC order)', () => {
  const r = runCheck('original', 'noOutage')
  const steps = scheduleOf('original', r.trace).map((s) => `${s.label}${s.proc === 0 ? '' : s.proc}`)
  assert.deepEqual(steps, ['Request', 'Start1', 'Remove1', 'Start2', 'Create1', 'Remove2'])
})

test('full state spaces: original 38 distinct / 59 generated; fixes 30 / 48', () => {
  for (const d of ['original', 'fix1', 'fix2'] as Design[]) {
    const r = checkEventuallyAlways(d, 'eventuallyCoordinator')
    const expected = d === 'original' ? [38, 59] : [30, 48]
    assert.equal(r.ex.nodes.length, expected[0], `${d} distinct`)
    assert.equal(r.ex.generated, expected[1], `${d} generated`)
    assert.equal(r.ex.deadlocks.length, 0)
  }
})

test('invariant runs that complete: fixes 30 distinct / 48 generated, no error', () => {
  for (const d of ['fix1', 'fix2'] as Design[]) {
    for (const c of ['coordinatorProtected', 'noOutage'] as const) {
      const r = runCheck(d, c)
      assert.equal(r.ok, true, `${d} ${c}`)
      assert.equal(r.found, 30, `${d} ${c} distinct`)
      assert.equal(r.generated, 48, `${d} ${c} generated`)
      assert.equal(r.queue, 0)
    }
  }
})

test('TLC verdicts for every design and check', () => {
  const expected: Record<Design, Record<string, boolean>> = {
    original: { coordinatorProtected: false, noOutage: false, eventuallyCoordinator: true, eventuallyOneCoordinator: false },
    fix1: { coordinatorProtected: true, noOutage: true, eventuallyCoordinator: true, eventuallyOneCoordinator: false },
    fix2: { coordinatorProtected: true, noOutage: true, eventuallyCoordinator: true, eventuallyOneCoordinator: false },
  }
  for (const d of Object.keys(expected) as Design[]) {
    for (const c of CHECKS) {
      assert.equal(runCheck(d, c.value).ok, expected[d][c.value], `${d} ${c.name}`)
    }
  }
})

test('the temporal counterexample ends with two drivers (both controllers created)', () => {
  for (const d of ['original', 'fix1', 'fix2'] as Design[]) {
    const r = runCheck(d, 'eventuallyOneCoordinator')
    const last = r.trace.at(-1)!
    assert.equal(last.workers.filter((w) => w.driver).length, 2, d)
    assert.ok(last.pc.every((p) => p === 'Done'), d)
  }
})

test('the same run under the fixes: the new driver survives both removals', () => {
  const sched = scheduleOf('original', runCheck('original', 'noOutage').trace)
  for (const d of ['fix1', 'fix2'] as Design[]) {
    const states = replay(d, sched)
    assert.equal(states.length, 7, d)
    const last = states.at(-1)!
    assert.ok(holds(d, 'coordinatorProtected', last), d)
    assert.ok(holds(d, 'noOutage', last), d)
    assert.deepEqual(last.workers.filter((w) => w.driver).map((w) => w.id), [2], d)
  }
})

test('the browser BFS finds the same first violation as TLC (same trace order)', () => {
  const spec = splitSpec('original')
  const r = checkInvariantBfs(spec, (s) => holds('original', 'coordinatorProtected', s))
  assert.deepEqual(
    scheduleOf('original', r.trace).map((s) => `${s.label}${s.proc}`),
    ['Request0', 'Start1', 'Remove1', 'Start2', 'Create1'],
  )
})

test('every excerpt line in the page code appears verbatim in the public specs', () => {
  const dir = fileURLToPath(new URL('../public/specs/', import.meta.url))
  const specs = ['SplitBrain', 'SplitBrainFix1', 'SplitBrainFix2'].map((n) => readFileSync(dir + n + '.tla', 'utf8'))
  const all = specs.join('\n').split('\n').map((l) => l.trim())
  const check = (block: string) =>
    block
      .split('\n')
      .map((l) => l.replace(/^[+-]\s?/, '').trim())
      .filter((l) => l && !l.startsWith('...') && !l.startsWith('\\*') && !l.startsWith('(*'))
      .map((l) => l.replace(/\s*\\\*.*$/, '').trim())
      .filter((l) => l.length > 0 && !l.endsWith('...'))
  for (const line of check(SPEC)) {
    assert.ok(all.includes(line) || all.some((x) => x.includes(line)), `missing in specs: ${line}`)
  }
  for (const d of Object.values(DIFF)) {
    for (const line of check(d)) {
      if (line.includes('...')) continue
      assert.ok(all.some((x) => x.includes(line)), `missing in specs: ${line}`)
    }
  }
})

test('fix 2: the task carries the generation the request just set (spec and browser agree)', () => {
  // PlusCal assignments in one label read the values the step produces, so
  // `taskGen := generation` after `generation := generation + 1` is the new generation.
  const spec = readFileSync(fileURLToPath(new URL('../public/specs/SplitBrainFix2.tla', import.meta.url)), 'utf8')
  assert.ok(spec.includes('taskGen := generation;'))
  assert.ok(!spec.includes('taskGen := generation + 1'))
  assert.ok(spec.includes('TaskGenMatches == taskGen = generation'))
  // Every reachable state of the browser model keeps the same guard that TLC checks.
  const ex = explore(splitSpec('fix2'))
  for (const n of ex.nodes) assert.equal(n.state.taskGen, n.state.generation, `state ${n.id}`)
  // The guard fails on the buggy line (TLC: "Invariant TaskGenMatches is violated" after 2 states).
  assert.equal(checkInvariantBfs(splitSpec('fix2'), (s) => s.taskGen === s.generation).ok, true)
})
