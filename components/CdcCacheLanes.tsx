'use client'

import { useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { checkAll, exploreCdc, type CdcState, type Fix } from '../lib/cdc-cache.ts'
import { FitBox } from './fit.tsx'
import { useReducedMotion } from './motion.ts'
import { Button, Lab, Segmented } from './ui.tsx'

// Four lanes: the writer, the binlog, the table (what readers see), and the cache. Each step of
// TLC's counterexample moves one value from one lane to another. The verdicts on the side are
// the two properties that matter here, checked on every state the trace has reached so far.

type Scenario = 'b' | 'c' | 'wait'

const SCENARIOS: { value: Scenario; label: string }[] = [
  { value: 'b', label: 'Cache ahead of table' },
  { value: 'c', label: 'Cache goes back' },
  { value: 'wait', label: 'Wait for visibility' },
]

const SCENARIO_FIX: Record<Scenario, Fix> = { b: 'naive', c: 'naive', wait: 'wait' }

const W = 430
const H = 300
const LANE = { writer: 52, binlog: 150, table: 272, cache: 384 } as const
const NAME = { writer: 'Writer', binlog: 'Binlog', table: 'Table', cache: 'Cache' } as const
const BOX_Y = 178
/** Chips land above the boxes, so they never cover the value inside. */
const LAND_Y = BOX_Y - 48
const SLOT_Y = (n: number) => 80 + (n - 1) * 60

type Pt = { x: number; y: number }

/** The TLC trace for a scenario, as states with the step label that reached each one. */
function scenarioSteps(scenario: Scenario) {
  const fix = SCENARIO_FIX[scenario]
  const r = checkAll(fix)
  const ex = exploreCdc(fix)
  const trace = scenario === 'b' ? r.traceB! : r.traceC!
  return trace.map((id, i) => ({
    state: ex.nodes[id].state,
    label: i === 0 ? null : ex.nodes[id].via!.label,
  }))
}

const SCENARIO_STEPS: Record<Scenario, ReturnType<typeof scenarioSteps>> = {
  b: scenarioSteps('b'),
  c: scenarioSteps('c'),
  wait: scenarioSteps('wait'),
}

/** The explanation of one step, from the states on either side of it. */
function caption(prev: CdcState, cur: CdcState, label: string | null): string {
  if (label === null) return 'Start. The binlog, the table, and the cache are all empty (version 0).'
  if (label === 'Append1' || label === 'Append2') {
    const n = cur.binlog.length
    return `The writer appends write ${n} to the binlog. Its version is its position in the binlog: ${n}. Readers of the table still can’t see it.`
  }
  if (label === 'Commit1' || label === 'Commit2') {
    return `The storage engine makes version ${cur.tbl} visible in the table. Readers can see it from now on.`
  }
  if (label === 'Push1' || label === 'Push2') {
    const table = cur.tbl === 0 ? 'nothing yet' : `version ${cur.tbl}`
    const ahead = cur.cache > cur.tbl
      ? ` The cache now holds version ${cur.cache}, which the table doesn’t have. (b) is false.`
      : ` The cache now holds version ${cur.cache}.`
    return `CDC reads binlog entry ${label === 'Push1' ? 1 : 2} and pushes it to the cache. The table holds ${table}.${ahead}`
  }
  // Poll: the same label for the copy and for the final step where the loop ends.
  if (prev.pc.poll !== cur.pc.poll) return 'The poller has nothing left to do, so it stops.'
  if (cur.cache < prev.cache) {
    return `The poller copies the table into the cache. The table holds ${cur.tbl === 0 ? 'nothing' : `version ${cur.tbl}`}, so the cache goes back from version ${prev.cache} to ${cur.tbl}. (c) is false.`
  }
  return `The poller copies the table into the cache: version ${prev.cache} becomes ${cur.tbl}.`
}

export function CdcCacheLanes() {
  const reduce = useReducedMotion()
  const [scenario, setScenario] = useState<Scenario>('b')
  const [step, setStep] = useState(0)
  const steps = SCENARIO_STEPS[scenario]
  const last = steps.length - 1
  const cur = steps[step]
  const prev = step > 0 ? steps[step - 1] : cur
  const seen = steps.slice(0, step + 1).map((s) => s.state)

  // The first step at which each property fails, if it has so far.
  const bAt = seen.findIndex((s) => s.cache > s.tbl)
  const cAt = seen.findIndex((s, i) => i > 0 && s.cache < seen[i - 1].cache)

  const explain = useMemo(() => caption(prev.state, cur.state, cur.label), [prev, cur])
  const st = cur.state
  const pv = prev.state

  // The value that flies this step, and where it goes.
  const flight = useMemo(() => {
    const l = cur.label
    if (!l) return null
    if (l === 'Append1' || l === 'Append2') {
      const n = Number(l.slice(-1))
      return {
        tone: 'writer',
        text: `v${n}`,
        from: { x: LANE.writer, y: SLOT_Y(n) } as Pt,
        to: { x: LANE.binlog, y: SLOT_Y(n) } as Pt,
      }
    }
    if (l === 'Commit1' || l === 'Commit2') {
      const n = st.tbl
      return {
        tone: 'engine',
        text: `v${n}`,
        from: { x: LANE.binlog, y: SLOT_Y(n) } as Pt,
        to: { x: LANE.table, y: LAND_Y } as Pt,
      }
    }
    if (l === 'Push1' || l === 'Push2') {
      const n = Number(l.slice(-1))
      return {
        tone: 'cdc',
        text: `v${n}`,
        from: { x: LANE.binlog, y: SLOT_Y(n) } as Pt,
        to: { x: LANE.cache, y: LAND_Y } as Pt,
      }
    }
    // Poll: copy the table into the cache, unless this is the step where it stops.
    if (pv.pc.poll !== st.pc.poll) return null
    return {
      tone: 'poller',
      text: st.tbl === 0 ? '–' : `v${st.tbl}`,
      from: { x: LANE.table, y: LAND_Y } as Pt,
      to: { x: LANE.cache, y: LAND_Y } as Pt,
    }
  }, [cur.label, pv, st])

  const cacheBack = cur.label !== null && st.cache < pv.cache
  const cacheAhead = st.cache > st.tbl
  const visibleIn = (n: number) => st.tbl >= n

  const next = () => setStep((s) => Math.min(last, s + 1))
  const reset = () => setStep(0)

  return (
    <Lab className="cc-lanes" title="One write, four lanes: the counterexample, step by step.">
      <div className="cc-controls">
        <Segmented
          label="Counterexample"
          value={scenario}
          onChange={(v) => {
            setScenario(v)
            setStep(0)
          }}
          options={SCENARIOS}
        />
      </div>
      <div className="cc-grid">
        <div className="cc-diagram">
          <FitBox ratio={W / H} min={250}>
            <svg viewBox={`0 0 ${W} ${H}`} className="cc-svg" role="img" aria-label={`Four lanes: writer, binlog, table, and cache. Step ${step} of ${last}.`}>
              {(Object.keys(LANE) as (keyof typeof LANE)[]).map((k) => (
                <g key={k} className={`cc-lane cc-lane-${k}`}>
                  <text x={LANE[k]} y={24} className="cc-lane-name">
                    {NAME[k]}
                  </text>
                  <line x1={LANE[k]} x2={LANE[k]} y1={34} y2={H - 40} className="cc-life" />
                </g>
              ))}

              {/* Writer: its two writes, dimmed once appended */}
              {[1, 2].map((n) => {
                const done = st.binlog.length >= n
                return (
                  <g key={`w${n}`} className={`cc-write t1 ${done ? 'is-done' : ''}`}>
                    <rect x={LANE.writer - 32} y={SLOT_Y(n) - 15} width={64} height={30} rx={6} />
                    <text x={LANE.writer} y={SLOT_Y(n) + 4.5}>
                      write {n}
                    </text>
                  </g>
                )
              })}

              {/* Binlog: the entries appended so far, and whether the table already shows them */}
              {[1, 2].map(
                (n) =>
                  st.binlog.length >= n && (
                    <g key={`b${n}`} className="cc-entry t1">
                      <rect x={LANE.binlog - 38} y={SLOT_Y(n) - 15} width={76} height={30} rx={6} />
                      <text x={LANE.binlog} y={SLOT_Y(n) + 4.5}>
                        v{n}
                      </text>
                      <text x={LANE.binlog} y={SLOT_Y(n) + 27} className="cc-tag">
                        {visibleIn(n) ? 'in table' : 'not in table yet'}
                      </text>
                    </g>
                  ),
              )}

              {/* Table: what readers see */}
              <g className="cc-box is-table">
                <rect x={LANE.table - 46} y={BOX_Y - 32} width={92} height={62} rx={8} />
                <text x={LANE.table} y={BOX_Y - 2} className="cc-box-value">
                  {st.tbl === 0 ? '–' : `v${st.tbl}`}
                </text>
                <text x={LANE.table} y={BOX_Y + 16} className="cc-box-sub">
                  version {st.tbl}
                </text>
              </g>

              {/* Cache: what the service holds */}
              <g className={`cc-box is-cache ${cacheAhead ? 'is-ahead' : ''} ${cacheBack ? 'is-back' : ''}`}>
                <rect x={LANE.cache - 46} y={BOX_Y - 32} width={92} height={62} rx={8} />
                <text x={LANE.cache} y={BOX_Y - 2} className="cc-box-value">
                  {st.cache === 0 ? '–' : `v${st.cache}`}
                </text>
                <text x={LANE.cache} y={BOX_Y + 16} className="cc-box-sub">
                  version {st.cache}
                </text>
              </g>
              {cacheAhead && (
                <text x={LANE.cache} y={BOX_Y + 48} className="cc-note is-bad">
                  ahead of the table
                </text>
              )}
              {cacheBack && (
                <text x={LANE.cache} y={BOX_Y + 48} className="cc-note is-bad">
                  went back
                </text>
              )}

              {/* The value moving this step */}
              {flight && (
                <motion.g
                  key={`${scenario}-${step}`}
                  initial={{ x: flight.from.x - flight.to.x, y: flight.from.y - flight.to.y, opacity: 0.3 }}
                  animate={{ x: 0, y: 0, opacity: 1 }}
                  transition={{ duration: reduce ? 0 : 0.7, ease: [0.3, 0.7, 0.3, 1] }}
                >
                  <g transform={`translate(${flight.to.x}, ${flight.to.y})`} className={`cc-chip cc-chip-${flight.tone}`}>
                    <rect x={-26} y={-13} width={52} height={26} rx={13} />
                    <text x={0} y={5}>
                      {flight.text}
                    </text>
                  </g>
                </motion.g>
              )}

              <text x={10} y={H - 12} className="cc-state">
                {`binlog = <<${st.binlog.join(', ')}>>   table = ${st.tbl}   cache = ${st.cache}`}
              </text>
            </svg>
          </FitBox>
        </div>

        <div className="cc-side">
          <p className="cc-caption" aria-live="polite">
            <span className="cc-step">Step {step} of {last}</span> {explain}
          </p>
          <div className="cc-actions">
            <Button variant="primary" onClick={next} disabled={step >= last}>
              {step === 0 ? 'Start' : 'Next step'}
            </Button>
            <Button onClick={() => setStep(last)} disabled={step >= last}>
              Show all
            </Button>
            <Button onClick={reset} disabled={step === 0}>
              Start over
            </Button>
          </div>
          <ul className="cc-verdicts" aria-live="polite">
            <li className={bAt === -1 ? '' : 'is-bad'}>
              <span className="cc-verdict-head">
                <b>(b) cache ≤ table</b>
                <span className="cc-mark">{bAt === -1 ? '✓ so far' : `✗ step ${bAt}`}</span>
              </span>
              <span className="cc-verdict-def">The cache never holds a newer version than the table.</span>
            </li>
            <li className={cAt === -1 ? '' : 'is-bad'}>
              <span className="cc-verdict-head">
                <b>(c) never goes back</b>
                <span className="cc-mark">{cAt === -1 ? '✓ so far' : `✗ step ${cAt}`}</span>
              </span>
              <span className="cc-verdict-def">The cache never moves to an older version.</span>
            </li>
          </ul>
        </div>
      </div>
      <p className="cc-foot">
        Trace from TLC 1.8.0 on the spec, with Fix = {scenario === 'wait' ? '"wait"' : '"naive"'}. {steps.length - 1} steps.
      </p>
    </Lab>
  )
}
