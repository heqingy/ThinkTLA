'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import katex from 'katex'
import { allSchedules, checkCounter, replay, SPLIT, type CounterState } from '../lib/counter.ts'
import { layoutGraph, FitGraph } from './StateGraph.tsx'
import { Button, Lab } from './ui.tsx'
import { counterView } from './views.ts'
import { useReducedMotion } from './motion.ts'
import { withGlyphs } from './Tl.tsx'

// A temporal property is about a whole behavior: a path through the state graph
// from the start, whose last state then repeats forever. Walk one behavior at a
// time and evaluate counter = 2, [](counter = 2) and <>[](counter = 2) along it.

const N = 2
const fmt = (s: CounterState) => `[${s.temp[0]} | ${s.counter} | ${s.temp[1]}]`

function Tex({ tex }: { tex: string }) {
  return <span dangerouslySetInnerHTML={{ __html: katex.renderToString(tex, { throwOnError: false }) }} />
}

export function BehaviorCheck() {
  const reduce = useReducedMotion()
  const { ex } = useMemo(() => checkCounter(N, SPLIT), [])
  const layout = useMemo(() => layoutGraph(ex, counterView(N, SPLIT), { boxes: true, dy: 66 }), [ex])
  const behaviors = useMemo(() => {
    const ids = new Map(ex.nodes.map((nd) => [nd.key, nd.id]))
    const key = (s: CounterState) => `${s.counter}|${s.temp.join(',')}|${s.pc.join(',')}`
    return allSchedules(N).map((schedule) => {
      const states = replay(N, schedule)
      const path = states.map((s) => ids.get(key(s))!)
      return { schedule, states, path, ok: states.at(-1)!.counter === N }
    })
  }, [ex])

  const [idx, setIdx] = useState(0)
  /** How many states of the current behavior have been walked (the tail counts as one more). */
  const [walked, setWalked] = useState(0)
  const [checked, setChecked] = useState<Set<number>>(new Set())
  const [auto, setAuto] = useState(false)
  const [from, setFrom] = useState<number | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const b = behaviors[idx]
  const len = b.states.length + 1 // + the repeated final state
  const complete = walked >= len

  // Walk the current behavior one state at a time.
  useEffect(() => {
    if (complete) {
      setChecked((c) => (c.has(idx) ? c : new Set(c).add(idx)))
      if (auto && idx + 1 < behaviors.length) {
        timer.current = setTimeout(() => go(idx + 1), reduce ? 0 : 500)
      } else if (auto) setAuto(false)
      return
    }
    timer.current = setTimeout(() => setWalked((w) => w + 1), reduce ? 0 : auto ? 90 : 380)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walked, complete, idx, auto])

  const go = (i: number) => {
    if (timer.current) clearTimeout(timer.current)
    setIdx(i)
    setWalked(0)
    setFrom(null)
  }

  const cols = [...b.states.map((s, i) => ({ s, i, tail: false })), { s: b.states.at(-1)!, i: b.states.length, tail: true }]
  const p = cols.map((c) => c.s.counter === N)
  const always = p.map((_, i) => p.slice(i).every(Boolean))
  const firstAlways = always.indexOf(true)
  /** Index of the final state; from here on the behavior only repeats it. */
  const lastReal = b.states.length - 1
  const okCount = [...checked].filter((i) => behaviors[i].ok).length
  const steps = b.schedule.map((proc, i) => {
    const prev = b.states[i]
    return `T${proc}: ${prev.pc[proc - 1]}`
  })

  const tally = `Checked ${checked.size} of ${behaviors.length} behaviors: ${okCount} ${
    okCount === 1 ? 'satisfies' : 'satisfy'
  } the property, ${checked.size - okCount} ${checked.size - okCount === 1 ? 'breaks' : 'break'} it.`
  const narration = (() => {
    if (!complete)
      return 'Walking the behavior. ◇□ shows “?” until the end, because whether the counter ends up 2 forever depends on the states still to come.'
    if (auto || checked.size === behaviors.length)
      return `${tally}${checked.size === behaviors.length ? ' One bad behavior is enough for TLC to report a violation.' : ''}`
    const verdict = b.ok
      ? `At s${lastReal} both threads are done, so s${lastReal} repeats forever. From s${firstAlways} on, the counter is 2 forever: ◇□(counter = 2) holds.`
      : `At s${lastReal} both threads are done, so s${lastReal} repeats forever with counter = 1. The counter never becomes 2 for good: ◇□(counter = 2) fails.`
    return checked.size > 1 ? `${verdict} ${tally}` : verdict
  })()

  const explainFrom = (() => {
    if (from === null) return null
    const name = cols[from].tail ? 'the repeated final state' : `s${from}`
    const fail = p.findIndex((ok, j) => j >= from && !ok)
    if (fail < 0) return `From ${name} on, counter = 2 in every state, so □(counter = 2) is true there.`
    return `From ${name} on, counter = 2 is false at ${cols[fail].tail ? 'the repeated final state' : `s${fail}`}, so □(counter = 2) is false there.`
  })()

  return (
    <Lab
      className="beh"
      title="A temporal property is checked on a whole behavior: one path through the graph, then its last state forever."
    >
      <div className="beh-controls">
        <Button onClick={() => go(Math.max(0, idx - 1))} disabled={idx === 0 || auto}>
          Previous
        </Button>
        <span className="beh-count">
          Behavior {idx + 1} of {behaviors.length}
        </span>
        <Button onClick={() => go(Math.min(behaviors.length - 1, idx + 1))} disabled={idx === behaviors.length - 1 || auto}>
          Next behavior
        </Button>
        <span className="mc-controls-grow" />
        <Button
          variant="primary"
          onClick={() => {
            if (auto) return setAuto(false)
            setChecked(new Set())
            setAuto(true)
            go(0)
          }}
        >
          {auto ? 'Stop' : `Check all ${behaviors.length} behaviors`}
        </Button>
      </div>

      <div className="mc-graph">
        <FitGraph
            ex={ex}
            layout={layout}
            k={ex.order.length}
            phase="done"
            trace={b.path.slice(0, Math.min(walked, b.path.length))}
            traceTone={complete ? (b.ok ? 'ok' : 'bad') : 'ok'}
            stutterAt={complete ? b.path.at(-1)! : null}
          />
      </div>
      <p className="beh-steps">
        <span className="beh-steps-label">Steps:</span>{' '}
        {steps.map((s, i) => (
          <span key={i} className={`t${b.schedule[i]} ${i < walked - 1 ? 'is-on' : ''}`}>
            {s}
          </span>
        ))}
      </p>

      <div className="tmp-wrap">
        <table className="tmp">
          <thead>
            <tr>
              <th scope="row">state</th>
              {cols.map((c) => (
                <th key={c.i} scope="col">
                  <button
                    type="button"
                    className={`tmp-col ${from === c.i ? 'is-on' : ''}`}
                    onClick={() => setFrom(from === c.i ? null : c.i)}
                    aria-pressed={from === c.i}
                    disabled={c.i >= walked}
                  >
                    {c.tail ? `s${b.states.length - 1} …` : `s${c.i}`}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">
                <span className="t1">temp[1]</span> counter <span className="t2">temp[2]</span>
              </th>
              {cols.map((c) => (
                <td key={c.i} className={`tmp-vals ${c.i < walked ? '' : 'is-hidden'}`} title={fmt(c.s)}>
                  <span className="t1">{c.s.temp[0]}</span> <b>{c.s.counter}</b> <span className="t2">{c.s.temp[1]}</span>
                  {c.tail && <span className="tmp-forever">forever</span>}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">
                <Tex tex="counter = 2" />
              </th>
              {p.map((ok, i) => (
                <td
                  key={i}
                  className={`${i < walked ? (ok ? 'is-t' : 'is-f') : 'is-hidden'} ${from !== null && i >= from ? 'is-range' : ''}`}
                >
                  {ok ? '✓' : '✗'}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">
                <Tex tex="\Box(counter = 2)" />
              </th>
              {always.map((ok, i) => (
                <td key={i} className={`${complete ? (ok ? 'is-t' : 'is-f') : 'is-hidden'} ${from === i ? 'is-focus' : ''}`}>
                  {ok ? '✓' : '✗'}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">
                <Tex tex="\Diamond\Box(counter = 2)" />
              </th>
              {cols.map((c, i) => {
                // Before the final state, what comes later could still change the answer.
                const decided = i >= lastReal
                const cls = i >= walked ? 'is-hidden' : decided ? (b.ok ? 'is-t' : 'is-f') : 'is-n'
                return (
                  <td key={i} className={cls} title={decided ? undefined : 'not decided yet: it depends on the states that follow'}>
                    {decided ? (b.ok ? '✓' : '✗') : '?'}
                  </td>
                )
              })}
            </tr>
          </tbody>
        </table>
      </div>

      <p className={`tvc-verdict ${complete && !auto ? (b.ok ? 'is-ok' : 'is-bad') : ''}`} aria-live="polite">
        {withGlyphs(explainFrom ?? narration)}
      </p>
    </Lab>
  )
}
