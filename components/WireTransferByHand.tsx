'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { initState, noOverdrafts, TOTAL, wireSpec, type Pc, type WireState, type WireVariant } from '../lib/wire-transfer.ts'
import { Button, Lab, Segmented } from './ui.tsx'

// Two transfers from Alice to Bob. You pick which transfer moves next and which
// of its enabled steps it takes. The buttons come from the spec's own `next`, so
// you can only take steps the model allows.

// Long labels on desktop; the short ones replace them on phones (see wire-transfer.css).
const VARIANTS: { value: WireVariant; label: ReactNode }[] = [
  {
    value: 'split',
    label: (
      <>
        <span className="wt-long">Check, then withdraw (two steps)</span>
        <span className="wt-short">Two steps</span>
      </>
    ),
  },
  {
    value: 'atomic',
    label: (
      <>
        <span className="wt-long">Check and withdraw (one step)</span>
        <span className="wt-short">One step</span>
      </>
    ),
  },
]

const NEXT_TEXT: Record<Pc, string> = {
  Start: 'choose an amount',
  Check: 'check the balance',
  Withdraw: 'withdraw',
  CheckAndWithdraw: 'check and withdraw',
  Deposit: 'deposit',
  Done: 'done',
}

/** The button for one enabled step of transfer `i`, in the words of the step. */
function stepLabel(s: WireState, i: number, label: string, after: WireState): string {
  const amt = s.amount[i]
  switch (label) {
    case 'Start':
      return `Pick amount ${after.amount[i]}`
    case 'Check':
      return `Check: can Alice pay ${amt}?`
    case 'Withdraw':
      return s.ok[i] ? `Withdraw ${amt} from Alice` : 'Withdraw nothing'
    case 'CheckAndWithdraw':
      return `Check, then withdraw ${amt}`
    case 'Deposit':
      return s.ok[i] ? `Deposit ${amt} into Bob` : 'Deposit nothing'
    default:
      return label
  }
}

/** What happened, in one sentence, for the log. */
function logLine(before: WireState, after: WireState, i: number, label: string): string {
  const who = `Transfer ${i + 1}`
  const amt = before.amount[i]
  switch (label) {
    case 'Start':
      return `${who} picks amount ${after.amount[i]}.`
    case 'Check':
      return after.ok[i]
        ? `${who} checks: Alice has ${before.alice}, enough for ${amt}. Passes.`
        : `${who} checks: Alice has ${before.alice}, not enough for ${amt}. Fails.`
    case 'Withdraw':
      return before.ok[i]
        ? `${who} withdraws ${amt} from Alice. Alice now has ${after.alice}.`
        : `${who} withdraws nothing, because its check failed.`
    case 'CheckAndWithdraw':
      return after.ok[i]
        ? `${who} checks and withdraws ${amt}. Alice now has ${after.alice}.`
        : `${who} checks: Alice has ${before.alice}, not enough for ${amt}. Nothing withdrawn.`
    case 'Deposit':
      return before.ok[i]
        ? `${who} deposits ${amt} into Bob. Bob now has ${after.bob}.`
        : `${who} deposits nothing.`
    default:
      return who
  }
}

type Run = { s: WireState; log: string[] }

export function WireTransferByHand() {
  const [variant, setVariant] = useState<WireVariant>('split')
  const [run, setRun] = useState<Run>({ s: initState(), log: [] })
  const spec = useMemo(() => wireSpec(variant), [variant])
  const { s, log } = run

  const actions = spec.next(s)
  const broke = !noOverdrafts(s)
  const inFlight = TOTAL - s.alice - s.bob
  const finished = s.pc.every((p) => p === 'Done')

  const take = (proc: number, label: string, next: WireState) => {
    const i = proc - 1
    setRun((r) => ({
      s: next,
      log: [...r.log, logLine(r.s, next, i, label) + (noOverdrafts(next) ? '' : ` Alice is at ${next.alice}.`)],
    }))
  }

  const reset = (v: WireVariant) => {
    setVariant(v)
    setRun({ s: initState(), log: [] })
  }

  return (
    <Lab className="wt-hand" title="Move the two transfers by hand">
      <div className="wt-controls">
        <Segmented label="Transfer steps" value={variant} onChange={reset} options={VARIANTS} />
        <span className="wt-controls-grow" />
        <Button className="wt-reset" onClick={() => setRun({ s: initState(), log: [] })}>
          Start over
        </Button>
      </div>

      <div className="wt-accounts" role="group" aria-label="Account balances">
        <Account name="Alice" value={s.alice} />
        <div className="wt-flight" aria-live="polite">
          <span className="wt-flight-label">
            <span className="wt-long">withdrawn, not yet deposited</span>
            <span className="wt-short">in flight</span>
          </span>
          <span className={`wt-flight-value ${inFlight > 0 ? 'is-on' : ''}`}>{inFlight}</span>
        </div>
        <Account name="Bob" value={s.bob} />
      </div>

      {broke && (
        <p className="wt-alarm" role="alert">
          Alice is at {s.alice}. <code>NoOverdrafts</code> is violated.
        </p>
      )}

      <div className="wt-transfers">
        {[0, 1].map((i) => {
          const proc = i + 1
          const mine = actions.filter((a) => a.proc === proc)
          const pc = s.pc[i]
          return (
            <section key={proc} className={`wt-transfer t${proc}`} aria-label={`Transfer ${proc}`}>
              <h4>Transfer {proc}</h4>
              <p className="wt-status">
                {pc === 'Done' ? 'Finished.' : `Next: ${NEXT_TEXT[pc]}.`}
                {s.amount[i] > 0 && pc !== 'Done' && <span className="wt-amt"> Amount {s.amount[i]}.</span>}
              </p>
              <div className="wt-steps">
                {mine.length === 0 && <span className="wt-dim">No step left.</span>}
                {mine.map((a, k) => (
                  <Button
                    key={`${a.label}-${k}`}
                    proc={proc}
                    className="wt-step"
                    onClick={() => take(proc, a.label, a.next)}
                  >
                    {stepLabel(s, i, a.label, a.next)}
                  </Button>
                ))}
              </div>
            </section>
          )
        })}
      </div>

      <div className="wt-log-head">
        <span>What happened</span>
        {finished && <span className="wt-dim">Both transfers are finished.</span>}
      </div>
      <ol className="wt-log" aria-live="polite">
        {log.length === 0 && <li className="wt-dim">No steps taken yet. Pick an amount for one transfer.</li>}
        {log.map((line, k) => (
          <li key={k}>{line}</li>
        ))}
      </ol>
      <p className="wt-note">
        {variant === 'split'
          ? 'Here the check and the withdrawal are separate steps. Another transfer can run between them.'
          : 'Here the check and the withdrawal are one step, so no other transfer runs between them.'}
      </p>
    </Lab>
  )
}

function Account({ name, value }: { name: string; value: number }) {
  return (
    <div className={`wt-account ${value < 0 ? 'is-neg' : ''}`}>
      <span className="wt-account-name">{name}</span>
      <span className="wt-account-value" aria-label={`${name} has ${value}`}>
        {value}
      </span>
    </div>
  )
}
