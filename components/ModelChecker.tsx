'use client'

import { useEffect, useMemo, useState } from 'react'
import { checkCounter, groups, pluscalSource, SPLIT, type CounterState, type Cuts } from '../lib/counter.ts'
import { Code } from './Code.tsx'
import { layoutGraph, FitGraph, useBfs, useProgress } from './StateGraph.tsx'
import { counterView } from './views.ts'
import { Button, Lab, Segmented, tlaValue } from './ui.tsx'

type Props = {
  /** Starting number of threads. */
  n?: number
  /** Let the reader change N. */
  pickN?: boolean
  /** Show the fairness switch. */
  fairness?: boolean
  /** Show the spec with switches for the `add:` and `write:` labels. */
  editLabels?: boolean
  cuts?: Cuts
}

export function ModelChecker({ n: n0 = 2, pickN = false, fairness = false, editLabels = false, cuts: cuts0 = SPLIT }: Props) {
  const [n, setN] = useState(n0)
  const [cuts, setCuts] = useState<Cuts>(cuts0)
  const [fair, setFair] = useState(true)
  const [hover, setHover] = useState<number | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [history, setHistory] = useState<Record<string, { ok: boolean; distinct: number }>>({})

  const { ex, verdict } = useMemo(() => checkCounter(n, cuts, fair), [n, cuts, fair])
  // Beside the spec (label editor) the graph gets a narrower canvas, so its boxes stay readable.
  const layout = useMemo(
    () =>
      layoutGraph(ex, counterView(n, cuts), editLabels ? { boxes: true, width: 420, depthLabels: false } : { boxes: true }),
    [ex, n, cuts, editLabels],
  )
  const configKey = keyOf(cuts)
  const { phase, k, run, reset } = useBfs(ex.order.length, () =>
    setHistory((h) => ({ ...h, [configKey]: { ok: verdict.ok, distinct: ex.nodes.length } })),
  )
  const progress = useProgress(ex, layout, k)

  // Reset whenever the model changes.
  useEffect(() => {
    reset()
    setHover(null)
    setSelected(null)
  }, [n, cuts, fair, reset])

  const done = phase === 'done'
  const trace = done && !verdict.ok ? verdict.trace : []
  const bad = done ? (fair ? verdict.badTerminals : verdict.bad !== null ? [verdict.bad] : []) : []
  const source = pluscalSource(cuts, fair, true)
  const shownId = hover ?? selected
  const hovered = shownId !== null && shownId < ex.nodes.length ? ex.nodes[shownId] : null

  return (
    <Lab
      className="mc"
      title={
        editLabels ? (
          <>Move the labels, then run the checker. Each label starts one atomic step.</>
        ) : (
          <>The model checker explores every state the spec can reach, breadth first.</>
        )
      }
    >
      <div className="mc-controls">
        {pickN && (
          <Segmented
            label="Number of threads"
            value={n}
            onChange={setN}
            options={[1, 2, 3, 4].map((v) => ({ value: v, label: `N = ${v}` }))}
          />
        )}
        {fairness && (
          <label className="tla-switch">
            <input type="checkbox" checked={fair} onChange={(e) => setFair(e.target.checked)} />
            <span>
              <code>fair+</code> processes
            </span>
          </label>
        )}
        <span className="mc-controls-grow" />
        <span className="checker-note">Educational browser model checker. Results for this example verified against TLC 1.8.0.</span>
        <Button variant="primary" onClick={run}>
          {phase === 'running' ? 'Skip to the result' : done ? 'Run TLC again' : 'Run TLC'}
        </Button>
      </div>

      <div className={`mc-body ${editLabels ? 'is-edit' : ''}`}>
      {editLabels && (
        <div className="mc-spec">
          <div className="mc-labels" role="group" aria-label="Labels">
            {(['add', 'write'] as const).map((l, i) => (
              <label key={l} className="tla-switch">
                <input
                  type="checkbox"
                  checked={cuts[i]}
                  onChange={(e) => {
                    const next: Cuts = [...cuts] as Cuts
                    next[i] = e.target.checked
                    setCuts(next)
                  }}
                />
                <span>
                  Label <code>{l}:</code>
                </span>
              </label>
            ))}
          </div>
          <Code code={source.code} />
          <ul className="mc-history" aria-label="Placements you have checked">
            {PLACEMENTS.map((pl) => {
              const h = history[pl.key]
              return (
                <li key={pl.key} className={`${h ? (h.ok ? 'is-ok' : 'is-bad') : ''} ${pl.key === configKey ? 'is-current' : ''}`}>
                  <span className="mc-history-name">
                    {groups(pl.cuts).map((g) => (
                      <code key={g.label}>{g.label}:</code>
                    ))}
                  </span>
                  <span className="mc-history-result">
                    {h ? (h.ok ? `✓ holds (${h.distinct} states)` : `✗ violated (${h.distinct} states)`) : 'not checked yet'}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <div className="mc-main">
      <div className="mc-graph">
        <FitGraph
          ex={ex}
          layout={layout}
          k={k}
          phase={phase}
          trace={trace}
          bad={bad}
          hover={hover}
          onHover={setHover}
          selected={selected}
          onSelect={setSelected}
        />
        <div className="mc-hover" aria-live="polite">
          {hovered ? (
            <StateLine s={hovered.state} />
          ) : (
            <span className="mc-hint">
              {phase === 'idle'
                ? 'Press Run TLC. Each box will be one distinct state.'
                : 'Point at, tap, or tab to a state to see its variables.'}
            </span>
          )}
        </div>
      </div>

      <pre className="mc-console" aria-live="polite">
        {phase === 'idle' ? (
          <span className="mc-dim">TLC is waiting. Model: N = {n}, property CounterIsEventuallyAlwaysN.</span>
        ) : (
          <>
            {`${progress.generated.toLocaleString()} states generated, ${progress.discovered.toLocaleString()} distinct states found, ${progress.queue.toLocaleString()} states left on queue.\n`}
            {done && (
              <>
                {`Checking temporal properties for the complete state space with ${ex.nodes.length.toLocaleString()} total distinct states\n`}
                {verdict.ok ? (
                  <span className="mc-ok">Model checking completed. No error has been found.</span>
                ) : (
                  <span className="mc-err">
                    {`Error: Temporal property CounterIsEventuallyAlwaysN was violated.\nError: The following behavior constitutes a counter-example:`}
                  </span>
                )}
              </>
            )}
          </>
        )}
      </pre>

      {/* The label editor's result list already says pass or fail; the trace is the previous chapter's job. */}
      {done && !verdict.ok && !editLabels && (
        <TraceTable ex={ex} trace={verdict.trace} onHover={setHover} hover={shownId} onSelect={setSelected} />
      )}
      {done && !verdict.ok && !fair && verdict.bad !== null && (
        <p className="mc-note">
          Without fairness, a behavior may stop at any point. This one takes{' '}
          {verdict.trace.length - 1} step{verdict.trace.length === 2 ? '' : 's'} and then stutters
          forever with counter = {ex.nodes[verdict.bad].state.counter}. TLC adds a warning that a stuttering
          counterexample can mean a missing fairness condition.
        </p>
      )}
      </div>
      </div>
    </Lab>
  )
}

const keyOf = (cuts: Cuts) => cuts.map((c) => (c ? '|' : '_')).join('')

const PLACEMENTS: { key: string; cuts: Cuts }[] = (
  [
    [true, true],
    [false, true],
    [true, false],
    [false, false],
  ] as Cuts[]
).map((cuts) => ({ key: keyOf(cuts), cuts }))

function StateLine({ s }: { s: CounterState }) {
  return (
    <span className="mc-state">
      <span>counter = {s.counter}</span>
      <span>temp = {tlaValue(s.temp)}</span>
      <span>pc = {tlaValue(s.pc)}</span>
    </span>
  )
}

function TraceTable({
  ex,
  trace,
  onHover,
  hover,
  onSelect,
}: {
  ex: ReturnType<typeof checkCounter>['ex']
  trace: number[]
  onHover: (id: number | null) => void
  hover: number | null
  onSelect: (id: number | null) => void
}) {
  const vars = ['counter', 'temp', 'pc'] as const
  return (
    <div className="trace" role="region" aria-label="Error trace">
      <div className="trace-head">Error-Trace</div>
      <table>
        <thead>
          <tr>
            <th>Step</th>
            {vars.map((v) => (
              <th key={v}>{v}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {trace.map((id, i) => {
            const nd = ex.nodes[id]
            const prev = i > 0 ? ex.nodes[trace[i - 1]].state : null
            return (
              <tr
                key={id}
                className={hover === id ? 'is-hover' : ''}
                tabIndex={0}
                aria-label={`Step ${i + 1}: select this state in the graph`}
                onMouseEnter={() => onHover(id)}
                onMouseLeave={() => onHover(null)}
                onFocus={() => onHover(id)}
                onBlur={() => onHover(null)}
                onClick={() => onSelect(id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelect(id)
                  }
                }}
              >
                <th scope="row">
                  <span className="trace-num">{i + 1}</span>
                  {nd.via ? (
                    <span className={`trace-action t${nd.via.proc}`}>
                      &lt;{nd.via.label}({nd.via.proc})&gt;
                    </span>
                  ) : (
                    <span className="trace-action">&lt;Initial predicate&gt;</span>
                  )}
                </th>
                {vars.map((v) => {
                  const val = tlaValue(nd.state[v])
                  const changed = prev && tlaValue(prev[v]) !== val
                  return (
                    <td key={v} className={changed ? 'is-changed' : ''}>
                      {val}
                    </td>
                  )
                })}
              </tr>
            )
          })}
          <tr className="trace-stutter">
            <th scope="row">
              <span className="trace-num">{trace.length + 1}</span>
              <span className="trace-action">&lt;Stuttering&gt;</span>
            </th>
            <td colSpan={3}>The last state repeats forever.</td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}
