'use client'

import { useMemo, useState, type ReactNode } from 'react'
import {
  checkEventuallyConserved,
  INVARIANTS,
  invariantRun,
  moneyConserved,
  wireGraph,
  wireSpec,
  type InvariantId,
  type WireState,
  type WireVariant,
} from '../lib/wire-transfer.ts'
import { FitGraph, layoutGraph, useBfs, type View } from './StateGraph.tsx'
import { Button, Lab, Segmented } from './ui.tsx'

type Check = InvariantId | 'EventuallyConserved'

const VARIANTS: { value: WireVariant; label: string }[] = [
  { value: 'split', label: 'Check, then withdraw (two steps)' },
  { value: 'atomic', label: 'Check and withdraw (one step)' },
]

const CHECKS: { value: Check; label: ReactNode }[] = [
  { value: 'NoOverdrafts', label: <code>NoOverdrafts</code> },
  { value: 'MoneyConserved', label: <code>MoneyConserved</code> },
  { value: 'MoneyConservedWithInFlight', label: <code>MoneyConservedWithInFlight</code> },
  { value: 'EventuallyConserved', label: <code>EventuallyConserved</code> },
]

const PC_WORD: Record<string, string> = {
  Start: 'start',
  Check: 'check',
  Withdraw: 'withdraw',
  CheckAndWithdraw: 'check and withdraw',
  Deposit: 'deposit',
  Done: 'done',
}

/** How a state is described. Graphs this big are drawn as dots, so the words come from `describe`. */
const view: View<WireState> = {
  n: 2,
  sortKey: (s) => [s.bob, -s.alice],
  cells: (s) => [
    { text: `${s.alice}`, proc: 1 },
    { text: `${s.bob}`, shared: true },
  ],
  describe: (s) => `Alice ${s.alice}, Bob ${s.bob}; transfers at ${s.pc.map((p) => PC_WORD[p]).join(' / ')}`,
}

export function WireTransferGraph() {
  const [variant, setVariant] = useState<WireVariant>('split')
  const [check, setCheck] = useState<Check>('NoOverdrafts')
  const [hover, setHover] = useState<number | null>(null)
  const [selected, setSelected] = useState<number | null>(null)

  const liveness = check === 'EventuallyConserved'
  const { ex, bad, trace } = useMemo(() => {
    if (liveness) {
      const g = wireGraph(variant)
      return { ex: g.ex, bad: checkEventuallyConserved(g.ex).badTerminals, trace: [] as number[] }
    }
    return wireGraph(variant, check)
  }, [variant, check, liveness])

  const v = useMemo<View<WireState>>(
    () => (liveness ? { ...view, good: moneyConserved } : view),
    [liveness],
  )
  // A narrower layout scales up on phones; on desktop the frame's height sets the size anyway.
  const layout = useMemo(() => layoutGraph(ex, v, { width: 540, dy: 60 }), [ex, v])
  const { phase, k, run, reset } = useBfs(ex.order.length)

  // Changing the model clears the previous run.
  const key = `${variant}|${check}`
  const [lastKey, setLastKey] = useState(key)
  if (key !== lastKey) {
    setLastKey(key)
    reset()
    setHover(null)
    setSelected(null)
  }

  const done = phase === 'done'
  const shown = hover ?? selected
  const hovered = shown !== null ? ex.nodes[shown] : null
  // TLC stops at the first bad state, so its counters differ from the full graph's.
  const stats = liveness ? null : invariantRun(wireSpec(variant), INVARIANTS[check])
  const holds = liveness ? bad.length === 0 : !stats!.violated

  return (
    <Lab className="wt-graph" title={<>The state graph of the two transfers</>}>
      <div className="wt-controls">
        <Segmented label="Transfer steps" value={variant} onChange={setVariant} options={VARIANTS} />
        <Segmented label="Property" value={check} onChange={setCheck} options={CHECKS} />
        <span className="wt-controls-grow" />
        <Button variant="primary" onClick={run}>
          {phase === 'running' ? 'Skip to the result' : done ? 'Run TLC again' : 'Run TLC'}
        </Button>
      </div>

      <div className="wt-graph-frame">
        <FitGraph
          min={240}
          ex={ex}
          layout={layout}
          // Before the first run the whole graph is drawn; the search reveals it step by step.
          k={phase === 'idle' ? ex.order.length : k}
          phase={phase === 'idle' ? 'done' : phase}
          trace={done ? trace : []}
          bad={done ? bad : []}
          hover={hover}
          onHover={setHover}
          selected={selected}
          onSelect={setSelected}
        />
      </div>

      <div className="wt-hover" aria-live="polite">
        {hovered ? (
          <span>
            <span className="wt-hover-id">state {hovered.id + 1}</span> {view.describe?.(hovered.state)}
          </span>
        ) : (
          <span className="wt-dim">
            {liveness
              ? 'Point at a state to see its values. Green states are final states where the money is conserved.'
              : 'Point at a state to see its values. Red states break the property.'}
          </span>
        )}
      </div>

      <pre className="wt-console" aria-live="polite">
        {phase === 'idle' && <span className="wt-dim">TLC has not run yet. Property: {check}.</span>}
        {phase === 'running' && <span className="wt-dim">{`Exploring: ${k.toLocaleString()} of ${ex.order.length.toLocaleString()} states expanded.`}</span>}
        {done && liveness && (
          <>
            {`${ex.generated.toLocaleString()} states generated, ${ex.nodes.length.toLocaleString()} distinct states found, 0 states left on queue.\n`}
            {holds ? (
              <span className="wt-ok">Temporal property EventuallyConserved holds for every final state.</span>
            ) : (
              <span className="wt-err">Temporal property EventuallyConserved is violated.</span>
            )}
          </>
        )}
        {done && !liveness && stats && (
          <>
            {`${stats.generated.toLocaleString()} states generated, ${stats.distinct.toLocaleString()} distinct states found, ${stats.left.toLocaleString()} states left on queue.\n`}
            {holds ? (
              <span className="wt-ok">{`Model checking completed. No error has been found for ${check}.`}</span>
            ) : (
              <span className="wt-err">{`Error: Invariant ${check} is violated.`}</span>
            )}
          </>
        )}
      </pre>

      <p className="wt-note">
        {check === 'NoOverdrafts' &&
          'Red states have a negative balance. The highlighted path is the shortest way to the first one. The drawing has every reachable state; TLC stops at the first bad state.'}
        {check === 'MoneyConserved' &&
          'Red states have money in flight: withdrawn from Alice, not yet deposited. The two-step and one-step versions both have them.'}
        {check === 'MoneyConservedWithInFlight' &&
          'Counts the money in flight as well. No reachable state breaks it, in either version.'}
        {check === 'EventuallyConserved' &&
          'Green states are final states with the money conserved. Under weak fairness every behavior ends in one of them, so the property holds.'}
      </p>
    </Lab>
  )
}
