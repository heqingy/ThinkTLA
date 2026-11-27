// The shared counter, as a PlusCal-style spec:
//
//   fair+ process t \in 1..N
//   begin
//     read:  temp[self] := counter;
//     add:   temp[self] := temp[self] + 1;
//     write: counter := temp[self];
//   end process;
//
// `atomic` groups decide where the labels go. Each group runs as one indivisible step.

import { explore, traceTo, type Exploration, type Spec } from './checker.ts'

export const STEPS = ['read', 'add', 'write'] as const
export type Step = (typeof STEPS)[number]

export const STEP_CODE: Record<Step, string> = {
  read: 'temp[self] := counter;',
  add: 'temp[self] := temp[self] + 1;',
  write: 'counter := temp[self];',
}

export type CounterState = {
  counter: number
  /** temp[t] for t in 1..N, stored 0-based. */
  temp: number[]
  /** pc[t]: the label process t runs next, or "Done". */
  pc: string[]
}

/**
 * Where the labels are. `cuts[i]` says whether there is a label boundary
 * between STEPS[i] and STEPS[i + 1]. The buggy version is [true, true];
 * the fix is [false, false].
 */
export type Cuts = [boolean, boolean]

export const SPLIT: Cuts = [true, true]
export const ATOMIC: Cuts = [false, false]

export type Group = { label: string; steps: Step[] }

export function groups(cuts: Cuts): Group[] {
  const out: Step[][] = [[STEPS[0]]]
  for (let i = 1; i < STEPS.length; i++) {
    if (cuts[i - 1]) out.push([STEPS[i]])
    else out[out.length - 1].push(STEPS[i])
  }
  return out.map((steps) => ({
    label: steps.length === STEPS.length ? 'atomicAdd' : steps[0],
    steps,
  }))
}

function run(s: CounterState, self: number, step: Step): CounterState {
  const temp = s.temp.slice()
  let counter = s.counter
  const i = self - 1
  if (step === 'read') temp[i] = counter
  else if (step === 'add') temp[i] = temp[i] + 1
  else counter = temp[i]
  return { counter, temp, pc: s.pc }
}

export function initState(n: number, cuts: Cuts = SPLIT): CounterState {
  const first = groups(cuts)[0].label
  return { counter: 0, temp: Array(n).fill(0), pc: Array(n).fill(first) }
}

/** Run process `self`'s next labeled step. Returns null if it is already Done. */
export function stepProc(s: CounterState, self: number, cuts: Cuts = SPLIT): CounterState | null {
  const gs = groups(cuts)
  const at = gs.findIndex((g) => g.label === s.pc[self - 1])
  if (at < 0) return null
  let next = s
  for (const step of gs[at].steps) next = run(next, self, step)
  const pc = s.pc.slice()
  pc[self - 1] = at + 1 < gs.length ? gs[at + 1].label : 'Done'
  return { ...next, pc }
}

export function counterSpec(n: number, cuts: Cuts = SPLIT): Spec<CounterState> {
  return {
    init: [initState(n, cuts)],
    next: (s) => {
      const out = []
      for (let self = 1; self <= n; self++) {
        const label = s.pc[self - 1]
        const next = stepProc(s, self, cuts)
        if (next) out.push({ label, proc: self, next })
      }
      return out
    },
    key: (s) => `${s.counter}|${s.temp.join(',')}|${s.pc.join(',')}`,
    isTerminal: (s) => s.pc.every((p) => p === 'Done'),
  }
}

export type Verdict = {
  ok: boolean
  /** Node ids from the initial state to the violation. */
  trace: number[]
  /** The trace ends by repeating its last state forever. */
  stutters: boolean
  /** Which node violated the property, if any. */
  bad: number | null
  /** Terminal node ids that violate the property. */
  badTerminals: number[]
}

/**
 * Check CounterIsEventuallyAlwaysN == <>[](counter = N).
 *
 * Every behavior of this spec is finite and then stutters forever. With fairness
 * (`fair+ process`), a behavior only stops once every process is Done, so the
 * property fails exactly when some final state has counter /= N. Without
 * fairness, a behavior may stop anywhere, so any reachable state with
 * counter /= N is a counterexample.
 */
export function checkEventuallyAlwaysN(
  ex: Exploration<CounterState>,
  n: number,
  fair = true,
): Verdict {
  const good = (id: number) => ex.nodes[id].state.counter === n
  const badTerminals = ex.terminals.filter((id) => !good(id))
  // Without fairness, prefer a counterexample where something ran before the
  // system stopped, like the one TLC reports; the initial state also works.
  const bad = fair
    ? [...ex.deadlocks, ...ex.terminals].sort((a, b) => a - b).find((id) => !good(id))
    : (ex.order.find((id) => !good(id) && ex.nodes[id].depth > 0) ??
      ex.order.find((id) => !good(id)))
  if (bad === undefined) {
    return { ok: true, trace: [], stutters: false, bad: null, badTerminals }
  }
  return { ok: false, trace: traceTo(ex, bad), stutters: true, bad, badTerminals }
}

export function checkCounter(n: number, cuts: Cuts = SPLIT, fair = true) {
  const ex = explore(counterSpec(n, cuts))
  return { ex, verdict: checkEventuallyAlwaysN(ex, n, fair) }
}

/** Every interleaving of N processes' labeled steps, as sequences of process ids. */
export function allSchedules(n: number, cuts: Cuts = SPLIT): number[][] {
  const per = groups(cuts).length
  const left = Array(n).fill(per)
  const out: number[][] = []
  const cur: number[] = []
  const rec = () => {
    if (cur.length === n * per) {
      out.push(cur.slice())
      return
    }
    for (let p = 1; p <= n; p++) {
      if (left[p - 1] === 0) continue
      left[p - 1]--
      cur.push(p)
      rec()
      cur.pop()
      left[p - 1]++
    }
  }
  rec()
  return out
}

/** Replay a schedule of process ids and return every state along the way. */
export function replay(n: number, schedule: number[], cuts: Cuts = SPLIT): CounterState[] {
  const states = [initState(n, cuts)]
  for (const p of schedule) {
    const next = stepProc(states[states.length - 1], p, cuts)
    if (!next) break
    states.push(next)
  }
  return states
}

/**
 * A rough model of a real scheduler: a thread usually keeps the CPU for its
 * whole read-add-write, and only sometimes gets preempted in the middle.
 * `preempt` is the chance of switching threads after any single step.
 */
export function realisticSchedule(n: number, preempt: number, rand = Math.random): number[] {
  const per = STEPS.length
  const left = Array(n).fill(per)
  const out: number[] = []
  const live = () => left.map((l, i) => (l > 0 ? i + 1 : 0)).filter(Boolean)
  let cur = live()[Math.floor(rand() * n)]
  while (out.length < n * per) {
    const others = live().filter((p) => p !== cur)
    const mustSwitch = left[cur - 1] === 0
    if (others.length && (mustSwitch || rand() < preempt)) {
      cur = others[Math.floor(rand() * others.length)]
    }
    out.push(cur)
    left[cur - 1]--
  }
  return out
}

/**
 * The PlusCal statements for one label. PlusCal forbids assigning the same
 * variable twice in one step ("Missing label"), so a label that does both
 * read and add assigns `temp[self] := counter + 1` once.
 */
export function groupLines(g: Group): string[] {
  const has = (s: Step) => g.steps.includes(s)
  const lines: string[] = []
  if (has('read') && has('add')) lines.push('temp[self] := counter + 1;')
  else if (has('read')) lines.push(STEP_CODE.read)
  else if (has('add')) lines.push(STEP_CODE.add)
  if (has('write')) lines.push(STEP_CODE.write)
  return lines
}

export type Source = {
  code: string
  /** 1-based line of each label, plus "Done" at `end process;`. */
  labelLine: Record<string, number>
}

export function pluscalSource(cuts: Cuts = SPLIT, fair = true, compact = false): Source {
  // compact: just the variables and the process, for widgets that show the code next to state.
  const lines = compact
    ? ['variables counter = 0, temp = [t \\in 1..N |-> 0];', '', `${fair ? 'fair+ ' : ''}process t \\in 1..N`, 'begin']
    : [
        'variables',
        '    counter = 0,',
        '    temp = [t \\in 1..N |-> 0];',
        '',
        'define',
        '  Processes == 1..N',
        '  CounterIsEventuallyAlwaysN == <>[](counter = N)',
        'end define;',
        '',
        `${fair ? 'fair+ ' : ''}process t \\in Processes`,
        'begin',
      ]
  const labelLine: Record<string, number> = {}
  for (const g of groups(cuts)) {
    labelLine[g.label] = lines.length + 1
    lines.push(`  ${g.label}:`)
    for (const l of groupLines(g)) lines.push(`    ${l}`)
  }
  labelLine.Done = lines.length + 1
  lines.push('end process;')
  return { code: lines.join('\n'), labelLine }
}
