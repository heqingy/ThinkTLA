// Two controller replicas run the same restart task. Each one takes the task,
// removes the old workers, then creates the new group. One of them can pause
// (a GC pause) after it has started, and wake up after the other one is done.
//
// This is the PlusCal in public/specs/SplitBrain*.tla, translated by hand into a
// Spec<S> for the browser checker. Three designs share the same code except for
// two places: what a removal takes out, and what the restart task carries.
//
//   original : the remove step takes out every worker in the group when it runs.
//   fix1     : the task carries the IDs of the workers that existed at request
//              time; the remove step only takes those.
//   fix2     : generation numbers. The request bumps the group generation and
//              stores it on the task; new workers carry it; the remove step only
//              takes workers from an older generation.
//
// Properties (checked as in TLC: invariants on every state, temporal properties
// on every behavior under weak fairness):
//
//   CoordinatorProtected  invariant: once the restart is done, the group has a
//                         driver that no controller's pending remove step would take out.
//   NoOutage              invariant: once the restart is done, the group has a driver.
//   EventuallyCoordinator <>[](the group has a driver)
//   EventuallyOneCoordinator <>[](the group has exactly one driver)

import { explore, traceTo, type Action, type Exploration, type Spec } from './checker.ts'

export type Design = 'original' | 'fix1' | 'fix2'

export const DESIGNS: { value: Design; label: string }[] = [
  { value: 'original', label: 'Original' },
  { value: 'fix1', label: 'Fix 1: carry the IDs' },
  { value: 'fix2', label: 'Fix 2: generation numbers' },
]

export type Pc = 'Start' | 'Remove' | 'Create' | 'Exit' | 'Done'

export type Worker = { id: number; driver: boolean; gen: number }

export type SbState = {
  workers: Worker[]
  /** Next fresh worker ID. */
  nextId: number
  /** The restart task has been written. */
  requested: boolean
  /** The restart has finished (a controller created the new group). */
  done: boolean
  /** fix1: IDs carried by the task. */
  taskIds: number[]
  /** fix2: the group's generation, and the generation the task carries. */
  generation: number
  taskGen: number
  /** pc of controller 1 and controller 2. */
  pc: [Pc, Pc]
  /** The request handler: "Request" until it writes the task, then "Done". */
  request: 'Request' | 'Done'
}

export function initState(): SbState {
  return {
    workers: [
      { id: 0, driver: true, gen: 0 },
      { id: 1, driver: false, gen: 0 },
    ],
    nextId: 2,
    requested: false,
    done: false,
    taskIds: [],
    generation: 0,
    taskGen: 0,
    pc: ['Start', 'Start'],
    request: 'Request',
  }
}

/** The design's WouldRemove(w): does a controller's remove step take this worker out? */
export function wouldRemove(design: Design, s: SbState, w: Worker): boolean {
  if (design === 'original') return true
  if (design === 'fix1') return s.taskIds.includes(w.id)
  return w.gen < s.taskGen
}

const sortWorkers = (ws: Worker[]) => ws.slice().sort((a, b) => a.id - b.id)

export function splitSpec(design: Design): Spec<SbState> {
  return {
    init: [initState()],
    next: (s) => {
      const out: Action<SbState>[] = []
      if (s.request === 'Request') {
        const next: SbState = { ...s, requested: true, request: 'Done' }
        if (design === 'fix1') next.taskIds = s.workers.map((w) => w.id).sort((a, b) => a - b)
        if (design === 'fix2') {
          next.generation = s.generation + 1
          next.taskGen = s.generation + 1
        }
        out.push({ label: 'Request', proc: 0, next })
      }
      for (const c of [0, 1] as const) {
        const pc = s.pc[c]
        const setPc = (p: Pc, patch: Partial<SbState> = {}): SbState => {
          const pcs = [...s.pc] as [Pc, Pc]
          pcs[c] = p
          return { ...s, ...patch, pc: pcs }
        }
        if (pc === 'Start') {
          if (s.requested) out.push({ label: 'Start', proc: c + 1, next: setPc(s.done ? 'Exit' : 'Remove') })
        } else if (pc === 'Remove') {
          const workers = s.workers.filter((w) => !wouldRemove(design, s, w))
          out.push({ label: 'Remove', proc: c + 1, next: setPc('Create', { workers }) })
        } else if (pc === 'Create') {
          const workers = sortWorkers([
            ...s.workers,
            { id: s.nextId, driver: true, gen: s.taskGen },
            { id: s.nextId + 1, driver: false, gen: s.taskGen },
          ])
          out.push({
            label: 'Create',
            proc: c + 1,
            next: setPc('Exit', { workers, nextId: s.nextId + 2, done: true }),
          })
        } else if (pc === 'Exit') {
          out.push({ label: 'Exit', proc: c + 1, next: setPc('Done') })
        }
      }
      return out
    },
    key: (s) =>
      [
        s.workers.map((w) => `${w.id}${w.driver ? 'D' : 'w'}${w.gen}`).join(','),
        s.nextId,
        s.requested ? 1 : 0,
        s.done ? 1 : 0,
        s.taskIds.join('.'),
        s.generation,
        s.taskGen,
        s.pc.join(','),
        s.request,
      ].join('|'),
    isTerminal: (s) => s.request === 'Done' && s.pc.every((p) => p === 'Done'),
  }
}

export const drivers = (s: SbState) => s.workers.filter((w) => w.driver)

export type Check = 'coordinatorProtected' | 'noOutage' | 'eventuallyCoordinator' | 'eventuallyOneCoordinator'

export const CHECKS: { value: Check; label: string; kind: 'invariant' | 'temporal'; name: string }[] = [
  { value: 'coordinatorProtected', label: 'Coordinator protected', kind: 'invariant', name: 'CoordinatorProtected' },
  { value: 'noOutage', label: 'No outage', kind: 'invariant', name: 'NoOutage' },
  { value: 'eventuallyCoordinator', label: 'Eventually a driver', kind: 'temporal', name: 'EventuallyCoordinator' },
  { value: 'eventuallyOneCoordinator', label: 'Eventually one driver', kind: 'temporal', name: 'EventuallyOneCoordinator' },
]

/** The state predicate of a check (for the temporal ones: the part that must hold forever). */
export function holds(design: Design, check: Check, s: SbState): boolean {
  switch (check) {
    case 'coordinatorProtected':
      return (
        !s.done ||
        s.workers.some(
          (w) => w.driver && s.pc.every((p) => !(p === 'Remove' && wouldRemove(design, s, w))),
        )
      )
    case 'noOutage':
      return !s.done || drivers(s).length > 0
    case 'eventuallyCoordinator':
      return drivers(s).length > 0
    case 'eventuallyOneCoordinator':
      return drivers(s).length === 1
  }
}

export type InvariantResult = {
  ok: boolean
  /** Distinct states found when the search stopped (TLC: "N distinct states found"). */
  found: number
  /** States found but not yet expanded (TLC: "N states left on queue"). */
  queue: number
  /** Successor states computed (TLC: "N states generated"). */
  generated: number
  /** Path of states from the initial state to the violation (empty if ok). */
  trace: SbState[]
}

/**
 * TLC's breadth-first search for an invariant: each new state is checked as it is
 * found, and the search stops at the first violation.
 */
export function checkInvariantBfs(spec: Spec<SbState>, inv: (s: SbState) => boolean): InvariantResult {
  const states: SbState[] = []
  const parent: number[] = []
  const ids = new Map<string, number>()
  let generated = 0
  let head = 0
  const add = (s: SbState, p: number) => {
    const k = spec.key(s)
    if (ids.has(k)) return -1
    ids.set(k, states.length)
    states.push(s)
    parent.push(p)
    return states.length - 1
  }
  const trace = (id: number) => {
    const path: SbState[] = []
    for (let cur = id; cur !== -1; cur = parent[cur]) path.push(states[cur])
    return path.reverse()
  }
  for (const s of spec.init) {
    generated++
    const id = add(s, -1)
    if (id >= 0 && !inv(s)) return { ok: false, found: states.length, queue: states.length, generated, trace: trace(id) }
  }
  while (head < states.length) {
    const cur = head++
    const actions = spec.next(states[cur])
    // PlusCal's Terminating step: a final state stutters once, and TLC counts it as generated.
    if (actions.length === 0 && spec.isTerminal(states[cur])) generated++
    for (const a of actions) {
      generated++
      const id = add(a.next, cur)
      if (id >= 0 && !inv(a.next)) {
        return {
          ok: false,
          found: states.length,
          // TLC does not enqueue the violating state, so it is not counted as left on the queue.
          queue: states.length - head - 1,
          generated,
          trace: trace(id),
        }
      }
    }
  }
  return { ok: true, found: states.length, queue: 0, generated, trace: [] }
}

export type TemporalResult = {
  ok: boolean
  ex: Exploration<SbState>
  /** Path to the final state that breaks the property (empty if ok). Behavior stutters there. */
  trace: SbState[]
}

/**
 * <>[]P under weak fairness. The spec is acyclic and every fair behavior ends in a
 * terminal state where it stutters forever, so <>[]P holds exactly when every
 * terminal state satisfies P (and the state space has no deadlocks).
 */
export function checkEventuallyAlways(design: Design, check: Check): TemporalResult {
  const ex = explore(splitSpec(design))
  const bad = [...ex.terminals, ...ex.deadlocks]
    .filter((id) => !holds(design, check, ex.nodes[id].state))
    .sort((a, b) => ex.nodes[a].depth - ex.nodes[b].depth || a - b)
  if (bad.length === 0) return { ok: true, ex, trace: [] }
  return { ok: false, ex, trace: traceTo(ex, bad[0]).map((id) => ex.nodes[id].state) }
}

/** Run one check on one design, as TLC would. */
export function runCheck(design: Design, check: Check) {
  const spec = splitSpec(design)
  const kind = CHECKS.find((c) => c.value === check)!.kind
  if (kind === 'invariant') {
    const r = checkInvariantBfs(spec, (s) => holds(design, check, s))
    return { kind, ok: r.ok, found: r.found, queue: r.queue, generated: r.generated, trace: r.trace }
  }
  const r = checkEventuallyAlways(design, check)
  return {
    kind,
    ok: r.ok,
    found: r.ex.nodes.length,
    queue: 0,
    generated: r.ex.generated,
    trace: r.trace,
  }
}

export type ScheduleStep = { label: string; proc: number }

/** The steps (process and label) that take a run of states to the next state, one by one. */
export function scheduleOf(design: Design, trace: SbState[]): ScheduleStep[] {
  const spec = splitSpec(design)
  const steps: ScheduleStep[] = []
  for (let i = 1; i < trace.length; i++) {
    const key = spec.key(trace[i])
    const a = spec.next(trace[i - 1]).find((x) => spec.key(x.next) === key)
    if (!a) throw new Error(`no step from state ${i - 1} to ${i}`)
    steps.push({ label: a.label, proc: a.proc })
  }
  return steps
}

/**
 * Run the same steps (by process and label) on a design. Returns the states
 * reached; stops early if a step is not enabled there.
 */
export function replay(design: Design, steps: ScheduleStep[]): SbState[] {
  const spec = splitSpec(design)
  const out: SbState[] = [spec.init[0]]
  for (const st of steps) {
    const a = spec.next(out[out.length - 1]).find((x) => x.label === st.label && x.proc === st.proc)
    if (!a) break
    out.push(a.next)
  }
  return out
}
