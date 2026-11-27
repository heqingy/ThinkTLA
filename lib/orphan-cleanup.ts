// The orphan collector, one group, one container, one machine, two replicas.
// This is the same system as public/specs/OrphanCleanup.tla, step for step: each
// PlusCal label is one action, the disjuncts come in TLC's order, and a failing
// assert stops the search the way TLC does.
//
// Abstraction choices (see the chapter):
// - one group, one container on one machine, one machine per container
// - two replicas; the group's ownership can move from replica 1 to 2 once
// - a fencing token: `epoch` goes up on every ownership move
// - time is ticks; a scan's snapshot may be at most MaxAge ticks old
// - a machine younger than Grace ticks is skipped (the grace period)

import { traceTo, type Exploration, type Node, type Edge } from './checker.ts'

export type Rec = 'Absent' | 'Running' | 'Terminated'
export type Pc = 'Snap' | 'ReadM' | 'Decide' | 'ReCtr' | 'ReMach' | 'Kill'

/** One replica's collector: its program counter and the locals of its current scan. */
export type Scan = { pc: Pc; sC: Rec; sM: Rec; sEp: number; cand: boolean; rC: Rec; rM: Rec }

export type OState = {
  owner: 1 | 2
  /** One per ownership move, at most two moves: 1 → 2 → 1. */
  epoch: 1 | 2 | 3
  created: boolean
  /** Ticks since the machine was created, saturating at Grace. */
  age: number
  ctrDB: Rec
  machDB: Rec
  ctrUp: boolean
  machUp: boolean
  /** Replica p (index p-1) is in the middle of a scan, and how many ticks old its snapshot is. */
  scanning: [boolean, boolean]
  snapAge: [number, number]
  scans: [Scan, Scan]
}

export type Fix = 'none' | 'epoch' | 'filter'

export type Design = {
  /** Re-read the records before killing. */
  doubleCheck: boolean
  /** none, the fencing-token check, or fencing the machine reads too. */
  fix: Fix
  /** Ticks a machine is protected after creation (0: no grace period). */
  grace: number
  /** The most ticks a scan's snapshot may be old. */
  maxAge: number
  /** TRUE: the double check reads both records in one step (a consistent read). */
  atomic?: boolean
}

export type Step = { label: string; proc: number; next?: OState; fail?: string; times?: number }

// Process ids for the graph (TLC's process names in brackets):
// collector p → p; health monitor p → 2 + p; environment → 5; clock → 0.
export const PROC = { clock: 0, collector: (p: number) => p, health: (p: number) => 2 + p, env: 5 }

export const INITIAL_SCAN: Scan = { pc: 'Snap', sC: 'Absent', sM: 'Absent', sEp: 1, cand: false, rC: 'Absent', rM: 'Absent' }

export function initState(): OState {
  return {
    owner: 1,
    epoch: 1,
    created: false,
    age: 0,
    ctrDB: 'Absent',
    machDB: 'Absent',
    ctrUp: false,
    machUp: false,
    scanning: [false, false],
    snapAge: [0, 0],
    scans: [INITIAL_SCAN, INITIAL_SCAN],
  }
}

const idx = (p: number) => (p - 1) as 0 | 1

/** Every step enabled in s, in the order TLC's Next lists them. */
export function stepsOf(s: OState, d: Design): Step[] {
  const out: Step[] = []
  const { grace, maxAge } = d

  // Clock: time passes, unless a scan's snapshot is already maxAge ticks old.
  // TLC enumerates the witnesses of the guard's ∃ p ∈ Replicas: scanning[p] ∨ …,
  // so the same successor is generated once per scanning replica, plus once for
  // the grace branch. The counts include those duplicates; the graph keeps one edge.
  const blocked = [1, 2].some((p) => s.scanning[idx(p)] && s.snapAge[idx(p)] === maxAge)
  const anyScan = s.scanning[0] || s.scanning[1]
  const ageing = s.created && s.age < grace
  if (!blocked && (anyScan || ageing)) {
    out.push({
      label: 'Tick',
      proc: PROC.clock,
      times: (s.scanning[0] ? 1 : 0) + (s.scanning[1] ? 1 : 0) + (ageing ? 1 : 0),
      next: {
        ...s,
        snapAge: [
          s.snapAge[0] + (s.scanning[0] ? 1 : 0),
          s.snapAge[1] + (s.scanning[1] ? 1 : 0),
        ],
        age: ageing ? s.age + 1 : s.age,
      },
    })
  }

  // Environment: create the container and machine, move ownership, physical failures.
  if (!s.created)
    out.push({
      label: 'Create',
      proc: PROC.env,
      next: { ...s, created: true, ctrDB: 'Running', machDB: 'Running', ctrUp: true, machUp: true },
    })
  if (s.epoch < 3)
    out.push({ label: 'Move', proc: PROC.env, next: { ...s, owner: s.owner === 1 ? 2 : 1, epoch: (s.epoch + 1) as 2 | 3 } })
  if (s.created && s.ctrUp) out.push({ label: 'CrashCtr', proc: PROC.env, next: { ...s, ctrUp: false } })
  if (s.created && s.machUp)
    out.push({ label: 'MachFail', proc: PROC.env, next: { ...s, machUp: false, ctrUp: false } })

  // Health monitors (only the owner writes): the container, the machine, and zombies.
  for (const p of [1, 2] as const) {
    if (s.owner === p && s.ctrDB === 'Running' && !s.ctrUp)
      out.push({ label: 'CtrHealth', proc: PROC.health(p), next: { ...s, ctrDB: 'Terminated' } })
    if (s.owner === p && s.machDB === 'Running' && !s.machUp)
      out.push({ label: 'MachHealth', proc: PROC.health(p), next: { ...s, machDB: 'Terminated' } })
    if (s.owner === p && s.ctrDB === 'Running' && s.machDB === 'Terminated')
      out.push({ label: 'Zombie', proc: PROC.health(p), next: { ...s, ctrDB: 'Terminated', ctrUp: false } })
  }

  // The orphan collector, one step per label.
  for (const p of [1, 2] as const) out.push(...collectorSteps(s, d, p))
  return out
}

function collectorSteps(s: OState, d: Design, p: 1 | 2): Step[] {
  const sc = s.scans[idx(p)]
  const proc = PROC.collector(p)
  const put = (scan: Scan, patch: Partial<OState> = {}): OState => {
    const scans = [...s.scans] as [Scan, Scan]
    scans[idx(p)] = scan
    return { ...s, ...patch, scans }
  }
  const label = sc.pc
  switch (sc.pc) {
    case 'Snap': {
      if (s.owner !== p) return []
      const scanning = [...s.scanning] as [boolean, boolean]
      scanning[idx(p)] = true
      const snapAge = [...s.snapAge] as [number, number]
      snapAge[idx(p)] = 0
      return [
        {
          label,
          proc,
          next: put({ ...sc, pc: 'ReadM', sC: s.ctrDB, sEp: s.epoch }, { scanning, snapAge }),
        },
      ]
    }
    case 'ReadM': {
      const fenced = d.fix === 'filter' && s.owner !== p
      return [{ label, proc, next: put({ ...sc, pc: 'Decide', sM: fenced ? 'Absent' : s.machDB }) }]
    }
    case 'Decide': {
      const cand = sc.sM === 'Running' && sc.sC !== 'Running' && s.age >= d.grace
      return [{ label, proc, next: put({ ...sc, pc: 'ReCtr', cand }) }]
    }
    case 'ReCtr': {
      // The container re-read: only when the double check is on, and only when it is a separate step.
      let rC = sc.rC
      if (sc.cand && d.doubleCheck && !d.atomic) rC = s.owner === p ? s.ctrDB : 'Absent'
      return [{ label, proc, next: put({ ...sc, pc: 'ReMach', rC }) }]
    }
    case 'ReMach': {
      // The machine re-read. With `atomic`, the container is read in this same step.
      let cand = sc.cand
      let rC = sc.rC
      let rM = sc.rM
      if (sc.cand && d.doubleCheck) {
        if (d.atomic) rC = s.owner === p ? s.ctrDB : 'Absent'
        rM = d.fix === 'filter' && s.owner !== p ? 'Absent' : s.machDB
        cand = rM === 'Running' && rC !== 'Running'
      }
      return [{ label, proc, next: put({ ...sc, pc: 'Kill', cand, rC, rM }) }]
    }
    case 'Kill': {
      const kills = sc.cand && !(d.fix === 'epoch' && s.epoch !== sc.sEp)
      const scanning = [...s.scanning] as [boolean, boolean]
      scanning[idx(p)] = false
      const snapAge = [...s.snapAge] as [number, number]
      snapAge[idx(p)] = 0
      if (kills && s.ctrDB !== 'Terminated') {
        // The assert: a machine may only be killed once its container record is terminated.
        return [
          {
            label,
            proc,
            fail: `Assertion failed: the machine is killed, but its container record is ${s.ctrDB}.`,
          },
        ]
      }
      const next = put(INITIAL_SCAN, {
        scanning,
        snapAge,
        ...(kills ? { machUp: false, ctrUp: false } : {}),
      })
      return [{ label, proc, next }]
    }
  }
}

/** The explored graph (same shape as checker.ts) plus where TLC would stop, if it stops. */
export type OrphanRun = {
  ex: Exploration<OState>
  error: { node: number; label: string; proc: number; message: string } | null
  /** States waiting on the queue when the search stopped. */
  left: number
  design: Design
}

export function key(s: OState): string {
  const sc = (x: Scan) => `${x.pc},${x.sC},${x.sM},${x.sEp},${x.cand ? 1 : 0},${x.rC},${x.rM}`
  return [
    s.owner,
    s.epoch,
    s.created ? 1 : 0,
    s.age,
    s.ctrDB,
    s.machDB,
    s.ctrUp ? 1 : 0,
    s.machUp ? 1 : 0,
    s.scanning.map((b) => (b ? 1 : 0)).join(''),
    s.snapAge.join(','),
    sc(s.scans[0]),
    sc(s.scans[1]),
  ].join('|')
}

/**
 * Breadth-first search, the same order and the same counts as TLC: a state is
 * generated for each enabled step, duplicates included, and the search stops
 * at the first failing assert.
 */
export function exploreOrphan(d: Design, limit = 200_000): OrphanRun {
  const nodes: Node<OState>[] = []
  const edges: Edge[] = []
  const order: number[] = []
  const succ: number[] = []
  const ids = new Map<string, number>()
  const queue: number[] = []
  let generated = 0
  let error: OrphanRun['error'] = null

  const add = (state: OState, depth: number, parent: number, via: Node<OState>['via']) => {
    const k = key(state)
    const seen = ids.get(k)
    if (seen !== undefined) return seen
    const id = nodes.length
    nodes.push({ id, key: k, state, depth, parent, via })
    ids.set(k, id)
    queue.push(id)
    return id
  }

  const init = initState()
  generated++
  add(init, 0, -1, null)

  let head = 0
  search: while (head < queue.length && nodes.length < limit) {
    const id = queue[head++]
    order.push(id)
    const node = nodes[id]
    const steps = stepsOf(node.state, d)
    succ[id] = 0
    for (const st of steps) {
      if (st.fail) {
        error = { node: id, label: st.label, proc: st.proc, message: st.fail }
        break search
      }
      for (let copy = 0; copy < (st.times ?? 1); copy++) {
        generated++
        succ[id]++
        const to = add(st.next!, node.depth + 1, id, { label: st.label, proc: st.proc })
        if (copy === 0) edges.push({ from: id, to, label: st.label, proc: st.proc })
      }
    }
  }

  const ex: Exploration<OState> = {
    nodes,
    edges,
    order,
    generated,
    initCount: 1,
    succ,
    terminals: [],
    deadlocks: [],
  }
  return { ex, error, left: queue.length - head, design: d }
}

/** The four leads-to properties the design states, as formulas. */
export const PROPERTIES: { name: string; tla: string; p: (s: OState) => boolean; q: (s: OState) => boolean }[] = [
  {
    name: 'CtrEventuallyTerminated',
    tla: '(created ∧ ¬ctrUp) ⇝ ctrDB = Terminated',
    p: (s) => s.created && !s.ctrUp,
    q: (s) => s.ctrDB === 'Terminated',
  },
  {
    name: 'MachEventuallyTerminated',
    tla: '(created ∧ ¬machUp) ⇝ machDB = Terminated',
    p: (s) => s.created && !s.machUp,
    q: (s) => s.machDB === 'Terminated',
  },
  {
    name: 'OrphanEventuallyKilled',
    tla: '(created ∧ ctrDB = Terminated) ⇝ machDB = Terminated',
    p: (s) => s.created && s.ctrDB === 'Terminated',
    q: (s) => s.machDB === 'Terminated',
  },
  {
    name: 'ZombieEventuallyKilled',
    tla: '(created ∧ machDB = Terminated) ⇝ ctrDB = Terminated',
    p: (s) => s.created && s.machDB === 'Terminated',
    q: (s) => s.ctrDB === 'Terminated',
  },
]

/**
 * Weak fairness for the replica processes (WF_vars(Health(p)), WF_vars(Collector(p)))
 * and, in the spec as shipped, strong fairness for the clock (SF_vars(Clock)).
 */
export type ClockFairness = 'strong' | 'weak'

function fairnessFor(clock: ClockFairness): { proc: number; strong: boolean }[] {
  return [
    { proc: PROC.collector(1), strong: false },
    { proc: PROC.collector(2), strong: false },
    { proc: PROC.health(1), strong: false },
    { proc: PROC.health(2), strong: false },
    { proc: PROC.clock, strong: clock === 'strong' },
  ]
}

/**
 * Does `P ~> Q` hold under the spec's fairness? It fails exactly when some fair
 * behavior reaches a P-state and then stays in not-Q states forever. Searching
 * for such a behavior is a Streett-style search for a fair cycle among the
 * not-Q states reachable from a not-Q P-state.
 */
export function leadsToHolds(
  ex: Exploration<OState>,
  p: (s: OState) => boolean,
  q: (s: OState) => boolean,
  clock: ClockFairness = 'strong',
): boolean {
  const FAIRNESS = fairnessFor(clock)
  const n = ex.nodes.length
  const out: number[][] = Array.from({ length: n }, () => [])
  const enabledProcs: Set<number>[] = Array.from({ length: n }, () => new Set())
  for (const e of ex.edges) {
    out[e.from].push(e.to)
    enabledProcs[e.from].add(e.proc)
  }
  const bad = (v: number) => !q(ex.nodes[v].state)
  // Not-Q states reachable from a not-Q P-state through not-Q states.
  const reach = new Set<number>()
  const stack: number[] = []
  for (const nd of ex.nodes) if (bad(nd.id) && p(nd.state)) {
    reach.add(nd.id)
    stack.push(nd.id)
  }
  while (stack.length) {
    const v = stack.pop()!
    for (const w of out[v]) if (bad(w) && !reach.has(w)) {
      reach.add(w)
      stack.push(w)
    }
  }
  const edgesWithin = (S: Set<number>, proc: number) => ex.edges.some((e) => e.proc === proc && S.has(e.from) && S.has(e.to))

  const sccs = (S: Set<number>): number[][] => {
    // Tarjan's algorithm, iterative.
    const index = new Map<number, number>()
    const low = new Map<number, number>()
    const onStack = new Set<number>()
    const st: number[] = []
    const comps: number[][] = []
    let counter = 0
    for (const root of S) {
      if (index.has(root)) continue
      const work: [number, number][] = [[root, 0]]
      index.set(root, counter)
      low.set(root, counter++)
      st.push(root)
      onStack.add(root)
      while (work.length) {
        const top = work[work.length - 1]
        const [v, i] = top
        const nbrs = out[v].filter((w) => S.has(w))
        if (i < nbrs.length) {
          top[1]++
          const w = nbrs[i]
          if (!index.has(w)) {
            index.set(w, counter)
            low.set(w, counter++)
            st.push(w)
            onStack.add(w)
            work.push([w, 0])
          } else if (onStack.has(w)) {
            low.set(v, Math.min(low.get(v)!, index.get(w)!))
          }
        } else {
          work.pop()
          if (work.length) {
            const u = work[work.length - 1][0]
            low.set(u, Math.min(low.get(u)!, low.get(v)!))
          }
          if (low.get(v) === index.get(v)) {
            const comp: number[] = []
            let w: number
            do {
              w = st.pop()!
              onStack.delete(w)
              comp.push(w)
            } while (w !== v)
            const nontrivial = comp.length > 1 || out[comp[0]].includes(comp[0])
            if (nontrivial) comps.push(comp)
          }
        }
      }
    }
    return comps
  }

  const hasFairCycle = (S: Set<number>): boolean => {
    for (const comp of sccs(S)) {
      const C = new Set(comp)
      let fair = true
      for (const f of FAIRNESS) {
        const en = comp.filter((v) => enabledProcs[v].has(f.proc))
        const taken = edgesWithin(C, f.proc)
        if (taken) continue
        const violated = f.strong ? en.length > 0 : en.length === comp.length
        if (violated) {
          // A fair cycle must avoid the states where this process is enabled.
          const rest = new Set(comp.filter((v) => !enabledProcs[v].has(f.proc)))
          fair = false
          if (hasFairCycle(rest)) return true
          break
        }
      }
      if (fair) return true
    }
    return false
  }

  return !hasFairCycle(reach)
}

/** The shortest path to a node, for the trace (checker.ts traceTo). */
export { traceTo }
