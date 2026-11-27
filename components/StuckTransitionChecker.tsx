'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  checkSettles,
  DEFAULT_CRASHES,
  exploreStuck,
  isStable,
  type StuckState,
  type Version,
} from '../lib/stuck-transition.ts'
import { FitGraph, layoutGraph, useBfs, type View } from './StateGraph.tsx'
import { Button, Lab, Segmented } from './ui.tsx'

// The model checker on the controller spec: a state graph (the stuck state is
// drawn with a stutter loop) and TLC's console output for the chosen version
// and crash limit. Every count and verdict is pinned in stuck-transition.test.ts.

const VERSIONS: { value: Version; label: string }[] = [
  { value: 'split', label: 'Two writes' },
  { value: 'atomic', label: 'One write (fix)' },
]

const CRASHES = [0, 1, 2, 3].map((n) => ({ value: n, label: `${n}` }))

const view: View<StuckState> = {
  n: 1,
  sortKey: (s) => [isStable(s.status) ? 1 : 0, s.work === 'start' ? 1 : 0, -s.crashes],
  cells: () => [],
  good: (s) => isStable(s.status),
  describe: (s) => describeState(s),
}

export function describeState(s: StuckState) {
  return `status = "${s.status}", work = "${s.work}", crashes = ${s.crashes}, pc = "${s.pc}"`
}

function verdictText(crashes: number, ok: boolean) {
  if (ok && crashes === 0) {
    return 'With no crashes, the two writes run back to back and the pool starts. The bug needs a crash between the writes.'
  }
  if (ok) {
    return 'The status and the work item are written together, so a restart always finds either no start, or a start it can resume. Every behavior settles.'
  }
  return 'The controller crashed after it wrote Starting and before it wrote the work item. On restart it sees Starting but no work item, so it has nothing to resume. It returns, and the pool stays in Starting forever.'
}

export function StuckTransitionChecker() {
  const [version, setVersion] = useState<Version>('split')
  const [crashes, setCrashes] = useState(DEFAULT_CRASHES)
  const [selected, setSelected] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)

  const ex = useMemo(() => exploreStuck(version, crashes), [version, crashes])
  const verdict = useMemo(() => checkSettles(ex, 'fair'), [ex])
  const layout = useMemo(() => layoutGraph(ex, view, { width: 560, depthLabels: false, r: 10 }), [ex])
  const { phase, k, run, finish } = useBfs(ex.order.length)

  useEffect(() => {
    finish()
    setSelected(null)
    setHover(null)
  }, [ex, finish])

  const done = phase === 'done'
  const violated = !verdict.ok
  const trace = done && violated ? verdict.prefix : []
  const stutterAt = done && violated ? verdict.loop[0] : null
  const bad = done && violated && stutterAt !== null ? [stutterAt] : []
  const shown = hover ?? selected
  const inspect = shown !== null ? ex.nodes[shown]?.state : null

  return (
    <Lab
      className="st-check"
      title={<>Run the checker on the controller spec</>}
    >
      <div className="st-controls">
        <Segmented label="Version" value={version} onChange={setVersion} options={VERSIONS} />
        <Segmented label="Crashes allowed" value={crashes} onChange={setCrashes} options={CRASHES} />
      </div>
      <div className="st-grid">
        <div className="st-graph-col">
          <div className="st-graph">
            <FitGraph
              min={200}
              ex={ex}
              layout={layout}
              k={k}
              phase={phase}
              arrows
              trace={trace}
              traceTone="bad"
              bad={bad}
              loop={[]}
              stutterAt={stutterAt}
              selected={selected}
              onSelect={setSelected}
              onHover={setHover}
            />
          </div>
          <div className="st-graph-foot">
            <Button onClick={run} disabled={phase === 'running'}>
              Run the checker
            </Button>
            <span className="st-inspect" aria-live="polite">
              {inspect ? describeState(inspect) : 'Point at a state to see its values.'}
            </span>
          </div>
        </div>
        <div className="st-side">
          <pre className="mc-console st-console" aria-live="polite">
            {`${ex.nodes.length} distinct states found, ${ex.generated} states generated.\n`}
            {verdict.ok ? (
              <span className="mc-ok">Model checking completed. No error has been found.</span>
            ) : (
              <>
                <span className="mc-err">Error: Temporal property Settles was violated.</span>
                {'\n\n'}
                <span className="st-dim">(status, work, crashes, pc)</span>
                {'\n'}
                {verdict.prefix.map((id, i) => {
                  const via = ex.nodes[id].via
                  const v = ex.nodes[id].state
                  return (
                    <span key={id}>
                      {`State ${i + 1} <${via ? via.label : 'Initial predicate'}>\n`}
                      {`  ${v.status}, ${v.work}, ${v.crashes}, ${v.pc}\n`}
                    </span>
                  )
                })}
                                <span className="mc-err">{`State ${verdict.prefix.length + 1} <Stuttering>`}</span>
              </>
            )}
          </pre>
        </div>
      </div>
      <p className={`tvc-verdict ${violated ? 'is-bad' : ''}`} aria-live="polite">
        {violated ? '✗ ' : '✓ '}
        {verdictText(crashes, verdict.ok)}
      </p>
    </Lab>
  )
}
