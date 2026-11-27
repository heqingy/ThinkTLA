'use client'

import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { FitBox } from './fit.tsx'
import { Lab, Segmented } from './ui.tsx'
import { useReducedMotion } from './motion.ts'

// Straight from words to code, every translation is a guess. Through a spec,
// the meaning is pinned down once, checked by TLC, and the code is checked
// against the spec.

const W = 660
const H = 300

type Mode = 'direct' | 'spec'

function Box({
  x,
  y,
  w,
  h,
  title,
  lines,
  tone,
}: {
  x: number
  y: number
  w: number
  h: number
  title: string
  lines: string[]
  tone: 'words' | 'spec' | 'code' | 'bad'
}) {
  return (
    <g className={`sdd-box is-${tone}`}>
      <rect x={x} y={y} width={w} height={h} rx={10} />
      <text x={x + 14} y={y + 24} className="sdd-title">
        {title}
      </text>
      {lines.map((l, i) => (
        <text key={i} x={x + 14} y={y + 46 + i * 17} className="sdd-line">
          {l}
        </text>
      ))}
    </g>
  )
}

/** An arrow from a to b, bowed by `bend`, with a hand-drawn head; optional dashed and labeled. */
function Arrow({
  a,
  b,
  bend = 0,
  label,
  dashed,
  tone = 'ink',
  labelAt = 0.5,
  labelDy = -8,
}: {
  a: [number, number]
  b: [number, number]
  bend?: number
  label?: string
  dashed?: boolean
  tone?: 'ink' | 'good' | 'bad' | 'spec'
  labelAt?: number
  labelDy?: number
}) {
  const [x0, y0] = a
  const [x1, y1] = b
  const mx = (x0 + x1) / 2
  const my = (y0 + y1) / 2
  const len = Math.hypot(x1 - x0, y1 - y0) || 1
  const nx = -(y1 - y0) / len
  const ny = (x1 - x0) / len
  const c = { x: mx + nx * bend, y: my + ny * bend }
  // End direction of the quadratic, so the head lines up with the curve.
  const dl = Math.hypot(x1 - c.x, y1 - c.y) || 1
  const dx = (x1 - c.x) / dl
  const dy = (y1 - c.y) / dl
  const base = { x: x1 - dx * 10, y: y1 - dy * 10 }
  const t = labelAt
  const lx = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * c.x + t * t * x1
  const ly = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * c.y + t * t * y1
  return (
    <g className={`sdd-arrow is-${tone}`}>
      <path d={`M${x0},${y0} Q${c.x},${c.y} ${base.x},${base.y}`} strokeDasharray={dashed ? '6 5' : undefined} />
      <polygon
        points={`${x1},${y1} ${base.x - dy * 5},${base.y + dx * 5} ${base.x + dy * 5},${base.y - dx * 5}`}
      />
      {label && (
        <text x={lx} y={ly + labelDy} className="sdd-label">
          {label}
        </text>
      )}
    </g>
  )
}

export function SddDiagram() {
  const reduce = useReducedMotion()
  const [mode, setMode] = useState<Mode>('spec')
  const fade = {
    initial: reduce ? false : { opacity: 0 },
    animate: { opacity: 1 },
    exit: reduce ? undefined : { opacity: 0 },
    transition: { duration: 0.3 },
  } as const

  return (
    <Lab
      className="sdd"
      title="Where the meaning gets decided."
      footer={
        <Segmented
          label="Process"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'direct', label: 'Straight from words to code' },
            { value: 'spec', label: 'Through a spec' },
          ]}
        />
      }
    >
      <FitBox ratio={W / H} min={220}>
        <svg viewBox={`0 0 ${W} ${H}`} className="sdd-svg" role="img" aria-label="Spec-driven development">
          <Box x={14} y={108} w={170} h={86} title="Requirement" lines={['in natural language,', '“buy two if…”']} tone="words" />
          <AnimatePresence mode="wait" initial={false}>
            {mode === 'direct' ? (
              <motion.g key="direct" {...fade}>
                <Box x={452} y={30} w={190} h={86} title="Code, reading A" lines={['one guess at', 'what it meant']} tone="code" />
                <Box x={452} y={186} w={190} h={86} title="Code, reading B" lines={['another guess,', 'just as plausible']} tone="bad" />
                <Arrow a={[184, 136]} b={[450, 76]} bend={-10} label="engineer or LLM #1" />
                <Arrow a={[184, 166]} b={[450, 226]} bend={10} label="engineer or LLM #2" labelDy={18} />
                <text x={318} y={152} className="sdd-note">
                  Nothing says which is right.
                </text>
                <text x={318} y={170} className="sdd-note">
                  Tests sample a few behaviors.
                </text>
              </motion.g>
            ) : (
              <motion.g key="spec" {...fade}>
                <Box
                  x={248}
                  y={92}
                  w={180}
                  h={118}
                  title="Spec (TLA+)"
                  lines={['state that matters', 'steps that change it', 'properties: invariants,', '  liveness']}
                  tone="spec"
                />
                <Box x={498} y={108} w={150} h={86} title="Implementation" lines={['code that follows', 'the spec']} tone="code" />
                <Arrow a={[184, 151]} b={[246, 151]} label="one meaning" labelDy={-14} />
                <Arrow a={[290, 92]} b={[388, 92]} bend={-46} label="TLC checks every behavior" tone="spec" labelDy={-6} />
                <Arrow a={[428, 151]} b={[496, 151]} label="implement" labelDy={-14} />
                <Arrow
                  a={[548, 194]}
                  b={[360, 212]}
                  bend={-34}
                  dashed
                  tone="good"
                  label="check the code against the spec"
                  labelAt={0.5}
                  labelDy={30}
                />
                <text x={452} y={288} className="sdd-note is-small">
                  trace validation, runtime invariant checks
                </text>
              </motion.g>
            )}
          </AnimatePresence>
        </svg>
      </FitBox>
    </Lab>
  )
}
