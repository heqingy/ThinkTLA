'use client'

import { useState } from 'react'
import { motion } from 'motion/react'
import { FitBox } from './fit.tsx'
import { Button, Lab } from './ui.tsx'
import { useReducedMotion } from './motion.ts'

// A write and two reads against a single database, with network delays. Read 2
// starts after read 1 and finishes after it, yet returns the older value.
// Whether that is "consistent" depends on which property the word means.

const W = 480
const X = { writer: 50, r1: 150, db: 300, r2: 430 } as const
const T0 = 70
const DT = 34
const y = (t: number) => T0 + (t - 1) * DT
const H = y(9) + 40

type Lane = keyof typeof X
type Msg = {
  from: Lane
  to: Lane
  t0: number
  t1: number
  label: string
  tone: 'write' | 'read' | 'v1' | 'v2' | 'ack'
  /** Where along the arrow the label sits (0 = start, 1 = end), to keep crossing arrows apart. */
  at?: number
}

const MSGS: Msg[] = [
  { from: 'writer', to: 'db', t0: 1, t1: 5, label: 'write v2', tone: 'write', at: 0.22 },
  { from: 'r1', to: 'db', t0: 2, t1: 7, label: 'read', tone: 'read', at: 0.62 },
  { from: 'r2', to: 'db', t0: 3, t1: 4, label: 'read', tone: 'read' },
  { from: 'db', to: 'r2', t0: 4, t1: 9, label: 'v1', tone: 'v1' },
  { from: 'db', to: 'writer', t0: 5, t1: 6, label: 'ok', tone: 'ack' },
  { from: 'db', to: 'r1', t0: 7, t1: 8, label: 'v2', tone: 'v2' },
]

const STEPS = [
  'The database holds v1.',
  'T1: the writer sends “write v2”. The network is slow, so it is in flight for a while.',
  'T2: reader 1 sends a read. Also slow.',
  'T3: reader 2 sends a read, after reader 1.',
  'T4: reader 2’s read arrives first. The write hasn’t landed, so the database answers v1.',
  'T5: the write lands. The database now holds v2.',
  'T6: the writer gets its acknowledgment.',
  'T7: reader 1’s read arrives and the database answers v2.',
  'T8: reader 1 gets v2.',
  'T9: reader 2 finally gets v1, after reader 1 got v2.',
]

const MEANINGS = [
  {
    name: 'Read-after-write',
    def: 'A read that starts after a write has finished sees that write.',
    holds: true,
    why: 'No read started after T6, so nothing breaks it.',
  },
  {
    name: 'Reads agree',
    def: 'Reads that start after a write has started all return the same value.',
    holds: false,
    why: 'Reader 1 got v2 and reader 2 got v1, with no cache anywhere.',
  },
  {
    name: 'Eventual',
    def: 'Once writes stop, every read eventually returns the latest value.',
    holds: true,
    why: 'Any read sent after T5 returns v2.',
  },
]

export function ConsistencyTimeline() {
  const reduce = useReducedMotion()
  const [step, setStep] = useState(0)
  const last = STEPS.length - 1
  const at = (t: number) => step >= t

  return (
    <Lab className="ct" title="One database, no cache, and three meanings of “consistent”.">
      <div className="ct-grid">
        <div className="ct-diagram">
          <FitBox ratio={W / H} min={260}>
            <svg viewBox={`0 0 ${W} ${H}`} className="ct-svg" role="img" aria-label="Timeline of a write and two reads">
              {(Object.keys(X) as Lane[]).map((k) => (
                <g key={k} className={`ct-lane is-${k}`}>
                  <text x={X[k]} y={26} className="ct-lane-name">
                    {k === 'writer' ? 'Writer' : k === 'db' ? 'Database' : k === 'r1' ? 'Reader 1' : 'Reader 2'}
                  </text>
                  <line x1={X[k]} x2={X[k]} y1={38} y2={H - 16} className="ct-life" />
                </g>
              ))}
              {/* the value the database holds, over time */}
              <rect x={X.db - 15} y={42} width={30} height={y(5) - 42} rx={5} className="ct-val is-v1" />
              <text x={X.db} y={y(1) - 14} className="ct-val-text">
                v1
              </text>
              <motion.g initial={false} animate={{ opacity: at(5) ? 1 : 0 }}>
                <rect x={X.db - 15} y={y(5)} width={30} height={H - 16 - y(5)} rx={5} className="ct-val is-v2" />
                <text x={X.db} y={y(5) + 18} className="ct-val-text">
                  v2
                </text>
              </motion.g>
              {Array.from({ length: 9 }, (_, i) => (
                <text key={i} x={8} y={y(i + 1) + 4} className={`ct-tick ${step === i + 1 ? 'is-now' : ''}`}>
                  T{i + 1}
                </text>
              ))}
              {MSGS.map((m, i) => {
                const x0 = X[m.from]
                const x1 = X[m.to]
                const dir = Math.sign(x1 - x0)
                const shown = at(m.t0)
                const arrived = at(m.t1)
                // While in flight, draw the message only as far as it has traveled.
                const k = arrived ? 1 : shown ? Math.min(0.92, (step - m.t0 + 0.5) / (m.t1 - m.t0)) : 0
                const xe = x0 + (x1 - x0) * k - dir * (arrived ? 6 : 0)
                const ye = y(m.t0) + (y(m.t1) - y(m.t0)) * k
                const a = m.at ?? 0.5
                const mx = x0 + (xe - x0) * a
                const my = y(m.t0) + (ye - y(m.t0)) * a
                return (
                  <motion.g key={i} initial={false} animate={{ opacity: shown ? 1 : 0 }} className={`ct-msg is-${m.tone}`}>
                    <motion.line
                      x1={x0}
                      y1={y(m.t0)}
                      initial={false}
                      animate={{ x2: xe, y2: ye }}
                      transition={{ duration: reduce ? 0 : 0.45 }}
                    />
                    {arrived && (
                      <polygon
                        points={(() => {
                          const ux = x1 - x0
                          const uy = y(m.t1) - y(m.t0)
                          const l = Math.hypot(ux, uy)
                          const dx = ux / l
                          const dy = uy / l
                          const tip = { x: x1 - dir * 1, y: y(m.t1) }
                          const b = { x: tip.x - dx * 9, y: tip.y - dy * 9 }
                          return `${tip.x},${tip.y} ${b.x - dy * 4.5},${b.y + dx * 4.5} ${b.x + dy * 4.5},${b.y - dx * 4.5}`
                        })()}
                        className="ct-head"
                      />
                    )}
                    <text x={mx} y={my - 6} className="ct-label">
                      {m.label}
                    </text>
                  </motion.g>
                )
              })}
              {/* What each reader ends up with: reader 2 started later but got the older value. */}
              {at(8) && (
                <g className="ct-got is-v2">
                  <rect x={X.r1 - 20} y={y(8) - 11} width={40} height={22} rx={6} />
                  <text x={X.r1} y={y(8) + 4}>v2</text>
                </g>
              )}
              {at(9) && (
                <g className="ct-got is-v1 is-late">
                  <rect x={X.r2 - 20} y={y(9) - 11} width={40} height={22} rx={6} />
                  <text x={X.r2} y={y(9) + 4}>v1</text>
                </g>
              )}
            </svg>
          </FitBox>
        </div>
        <div className="ct-side">
          <p className="ct-caption" aria-live="polite">
            {STEPS[step]}
          </p>
          <div className="tvc-actions">
            <Button variant="primary" onClick={() => setStep((s) => (s >= last ? 0 : s + 1))}>
              {step >= last ? 'Start over' : step === 0 ? 'Start' : 'Next event'}
            </Button>
            <Button onClick={() => setStep(last)} disabled={step >= last}>
              Show all
            </Button>
          </div>
          <ul className={`ct-meanings ${step >= last ? 'is-done' : ''}`}>
            {MEANINGS.map((m) => (
              <li key={m.name} className={step >= last ? (m.holds ? 'is-ok' : 'is-bad') : ''}>
                <span className="ct-meaning-head">
                  <b>{m.name}</b>
                  <span className="ct-mark">{step >= last ? (m.holds ? '✓ holds' : '✗ fails') : '?'}</span>
                </span>
                <span className="ct-def">{m.def}</span>
                {step >= last && <span className="ct-why">{m.why}</span>}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Lab>
  )
}
