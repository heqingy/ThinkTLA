'use client'

import { useEffect, useMemo, useState } from 'react'
import { CHECKS, DESIGNS, runCheck, type Check, type Design } from '../lib/split-brain-restart.ts'
import { DESIGN_NOTE, DIFF } from '../lib/split-brain-restart-sources.ts'
import { Code } from './Code.tsx'
import { SpecDiff } from './SpecDiff.tsx'
import { Lab, Segmented } from './ui.tsx'

const SHORT: Record<Check, string> = {
  coordinatorProtected: 'Protected',
  noOutage: 'No outage',
  eventuallyCoordinator: 'Eventually a driver',
  eventuallyOneCoordinator: 'Eventually one driver',
}

const CHECK_OPTIONS = CHECKS.map((c) => ({ value: c.value, label: SHORT[c.value] }))

const DESIGN_KEY: Record<Design, 'original' | 'fix1' | 'fix2'> = {
  original: 'original',
  fix1: 'fix1',
  fix2: 'fix2',
}

/** Why the check holds or fails for this design, in the terms of the run. */
function explain(design: Design, check: Check, ok: boolean): string {
  if (check === 'coordinatorProtected') {
    if (ok) {
      return design === 'fix1'
        ? 'Holds. The driver the other controller created is not in the task’s list, so this controller’s remove step can’t take it out.'
        : design === 'fix2'
          ? 'Holds. The new driver carries the new generation, and the remove step only takes older generations.'
          : ''
    }
    return 'Fails at step 5. Controller 2 has started and paused before its remove step. Controller 1 finishes the restart, so the task is done and the group has a driver. Controller 2’s remove step still runs later, and this design’s remove takes out every worker, driver included. The driver is still there, but a pending removal would take it out.'
  }
  if (check === 'noOutage') {
    if (ok) return 'Holds, for the same reason as “Protected”: the driver is never removed after it is created.'
    return 'Fails at step 6, one step after “Protected”. Controller 2 wakes up and its remove step takes out the driver that controller 1 created. The restart is done and the group is empty. The timeline below steps through this run.'
  }
  if (check === 'eventuallyCoordinator') {
    return ok
      ? 'Holds under weak fairness, in every design. The outage is temporary: the paused controller still runs its create step, so the group ends with a driver. A liveness property can’t see the bug. The safety invariant does.'
      : ''
  }
  return ok
    ? ''
    : 'Fails in every design. When both controllers run their create step, the group ends with two drivers, and with more controllers it could end with more. Neither fix stops that. Making it hold takes a reconcile loop that removes extra drivers until one is left. That loop is out of scope here, so the model doesn’t include it.'
}

export function SplitBrainLab() {
  const [design, setDesign] = useState<Design>('original')
  const [check, setCheck] = useState<Check>('coordinatorProtected')
  // On phones the matrix starts collapsed; on wider screens it is open.
  const [wide, setWide] = useState(true)
  useEffect(() => setWide(window.matchMedia('(min-width: 521px)').matches), [])

  // Every check on every design, run once in the browser.
  const all = useMemo(() => {
    const m = new Map<string, ReturnType<typeof runCheck>>()
    for (const d of DESIGNS) for (const c of CHECKS) m.set(`${d.value}|${c.value}`, runCheck(d.value, c.value))
    return m
  }, [])

  const r = all.get(`${design}|${check}`)!
  const kind = CHECKS.find((c) => c.value === check)!.kind
  const name = CHECKS.find((c) => c.value === check)!.name
  const verdict = explain(design, check, r.ok)

  return (
    <Lab className="sb-lab" title="Check the restart with each design">
      <div className="sb-controls">
        <div className="sb-desk">
          <Segmented label="Design" value={design} onChange={setDesign} options={DESIGNS} />
          <Segmented label="Property" value={check} onChange={setCheck} options={CHECK_OPTIONS} />
        </div>
        <div className="sb-selects">
          <label className="sb-select">
            <span>Design</span>
            <select value={design} onChange={(e) => setDesign(e.target.value as Design)}>
              {DESIGNS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <label className="sb-select">
            <span>Property</span>
            <select value={check} onChange={(e) => setCheck(e.target.value as Check)}>
              {CHECKS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="sb-grid">
        <div className="sb-col">
          <p className="sb-note">{DESIGN_NOTE[DESIGN_KEY[design]]}</p>
          <div className="sb-scroll">
            {design === 'original' ? (
              <Code code={DIFF.original} caption="What the remove step takes out in the original spec" />
            ) : (
              <SpecDiff
                key={design}
                unified={DIFF[DESIGN_KEY[design]]}
                compact
                caption="What this design changes, against the original spec"
              />
            )}
          </div>
        </div>
        <div className="sb-col">
          <details className="sb-details" open={wide}>
          <summary>All checks, every design</summary>
          <table className="sb-matrix">
            <caption>Every check, every design (the browser checker)</caption>
            <thead>
              <tr>
                <th scope="col">Design</th>
                {CHECKS.map((c) => (
                  <th key={c.value} scope="col">
                    {SHORT[c.value]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {DESIGNS.map((d) => (
                <tr key={d.value}>
                  <th scope="row">{d.label}</th>
                  {CHECKS.map((c) => {
                    const res = all.get(`${d.value}|${c.value}`)!
                    const on = d.value === design && c.value === check
                    return (
                      <td key={c.value}>
                        <button
                          type="button"
                          className={`sb-cell ${res.ok ? 'is-ok' : 'is-bad'} ${on ? 'is-on' : ''}`}
                          aria-pressed={on}
                          aria-label={`${d.label}, ${c.label}: ${res.ok ? 'holds' : 'fails'}`}
                          onClick={() => {
                            setDesign(d.value)
                            setCheck(c.value)
                          }}
                        >
                          {res.ok ? '✓' : '✗'}
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          </details>
          <pre className="sb-console" aria-live="polite">
            {r.ok ? (
              <span className="mc-ok">Model checking completed. No error has been found.</span>
            ) : (
              <>
                <span className="mc-err">
                  {kind === 'invariant'
                    ? `Error: Invariant ${name} is violated.`
                    : `Error: Temporal property ${name} was violated.`}
                </span>
                {'\n'}
                <span className="mc-dim">
                  {kind === 'invariant'
                    ? `Counterexample: ${r.trace.length - 1} steps, the timeline below shows them.`
                    : `Counterexample: ${r.trace.length - 1} steps, then stuttering forever.`}
                </span>
              </>
            )}
            {'\n'}
            {kind === 'invariant'
              ? `${r.generated} states generated, ${r.found} distinct states found, ${r.queue} states left on queue.`
              : `${r.generated} states generated, ${r.found} distinct states found, 0 states left on queue.`}
          </pre>
        </div>
      </div>
      <p className={`tvc-verdict sb-verdict ${r.ok ? 'is-ok' : 'is-bad'}`} aria-live="polite">
        {r.ok ? '✓ ' : '✗ '}
        {verdict || (r.ok ? 'Holds.' : '')}
      </p>
      <p className="checker-note is-block">
        Browser checker on the same spec as TLC 1.8.0. The counts match the TLC runs in the “Run it in real TLC” box.
      </p>
    </Lab>
  )
}
