// Checking "eventually P" (<>P) on an explored state graph, under fairness.
//
// A behavior breaks <>P if it never reaches a P-state. Every behavior ends up
// circling forever inside some set of states C (a single state counts: it can
// stutter). So <>P fails exactly when there is a set C of non-P states, reachable
// from the start through non-P states, that a *fair* behavior could stay in
// forever. For a behavior that keeps visiting every state of C and keeps taking
// every step inside C, process p is treated fairly when:
//
//   none   : always (nothing has to happen)
//   weak   : p is disabled somewhere in C, or p takes a step inside C
//            (WF: if p stays enabled, it eventually moves)
//   strong : p is disabled everywhere in C, or p takes a step inside C
//            (SF: if p is enabled again and again, it eventually moves)

import type { Exploration } from './checker.ts'

export type Fairness = 'none' | 'weak' | 'strong'

export type Lasso = {
  ok: boolean
  /** Node ids from an initial state to the first state of the loop (inclusive). */
  prefix: number[]
  /** The states the behavior circles through forever, starting at the end of prefix. */
  loop: number[]
  /** The loop is a single state repeating (stuttering) rather than a cycle of steps. */
  stutter: boolean
}

export function checkEventually<S>(
  ex: Exploration<S>,
  goal: (s: S) => boolean,
  fairness: Fairness,
  procs: number[],
): Lasso {
  const bad = (id: number) => !goal(ex.nodes[id].state)
  const outs: { to: number; proc: number }[][] = ex.nodes.map(() => [])
  for (const e of ex.edges) outs[e.from].push({ to: e.to, proc: e.proc })
  const enabled = outs.map((es) => new Set(es.map((e) => e.proc)))

  // Non-P states reachable without passing through a P-state, with BFS parents.
  const parent = new Map<number, number>()
  const queue: number[] = []
  for (const nd of ex.nodes) if (nd.parent < 0 && bad(nd.id)) {
    parent.set(nd.id, -1)
    queue.push(nd.id)
  }
  for (let h = 0; h < queue.length; h++) {
    for (const e of outs[queue[h]]) {
      if (!parent.has(e.to) && bad(e.to)) {
        parent.set(e.to, queue[h])
        queue.push(e.to)
      }
    }
  }
  const region = queue

  const fair = (C: Set<number>) => {
    if (fairness === 'none') return true
    return procs.every((p) => {
      const taken = [...C].some((v) => outs[v].some((e) => e.proc === p && C.has(e.to)))
      if (taken) return true
      const all = [...C].every((v) => enabled[v].has(p))
      const some = [...C].some((v) => enabled[v].has(p))
      return fairness === 'weak' ? !all : !some
    })
  }

  const connected = (C: Set<number>) => {
    const [start] = C
    const reach = (fwd: boolean) => {
      const seen = new Set([start])
      const st = [start]
      while (st.length) {
        const v = st.pop()!
        const next = fwd
          ? outs[v].map((e) => e.to)
          : [...C].filter((u) => outs[u].some((e) => e.to === v))
        for (const u of next) if (C.has(u) && !seen.has(u)) {
          seen.add(u)
          st.push(u)
        }
      }
      return seen.size === C.size
    }
    return reach(true) && reach(false)
  }

  // Candidate sets: every single state (it can stutter), and every strongly
  // connected set of two or more states. Graphs here are tiny, so brute force.
  const singles = region.map((v) => new Set([v]))
  const cycles: Set<number>[] = []
  if (region.length <= 14) {
    for (let mask = 1; mask < 1 << region.length; mask++) {
      const C = new Set(region.filter((_, i) => mask & (1 << i)))
      if (C.size >= 2 && connected(C)) cycles.push(C)
    }
  }
  const depth = (C: Set<number>) => Math.min(...[...C].map((v) => ex.nodes[v].depth))
  cycles.sort((a, b) => depth(a) - depth(b) || a.size - b.size)
  // With no fairness the simplest story is "the system just stops", so prefer
  // stuttering; otherwise prefer a real cycle. Among stutters, prefer one where
  // something ran first, like TLC's counterexamples.
  const stutters = [...singles.filter((C) => depth(C) > 0), ...singles.filter((C) => depth(C) === 0)]
  const order = fairness === 'none' ? [...stutters, ...cycles] : [...cycles, ...stutters]
  const C = order.find(fair)
  if (!C) return { ok: true, prefix: [], loop: [], stutter: false }

  // Enter C at its shallowest state, then walk a cycle that visits all of C.
  const entry = [...C].sort((a, b) => ex.nodes[a].depth - ex.nodes[b].depth)[0]
  const prefix: number[] = []
  for (let v = entry; v !== -1; v = parent.get(v)!) prefix.push(v)
  prefix.reverse()
  if (C.size === 1) return { ok: false, prefix, loop: [entry], stutter: true }

  // Shortest path inside C between two different states of C.
  const path = (from: number, to: number) => {
    const prev = new Map<number, number>([[from, -1]])
    const q = [from]
    for (let h = 0; h < q.length && !prev.has(to); h++) {
      for (const e of outs[q[h]]) if (C.has(e.to) && !prev.has(e.to)) {
        prev.set(e.to, q[h])
        q.push(e.to)
      }
    }
    const p: number[] = []
    for (let v = to; v !== -1; v = prev.get(v)!) p.push(v)
    return p.reverse()
  }
  const loop = [entry]
  const rest = [...C].filter((v) => v !== entry)
  let cur = entry
  for (const v of rest) {
    if (loop.includes(v)) continue
    const seg = path(cur, v).slice(1)
    loop.push(...seg)
    cur = v
  }
  // Close the loop back to the entry; the return path's last state is the entry itself.
  const back = path(cur, entry).slice(1, -1)
  loop.push(...back)
  return { ok: false, prefix, loop, stutter: false }
}
