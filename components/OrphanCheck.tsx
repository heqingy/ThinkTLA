'use client'

import { useId, useMemo, useState } from 'react'
import { traceTo } from '../lib/checker.ts'
import {
  exploreOrphan,
  leadsToHolds,
  PROPERTIES,
  type Design,
  type OState,
  type Rec,
} from '../lib/orphan-cleanup.ts'
import { CONFIRM_KILL } from '../lib/orphan-cleanup-sources.ts'
import { Code } from './Code.tsx'
import { FitGraph, layoutGraph, useBfs, useProgress, type View } from './StateGraph.tsx'
import { Button, Lab } from './ui.tsx'

// The checker panel for the orphan collector. Pick a design, then run the same
// breadth-first search TLC runs on public/specs/OrphanCleanup.tla. Hover or
// select a state in the graph to read it.

type Option = { key: string; label: string; design: Design; note: string }

const OPTIONS: Option[] = [
  {
    key: 'race',
    label: 'Re-check, no fix',
    design: { doubleCheck: true, fix: 'none', grace: 0, maxAge: 0 },
    note: 'The collector re-reads both records before it kills, as the design is written. Ownership can move between the reads.',
  },
  {
    key: 'epoch',
    label: 'Re-check, check the fencing token (recommended)',
    design: { doubleCheck: true, fix: 'epoch', grace: 0, maxAge: 0 },
    note: 'The scan records the epoch when it takes its snapshot. The kill is skipped if the epoch has changed by then. The re-reads can stay separate.',
  },
  {
    key: 'filter',
    label: 'Re-check, fence the machine reads too',
    design: { doubleCheck: true, fix: 'filter', grace: 0, maxAge: 0 },
    note: 'Fencing the machine reads works only when both re-reads come from one consistent view. Here they are two steps, and ownership can move away and back between them: TLC finds that case.',
  },
  {
    key: 'filteratomic',
    label: 'Re-check, fence the machine reads, one consistent re-read',
    design: { doubleCheck: true, fix: 'filter', grace: 0, maxAge: 0, atomic: true },
    note: 'Both records are read in one step, so the fence and the re-read agree. Consistency is what makes this fix work.',
  },
  {
    key: 'grace',
    label: 'Grace period, no re-check, snapshot up to 2 ticks old',
    design: { doubleCheck: false, fix: 'none', grace: 2, maxAge: 2 },
    note: 'The collector kills a machine that is at least 2 ticks old and has no container in its snapshot. It assumes no snapshot is 2 or more ticks old.',
  },
  {
    key: 'bounded',
    label: 'Grace period, no re-check, snapshot up to 1 tick old',
    design: { doubleCheck: false, fix: 'none', grace: 2, maxAge: 1 },
    note: 'Same grace period, but the snapshot bound is now below the grace period, so the assumption holds.',
  },
  {
    key: 'recheck',
    label: 'Re-check and the fencing token, snapshot up to 2 ticks old',
    design: { doubleCheck: true, fix: 'epoch', grace: 2, maxAge: 2 },
    note: 'The re-check reads fresh records, so a stale snapshot alone can no longer kill a machine.',
  },
]

const DRAW_LIMIT = 2500
const ASSERT_LINE = 'Failure of assertion at line 120, column 9.'

const short = (r: Rec) => (r === 'Running' ? 'run' : r === 'Terminated' ? 'term' : '–')

const VIEW: View<OState> = {
  n: 2,
  sortKey: (s) => [s.created ? 1 : 0, s.ctrDB === 'Running' ? 1 : 0, s.owner === 2 ? 1 : 0, s.machUp ? 1 : 0],
  cells: (s) => [
    { text: short(s.ctrDB), proc: 1, sub: `owner ${s.owner}` },
    { text: short(s.machDB), shared: true, sub: s.machUp ? 'up' : 'down' },
  ],
}

/**
 * Everything the readout shows about one state, in TLC's terms. Both replicas'
 * scans are listed, with their pc, snapshot epoch, and snapshot age: those are
 * what tell apart states whose records look the same.
 */
function describe(s: OState): string[] {
  const scanLine = (r: 0 | 1) => {
    const sc = s.scans[r]
    const where = sc.pc === 'Snap' ? 'not scanning' : `at ${sc.pc}`
    return `replica ${r + 1} ${where}: snapshot (${sc.sC}, ${sc.sM}) from epoch ${sc.sEp}, age ${s.snapAge[r]}; candidate = ${
      sc.cand ? 'TRUE' : 'FALSE'
    }; re-read (${sc.rC}, ${sc.rM})`
  }
  return [
    `owner = ${s.owner}, epoch = ${s.epoch}`,
    `ctrDB = ${s.ctrDB}, machDB = ${s.machDB}`,
    `ctrUp = ${s.ctrUp ? 'TRUE' : 'FALSE'}, machUp = ${s.machUp ? 'TRUE' : 'FALSE'}, age = ${s.age}`,
    scanLine(0),
    scanLine(1),
  ]
}

export function OrphanCheck({ initial = 'race' }: { initial?: string }) {
  const [key, setKey] = useState<string>(initial)
  const option = OPTIONS.find((o) => o.key === key) ?? OPTIONS[0]
  return <OrphanRun key={key} option={option} onPick={setKey} />
}

function OrphanRun({ option, onPick }: { option: Option; onPick: (k: string) => void }) {
  const groupName = useId()
  const selectId = useId()
  const run = useMemo(() => exploreOrphan(option.design), [option])
  const { ex, error } = run
  const drawn = ex.nodes.length <= DRAW_LIMIT
  const layout = useMemo(() => layoutGraph(ex, VIEW, {}), [ex])
  const { phase, k, run: runBfs, finish } = useBfs(ex.order.length)
  const progress = useProgress(ex, layout, k)
  const done = phase === 'done'
  const hold = useMemo(
    () => (error ? null : PROPERTIES.map((p) => ({ name: p.name, ok: leadsToHolds(ex, p.p, p.q) }))),
    [ex, error],
  )
  const [hover, setHover] = useState<number | null>(null)
  const [selected, setSelected] = useState<number | null>(null)

  const trace = done && error ? traceTo(ex, error.node) : []
  const counts = `${progress.generated.toLocaleString()} states generated, ${progress.discovered.toLocaleString()} distinct states found, ${Math.max(0, progress.queue).toLocaleString()} states left on queue.`
  const finalCounts = `${ex.generated.toLocaleString()} states generated, ${ex.nodes.length.toLocaleString()} distinct states found, ${run.left.toLocaleString()} states left on queue.`
  const shown = hover ?? selected
  const readout = shown !== null && shown < ex.nodes.length ? describe(ex.nodes[shown].state) : null

  return (
    <Lab
      className="oc-check"
      title="Model-check the collector: pick a design, then run TLC on it."
      footer={
        <span className="oc-foot">
          Educational browser model checker. The counts match TLC 1.8.0 on <code>OrphanCleanup.tla</code> with the same
          constants.
        </span>
      }
    >
      <div className="oc-check-grid">
        <div className="oc-pick">
          <fieldset className="oc-designs">
            <legend>Design</legend>
            {OPTIONS.map((o) => (
              <label key={o.key} className={`oc-design ${o.key === option.key ? 'is-on' : ''}`}>
                <input
                  type="radio"
                  name={groupName}
                  value={o.key}
                  checked={o.key === option.key}
                  onChange={() => onPick(o.key)}
                />
                <span>{o.label}</span>
              </label>
            ))}
          </fieldset>
          <label className="oc-select-wrap" htmlFor={selectId}>
            <span className="oc-select-label">Design</span>
            <select id={selectId} className="oc-select" value={option.key} onChange={(e) => onPick(e.target.value)}>
              {OPTIONS.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <p className="oc-design-note">{option.note}</p>
        </div>

        <div className="oc-check-main">
          {/* Folded by default, so the graph, output, and trace fit in one window. */}
          <details className="oc-code">
            <summary>The collector&rsquo;s re-check and kill, as written in the spec</summary>
            <Code code={CONFIRM_KILL} />
          </details>
          <div className="oc-actions">
            <Button variant="primary" onClick={() => (drawn ? runBfs() : finish())}>
              {phase === 'running' ? 'Skip to the result' : done ? 'Run TLC again' : 'Run TLC'}
            </Button>
          </div>

          {drawn ? (
            <div className="oc-graph">
              <FitGraph
                ex={ex}
                layout={layout}
                k={k}
                phase={phase}
                trace={trace}
                bad={done && error ? [error.node] : []}
                hover={hover}
                onHover={setHover}
                selected={selected}
                onSelect={setSelected}
              />
            </div>
          ) : (
            <p className="oc-too-big">
              This design has {ex.nodes.length.toLocaleString()} distinct states, too many to draw here. The counts below are
              the ones TLC reports.
            </p>
          )}
          <div className="oc-readout" aria-live="polite">
            {readout ? (
              <span className="oc-readout-lines">
                {readout.map((l) => (
                  <span key={l}>{l}</span>
                ))}
              </span>
            ) : (
              <span className="mc-dim">
                {drawn ? 'Point at, tap, or tab to a state in the graph to read its variables.' : 'The state readout needs a drawn graph.'}
              </span>
            )}
          </div>

          <pre className="mc-console oc-console" aria-live="polite">
            {phase === 'idle' ? (
              <span className="mc-dim">TLC is waiting for this design&rsquo;s constants.</span>
            ) : (
              <>
                {drawn && phase === 'running' ? counts : finalCounts}
                {'\n'}
                {done && error && (
                  <span className="mc-err">
                    {`Error: The first argument of Assert evaluated to FALSE; the second argument was:\n"${ASSERT_LINE}"`}
                  </span>
                )}
                {done && !error && (
                  <span className="mc-ok">
                    {`Model checking completed. No error has been found.\n`}
                    {hold?.map((h) => `${h.name}: ${h.ok ? 'holds' : 'violated'}`).join('\n')}
                  </span>
                )}
              </>
            )}
          </pre>

          {done && error && (
            <div className="trace oc-trace" role="region" aria-label="Error trace">
              <div className="trace-head">Error-Trace</div>
              <table>
                <thead>
                  <tr>
                    <th>Step</th>
                    <th>owner</th>
                    <th>container</th>
                    <th>machine</th>
                    <th>snapshot</th>
                    <th>re-read</th>
                  </tr>
                </thead>
                <tbody>
                  {trace.map((id, i) => {
                    const s = ex.nodes[id].state
                    const via = ex.nodes[id].via
                    const sc = s.scans[0]
                    const started = sc.pc !== 'Snap'
                    const reread = option.design.doubleCheck && (sc.pc === 'ReMach' || sc.pc === 'Kill')
                    return (
                      <tr key={id}>
                        <th scope="row">
                          <span className="trace-num">{i + 1}</span>
                          <span className={`trace-action ${via ? `t${via.proc}` : ''}`}>
                            {via ? `${via.label}` : 'Initial predicate'}
                          </span>
                        </th>
                        <td>{`${s.owner} (e${s.epoch})`}</td>
                        <td>{short(s.ctrDB)}</td>
                        <td>{short(s.machDB)}</td>
                        <td>{started ? `${short(sc.sC)}, ${short(sc.sM)}` : '–'}</td>
                        <td>{reread ? `${short(sc.rC)}, ${short(sc.rM)}` : '–'}</td>
                      </tr>
                    )
                  })}
                  <tr className="trace-stutter">
                    <th scope="row">
                      <span className="trace-num">{trace.length + 1}</span>
                      <span className={`trace-action t${error!.proc}`}>{`Kill(${error!.proc}): assert fails`}</span>
                    </th>
                    <td colSpan={5}>
                      The container record is Running, and the assert requires it to be Terminated before a kill. TLC stops here.
                    </td>
                  </tr>
                </tbody>
              </table>
              <p className="oc-trace-note">
                <span>container</span> and <span>machine</span> are the database records. <span>snapshot</span> and{' '}
                <span>re-read</span> are replica 1&rsquo;s scan, as (container, machine).
              </p>
            </div>
          )}

          {done && !error && (
            <ul className="oc-props" aria-label="Properties">
              {hold?.map((h) => (
                <li key={h.name} className={h.ok ? 'is-ok' : 'is-bad'}>
                  <code>{h.name}</code> {h.ok ? '✓ holds' : '✗ violated'}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Lab>
  )
}
