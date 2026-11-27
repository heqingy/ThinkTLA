import { groups, type CounterState, type Cuts } from '../lib/counter.ts'
import type { FlagsState, Variant } from '../lib/flags.ts'
import { bothRan } from '../lib/flags.ts'
import type { Cell, View } from './StateGraph.tsx'

const tla = (v: unknown): string =>
  Array.isArray(v) ? `<<${v.map(tla).join(', ')}>>` : typeof v === 'string' ? `"${v}"` : String(v)

/** The counter: temp[1] | counter | temp[2], with a dot per finished step under each thread. */
export function counterView(n: number, cuts: Cuts): View<CounterState> {
  const labels = groups(cuts).map((g) => g.label)
  const progress = (s: CounterState) => s.pc.map((p) => (p === 'Done' ? labels.length : labels.indexOf(p)))
  return {
    n,
    sortKey: progress,
    cells: (s) => {
      const pr = progress(s)
      const thread = (p: number): Cell => ({ text: String(s.temp[p - 1]), proc: p, dots: [pr[p - 1], labels.length] })
      const shared: Cell = { text: String(s.counter), shared: true }
      return n === 1 ? [thread(1), shared] : [thread(1), shared, thread(2)]
    },
    good: (s) => s.counter === n,
    describe: (s) => `counter = ${s.counter}, temp = ${tla(s.temp)}, pc = ${tla(s.pc)}`,
  }
}

const flag = (b: boolean) => (b ? '✓' : '–')

/** The flags: has_run[1] | lock | has_run[2], with each thread's pc underneath. */
export function flagsView(variant: Variant): View<FlagsState> {
  return {
    n: 2,
    sortKey: (s) => [s.hasRun[0] ? 1 : 0, s.hasRun[1] ? 0 : 1, s.lock],
    cells: (s) => {
      const t1: Cell = { text: flag(s.hasRun[0]), proc: 1, sub: s.pc[0] }
      const t2: Cell = { text: flag(s.hasRun[1]), proc: 2, sub: s.pc[1] }
      if (variant === 'simple') return [t1, t2]
      return [t1, { text: s.lock ? '1' : '–', shared: true, sub: 'lock' }, t2]
    },
    good: bothRan,
    describe: (s) =>
      `has_run = <<${s.hasRun.map((b) => (b ? 'TRUE' : 'FALSE')).join(', ')}>>${
        variant === 'lock' ? `, lock = ${s.lock}` : ''
      }, pc = ${tla(s.pc)}`,
  }
}
