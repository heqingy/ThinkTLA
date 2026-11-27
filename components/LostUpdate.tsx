'use client'

import { useEffect, useRef, useState } from 'react'
import { motion, useInView } from 'motion/react'
import { replay } from '../lib/counter.ts'
import { PSEUDO, PSEUDO_LINE } from '../lib/sources.ts'
import { Code } from './Code.tsx'
import { FitBox, FitFrame } from './fit.tsx'
import { Button, Segmented } from './ui.tsx'
import { useReducedMotion } from './motion.ts'

// The lost update, drawn as a timeline: Thread 1 on the left, the shared
// counter in the middle, Thread 2 on the right, time flowing down. Every read
// and write is an arrow that carries its value.

const SCENARIOS = {
  overlap: {
    name: 'At the same time',
    schedule: [1, 2, 1, 2, 1, 2],
    captions: [
      'Both threads start. The shared counter is 0.',
      'Thread 1 reads the counter: 0.',
      'Thread 2 reads the counter too. Thread 1 hasn’t written yet, so it also gets 0.',
      'Thread 1 adds 1 to its private copy: 1.',
      'Thread 2 adds 1 to its private copy: 1.',
      'Thread 1 writes 1 back.',
      'Thread 2 writes 1 back, over Thread 1’s write.',
    ],
    result: 'Both increments ran, but the counter is 1. One update was lost, with no error anywhere.',
  },
  serial: {
    name: 'One after the other',
    schedule: [1, 1, 1, 2, 2, 2],
    captions: [
      'Both threads start. The shared counter is 0.',
      'Thread 1 reads the counter: 0.',
      'Thread 1 adds 1 to its private copy: 1.',
      'Thread 1 writes 1 back.',
      'Thread 2 reads the counter: 1.',
      'Thread 2 adds 1 to its private copy: 2.',
      'Thread 2 writes 2 back.',
    ],
    result: 'The counter is 2, as expected, but only because Thread 1 finished before Thread 2 began.',
  },
} as const

type Key = keyof typeof SCENARIOS

const W = 400
const X = { 1: 70, c: 200, 2: 330 } as const
const TOP = 102
const DY = 46
const STEPS = 6
const H = TOP + (STEPS - 1) * DY + 74
const STEP_MS = 1150

export function LostUpdate() {
  const reduce = useReducedMotion()
  const [which, setWhich] = useState<Key>('overlap')
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  const box = useRef<HTMLParagraphElement>(null)
  const seen = useInView(box, { once: true, amount: 0.5 })

  const sc = SCENARIOS[which]
  const states = replay(2, [...sc.schedule])
  const rows = sc.schedule.map((p, i) => ({
    p,
    label: states[i].pc[p - 1],
    before: states[i],
    after: states[i + 1],
  }))
  const now = states[step]
  const done = step === STEPS
  const ok = now.counter === 2

  // Play once on first view; reduced motion shows the finished picture.
  useEffect(() => {
    if (!seen) return
    if (reduce) setStep(STEPS)
    else setPlaying(true)
  }, [seen, reduce])

  useEffect(() => {
    if (!playing) return
    if (step >= STEPS) {
      setPlaying(false)
      return
    }
    const t = setTimeout(() => setStep((s) => s + 1), step === 0 ? 500 : STEP_MS)
    return () => clearTimeout(t)
  }, [playing, step])

  const play = () => {
    if (playing) return setPlaying(false)
    if (step >= STEPS) setStep(0)
    setPlaying(true)
  }
  const choose = (k: Key) => {
    setWhich(k)
    setStep(0)
    setPlaying(!reduce)
    if (reduce) setStep(STEPS)
  }

  // Code markers: where each thread is now; tint the line that just ran.
  const markers = [1, 2].flatMap((p) => {
    const pc = now.pc[p - 1]
    return pc === 'Done' ? [] : [{ line: PSEUDO_LINE[pc], proc: p, title: `Thread ${p} runs this next` }]
  })
  const last = step > 0 ? rows[step - 1] : null
  const tint = last ? { [PSEUDO_LINE[last.label]]: last.p } : {}

  return (
    <FitFrame
      className="lu"
      header={
        <p className="lu-premise" ref={box}>
          Two threads each add 1 to a shared counter by reading it, adding 1, and writing it back.
          When both are done, the counter should be 2.
        </p>
      }
    >

      <div className="lu-grid">
        <div className="lu-code">
          <Code code={PSEUDO} markers={markers} tint={tint} reserveMarkers />
          <p className="lu-legend">
            <span className="tla-pc t1">1</span>
            <span className="tla-pc t2">2</span>
            mark the line each thread runs next.
          </p>
        </div>

        <div className="lu-diagram">
        <FitBox ratio={W / H} min={260}>
        <svg className="lu-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${sc.name}: counter ends at ${states[STEPS].counter}`}>
          <defs>
            {[1, 2].map((p) => (
              <marker key={p} id={`lu-head-${p}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" className={`fill-t${p}`} />
              </marker>
            ))}
          </defs>

          {/* time axis */}
          <g className="lu-time">
            <line x1={10} y1={TOP - 18} x2={10} y2={TOP + (STEPS - 1) * DY + 14} />
            <path d={`M5,${TOP + (STEPS - 1) * DY + 8} L10,${TOP + (STEPS - 1) * DY + 18} L15,${TOP + (STEPS - 1) * DY + 8}`} />
            <text x={18} y={TOP - 22}>time</text>
          </g>

          {/* lifelines */}
          {([1, 'c', 2] as const).map((k) => (
            <line
              key={k}
              x1={X[k]}
              x2={X[k]}
              y1={64}
              y2={TOP + (STEPS - 1) * DY + 18}
              className={`lu-life ${k === 'c' ? 'is-shared' : `stroke-t${k}`}`}
            />
          ))}

          {/* current-step band */}
          {step > 0 && !done && (
            <motion.rect
              className="lu-band"
              x={26}
              width={W - 40}
              height={DY - 8}
              rx={7}
              initial={false}
              animate={{ y: TOP + (step - 1) * DY - (DY - 8) / 2 }}
              transition={{ duration: reduce ? 0 : 0.3 }}
            />
          )}

          {/* headers */}
          {[1, 2].map((p) => (
            <g key={p} className={`lu-head t${p}`} transform={`translate(${X[p as 1 | 2] - 58}, 6)`}>
              <rect width={116} height={54} rx={9} />
              <rect width={116} height={5} rx={2} className="lu-head-bar" />
              <text x={58} y={26} className="lu-head-name">
                Thread {p}
              </text>
              <text x={58} y={45} className="lu-head-val">
                temp = {now.temp[p - 1]}
              </text>
            </g>
          ))}
          <g className="lu-head is-shared" transform={`translate(${X.c - 46}, 6)`}>
            <rect width={92} height={54} rx={9} />
            <text x={46} y={21} className="lu-head-name">
              counter
            </text>
            <motion.text
              key={`${which}-${now.counter}`}
              x={46}
              y={46}
              className="lu-head-big"
              initial={reduce ? false : { scale: 1.5, opacity: 0.4 }}
              animate={{ scale: 1, opacity: 1 }}
              style={{ transformOrigin: '46px 40px' }}
            >
              {now.counter}
            </motion.text>
          </g>

          {/* steps */}
          {rows.map((r, i) => {
            const y = TOP + i * DY
            const shown = step > i
            const tx = X[r.p as 1 | 2]
            const toShared = r.label === 'write'
            const from = toShared ? tx : X.c
            const to = toShared ? X.c : tx
            const dir = Math.sign(to - from)
            const value = r.label === 'read' ? r.before.counter : r.after.counter
            return (
              <motion.g
                key={`${which}-${i}`}
                initial={false}
                animate={{ opacity: shown ? 1 : 0 }}
                transition={{ duration: reduce ? 0 : 0.2 }}
                className={`t${r.p}`}
              >
                {r.label === 'add' ? (
                  <g transform={`translate(${tx}, ${y})`}>
                    <rect x={-50} y={-14} width={100} height={28} rx={6} className="lu-add" />
                    <text y={5} className="lu-add-text">
                      temp = {r.after.temp[r.p - 1]}
                    </text>
                  </g>
                ) : (
                  <>
                    <text x={(from + to) / 2} y={y - 9} className="lu-verb">
                      {r.label}
                    </text>
                    <motion.line
                      x1={from + dir * 5}
                      y1={y}
                      x2={to - dir * 18}
                      y2={y}
                      className={`lu-arrow stroke-t${r.p}`}
                      markerEnd={`url(#lu-head-${r.p})`}
                      initial={false}
                      animate={{ pathLength: shown ? 1 : 0 }}
                      transition={{ duration: reduce ? 0 : 0.55, ease: 'easeOut' }}
                    />
                    {/* The value travels along the arrow and lands on the receiving lifeline. */}
                    <motion.g
                      initial={false}
                      animate={{ x: shown ? to : from, opacity: shown ? 1 : 0 }}
                      transition={{ duration: reduce ? 0 : 0.6, ease: [0.3, 0.7, 0.3, 1] }}
                    >
                      <rect x={-14} y={y - 12} width={28} height={24} rx={6} className={`lu-chip ${toShared ? 'is-write' : ''}`} />
                      <text y={y + 5} className="lu-chip-text">
                        {value}
                      </text>
                    </motion.g>
                  </>
                )}
              </motion.g>
            )
          })}

          {/* result */}
          <motion.g
            initial={false}
            animate={{ opacity: done ? 1 : 0, y: done ? 0 : 6 }}
            transition={{ duration: reduce ? 0 : 0.35, delay: done && !reduce ? 0.35 : 0 }}
            className={`lu-result ${ok ? 'is-ok' : 'is-bad'}`}
          >
            <rect x={X.c - 100} y={H - 46} width={200} height={38} rx={10} />
            <text x={X.c} y={H - 21.5}>
              {ok ? '✓ counter = 2' : '✗ counter = 1, expected 2'}
            </text>
          </motion.g>
        </svg>
        </FitBox>
        </div>
      </div>

      <p className={`lu-caption ${done ? (ok ? 'is-ok' : 'is-bad') : ''}`} aria-live="polite">
        {done ? sc.result : sc.captions[step]}
      </p>

      <div className="lu-controls">
        <Button variant="primary" onClick={play}>
          {playing ? 'Pause' : step >= STEPS ? 'Replay' : step === 0 ? 'Play' : 'Resume'}
        </Button>
        <Button
          onClick={() => {
            setPlaying(false)
            setStep((s) => Math.min(STEPS, s + 1))
          }}
          disabled={step >= STEPS}
        >
          Next step
        </Button>
        <span className="lu-controls-grow" />
        <Segmented
          label="Scenario"
          value={which}
          onChange={choose}
          options={(['overlap', 'serial'] as Key[]).map((k) => ({ value: k, label: SCENARIOS[k].name }))}
        />
      </div>
    </FitFrame>
  )
}
