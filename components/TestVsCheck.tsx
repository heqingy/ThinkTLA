'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { checkCounter, realisticSchedule, replay, SPLIT, type CounterState } from '../lib/counter.ts'
import { Code } from './Code.tsx'
import { FitFrame } from './fit.tsx'
import { edgeSeen, layoutGraph, FitGraph, useExplainedBfs } from './StateGraph.tsx'
import { counterView } from './views.ts'
import { Button } from './ui.tsx'
import { useReducedMotion } from './motion.ts'

// Left: how we usually test concurrent code (run it, assert, repeat in CI) and
// why that test is flaky. Right: TLC exploring every state of the same design,
// breadth first, and failing the same way every time.

const TEST = `test "counter ends at 2":
    counter = 0
    start thread 1: increment()
    start thread 2: increment()
    wait for both threads
    assert counter == 2`

const SPEC = String.raw`process t \in {1, 2} begin
  read:  temp[self] := counter;
  add:   temp[self] := temp[self] + 1;
  write: counter := temp[self];
end process;
\* property: <>[](counter = 2)`

const CI_RUNS = 200
const COLS = 20
/** Chance the scheduler switches threads after any one step; gives a ~2% failure rate. */
const PREEMPT = 0.01

type Run = { ok: boolean; counter: number }

function runOnce(): Run {
  const counter = replay(2, realisticSchedule(2, PREEMPT)).at(-1)!.counter
  return { ok: counter === 2, counter }
}

export function TestVsCheck() {
  return (
    <FitFrame className="tvc-frame" header="The same bug, tested and model checked.">
      <div className="tvc">
        <TestPanel />
        <CheckPanel />
      </div>
    </FitFrame>
  )
}

function TestPanel() {
  const reduce = useReducedMotion()
  const [runs, setRuns] = useState<Run[]>([])
  const [shown, setShown] = useState(0)
  const raf = useRef<number | null>(null)
  useEffect(() => () => {
    if (raf.current) cancelAnimationFrame(raf.current)
  }, [])

  const reveal = (from: number, to: number) => {
    if (raf.current) cancelAnimationFrame(raf.current)
    if (reduce || to - from <= 1) return setShown(to)
    const start = performance.now()
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / 2200)
      setShown(Math.round(from + (to - from) * k))
      if (k < 1) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }

  const runTest = () => {
    const next = runs.length >= CI_RUNS ? [runOnce()] : [...runs, runOnce()]
    setRuns(next)
    reveal(next.length - 1, next.length)
  }
  const runCi = () => {
    const next = Array.from({ length: CI_RUNS }, runOnce)
    setRuns(next)
    reveal(0, CI_RUNS)
  }

  const visible = runs.slice(0, shown)
  const failed = visible.map((r, i) => ({ ...r, i })).filter((r) => !r.ok)
  const last = visible.at(-1)
  const flaky = failed.length > 0 && failed.length < visible.length

  return (
    <section className="tvc-panel is-test" aria-labelledby="tvc-test">
      <h3 id="tvc-test">Test it</h3>
      <Code code={TEST} />
      <div className="tvc-actions">
        <Button onClick={runTest}>Run the test</Button>
        <Button variant="primary" onClick={runCi}>
          Run it 200 times in CI
        </Button>
      </div>

      <div className="tvc-viz">
        <div className="tvc-viz-head">
          <span>CI history (simulated)</span>
          {flaky && <span className="tvc-flaky">flaky</span>}
        </div>
        <div className="tvc-runs-box">
          <ol className="tvc-runs" style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)` }} aria-label={`${visible.length} test runs, ${failed.length} failed`}>
            {Array.from({ length: CI_RUNS }, (_, i) => {
              const r = visible[i]
              return (
                <li
                  key={i}
                  className={!r ? 'is-empty' : r.ok ? 'is-pass' : 'is-fail'}
                  title={r ? `run #${i + 1}: ${r.ok ? 'passed' : `failed, counter was ${r.counter}`}` : undefined}
                />
              )
            })}
          </ol>
          <pre className="tvc-log" aria-live="polite">
            {visible.length === 0 && <span className="tvc-dim">No runs yet.</span>}
            {visible.length > 0 && failed.length === 0 && (
              <span className="tvc-pass">
                {visible.length === 1 ? 'run #1  PASS' : `runs #1–#${visible.length}  all PASS`}
              </span>
            )}
            {failed.slice(0, 2).map((f) => (
              <span key={f.i}>
                <span className="tvc-fail">{`run #${f.i + 1}  FAIL  counter = ${f.counter}, want 2`}</span>
                {'\n'}
                {visible[f.i + 1] && (
                  <span className={visible[f.i + 1].ok ? 'tvc-pass' : 'tvc-fail'}>
                    {`run #${f.i + 2}  ${visible[f.i + 1].ok ? 'PASS  (retry)' : 'FAIL'}`}
                  </span>
                )}
                {'\n'}
              </span>
            ))}
            {failed.length > 2 && <span className="tvc-dim">{`… ${failed.length - 2} more failures`}</span>}
          </pre>
        </div>
      </div>

      <p className={`tvc-verdict ${failed.length ? 'is-bad' : ''}`} aria-live="polite">
        {visible.length === 0 && 'Each square will be one test run.'}
        {visible.length > 0 && failed.length === 0 && visible.length < CI_RUNS && (
          <>
            {last?.ok && visible.length === 1 ? 'It passed. ' : ''}
            {visible.length} run{visible.length > 1 ? 's' : ''}, no failures. Try running it in CI.
          </>
        )}
        {visible.length === CI_RUNS && failed.length === 0 &&
          'All 200 runs passed this time. The bug is still there: the scheduler just never interleaved the threads the wrong way.'}
        {failed.length > 0 && (
          <>
            Flaky: {failed.length} of {visible.length} runs failed. Same code, same test, different results, and a
            retry usually passes.
          </>
        )}
      </p>
    </section>
  )
}

const fmt = (s: CounterState) => `[${s.temp[0]} | ${s.counter} | ${s.temp[1]}]`

function CheckPanel() {
  const { ex, verdict } = useMemo(() => checkCounter(2, SPLIT), [])
  const layout = useMemo(
    () => layoutGraph(ex, counterView(2, SPLIT), { width: 400, depthLabels: false, boxes: true, dy: 70 }),
    [ex],
  )
  const [runs, setRuns] = useState(0)
  const { phase, k, j, focus, paused, slow, run, step } = useExplainedBfs(ex, layout, {
    slowFirst: 3,
    onDone: () => setRuns((r) => r + 1),
  })
  const done = phase === 'done'
  const total = ex.order.length

  // Live counts, including the step being drawn right now.
  const shown = focus ? layout.out[focus.node].slice(0, focus.shown) : []
  const discovered = new Set(ex.nodes.filter((nd) => layout.discoveredAt[nd.id] <= k).map((nd) => nd.id))
  for (const i of shown) discovered.add(ex.edges[i].to)
  const taken = Math.min(k, total) + (focus ? 1 : 0)
  const queue = discovered.size - taken

  const steps = verdict.trace
    .slice(1)
    .map((id) => ex.nodes[id].via!)
    .map((v) => `${v.label}(${v.proc})`)
  const finalCounter = verdict.bad !== null ? ex.nodes[verdict.bad].state.counter : null

  const narration = (() => {
    if (phase === 'idle')
      return 'Each box will be one state: temp[1] | counter | temp[2]. Each arrow will be one step, labeled with the thread and the action it ran.'
    if (done) return null
    if (focus) {
      const u = ex.nodes[focus.node]
      const out = layout.out[focus.node]
      if (focus.shown === 0) {
        return out.length
          ? `Take state ${fmt(u.state)} off the queue. Each thread that can still move gives one step out of it.`
          : `Take state ${fmt(u.state)} off the queue. Both threads are done, so no step leaves it: it is a final state.`
      }
      const e = ex.edges[out[focus.shown - 1]]
      const to = ex.nodes[e.to].state
      const seen = edgeSeen(ex, layout, k, focus.node, focus.shown - 1)
      const sameNumbers = fmt(to) === fmt(u.state)
      const what = {
        read: `copies counter into temp[${e.proc}]`,
        add: `adds 1 to temp[${e.proc}]`,
        write: `writes temp[${e.proc}] to counter`,
      }[e.label]
      const moved = sameNumbers
        ? ` The numbers look the same, but Thread ${e.proc} is one step further, so it is a different state.`
        : ''
      return seen
        ? `T${e.proc}: ${e.label}. Thread ${e.proc} ${what}, which leads to ${fmt(to)}. That state is already in the graph, so TLC doesn’t queue it again.`
        : `T${e.proc}: ${e.label}. Thread ${e.proc} ${what}: new state ${fmt(to)}, added to the queue.${moved}`
    }
    if (k === 0) return 'Start: the queue holds only the initial state, where both threads are about to read.'
    if (slow || paused)
      return `That state is done. ${queue} state${queue === 1 ? '' : 's'} wait${queue === 1 ? 's' : ''} in the queue, and TLC takes the oldest one next.`
    return 'The rest of the search goes the same way, just faster: take a state off the queue, add each new state one step away.'
  })()

  return (
    <section className="tvc-panel is-check" aria-labelledby="tvc-check">
      <h3 id="tvc-check">Check it</h3>
      <Code code={SPEC} />
      <div className="tvc-actions">
        <Button variant="primary" onClick={run}>
          {phase === 'running' && !paused ? 'Skip to the result' : paused ? 'Run the rest' : runs ? 'Run TLC again' : 'Run TLC'}
        </Button>
        <Button onClick={step} disabled={phase === 'running' && !paused}>
          {paused ? 'Expand the next state' : 'Expand one state'}
        </Button>
      </div>

      <div className="tvc-viz">
        <div className="tvc-viz-head">
          <span>State graph</span>
          <span className="sg-key" aria-label="Each box shows temp[1], counter, temp[2]">
            <span className="t1">temp[1]</span>
            <span className="sg-key-c">counter</span>
            <span className="t2">temp[2]</span>
          </span>
        </div>
        <div className="tvc-graph">
          <FitGraph min={210}
              ex={ex}
              layout={layout}
              k={k}
              phase={phase}
              focus={focus}
              zoom={!!focus}
              trace={done ? verdict.trace : []}
              bad={done ? verdict.badTerminals : []}
            />
        </div>
        <span className="tvc-count" aria-live="polite">
          {phase === 'idle' ? 'Not run yet.' : `${discovered.size} states found, ${Math.max(0, queue)} on queue.`}{' '}
          <span className="checker-note">Educational browser model checker. Results for this example verified against TLC 1.8.0.</span>
        </span>
      </div>

      <p className={`tvc-verdict ${done ? 'is-bad' : ''} ${focus ? 'is-live' : ''}`} aria-live="polite">
        {narration}
        {done && runs <= 1 && (
          <>
            ✗ Fails, deterministically. TLC visited all {ex.nodes.length} states and found the final state with
            counter = {finalCounter}, plus the exact steps to it: {steps.join(' → ')}.
          </>
        )}
        {done && runs > 1 && (
          <>✗ Run {runs}: the same {ex.nodes.length} states and the same counterexample. A model checker has no lucky runs.</>
        )}
      </p>
    </section>
  )
}
