'use client'

import { useMemo, useState } from 'react'
import { checkFlags, flagsSource, type Variant } from '../lib/flags.ts'
import type { Fairness } from '../lib/liveness.ts'
import { Code } from './Code.tsx'
import { layoutGraph, FitGraph } from './StateGraph.tsx'
import { Lab, Segmented } from './ui.tsx'
import { flagsView } from './views.ts'

const VARIANTS: { value: Variant; label: string }[] = [
  { value: 'simple', label: 'Each thread sets its flag' },
  { value: 'lock', label: 'Thread 1 keeps taking a lock' },
]

const FAIRNESS: { value: Fairness; label: string }[] = [
  { value: 'none', label: 'no fairness' },
  { value: 'weak', label: 'fair' },
  { value: 'strong', label: 'fair+' },
]

const EXPLAIN: Record<Variant, Record<Fairness, string>> = {
  simple: {
    none: 'With no fairness, a behavior may stop at any point. Here Thread 1 sets its flag and then nothing else ever happens: Thread 2 never gets scheduled. That is a legal behavior of this spec, and it breaks the property.',
    weak: 'fair rules out a step that stays enabled forever without being taken. Each thread’s set step is enabled until it runs, and nothing can disable it, so in every fair behavior both flags get set.',
    strong: 'Also holds. fair+ promises more than fair, and fair was already enough here, so this version can’t tell the two apart. Switch to “Thread 1 keeps taking a lock”.',
  },
  lock: {
    none: 'With no fairness, a behavior may simply stop. Here Thread 1 takes the lock and then nothing else ever happens.',
    weak: 'Thread 2 can only set its flag while the lock is free. In this loop Thread 1 gives the lock up and takes it right back, forever. Thread 2’s step is enabled, then disabled, then enabled again, but never continuously, and fair only promises progress for a step that stays enabled. So this loop is a fair behavior, and Thread 2 starves.',
    strong: 'fair+ promises progress for a step that is enabled again and again, even if it keeps getting disabled in between. Every time Thread 1 gives up the lock, Thread 2 could run, so in every fair+ behavior it eventually does. The starving loop is ruled out.',
  },
}

export function FairnessLab() {
  const [variant, setVariant] = useState<Variant>('simple')
  const [fairness, setFairness] = useState<Fairness>('none')
  const { ex, result } = useMemo(() => checkFlags(variant, fairness), [variant, fairness])
  const layout = useMemo(
    () => layoutGraph(ex, flagsView(variant), { boxes: true, width: 300, depthLabels: false, dy: 84 }),
    [ex, variant],
  )

  // TLC-style counterexample: the prefix, then either "Stuttering" or "Back to state n".
  const trace = result.ok ? [] : [...result.prefix, ...result.loop.slice(1)]
  const backTo = result.ok || result.stutter ? null : result.prefix.length

  return (
    <Lab
      className="fair"
      title="Does every behavior eventually set both flags?"
    >
      <div className="fair-controls">
        <Segmented label="Spec" value={variant} onChange={setVariant} options={VARIANTS} />
        <Segmented label="Fairness" value={fairness} onChange={setFairness} options={FAIRNESS} />
      </div>
      <div className="fair-grid">
        <div className="fair-code">
          <Code code={flagsSource(variant, fairness)} />
        </div>
        <div className="fair-side">
          <div className="tvc-viz-head">
            <span>State graph</span>
            <span className="sg-key">
              <span className="t1">has_run[1]</span>
              {variant === 'lock' && <span className="sg-key-c">lock</span>}
              <span className="t2">has_run[2]</span>
            </span>
          </div>
          <div className="tvc-graph">
            <FitGraph min={220}
                ex={ex}
                layout={layout}
                k={ex.order.length}
                phase="done"
                arrows
                trace={result.ok ? [] : result.prefix}
                loop={result.ok || result.stutter ? [] : result.loop}
                stutterAt={!result.ok && result.stutter ? result.loop[0] : null}
              />
          </div>
          <p className="fair-legend">✓ = flag set. The small text under each flag is that thread’s pc.</p>
          <Code
            code={String.raw`BothEventuallyRun ==
  <>(\A t \in 1..2: has_run[t])`}
          />
        </div>
      </div>

      <p className="checker-note is-block">Educational browser model checker. Results for this example verified against TLC 1.8.0.</p>
      <pre className="mc-console" aria-live="polite">
        {`${ex.nodes.length} distinct states found, 0 states left on queue.\n`}
        {result.ok ? (
          <span className="mc-ok">Model checking completed. No error has been found.</span>
        ) : (
          <>
            <span className="mc-err">Error: Temporal property BothEventuallyRun was violated.</span>
            {'\n'}
            {`Counterexample: ${trace.length} state${trace.length === 1 ? '' : 's'}, then `}
            <span className="mc-err">
              {backTo !== null ? `back to state ${backTo}, forever.` : `stuttering forever.`}
            </span>
            <span className="mc-dim">{` (Point at a state for its values.)`}</span>
          </>
        )}
      </pre>
      <p className={`tvc-verdict ${result.ok ? 'is-ok' : 'is-bad'}`} aria-live="polite">
        {result.ok ? '✓ ' : '✗ '}
        {EXPLAIN[variant][fairness]}
      </p>
    </Lab>
  )
}
