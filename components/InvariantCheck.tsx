'use client'

import { useEffect, useMemo, useState } from 'react'
import { traceTo } from '../lib/checker.ts'
import { checkCounter, SPLIT, type CounterState } from '../lib/counter.ts'
import { Code } from './Code.tsx'
import { edgeSeen, layoutGraph, probeDuration, FitGraph, useExplainedBfs, type Probe, type ProbeTerm } from './StateGraph.tsx'
import { Button, Lab, Segmented } from './ui.tsx'
import { counterView } from './views.ts'
import { useReducedMotion } from './motion.ts'

// An invariant is checked on each state, the moment the search finds it. TLC
// stops at the first state that breaks it and prints the shortest path there.

const allDone = (s: CounterState) => s.pc.every((p) => p === 'Done')

// Each invariant also says how to evaluate it on a state, term by term, so the
// card under a new state can pull the values out of its box.
const INVARIANTS = {
  done: {
    terms: (s: CounterState): ProbeTerm[] => [
      { name: 'Done', value: allDone(s) ? 'yes' : 'no', from: 'dots' },
      { op: '⇒' },
      { name: 'counter', value: String(s.counter), from: { cell: 1 } },
      { op: '=' },
      { name: 'N', value: '2', from: 'const' },
    ],
    note: (s: CounterState) => (allDone(s) ? undefined : 'not done yet, so it holds'),
    label: 'Done ⇒ counter = 2',
    name: 'CounterIsNWhenDone',
    code: String.raw`CounterIsNWhenDone ==
  (\A t \in Processes: pc[t] = "Done") => counter = N`,
    holds: (s: CounterState) => !s.pc.every((p) => p === 'Done') || s.counter === 2,
    why: (s: CounterState) =>
      s.pc.every((p) => p === 'Done')
        ? `both threads are done and counter = ${s.counter}`
        : 'not every thread is done yet',
  },
  atMost: {
    terms: (s: CounterState): ProbeTerm[] => [
      { name: 'counter', value: String(s.counter), from: { cell: 1 } },
      { op: '≤' },
      { name: 'N', value: '2', from: 'const' },
    ],
    note: (_: CounterState) => undefined,
    label: 'counter ≤ 2',
    name: 'CounterAtMostN',
    code: String.raw`CounterAtMostN == counter <= N`,
    holds: (s: CounterState) => s.counter <= 2,
    why: (s: CounterState) => `counter = ${s.counter}`,
  },
} as const

type Key = keyof typeof INVARIANTS

const fmt = (s: CounterState) => `[${s.temp[0]} | ${s.counter} | ${s.temp[1]}]`

export function InvariantCheck() {
  const [which, setWhich] = useState<Key>('done')
  return <InvariantRun key={which} which={which} onChange={setWhich} />
}

function InvariantRun({ which, onChange }: { which: Key; onChange: (k: Key) => void }) {
  const inv = INVARIANTS[which]
  const { ex } = useMemo(() => checkCounter(2, SPLIT), [])
  const layout = useMemo(() => layoutGraph(ex, counterView(2, SPLIT), { boxes: true, dy: 70 }), [ex])

  // Node ids are assigned in discovery order, so the first bad id is the first one TLC finds.
  const firstBad = ex.nodes.find((nd) => !inv.holds(nd.state))?.id ?? null
  const limit = firstBad === null ? undefined : layout.expandedAt[ex.nodes[firstBad].parent] + 1
  const { phase, k, j, focus, paused, slow, run, step, total } = useExplainedBfs(ex, layout, {
    slowFirst: 2,
    limit,
    startDelay: 2700,
    edgeDelay: 3100,
  })
  const done = phase === 'done'
  const reduce = useReducedMotion()

  // In slow steps, evaluate the invariant on screen: on the initial state first,
  // then on each new state as its step is drawn.
  const probeNode = (() => {
    if (phase !== 'running' || reduce) return null
    if (k === 0 && j === -1 && slow) return 0
    if (focus && focus.shown > 0 && !edgeSeen(ex, layout, k, focus.node, focus.shown - 1))
      return ex.edges[layout.out[focus.node][focus.shown - 1]].to
    return null
  })()
  const probe: Probe | null =
    probeNode === null
      ? null
      : {
          node: probeNode,
          terms: inv.terms(ex.nodes[probeNode].state),
          result: inv.holds(ex.nodes[probeNode].state),
          note: inv.note(ex.nodes[probeNode].state),
        }
  // The box gets its ✓ or ✗ only once the card has worked it out.
  const probeKey = probe ? `${probe.node}-${k}-${j}` : null
  const [settled, setSettled] = useState<string | null>(null)
  useEffect(() => {
    if (!probe || !probeKey) return
    const t = setTimeout(() => setSettled(probeKey), probeDuration(probe))
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [probeKey])

  const shown = focus ? layout.out[focus.node].slice(0, focus.shown) : []
  const visible = new Set(ex.nodes.filter((nd) => layout.discoveredAt[nd.id] <= k).map((nd) => nd.id))
  for (const i of shown) visible.add(ex.edges[i].to)
  if (phase === 'idle') visible.clear()
  const badges = new Map(
    [...visible]
      .filter((id) => !(probe && probe.node === id && settled !== probeKey))
      .map((id) => [id, inv.holds(ex.nodes[id].state)]),
  )
  const failed = done && firstBad !== null
  // TLC reports the violation before queueing the bad state, so it isn't counted as waiting.
  const queue = visible.size - Math.min(k, total) - (focus ? 1 : 0) - (failed ? 1 : 0)

  const narration = (() => {
    if (phase === 'idle') return `TLC checks ${inv.name} on every state, as soon as it reaches the state.`
    if (failed) {
      const s = ex.nodes[firstBad].state
      return `✗ Found it: ${fmt(s)} breaks the invariant (${inv.why(s)}). TLC stops right here, with states still on the queue, and prints the shortest path from the start.`
    }
    if (done) return `✓ All ${ex.nodes.length} reachable states satisfy ${inv.name}. An invariant holds when it is true in every state.`
    if (focus && focus.shown > 0) {
      const e = ex.edges[layout.out[focus.node][focus.shown - 1]]
      const to = ex.nodes[e.to].state
      if (edgeSeen(ex, layout, k, focus.node, focus.shown - 1))
        return `T${e.proc}: ${e.label} leads to ${fmt(to)}, a state TLC has already checked.`
      return `T${e.proc}: ${e.label} reaches a new state ${fmt(to)}. Plug its values into the invariant: ${inv.why(
        to,
      )}, so ${inv.holds(to) ? 'it holds ✓' : 'it fails ✗'}.`
    }
    if (focus) return `Take ${fmt(ex.nodes[focus.node].state)} off the queue and look at every step out of it.`
    if (k === 0)
      return `Start with the initial state ${fmt(ex.nodes[0].state)}. Pull its values into the invariant: ${inv.why(
        ex.nodes[0].state,
      )}, so it holds. ✓`
    return 'Each new state gets the same check, in the order the search finds it.'
  })()

  return (
    <Lab
      className="inv"
      title="An invariant is checked on each state, the moment the search reaches it."
      footer={
        <Segmented
          label="Invariant"
          value={which}
          onChange={onChange}
          options={(Object.keys(INVARIANTS) as Key[]).map((k) => ({ value: k, label: INVARIANTS[k].label }))}
        />
      }
    >
      <div className="inv-top">
        <Code code={inv.code} />
        <div className="tvc-actions">
          <Button variant="primary" onClick={run}>
            {phase === 'running' && !paused ? 'Skip to the result' : paused ? 'Run the rest' : done ? 'Run TLC again' : 'Run TLC'}
          </Button>
          <Button onClick={step} disabled={phase === 'running' && !paused}>
            Expand one state
          </Button>
          <span className="checker-note">Educational browser model checker. Results for this example verified against TLC 1.8.0.</span>
        </div>
      </div>
      <div className="mc-graph">
        <FitGraph
            ex={ex}
            layout={layout}
            k={k}
            phase={phase}
            focus={focus}
            zoom={!!focus}
            frame={probe && !focus ? [probe.node] : null}
            probe={probe}
            badges={badges}
            trace={failed ? traceTo(ex, firstBad) : []}
            bad={failed ? [firstBad] : []}
          />
      </div>
      <pre className="mc-console" aria-live="polite">
        {phase === 'idle' ? (
          <span className="mc-dim">{`INVARIANT ${inv.name}`}</span>
        ) : (
          <>
            {`${visible.size} distinct states found, ${Math.max(0, queue)} states left on queue.\n`}
            {failed && <span className="mc-err">{`Error: Invariant ${inv.name} is violated.`}</span>}
            {done && !failed && <span className="mc-ok">Model checking completed. No error has been found.</span>}
          </>
        )}
      </pre>
      <p className={`tvc-verdict ${failed ? 'is-bad' : done ? 'is-ok' : ''}`} aria-live="polite">
        {narration}
      </p>
    </Lab>
  )
}
