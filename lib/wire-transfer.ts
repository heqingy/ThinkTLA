// The wire-transfer example: Alice has 2, Bob has 0, and two transfers each send
// Alice's money to Bob. Each transfer picks an amount from 1..2 (a `with`), checks
// that Alice can pay it, withdraws from Alice, and deposits into Bob.
//
//   split  : check and withdraw are two steps (the spec in public/specs/WireTransfer.tla)
//   atomic : check and withdraw are one step  (public/specs/WireTransferFixed.tla)
//
// The browser model below has the same steps, labels, and variables as the
// translated PlusCal, so the state counts match TLC 1.8.0 (see the test file).

import { explore, traceTo, type Action, type Exploration, type Spec } from './checker.ts'

export const ACCOUNTS = ['alice', 'bob'] as const
export const AMOUNTS = [1, 2] as const
/** The money in the system at the start (Alice's 2). */
export const TOTAL = 2

export type WireVariant = 'split' | 'atomic'

/** Program counter values. `CheckAndWithdraw` exists only in the atomic variant. */
export type Pc = 'Start' | 'Check' | 'Withdraw' | 'CheckAndWithdraw' | 'Deposit' | 'Done'

/** Index 0 is transfer 1 (process 1), index 1 is transfer 2 (process 2). */
export type WireState = {
  alice: number
  bob: number
  /** amount[t]: 0 until the transfer's `with` picks one. */
  amount: [number, number]
  /** ok[t]: whether the transfer's balance check passed. */
  ok: [boolean, boolean]
  pc: [Pc, Pc]
}

const NEXT: Record<WireVariant, Partial<Record<Pc, Pc>>> = {
  split: { Start: 'Check', Check: 'Withdraw', Withdraw: 'Deposit', Deposit: 'Done' },
  atomic: { Start: 'CheckAndWithdraw', CheckAndWithdraw: 'Deposit', Deposit: 'Done' },
}

/** The labels a process goes through, in order (for the widgets). */
export const STEP_LABELS: Record<WireVariant, Pc[]> = {
  split: ['Start', 'Check', 'Withdraw', 'Deposit'],
  atomic: ['Start', 'CheckAndWithdraw', 'Deposit'],
}

export function initState(): WireState {
  return { alice: 2, bob: 0, amount: [0, 0], ok: [false, false], pc: ['Start', 'Start'] }
}

function stepsOf(s: WireState, i: number, variant: WireVariant): Action<WireState>[] {
  const proc = i + 1
  const pc = s.pc[i]
  const after = (label: Pc): Pc => NEXT[variant][label] ?? 'Done'
  const withPc = (next: Pc, patch: Partial<WireState>): WireState => {
    const pcs = [...s.pc] as [Pc, Pc]
    pcs[i] = next
    return { ...s, ...patch, pc: pcs }
  }
  const setAt = <T>(arr: [T, T], v: T): [T, T] => {
    const out = [...arr] as [T, T]
    out[i] = v
    return out
  }
  switch (pc) {
    case 'Start':
      // `with amount \in 1..2`: one successor per amount.
      return AMOUNTS.map((a) => ({
        label: 'Start',
        proc,
        next: withPc(after('Start'), { amount: setAt(s.amount, a) }),
      }))
    case 'Check':
      return [
        {
          label: 'Check',
          proc,
          next: withPc(after('Check'), { ok: setAt(s.ok, s.alice >= s.amount[i]) }),
        },
      ]
    case 'Withdraw':
      // Split: the check's result is only used here, so Alice may have changed since.
      return [
        {
          label: 'Withdraw',
          proc,
          next: withPc(after('Withdraw'), {
            alice: s.ok[i] ? s.alice - s.amount[i] : s.alice,
          }),
        },
      ]
    case 'CheckAndWithdraw': {
      // Atomic: the check and the withdrawal read and write in the same step.
      const ok = s.alice >= s.amount[i]
      return [
        {
          label: 'CheckAndWithdraw',
          proc,
          next: withPc(after('CheckAndWithdraw'), {
            ok: setAt(s.ok, ok),
            alice: ok ? s.alice - s.amount[i] : s.alice,
          }),
        },
      ]
    }
    case 'Deposit':
      return [
        {
          label: 'Deposit',
          proc,
          next: withPc(after('Deposit'), { bob: s.ok[i] ? s.bob + s.amount[i] : s.bob }),
        },
      ]
    default:
      return []
  }
}

export function wireSpec(variant: WireVariant): Spec<WireState> {
  return {
    init: [initState()],
    next: (s) => [0, 1].flatMap((i) => stepsOf(s, i, variant)),
    key: (s) => `${s.alice},${s.bob}|${s.amount.join(',')}|${s.ok.join(',')}|${s.pc.join(',')}`,
    isTerminal: (s) => s.pc.every((p) => p === 'Done'),
  }
}

export const noOverdrafts = (s: WireState) => ACCOUNTS.every((a) => s[a] >= 0)
export const moneyConserved = (s: WireState) => s.alice + s.bob === TOTAL

/** Money withdrawn by a transfer that has not deposited yet (pc Deposit, check passed). */
export const inFlight = (s: WireState) =>
  [0, 1].reduce((sum, i) => sum + (s.pc[i] === 'Deposit' && s.ok[i] ? s.amount[i] : 0), 0)
export const moneyWithInFlight = (s: WireState) => s.alice + s.bob + inFlight(s) === TOTAL

export type InvariantId = 'NoOverdrafts' | 'MoneyConserved' | 'MoneyConservedWithInFlight'
export const INVARIANTS: Record<InvariantId, (s: WireState) => boolean> = {
  NoOverdrafts: noOverdrafts,
  MoneyConserved: moneyConserved,
  MoneyConservedWithInFlight: moneyWithInFlight,
}

/**
 * The same search TLC runs for an invariant: each new state is checked as it is
 * found, and the search stops at the first one that breaks it. Returns TLC's
 * three counters at that moment, and the shortest path to the bad state.
 */
export function invariantRun<S>(spec: Spec<S>, inv: (s: S) => boolean) {
  let generated = 0
  const ids = new Map<string, number>()
  const states: S[] = []
  const parent: number[] = []
  const queue: number[] = []
  let bad = -1

  // Returns the id of a state seen for the first time, or -1 if it was seen before.
  const visit = (s: S, par: number): number => {
    const key = spec.key(s)
    if (ids.has(key)) return -1
    const id = states.length
    ids.set(key, id)
    states.push(s)
    parent.push(par)
    queue.push(id)
    return id
  }

  for (const s of spec.init) {
    generated++
    const id = visit(s, -1)
    if (id >= 0 && !inv(s)) {
      bad = id
      break
    }
  }
  let head = 0
  while (bad < 0 && head < queue.length) {
    const id = queue[head++]
    const actions = spec.next(states[id])
    // Like explore(): PlusCal's Terminating step is one more generated state at a final state.
    if (actions.length === 0 && spec.isTerminal(states[id])) generated++
    for (const a of actions) {
      generated++
      const fresh = visit(a.next, id)
      if (fresh >= 0 && !inv(a.next)) {
        bad = fresh
        break
      }
    }
  }

  const path: number[] = []
  if (bad >= 0) for (let v = bad; v !== -1; v = parent[v]) path.push(v)
  path.reverse()
  return {
    violated: bad >= 0,
    generated,
    distinct: states.length,
    // TLC does not count the state that broke the invariant as queued.
    left: queue.length - head - (bad >= 0 ? 1 : 0),
    /** Node ids from the initial state to the bad one (empty if the invariant holds). */
    trace: path,
    states,
  }
}

/** The full state graph, for drawing, with the shortest counterexample for an invariant. */
export function wireGraph(variant: WireVariant, inv?: InvariantId) {
  const ex = explore(wireSpec(variant))
  if (!inv) return { ex, bad: [] as number[], trace: [] as number[] }
  const check = INVARIANTS[inv]
  const bad = ex.nodes.filter((n) => !check(n.state)).map((n) => n.id)
  const first = bad.length ? Math.min(...bad) : -1
  return { ex, bad, trace: first >= 0 ? traceTo(ex, first) : [] }
}

/**
 * Check <>[](money is conserved) under weak fairness (`fair process`). Every fair
 * behavior runs each transfer to Done and then stutters, so the property holds
 * exactly when every terminal state conserves money. (With no fairness a transfer
 * can stop after withdrawing and never deposit, so the property fails.)
 */
export function checkEventuallyConserved(ex: Exploration<WireState>) {
  const badTerminals = ex.terminals.filter((id) => !moneyConserved(ex.nodes[id].state))
  return { ok: badTerminals.length === 0 && ex.deadlocks.length === 0, badTerminals }
}
