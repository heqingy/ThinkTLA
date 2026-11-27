// A tiny explicit-state model checker: the same breadth-first search TLC does,
// small enough to run in the browser and animate.

export type Action<S> = {
  /** Label of the step, e.g. "read". */
  label: string
  /** Which process takes the step (1-based, like PlusCal's `self`). */
  proc: number
  next: S
}

export type Spec<S> = {
  init: S[]
  /** Every step any process can take from `s`. */
  next: (s: S) => Action<S>[]
  key: (s: S) => string
  /** A state with no enabled steps that is an intended end, not a deadlock. */
  isTerminal: (s: S) => boolean
}

export type Node<S> = {
  id: number
  key: string
  state: S
  depth: number
  /** BFS parent; -1 for initial states. */
  parent: number
  /** The step that first reached this node (for traces). */
  via: { label: string; proc: number } | null
}

export type Edge = { from: number; to: number; label: string; proc: number }

export type Exploration<S> = {
  nodes: Node<S>[]
  edges: Edge[]
  /** Node ids in the order the search took them off the queue. */
  order: number[]
  /** How many successor states were computed, duplicates included (TLC's "states generated"). */
  generated: number
  /** Number of initial states. */
  initCount: number
  /** succ[id]: states generated when expanding node id (what TLC adds to "generated"). */
  succ: number[]
  terminals: number[]
  deadlocks: number[]
}

export function explore<S>(spec: Spec<S>, limit = 50_000): Exploration<S> {
  const nodes: Node<S>[] = []
  const edges: Edge[] = []
  const order: number[] = []
  const ids = new Map<string, number>()
  const queue: number[] = []
  let generated = 0

  const add = (state: S, depth: number, parent: number, via: Node<S>['via']) => {
    const key = spec.key(state)
    const seen = ids.get(key)
    if (seen !== undefined) return { id: seen, fresh: false }
    const id = nodes.length
    nodes.push({ id, key, state, depth, parent, via })
    ids.set(key, id)
    queue.push(id)
    return { id, fresh: true }
  }

  for (const s of spec.init) {
    generated++
    add(s, 0, -1, null)
  }

  const terminals: number[] = []
  const deadlocks: number[] = []
  const succ: number[] = []
  let head = 0
  while (head < queue.length && nodes.length < limit) {
    const id = queue[head++]
    order.push(id)
    const node = nodes[id]
    const actions = spec.next(node.state)
    succ[id] = actions.length
    if (actions.length === 0) {
      if (spec.isTerminal(node.state)) {
        terminals.push(id)
        // PlusCal adds a `Terminating` action that stutters once every process
        // is Done; TLC counts that step as a generated state.
        generated++
        succ[id] = 1
      } else deadlocks.push(id)
    }
    for (const a of actions) {
      generated++
      const { id: to } = add(a.next, node.depth + 1, id, { label: a.label, proc: a.proc })
      edges.push({ from: id, to, label: a.label, proc: a.proc })
    }
  }

  return { nodes, edges, order, generated, initCount: spec.init.length, succ, terminals, deadlocks }
}

/** The path of node ids from an initial state to `id`, following BFS parents (shortest path). */
export function traceTo<S>(ex: Exploration<S>, id: number): number[] {
  const path: number[] = []
  for (let cur = id; cur !== -1; cur = ex.nodes[cur].parent) path.push(cur)
  return path.reverse()
}
