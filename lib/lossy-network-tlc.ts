// Reads TLC's output for the lossy-network specs (lossy-network-sources.ts) into data
// the run widget can animate and the tests can check against the browser model: the
// verdict, the counterexample state by state, where a liveness counterexample loops,
// and the counts. Every value comes from the output string.

import type { ClientPc, Msg, NetState, TimerPc } from './lossy-network.ts'

export type TlcStep = {
  /** TLC's state number, from 1. */
  n: number
  /** The step that reached this state, e.g. "Send(1)", "Serve"; "Initial predicate" for state 1. */
  action: string
  state: NetState
  /** pc as TLC printed it, for every process. */
  pc: Record<number, string>
}

export type TlcNetRun = {
  /** null when TLC found no error. */
  error: { kind: 'Invariant' | 'Temporal property'; name: string } | null
  steps: TlcStep[]
  /**
   * How a liveness counterexample goes on forever: `back` is the state number it
   * returns to (with `backAction` the step that gets there); `stutter` means the
   * last state repeats.
   */
  loop: { back: number; backAction: string } | { stutter: true } | null
  generated: number
  distinct: number
  left: number
  depth: number
}

/** "{[type |-> "req", id |-> 1], [type |-> "reply", id |-> 2]}" -> messages, in TLC's order. */
export function tlaMsgs(v: string): Msg[] {
  return [...v.matchAll(/\[type \|-> "(req|reply)", id \|-> (\d+)\]/g)].map((m) => ({
    type: m[1] as Msg['type'],
    id: Number(m[2]),
  }))
}

/** "<<2, 0>>" -> [2, 0]. */
export function tlaTuple(v: string): number[] {
  const inner = v.replace(/^<<\s*/, '').replace(/\s*>>$/, '')
  return inner ? inner.split(',').map((x) => Number(x.trim())) : []
}

/** "{1, 2}" -> [1, 2]. */
export function tlaInts(v: string): number[] {
  const inner = v.replace(/^\{\s*/, '').replace(/\s*\}$/, '')
  return inner ? inner.split(',').map((x) => Number(x.trim())) : []
}

/** "( 0 :> "Serve" @@ 1 :> "Send" @@ ... )" -> { 0: "Serve", 1: "Send", ... }. */
export function tlaPcFn(v: string): Record<number, string> {
  const out: Record<number, string> = {}
  for (const m of v.matchAll(/(\d+) :> "(\w+)"/g)) out[Number(m[1])] = m[2]
  return out
}

function toState(vars: Record<string, string>): { state: NetState; pc: Record<number, string> } {
  const pc = tlaPcFn(vars.pc ?? '')
  return {
    pc,
    state: {
      counter: Number(vars.counter),
      applied: tlaTuple(vars.applied ?? '<<0, 0>>') as [number, number],
      msgs: tlaMsgs(vars.msgs ?? '{}'),
      seen: vars.seen === undefined ? [] : tlaInts(vars.seen),
      client: [pc[1] as ClientPc, pc[2] as ClientPc],
      timer: [pc[11] as TimerPc, pc[12] as TimerPc],
    },
  }
}

const COUNTS = /^(\d+) states generated, (\d+) distinct states found, (\d+) states left on queue\.$/

export function parseNetRun(text: string): TlcNetRun {
  let error: TlcNetRun['error'] = null
  let loop: TlcNetRun['loop'] = null
  const raw: { n: number; action: string; vars: Record<string, string> }[] = []
  let generated = NaN
  let distinct = NaN
  let left = NaN
  let depth = NaN
  let lastVar: string | null = null
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trimEnd()
    let m: RegExpMatchArray | null
    if ((m = line.match(/^Error: Invariant (\S+) is violated\.$/))) {
      error = { kind: 'Invariant', name: m[1] }
    } else if ((m = line.match(/^Error: Temporal property (\S+) was violated\.$/))) {
      error = { kind: 'Temporal property', name: m[1] }
    } else if ((m = line.match(/^State (\d+): Stuttering$/))) {
      loop = { stutter: true }
      lastVar = null
    } else if ((m = line.match(/^Back to state (\d+): <(\S+)/))) {
      loop = { back: Number(m[1]), backAction: m[2] }
      lastVar = null
    } else if ((m = line.match(/^State (\d+): <(.+?)(?: line \d+, col \d+ to line \d+, col \d+ of module \w+)?>$/))) {
      raw.push({ n: Number(m[1]), action: m[2], vars: {} })
      lastVar = null
    } else if ((m = line.match(/^\/\\ (\w+) = (.*)$/)) && raw.length) {
      raw[raw.length - 1].vars[m[1]] = m[2]
      lastVar = m[1]
    } else if ((m = line.match(COUNTS))) {
      generated = Number(m[1])
      distinct = Number(m[2])
      left = Number(m[3])
    } else if ((m = line.match(/^The depth of the complete state graph search is (\d+)\.$/))) {
      depth = Number(m[1])
    } else if (lastVar && raw.length && /^\s+\S/.test(rawLine)) {
      // A value TLC wrapped onto more lines (the pc function) continues the variable before it.
      const s = raw[raw.length - 1]
      s.vars[lastVar] = `${s.vars[lastVar]} ${line.trim()}`
    }
  }
  const steps = raw.map((r) => ({ n: r.n, action: r.action, ...toState(r.vars) }))
  return { error, steps, loop, generated, distinct, left, depth }
}

/** The process that took a step, from TLC's action name. */
export function procOf(action: string): number | null {
  const m = action.match(/^(Send|Wait|Tick)\((\d+)\)$/)
  if (m) return Number(m[2])
  if (action === 'Serve') return 0
  if (action === 'Lose') return 99
  return null
}
