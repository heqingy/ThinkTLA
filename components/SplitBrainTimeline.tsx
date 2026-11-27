'use client'

import { useMemo, useState } from 'react'
import {
  holds,
  replay,
  runCheck,
  scheduleOf,
  wouldRemove,
  type Design,
  type SbState,
  type ScheduleStep,
} from '../lib/split-brain-restart.ts'
import { Button, Lab, Segmented } from './ui.tsx'
import { DRIVER_TONE, TASK_TONE, WORKER_TONE } from './split-brain-tones.ts'

// The counterexample from the original design, one step per row. Each column is
// one actor. A controller's remove step can be pending for a long time (it is
// the paused one), so it shows what that step would take out, and then does it.

const DESIGNS_TL: { value: Design; label: string }[] = [
  { value: 'original', label: 'Original' },
  { value: 'fix1', label: 'Fix 1' },
  { value: 'fix2', label: 'Fix 2' },
]

const ids = (ws: { id: number }[]) => ws.map((w) => w.id).join(', ')

/** Lane 0 is the request handler, lanes 1 and 2 are the controllers. */
function describe(design: Design, step: ScheduleStep, prev: SbState, next: SbState): string {
  const c = step.proc - 1
  if (step.label === 'Request') {
    if (design === 'fix1') return `Writes the restart task. The task lists workers ${ids(prev.workers)}.`
    if (design === 'fix2') return `Writes the restart task and bumps the group to generation ${next.taskGen}.`
    return 'Writes the restart task.'
  }
  if (step.label === 'Start') {
    return next.pc[c] === 'Exit' ? 'Sees the task is done and stops.' : 'Picks up the task.'
  }
  if (step.label === 'Remove') {
    const removed = prev.workers.filter((w) => !next.workers.some((x) => x.id === w.id))
    return removed.length ? `Removes workers ${ids(removed)}.` : 'Removes nothing.'
  }
  if (step.label === 'Create') {
    const made = next.workers.filter((w) => !prev.workers.some((x) => x.id === w.id))
    const d = made.find((w) => w.driver)
    const wk = made.find((w) => !w.driver)
    return `Creates driver ${d?.id} and worker ${wk?.id}, and marks the task done.`
  }
  return 'Finishes.'
}

/** What a controller's pending remove step would take out, if it is at its remove step. */
function pending(design: Design, s: SbState, c: 0 | 1): string | null {
  if (!s.done || s.pc[c] !== 'Remove') return null
  const would = s.workers.filter((w) => wouldRemove(design, s, w))
  return would.length ? `Remove step still to run. It would take out ${ids(would)}.` : 'Remove step still to run. It would take out nothing.'
}

/** The group's workers as chips, in the opening diagram's colors (split-brain-tones.ts). */
function GroupChips({ s }: { s: SbState }) {
  if (s.workers.length === 0) return <span className="sb-chip is-muted">empty</span>
  const workers = [...s.workers].sort((a, b) => Number(b.driver) - Number(a.driver) || a.id - b.id)
  return (
    <>
      {!workers[0].driver && <span className="sb-chip is-muted">no driver</span>}
      {workers.map((w) => (
        <span key={w.id} className={`sb-chip is-${w.driver ? DRIVER_TONE : WORKER_TONE}`}>
          {w.driver ? 'driver' : 'worker'} {w.id}
        </span>
      ))}
    </>
  )
}

export function SplitBrainTimeline() {
  const schedule = useMemo(() => scheduleOf('original', runCheck('original', 'noOutage').trace), [])
  const [design, setDesign] = useState<Design>('original')
  const states = useMemo(() => replay(design, schedule), [design, schedule])
  const total = states.length - 1
  // Open at the first step; "Show all" reveals the rest.
  const [k, setK] = useState(Math.min(1, total))
  const shown = Math.min(k, total)

  return (
    <Lab className="sb-lab sb-tl-lab" title="The same run, step by step">
      <div className="sb-controls">
        <Segmented label="Design" value={design} onChange={setDesign} options={DESIGNS_TL} />
        <div className="sb-steps">
          <Button onClick={() => setK(Math.max(0, shown - 1))} disabled={shown === 0}>
            Previous step
          </Button>
          <Button onClick={() => setK(Math.min(total, shown + 1))} disabled={shown >= total}>
            Next step
          </Button>
          <Button onClick={() => setK(total)} disabled={shown >= total}>
            Show all
          </Button>
          <span className="sb-count" aria-live="polite">
            {shown === 0 ? 'Start' : `Step ${shown} of ${total}`}
          </span>
        </div>
      </div>

      <div className="sb-tl" aria-label="Two controllers, step by step">
        <div className="sb-tl-head" aria-hidden>
          <span className="sb-tl-step">Step</span>
          <span className="sb-tl-lane sb-handler">Handler</span>
          <span className="sb-tl-lane t1">Controller 1</span>
          <span className="sb-tl-lane t2">Controller 2</span>
        </div>
        <ol className="sb-tl-rows">
          {Array.from({ length: shown + 1 }, (_, i) => {
            const s = states[i]
            const prev = i > 0 ? states[i - 1] : null
            const step = i > 0 ? schedule[i - 1] : null
            const text = step && prev ? describe(design, step, prev, s) : ''
            const pend1 = pending(design, s, 0)
            const pend2 = pending(design, s, 1)
            // A check is marked on the first row where it fails, not on every row after.
            const failed = (['coordinatorProtected', 'noOutage'] as const).filter(
              (c) => !holds(design, c, s) && (!prev || holds(design, c, prev)),
            )
            return (
              <li key={i} className="sb-tl-row">
                <span className="sb-tl-step">{i}</span>
                <div className="sb-tl-cells">
                  {step?.proc === 0 ? (
                    <span className="sb-act sb-handler">
                      <span className="sb-who">Handler</span>
                      {text}
                    </span>
                  ) : null}
                </div>
                <div className="sb-tl-cells">
                  {step?.proc === 1 ? (
                    <span className="sb-act t1">
                      <span className="sb-who">Controller 1</span>
                      {text}
                    </span>
                  ) : null}
                  {pend1 && (
                    <span className="sb-pend t1">
                      <span className="sb-who">Controller 1</span>
                      {pend1}
                    </span>
                  )}
                </div>
                <div className="sb-tl-cells">
                  {step?.proc === 2 ? (
                    <span className="sb-act t2">
                      <span className="sb-who">Controller 2</span>
                      {text}
                    </span>
                  ) : null}
                  {pend2 && (
                    <span className="sb-pend t2">
                      <span className="sb-who">Controller 2</span>
                      {pend2}
                    </span>
                  )}
                </div>
                <div className={`sb-tl-state tones ${!holds(design, 'noOutage', s) ? 'is-bad' : ''}`}>
                  <span className="sb-tl-part">
                    Group: <GroupChips s={s} />
                  </span>
                  <span className="sb-tl-part">
                    Task:{' '}
                    <span className={`sb-chip is-${TASK_TONE[s.done ? 'done' : s.requested ? 'requested' : 'none']}`}>
                      {s.done ? 'done' : s.requested ? 'requested' : 'none yet'}
                    </span>
                  </span>
                  {failed.map((c) => (
                    <span key={c} className="sb-fail">
                      ✗ {c === 'coordinatorProtected' ? 'Protected' : 'No outage'} fails here
                    </span>
                  ))}
                </div>
              </li>
            )
          })}
        </ol>
      </div>
      <p className="checker-note is-block">
        The steps are TLC’s counterexample to “No outage” on the original design. Fix 1 and Fix 2 replay the same steps, and only the remove step changes.
      </p>
    </Lab>
  )
}
