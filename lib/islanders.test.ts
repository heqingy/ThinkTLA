import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { explore } from './checker.ts'
import { invariantRun } from './wire-transfer.ts'
import {
  answer,
  brownLearns,
  everyoneKnowsSomeoneBlue,
  islandersSpec,
  noBrownLeaves,
  nobodyLeaves,
  everyoneKnowsDepth,
  size,
  timeline,
} from './islanders.ts'
import { BLUE_EYES, BLUE_EYES_CFG, BLUE_EYES_TLC } from './islanders-sources.ts'

// Every count is from TLC 2026.11.19.180144 on public/specs/BlueEyes.tla (plain TLA+, no
// translation) with BlueEyes.cfg, BlueEyesSilent.cfg, BlueEyesSilentNobody.cfg, and the same specs
// with People = {1, 2, 3, 4} and {1, 2, 3, 4, 5}.

const TLC = {
  3: { generated: 42, distinct: 35, depth: 5 },
  4: { generated: 105, distinct: 90, depth: 6 },
  5: { generated: 248, distinct: 217, depth: 7 },
} as const

for (const n of [3, 4, 5] as const) {
  for (const announce of [true, false]) {
    test(`${n} islanders, ${announce ? 'with' : 'without'} the visitor: ${TLC[n].generated} generated, ${TLC[n].distinct} distinct, depth ${TLC[n].depth}`, () => {
      const ex = explore(islandersSpec(n, announce))
      assert.equal(ex.generated, TLC[n].generated)
      assert.equal(ex.nodes.length, TLC[n].distinct)
      assert.equal(Math.max(...ex.nodes.map((x) => x.depth)) + 1, TLC[n].depth)
      // One chain of n + 2 days for each of the 2^n - 1 actual worlds.
      assert.equal(ex.nodes.length, ((1 << n) - 1) * (n + 2))
      const states = ex.nodes.map((x) => x.state)
      if (announce) {
        // BlueEyes.cfg: Answer, NoBrownLeaves, EveryoneKnowsSomeoneBlue, BrownLearns all hold.
        assert.ok(states.every(answer))
        assert.ok(states.every(noBrownLeaves))
        assert.ok(states.every(everyoneKnowsSomeoneBlue(n)))
        assert.ok(states.every(brownLearns(n)))
      } else {
        // BlueEyesSilentNobody.cfg: nobody ever leaves, though everyone knows someone is blue.
        assert.ok(states.every(nobodyLeaves))
        assert.ok(states.every(everyoneKnowsSomeoneBlue(n)))
        assert.ok(states.every(noBrownLeaves))
      }
    })
  }
}

test('without the visitor, Answer fails after 8 generated, 8 distinct, 6 left on the queue: blue = {1}, night 1', () => {
  const r = invariantRun(islandersSpec(3, false), answer)
  assert.equal(r.violated, true)
  assert.equal(r.generated, 8)
  assert.equal(r.distinct, 8)
  assert.equal(r.left, 6)
  assert.equal(r.trace.length, 2)
  const last = r.states[r.trace[1]]
  assert.equal(last.blue, 0b001)
  assert.equal(last.day, 1)
  assert.equal(last.left, 0)
  assert.equal(last.W.length, 8)
})

test('with the visitor, k blue-eyed islanders all leave on night k, and nobody else ever does', () => {
  for (const n of [3, 4, 5]) {
    for (let blue = 1; blue < 1 << n; blue++) {
      const days = timeline(n, true, blue)
      const k = size(blue)
      days.forEach((d, night) => assert.equal(d.leftTonight, night === k ? blue : 0))
    }
  }
})

test('the spec and the three configs on the page are the files in public/specs', () => {
  const file = (name: string) => readFileSync(new URL(`../public/specs/${name}`, import.meta.url), 'utf8')
  assert.equal(BLUE_EYES, file('BlueEyes.tla'))
  for (const [name, text] of Object.entries(BLUE_EYES_CFG)) assert.equal(text, file(`${name}.cfg`))
})

test('the spec has weak fairness for Night, and EventuallyBlueLeft fails without it (TLC: stuttering at the start)', () => {
  assert.match(BLUE_EYES, /^Spec == Init \/\\ \[\]\[Next\]_vars \/\\ WF_vars\(Night\)$/m)
  assert.match(BLUE_EYES_CFG.BlueEyes, /^PROPERTY EventuallyBlueLeft$/m)
  assert.match(BLUE_EYES_TLC.BlueEyes, /No error has been found/)
  const nofair = BLUE_EYES_TLC.BlueEyesNoFairness
  assert.match(nofair, /Temporal property EventuallyBlueLeft was violated/)
  assert.match(nofair, /State 1: <Initial predicate>\n\/\\ blue = \{1\}/)
  assert.match(nofair, /State 2: Stuttering/)
})

test('the silent Answer check stops early: 8/8 for 3 islanders, 16/16 for 4, 32/32 for 5 (TLC)', () => {
  const stops = { 3: [8, 6], 4: [16, 14], 5: [32, 30] } as const
  for (const n of [3, 4, 5] as const) {
    const r = invariantRun(islandersSpec(n, false), answer)
    assert.equal(r.violated, true)
    assert.equal(r.generated, stops[n][0])
    assert.equal(r.distinct, stops[n][0])
    assert.equal(r.left, stops[n][1])
  }
})

test('before any announcement, "everyone knows" holds k - 1 levels deep with k blue-eyed islanders, not k (TLC: Levels.tla)', () => {
  for (const n of [3, 4, 5]) for (let blue = 1; blue < 1 << n; blue++) assert.equal(everyoneKnowsDepth(n, blue), size(blue) - 1)
})

test('after d < k nights with no departures, the announced model keeps exactly the worlds with more than d blue-eyed people', () => {
  for (const n of [3, 4, 5]) {
    for (let blue = 1; blue < 1 << n; blue++) {
      const days = timeline(n, true, blue)
      for (let d = 0; d < size(blue); d++) {
        const W = days[d].state.W
        const expect = Array.from({ length: 1 << n }, (_, w) => w).filter((w) => size(w) > d)
        assert.deepEqual([...W].sort((a, b) => a - b), expect)
      }
    }
  }
})
