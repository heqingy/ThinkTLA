// The stuck-transition example: a controller starts a pool of machines.
//
// Starting the pool takes two steps. The "split" version (as first written)
// writes the status, then the work item. The "atomic" version (the fix) writes
// both in one step. The controller can crash at any label, up to MaxCrashes
// times; a dependency failure looks the same to it. After a restart it only
// sees the stored status and work item (its local variables are gone).
//
//   Settles == [](status \notin Stable => <>(status \in Stable))
//   CrashSafe == (pc = "Boot") => (status = "Starting" => work = "start")
//
// The state space matches the PlusCal translation in public/specs/StuckTransition*.tla
// (checked with TLC 1.8.0; the numbers are pinned in stuck-transition.test.ts).

import { explore, traceTo, type Action, type Exploration, type Spec } from './checker.ts'

export type Version = 'split' | 'atomic'
export type Status = 'Stopped' | 'Starting' | 'Running'
export type Work = 'none' | 'start'
/** The controller's label; 'Done' once it has nothing left to run. */
export type Pc = 'Boot' | 'Begin' | 'SetWork' | 'Finish' | 'Done'

export type StuckState = { status: Status; work: Work; crashes: number; pc: Pc }

export const STABLE: readonly Status[] = ['Stopped', 'Running']
export const isStable = (s: Status) => STABLE.includes(s)

/** The crash limit the chapter's spec file uses. */
export const DEFAULT_CRASHES = 1

export function initState(): StuckState {
  return { status: 'Stopped', work: 'none', crashes: 0, pc: 'Boot' }
}

/**
 * Every step the controller can take from `s`, in the order TLC generates
 * them (the crash branch of an `either` comes first).
 */
export function successors(s: StuckState, version: Version, maxCrashes: number): Action<StuckState>[] {
  const out: Action<StuckState>[] = []
  const crash = () => {
    if (s.crashes < maxCrashes) {
      out.push({ label: 'crash', proc: 1, next: { ...s, crashes: s.crashes + 1, pc: 'Boot' } })
    }
  }
  switch (s.pc) {
    case 'Boot':
      if (s.work === 'start') out.push({ label: 'Boot', proc: 1, next: { ...s, pc: 'Finish' } })
      else if (s.status === 'Stopped') out.push({ label: 'Boot', proc: 1, next: { ...s, pc: 'Begin' } })
      else out.push({ label: 'Boot', proc: 1, next: { ...s, pc: 'Done' } })
      break
    case 'Begin':
      crash()
      if (version === 'split') {
        out.push({ label: 'Begin', proc: 1, next: { ...s, status: 'Starting', pc: 'SetWork' } })
      } else {
        out.push({ label: 'Begin', proc: 1, next: { ...s, status: 'Starting', work: 'start', pc: 'Finish' } })
      }
      break
    case 'SetWork':
      crash()
      out.push({ label: 'SetWork', proc: 1, next: { ...s, work: 'start', pc: 'Finish' } })
      break
    case 'Finish':
      crash()
      out.push({ label: 'Finish', proc: 1, next: { ...s, status: 'Running', work: 'none', pc: 'Done' } })
      break
    case 'Done':
      break
  }
  return out
}

export function stuckSpec(version: Version, maxCrashes: number = DEFAULT_CRASHES): Spec<StuckState> {
  return {
    init: [initState()],
    next: (s) => successors(s, version, maxCrashes),
    key: (s) => `${s.status}|${s.work}|${s.crashes}|${s.pc}`,
    isTerminal: (s) => s.pc === 'Done',
  }
}

export function exploreStuck(version: Version, maxCrashes: number = DEFAULT_CRASHES) {
  return explore(stuckSpec(version, maxCrashes))
}

export type Fairness = 'none' | 'fair'

export type Lasso = {
  ok: boolean
  /** Node ids from the initial state to the stuck state (inclusive). */
  prefix: number[]
  /** The stuck state the behavior repeats forever (a stutter). */
  loop: number[]
}

/**
 * Checks Settles. A behavior violates it when it reaches a non-stable status
 * and stays non-stable forever. Every step of this spec either raises the crash
 * count or moves the pc forward (potential: 10 * crashes + rank of pc, which
 * strictly grows), so no set of states can repeat. A violating behavior
 * therefore ends by stuttering in one state, and that state is a violation when
 * the controller can't step there. With "fair" the controller takes a step
 * whenever it can, so only a state where it has no step (pc = Done) can be
 * stuck. With "none" any non-stable state can be stuck.
 */
export function checkSettles(ex: Exploration<StuckState>, fairness: Fairness): Lasso {
  const outs = ex.nodes.map(() => 0)
  for (const e of ex.edges) outs[e.from]++
  const candidates = ex.nodes.filter((nd) => !isStable(nd.state.status) && (fairness === 'none' || outs[nd.id] === 0))
  if (candidates.length === 0) return { ok: true, prefix: [], loop: [] }
  // Prefer the shortest counterexample, like TLC's.
  const entry = candidates.sort((a, b) => a.depth - b.depth || a.id - b.id)[0].id
  return { ok: false, prefix: traceTo(ex, entry), loop: [entry] }
}

export type InvariantRun = {
  ok: boolean
  /** Successor states computed, duplicates included (TLC's "states generated"). */
  generated: number
  /** Distinct states found, the violating one included. */
  distinct: number
  /** States still waiting on TLC's queue when it stopped. */
  left: number
  /** Node-indexed path from the initial state to the violation (empty when ok). */
  trace: StuckState[]
}

/**
 * TLC's breadth-first invariant check: each new state is checked as it is
 * found, and the run stops at the first violation (before that state is queued).
 */
export function checkInvariant(
  spec: Spec<StuckState>,
  holds: (s: StuckState) => boolean,
): InvariantRun {
  const states: StuckState[] = []
  const parent: number[] = []
  const ids = new Map<string, number>()
  const queue: number[] = []
  let head = 0
  let generated = 0

  const fail = (id: number): InvariantRun => {
    const path: StuckState[] = []
    for (let v = id; v !== -1; v = parent[v]) path.push(states[v])
    return {
      ok: false,
      generated,
      distinct: states.length,
      left: queue.length - head,
      trace: path.reverse(),
    }
  }
  // Insert a state; returns the violation result if it breaks the invariant.
  const add = (s: StuckState, from: number): InvariantRun | null => {
    const key = spec.key(s)
    if (ids.has(key)) return null
    const id = states.length
    states.push(s)
    parent.push(from)
    ids.set(key, id)
    if (!holds(s)) return fail(id)
    queue.push(id)
    return null
  }

  for (const s of spec.init) {
    generated++
    const bad = add(s, -1)
    if (bad) return bad
  }
  while (head < queue.length) {
    const id = queue[head++]
    const actions = spec.next(states[id])
    // A finished behavior stutters once more: TLC counts that step as generated.
    if (actions.length === 0 && spec.isTerminal(states[id])) generated++
    for (const a of actions) {
      generated++
      const bad = add(a.next, id)
      if (bad) return bad
    }
  }
  return { ok: true, generated, distinct: states.length, left: 0, trace: [] }
}

/** The CrashSafe invariant from the spec: a controller that restarts into "Starting" finds the work item. */
export const crashSafe = (s: StuckState) => s.pc !== 'Boot' || s.status !== 'Starting' || s.work === 'start'
