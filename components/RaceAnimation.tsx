'use client'

import { useEffect, useMemo, useState } from 'react'
import { inFlight, initState, moneyWithInFlight, noOverdrafts, wireSpec, type Pc, type WireState, type WireVariant } from '../lib/wire-transfer.ts'
import { useReducedMotion } from './motion.ts'
import { Button, Segmented } from './ui.tsx'

// The design's key behavior, animated: two transfers overlap. Built in revisions,
// one refinement prompt at a time (see the chapter); `revision` picks which one.
//
//   1: the first version: the steps of each transfer, in the order they run.
//   2: "Give it concrete numbers: Alice has 2, Bob has 0, and both transfers send 2.
//      Show each balance change as it happens."  Balances, amounts, and each change.
//   3: "Show the money in flight between the withdraw and the deposit, and make the whole
//      figure, controls included, fit the screen."  An in-flight box between the accounts,
//      the invariant that counts it, and one line for the last step instead of a growing log.

export type Revision = 1 | 2 | 3

type Step = { proc: number; label: Pc; amount?: number }

// The schedule of the race: both transfers start, then both act before either deposits.
const SCHEDULE: Record<WireVariant, Step[]> = {
  split: [
    { proc: 1, label: 'Start', amount: 2 },
    { proc: 2, label: 'Start', amount: 2 },
    { proc: 1, label: 'Check' },
    { proc: 2, label: 'Check' },
    { proc: 1, label: 'Withdraw' },
    { proc: 2, label: 'Withdraw' },
    { proc: 1, label: 'Deposit' },
    { proc: 2, label: 'Deposit' },
  ],
  atomic: [
    { proc: 1, label: 'Start', amount: 2 },
    { proc: 2, label: 'Start', amount: 2 },
    { proc: 1, label: 'CheckAndWithdraw' },
    { proc: 2, label: 'CheckAndWithdraw' },
    { proc: 1, label: 'Deposit' },
    { proc: 2, label: 'Deposit' },
  ],
}

/** Run the schedule through the spec's own next-state relation. */
export function raceStates(variant: WireVariant): WireState[] {
  const spec = wireSpec(variant)
  const out = [initState()]
  for (const st of SCHEDULE[variant]) {
    const s = out[out.length - 1]
    const step = spec
      .next(s)
      .find((a) => a.proc === st.proc && a.label === st.label && (st.amount === undefined || a.next.amount[st.proc - 1] === st.amount))
    if (!step) throw new Error(`the spec has no ${st.label}(${st.proc}) here`)
    out.push(step.next)
  }
  return out
}

const LABELS: Record<WireVariant, Pc[]> = {
  split: ['Start', 'Check', 'Withdraw', 'Deposit'],
  atomic: ['Start', 'CheckAndWithdraw', 'Deposit'],
}

/** What a step did, in numbers (revision 2 on). */
function said(step: Step, before: WireState, after: WireState): string {
  const t = `Transfer ${step.proc}`
  const i = step.proc - 1
  const change = (who: 'alice' | 'bob') =>
    before[who] === after[who] ? '' : ` ${who === 'alice' ? 'Alice' : 'Bob'}: ${before[who]} → ${after[who]}.`
  switch (step.label) {
    case 'Start':
      return `${t} starts: it will send ${after.amount[i]}.`
    case 'Check':
      return `${t} checks: Alice has ${before.alice}, it needs ${before.amount[i]}, so ${after.ok[i] ? 'ok' : 'refused'}.`
    case 'Withdraw':
      return before.ok[i] ? `${t} withdraws ${before.amount[i]} from Alice.${change('alice')}` : `${t} withdraws nothing.`
    case 'CheckAndWithdraw':
      return after.ok[i]
        ? `${t} checks and withdraws ${before.amount[i]} in one step.${change('alice')}`
        : `${t} checks and is refused: Alice has ${before.alice}, it needs ${before.amount[i]}.`
    case 'Deposit':
      return before.ok[i] ? `${t} deposits ${before.amount[i]} into Bob.${change('bob')}` : `${t} has nothing to deposit.`
    default:
      return ''
  }
}

const WORDS: Partial<Record<Pc, string>> = {
  Start: 'start',
  Check: 'check',
  Withdraw: 'withdraw',
  CheckAndWithdraw: 'check and withdraw',
  Deposit: 'deposit',
}

export function RaceAnimation({ revision = 1 }: { revision?: Revision }) {
  const reduce = useReducedMotion()
  const [variant, setVariant] = useState<WireVariant>('split')
  const steps = SCHEDULE[variant]
  const states = useMemo(() => raceStates(variant), [variant])
  const [k, setK] = useState(0)
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    if (!playing) return
    if (k >= steps.length) {
      setPlaying(false)
      return
    }
    const t = setTimeout(() => setK((x) => x + 1), reduce ? 0 : 900)
    return () => clearTimeout(t)
  }, [playing, k, steps.length, reduce])

  const pick = (v: WireVariant) => {
    setVariant(v)
    setK(0)
    setPlaying(false)
  }
  const done = k >= steps.length
  const end = states[states.length - 1]
  const now = states[k]
  const prev = k > 0 ? states[k - 1] : null
  const numbers = revision >= 2

  const controls = (
    <div className="ag-race-controls">
      <Button onClick={() => setK((x) => Math.min(steps.length, x + 1))} disabled={done}>
        Next step
      </Button>
      <Button variant="primary" onClick={() => (done ? (setK(0), setPlaying(true)) : setPlaying((p) => !p))}>
        {playing ? 'Pause' : done ? 'Replay' : 'Play'}
      </Button>
      <Button onClick={() => pick(variant)} disabled={k === 0}>
        Reset
      </Button>
    </div>
  )
  const lanes = (
    <div className="ag-race-lanes">
      {[1, 2].map((proc) => (
        <div key={proc} className={`ag-race-lane t${proc}`}>
          <span className="ag-race-who">
            Transfer {proc}
            {numbers && <span className="ag-race-amt"> sends 2</span>}
          </span>
          <ol className="ag-race-steps">
            {LABELS[variant].map((label) => {
              const at = steps.findIndex((s) => s.proc === proc && s.label === label)
              const state = at < k ? 'is-done' : at === k ? 'is-next' : ''
              return (
                <li key={label} className={`ag-race-step ${state}`}>
                  {WORDS[label]}
                </li>
              )
            })}
          </ol>
        </div>
      ))}
    </div>
  )

  if (revision === 3) {
    const flying = [0, 1].filter((i) => now.pc[i] === 'Deposit' && now.ok[i])
    const acct = (who: 'alice' | 'bob') => {
      const changed = prev && prev[who] !== now[who]
      return (
        <div className={`ag-race-acct ${changed ? 'is-changed' : ''} ${now[who] < 0 ? 'is-neg' : ''}`}>
          <span className="ag-race-acct-name">{who === 'alice' ? 'Alice' : 'Bob'}</span>
          <span className="ag-race-acct-bal" key={`${who}${k}`}>
            {now[who]}
          </span>
          {changed && (
            <span className="ag-race-acct-delta">
              {prev![who]} → {now[who]}
            </span>
          )}
        </div>
      )
    }
    const f = inFlight(now)
    return (
      <div className="ag-race is-r3">
        <div className="ag-race-top">
          <Segmented
            label="Design"
            value={variant}
            onChange={pick}
            options={[
              { value: 'split', label: 'Two steps' },
              { value: 'atomic', label: 'One step' },
            ]}
          />
          {controls}
        </div>
        <div className="ag-race-flow">
          {acct('alice')}
          <span className="ag-race-arrow" aria-hidden>
            →
          </span>
          <div className={`ag-race-flight ${f ? 'is-on' : ''}`}>
            <span className="ag-race-acct-name">In flight</span>
            <span className="ag-race-coins">
              {flying.length
                ? flying.map((i) => (
                    <span key={i} className={`ag-race-coin t${i + 1}`}>
                      {now.amount[i]} <small>from transfer {i + 1}</small>
                    </span>
                  ))
                : 'nothing'}
            </span>
          </div>
          <span className="ag-race-arrow" aria-hidden>
            →
          </span>
          {acct('bob')}
        </div>
        <p className="ag-race-sums">
          <span className={noOverdrafts(now) ? 'is-ok' : 'is-bad'}>
            {noOverdrafts(now) ? '✓' : '✗'} No balance below 0
          </span>
          <span className={moneyWithInFlight(now) ? 'is-ok' : 'is-bad'}>
            {moneyWithInFlight(now) ? '✓' : '✗'} Alice + Bob + in flight = {now.alice} + {now.bob} + {f} ={' '}
            {now.alice + now.bob + f}
          </span>
        </p>
        {lanes}
        <p className={`ag-race-now ${done ? (noOverdrafts(end) ? 'is-ok' : 'is-bad') : ''}`} aria-live="polite">
          {k === 0
            ? 'Both transfers want 2 of Alice’s 2. Step through the race.'
            : done
              ? noOverdrafts(end)
                ? `Done: one transfer was refused. Alice ${end.alice}, Bob ${end.bob}.`
                : `Done: both took Alice’s 2. Alice ${end.alice}, Bob ${end.bob}: NoOverdrafts fails.`
              : `Step ${k}: ${said(steps[k - 1], states[k - 1], states[k])}`}
        </p>
      </div>
    )
  }

  return (
    <div className={`ag-race is-r${revision}`}>
      <Segmented
        label="Design"
        value={variant}
        onChange={pick}
        options={[
          { value: 'split', label: 'Check, then withdraw' },
          { value: 'atomic', label: 'Check and withdraw in one step' },
        ]}
      />
      {numbers && (
        <div className="ag-race-accounts" aria-live="polite">
          {(['alice', 'bob'] as const).map((who) => {
            const changed = prev && prev[who] !== now[who]
            return (
              <div key={who} className={`ag-race-acct ${changed ? 'is-changed' : ''} ${now[who] < 0 ? 'is-neg' : ''}`}>
                <span className="ag-race-acct-name">{who === 'alice' ? 'Alice' : 'Bob'}</span>
                <span className="ag-race-acct-bal" key={`${who}${k}`}>
                  {now[who]}
                </span>
                {changed && (
                  <span className="ag-race-acct-delta">
                    {prev![who]} → {now[who]}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      )}
      <div className="ag-race-lanes">
        {[1, 2].map((proc) => (
          <div key={proc} className={`ag-race-lane t${proc}`}>
            <span className="ag-race-who">
              Transfer {proc}
              {numbers && <span className="ag-race-amt"> sends 2</span>}
            </span>
            <ol className="ag-race-steps">
              {LABELS[variant].map((label) => {
                const at = steps.findIndex((s) => s.proc === proc && s.label === label)
                const state = at < k ? 'is-done' : at === k ? 'is-next' : ''
                return (
                  <li key={label} className={`ag-race-step ${state}`}>
                    {WORDS[label]}
                  </li>
                )
              })}
            </ol>
          </div>
        ))}
      </div>
      <ol className="ag-race-log">
        {steps.slice(0, k).map((s, i) => (
          <li key={i}>
            {numbers ? (
              <>
                Step {i + 1}: {said(s, states[i], states[i + 1])}
              </>
            ) : (
              <>
                Step {i + 1}: transfer {s.proc} runs <b>{WORDS[s.label]}</b>.
              </>
            )}
          </li>
        ))}
      </ol>
      <div className="ag-race-controls">
        <Button onClick={() => setK((x) => Math.min(steps.length, x + 1))} disabled={done}>
          Next step
        </Button>
        <Button variant="primary" onClick={() => (done ? (setK(0), setPlaying(true)) : setPlaying((p) => !p))}>
          {playing ? 'Pause' : done ? 'Replay' : 'Play'}
        </Button>
        <Button onClick={() => pick(variant)} disabled={k === 0}>
          Reset
        </Button>
      </div>
      {done && (
        <p className={`ag-race-verdict ${noOverdrafts(end) ? 'is-ok' : 'is-bad'}`} aria-live="polite">
          {numbers
            ? noOverdrafts(end)
              ? `NoOverdrafts holds: Alice ends at ${end.alice}, Bob at ${end.bob}. One transfer was refused.`
              : `NoOverdrafts fails: Alice ends at ${end.alice}, Bob at ${end.bob}. Both transfers took Alice's 2.`
            : noOverdrafts(end)
              ? 'NoOverdrafts holds.'
              : 'NoOverdrafts fails: an account went negative.'}
        </p>
      )}
    </div>
  )
}
