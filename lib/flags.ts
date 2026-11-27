// The fairness example: two threads that each want to set their own flag.
//
//   "simple": each thread just runs  set: has_run[self] := TRUE
//   "lock":   Thread 1 loops forever taking and giving back a lock; Thread 2 can
//             only set its flag while the lock is free.
//
// Property: BothEventuallyRun == <>(\A t \in 1..2: has_run[t])

import { explore, type Action, type Exploration, type Spec } from './checker.ts'
import { checkEventually, type Fairness, type Lasso } from './liveness.ts'

export type Variant = 'simple' | 'lock'

export type FlagsState = {
  hasRun: [boolean, boolean]
  /** 0 = free, 1 = held by Thread 1. */
  lock: 0 | 1
  pc: [string, string]
}

export function flagsSpec(variant: Variant): Spec<FlagsState> {
  const init: FlagsState =
    variant === 'simple'
      ? { hasRun: [false, false], lock: 0, pc: ['set', 'set'] }
      : { hasRun: [false, false], lock: 0, pc: ['take', 'set'] }
  return {
    init: [init],
    next: (s) => {
      const out: Action<FlagsState>[] = []
      const with_ = (p: number, label: string, patch: Partial<FlagsState>) => {
        out.push({ label, proc: p, next: { ...s, ...patch } })
      }
      // Thread 1
      if (variant === 'simple') {
        if (s.pc[0] === 'set') with_(1, 'set', { hasRun: [true, s.hasRun[1]], pc: ['Done', s.pc[1]] })
      } else if (s.pc[0] === 'take' && s.lock === 0) {
        with_(1, 'take', { lock: 1, hasRun: [true, s.hasRun[1]], pc: ['give', s.pc[1]] })
      } else if (s.pc[0] === 'give') {
        with_(1, 'give', { lock: 0, pc: ['take', s.pc[1]] })
      }
      // Thread 2
      if (s.pc[1] === 'set' && (variant === 'simple' || s.lock === 0)) {
        with_(2, 'set', { hasRun: [s.hasRun[0], true], pc: [s.pc[0], 'Done'] })
      }
      return out
    },
    key: (s) => `${s.hasRun.join(',')}|${s.lock}|${s.pc.join(',')}`,
    isTerminal: (s) => s.pc.every((p) => p === 'Done'),
  }
}

export const bothRan = (s: FlagsState) => s.hasRun[0] && s.hasRun[1]

export function checkFlags(variant: Variant, fairness: Fairness): { ex: Exploration<FlagsState>; result: Lasso } {
  const ex = explore(flagsSpec(variant))
  return { ex, result: checkEventually(ex, bothRan, fairness, [1, 2]) }
}

const KEYWORD: Record<Fairness, string> = { none: '', weak: 'fair ', strong: 'fair+ ' }

/** The PlusCal for a variant, with the fairness keyword in front of each process. */
export function flagsSource(variant: Variant, fairness: Fairness): string {
  const f = KEYWORD[fairness]
  if (variant === 'simple') {
    return String.raw`variables has_run = [t \in 1..2 |-> FALSE];

${f}process t \in 1..2
begin
  set: has_run[self] := TRUE;
end process;`
  }
  return String.raw`variables
  has_run = [t \in 1..2 |-> FALSE],
  lock = 0;

${f}process busy = 1  \* Thread 1
begin
  take: await lock = 0;
        lock := 1;
        has_run[1] := TRUE;
  give: lock := 0;
        goto take;
end process;

${f}process once = 2  \* Thread 2
begin
  set: await lock = 0;
       has_run[2] := TRUE;
end process;`
}
