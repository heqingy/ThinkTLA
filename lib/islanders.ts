// The blue-eyed islanders, the same model as public/specs/BlueEyes.tla, for the browser.
//
// A world is the set of people with blue eyes, stored as a bitmask: bit i is islander i + 1.
// W is the set of worlds that are still possible as far as everyone commonly knows. Islander p
// can't tell w from v when the two differ at most in p's own eyes. p knows a fact when it holds in
// every world of W that p can't tell from the actual one.

import type { Spec } from './checker.ts'

export type World = number

export type IslState = {
  /** The actual world. */
  blue: World
  /** The worlds still possible, sorted. */
  W: World[]
  day: number
  /** Who has left, as a bitmask. */
  left: number
}

export const bit = (p: number) => 1 << (p - 1)
export const people = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
export const allWorlds = (n: number): World[] => Array.from({ length: 1 << n }, (_, w) => w)
export const members = (w: World, n: number) => people(n).filter((p) => w & bit(p))
export const size = (w: World) => {
  let c = 0
  for (let x = w; x; x &= x - 1) c++
  return c
}

/** Looks(p, w, v) == w \ {p} = v \ {p} */
export const looks = (p: number, w: World, v: World) => ((w ^ v) & ~bit(p)) === 0

/** KnowsBlue(p, w, S) == \A v \in S : Looks(p, w, v) => p \in v */
export const knowsBlue = (p: number, w: World, S: World[]) => S.every((v) => !looks(p, w, v) || (v & bit(p)) !== 0)
export const knowsBrown = (p: number, w: World, S: World[]) => S.every((v) => !looks(p, w, v) || (v & bit(p)) === 0)

/** Leavers(w, S) == {p \in People \ left : KnowsBlue(p, w, S)} */
export function leavers(n: number, w: World, S: World[], left: number): number {
  let out = 0
  for (const p of people(n)) if (!(left & bit(p)) && knowsBlue(p, w, S)) out |= bit(p)
  return out
}

export const lastDay = (n: number) => n + 1

export function initial(n: number, announce: boolean, blue: World): IslState {
  const worlds = allWorlds(n)
  return { blue, W: announce ? worlds.filter((w) => w !== 0) : worlds, day: 0, left: 0 }
}

/** One night: the people who know leave, and only the worlds where the same people would leave stay. */
export function night(n: number, s: IslState): IslState {
  const L = leavers(n, s.blue, s.W, s.left)
  return {
    blue: s.blue,
    W: s.W.filter((v) => leavers(n, v, s.W, s.left) === L),
    day: s.day + 1,
    left: s.left | L,
  }
}

const key = (s: IslState) => `${s.blue}|${s.W.join(',')}|${s.day}|${s.left}`

/** The spec as a state machine. Init tries every nonempty actual world, smallest first. */
export function islandersSpec(n: number, announce: boolean): Spec<IslState> {
  const blues = allWorlds(n)
    .filter((w) => w !== 0)
    .sort((a, b) => size(a) - size(b) || a - b)
  return {
    init: blues.map((b) => initial(n, announce, b)),
    next: (s) => (s.day < lastDay(n) ? [{ label: 'Night', proc: 0, next: night(n, s) }] : []),
    key,
    // Done == day = LastDay /\ UNCHANGED vars: a stuttering step, counted like PlusCal's Terminating.
    isTerminal: (s) => s.day === lastDay(n),
  }
}

/** Answer == left = IF day >= Cardinality(blue) THEN blue ELSE {} */
export const answer = (s: IslState) => s.left === (s.day >= size(s.blue) ? s.blue : 0)
export const noBrownLeaves = (s: IslState) => (s.left & ~s.blue) === 0
export const nobodyLeaves = (s: IslState) => s.left === 0
export const everyoneKnowsSomeoneBlue = (n: number) => (s: IslState) =>
  size(s.blue) < 2 || people(n).every((p) => s.W.every((v) => !looks(p, s.blue, v) || v !== 0))
export const brownLearns = (n: number) => (s: IslState) =>
  people(n)
    .filter((p) => !(s.blue & bit(p)))
    .every((p) => knowsBrown(p, s.blue, s.W) === s.day >= size(s.blue))

/** Person p's own alternatives: the worlds of W that p can't tell from the actual one. */
export const privateWorlds = (p: number, s: IslState) => s.W.filter((v) => looks(p, s.blue, v))

/**
 * Before any announcement (W = every world): the deepest n such that "everyone knows" applied n
 * times to "someone has blue eyes" holds in the actual world. E(S) is the set of worlds where
 * every person's alternatives all lie in S.
 */
export function everyoneKnowsDepth(n: number, blue: World): number {
  const worlds = allWorlds(n)
  const E = (S: Set<World>) => new Set(worlds.filter((w) => people(n).every((p) => worlds.every((v) => !looks(p, w, v) || S.has(v)))))
  let S = new Set(worlds.filter((w) => w !== 0))
  let depth = -1
  while (S.has(blue)) {
    depth++
    S = E(S)
  }
  return depth
}

/** The whole story for one actual world: each day's state and who left that night. */
export function timeline(n: number, announce: boolean, blue: World) {
  const days: { state: IslState; leftTonight: number }[] = []
  let s = initial(n, announce, blue)
  days.push({ state: s, leftTonight: 0 })
  while (s.day < lastDay(n)) {
    const next = night(n, s)
    days.push({ state: next, leftTonight: next.left & ~s.left })
    s = next
  }
  return days
}

/** What islander p sees and knows in state s, in words. */
export function status(n: number, s: IslState, p: number): 'left' | 'knows blue' | 'knows brown' | "doesn't know" {
  if (s.left & bit(p)) return 'left'
  if (knowsBlue(p, s.blue, s.W)) return 'knows blue'
  if (knowsBrown(p, s.blue, s.W)) return 'knows brown'
  return "doesn't know"
}
