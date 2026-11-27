'use client'

import { useMemo, useState } from 'react'
import { OvBusy } from './Overview.tsx'
import { statusOf, STATUS_TONE } from './stuck-status.ts'
import { Lab, Segmented } from './ui.tsx'

// The controller's state machine for one pool, three ways: as designed, as
// patched over the years, and with the work item made explicit.
//
// Each node is a status, in that status's color (stuck-status.ts, shared with
// the chapter's opening diagram). Transitional nodes carry the in-progress mark.
// The patched machine has copies of transitional states (dashed): the same
// status, reached after a caught error, a crash, or a restart, with the
// code's own bookkeeping telling them apart. With the work item explicit, a
// node is a pair ⟨status, work⟩. Two nodes are the same pair exactly when the
// controller would do the same thing next, so the copies merge.

type Kind = 'stable' | 'transitional'
type Pt = [number, number]

type Node = {
  id: string
  title: string
  x: number
  y: number
  kind: Kind
  /** A copy added by a patch. */
  patch?: boolean
}

type Edge = {
  from: string
  to: string
  label: string
  /** Added by a patch. */
  patch?: boolean
  /** A decision (give up), not a step the work finishes. */
  policy?: boolean
  /** Bend the edge sideways by this many pixels, to pass other nodes. */
  bow?: number
  /**
   * Route the edge through these corners instead, along the empty lanes between
   * rows and columns. The first and last segments must run straight out of and
   * into a box side.
   */
  via?: Pt[]
  /** Where along a straight or curved edge its label sits, 0 to 1. */
  labelAt?: number
  /** For a routed edge: the segment its label sits on (1 = the first), instead of the longest. */
  labelSeg?: number
}

// Positions on an 860 x 520 canvas (node centers).
const POS = {
  stopped: [100, 230],
  starting: [100, 80],
  startingCaught: [340, 80],
  running: [340, 230],
  restarting: [580, 230],
  restartingCrash: [785, 335],
  terminating: [580, 80],
  resizing: [340, 380],
  resizingRestart: [580, 380],
  stopping: [100, 470],
  stoppingResumed: [340, 470],
} as const

const node = (id: keyof typeof POS, title: string, kind: Kind, patch = false): Node => ({
  id,
  title,
  x: POS[id][0],
  y: POS[id][1],
  kind,
  patch,
})

export const AS_DESIGNED: { nodes: Node[]; edges: Edge[] } = {
  nodes: [
    node('stopped', 'Stopped', 'stable'),
    node('starting', 'Starting', 'transitional'),
    node('running', 'Running', 'stable'),
    node('resizing', 'Resizing', 'transitional'),
    node('restarting', 'Restarting', 'transitional'),
    node('stopping', 'Stopping', 'transitional'),
  ],
  edges: [
    { from: 'stopped', to: 'starting', label: 'start' },
    { from: 'starting', to: 'running', label: 'started', labelAt: 0.3 },
    { from: 'running', to: 'resizing', label: 'resize' },
    { from: 'resizing', to: 'running', label: 'resized' },
    { from: 'running', to: 'restarting', label: 'restart' },
    { from: 'restarting', to: 'running', label: 'restarted' },
    { from: 'running', to: 'stopping', label: 'stop', labelAt: 0.7 },
    { from: 'stopping', to: 'stopped', label: 'stopped' },
  ],
}

export const AS_PATCHED: { nodes: Node[]; edges: Edge[] } = {
  nodes: [
    ...AS_DESIGNED.nodes,
    node('startingCaught', 'Starting, error caught', 'transitional', true),
    node('terminating', 'Terminating, error', 'transitional', true),
    node('resizingRestart', 'Resizing, after restart', 'transitional', true),
    node('restartingCrash', 'Restarting, after crash', 'transitional', true),
    node('stoppingResumed', 'Stopping, resumed', 'transitional', true),
  ],
  edges: [
    ...AS_DESIGNED.edges,
    { from: 'starting', to: 'startingCaught', label: 'error (caught)', patch: true },
    { from: 'startingCaught', to: 'terminating', label: 'give up', patch: true, policy: true },
    { from: 'resizing', to: 'resizingRestart', label: 'crash', patch: true },
    { from: 'resizingRestart', to: 'running', label: 'resized', patch: true, via: [[580, 282], [392, 282]] },
    { from: 'restarting', to: 'restartingCrash', label: 'crash', patch: true },
    { from: 'restartingCrash', to: 'terminating', label: 'give up', patch: true, policy: true, via: [[785, 80]] },
    { from: 'stopping', to: 'stoppingResumed', label: 'crash', patch: true },
    { from: 'stoppingResumed', to: 'stopped', label: 'stopped', patch: true, via: [[340, 425], [220, 425], [220, 242]], labelSeg: 2 },
    { from: 'terminating', to: 'stopped', label: 'stopped', patch: true, via: [[580, 178], [220, 178], [220, 220]] },
  ],
}

// Which pair (status, work item) each node is. A patch copy maps to the pair
// it stands for, so the copies fold into the node they repeat.
const PAIR_OF: Record<string, { id: string; title: string; kind: Kind; at: keyof typeof POS }> = {
  stopped: { id: 'p-stopped', title: '⟨Stopped, none⟩', kind: 'stable', at: 'stopped' },
  starting: { id: 'p-starting', title: '⟨Starting, start⟩', kind: 'transitional', at: 'starting' },
  startingCaught: { id: 'p-starting', title: '⟨Starting, start⟩', kind: 'transitional', at: 'starting' },
  running: { id: 'p-running', title: '⟨Running, none⟩', kind: 'stable', at: 'running' },
  resizing: { id: 'p-resizing', title: '⟨Resizing, resize⟩', kind: 'transitional', at: 'resizing' },
  resizingRestart: { id: 'p-resizing', title: '⟨Resizing, resize⟩', kind: 'transitional', at: 'resizing' },
  restarting: { id: 'p-restarting', title: '⟨Restarting, restart⟩', kind: 'transitional', at: 'restarting' },
  restartingCrash: { id: 'p-restarting', title: '⟨Restarting, restart⟩', kind: 'transitional', at: 'restarting' },
  stopping: { id: 'p-stopping', title: '⟨Stopping, stop⟩', kind: 'transitional', at: 'stopping' },
  stoppingResumed: { id: 'p-stopping', title: '⟨Stopping, stop⟩', kind: 'transitional', at: 'stopping' },
  terminating: { id: 'p-stopping', title: '⟨Stopping, stop⟩', kind: 'transitional', at: 'stopping' },
}

/**
 * The patched machine folded into pairs. A step that leaves the pair as it was
 * (a crash, or an error that is retried) is a loop, and isn't drawn.
 */
export function asPairs(patched: { nodes: Node[]; edges: Edge[] }): { nodes: Node[]; edges: Edge[] } {
  const nodes = new Map<string, Node>()
  for (const n of patched.nodes) {
    const p = PAIR_OF[n.id]
    if (!nodes.has(p.id)) nodes.set(p.id, { id: p.id, title: p.title, x: POS[p.at][0], y: POS[p.at][1], kind: p.kind })
  }
  const seen = new Set<string>()
  const edges: Edge[] = []
  for (const e of patched.edges) {
    const from = PAIR_OF[e.from].id
    const to = PAIR_OF[e.to].id
    if (from === to) continue
    const key = `${from}>${to}>${e.label}`
    if (seen.has(key)) continue
    seen.add(key)
    // The give-ups both end at ⟨Stopping, stop⟩: one down the lane right of Stopped,
    // one along the lane under the middle row. Both come in from Stopping's right side.
    const via: Pt[] | undefined = !e.policy
      ? undefined
      : from === 'p-starting'
        ? [[228, 80], [228, 460]]
        : [[580, 482]]
    edges.push({ from, to, label: e.label, policy: e.policy, via, labelAt: e.labelAt })
  }
  return { nodes: [...nodes.values()], edges }
}

const HALF = { w: 70, h: 22 }
/** Space between a box and the ends of a line. */
const GAP = 3
const HEAD = { len: 9, half: 4.5 }
/** Two opposite edges between the same two nodes are drawn this far either side of the center line. */
const PAIR = 7

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
const quad = (p0: Pt, p1: Pt, p2: Pt, t: number): Pt => lerp(lerp(p0, p1, t), lerp(p1, p2, t), t)
const inBox = (p: Pt, c: Pt) => Math.abs(p[0] - c[0]) <= HALF.w + GAP && Math.abs(p[1] - c[1]) <= HALF.h + GAP

/** The t in [lo, hi] where f changes value, by bisection. f(lo) and f(hi) must differ. */
function flip(f: (t: number) => boolean, lo: number, hi: number) {
  const flo = f(lo)
  for (let i = 0; i < 32; i++) {
    const m = (lo + hi) / 2
    if (f(m) === flo) lo = m
    else hi = m
  }
  return (lo + hi) / 2
}

type EdgeGeom = { d: string; head: string; mid: Pt; normal: Pt; length: number }

/**
 * One edge as a quadratic curve (straight when bow is 0) between two node
 * centers. The curve is cut exactly where it leaves the first box and where it
 * reaches the second, so both ends sit on the boxes, and it stops at the base
 * of a hand-drawn arrowhead that points along the curve's last direction.
 */
function edgeGeom(a: Pt, b: Pt, bow: number, offset: number, labelAt = 0.5): EdgeGeom {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  const n: Pt = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]
  const A: Pt = [a[0] + n[0] * offset, a[1] + n[1] * offset]
  const B: Pt = [b[0] + n[0] * offset, b[1] + n[1] * offset]
  const C: Pt = [(A[0] + B[0]) / 2 + n[0] * bow * 2, (A[1] + B[1]) / 2 + n[1] * bow * 2]
  const P = (t: number) => quad(A, C, B, t)
  const t0 = flip((t) => inBox(P(t), a), 0, 0.5)
  const tTip = flip((t) => inBox(P(t), b), 0.5, 1)
  const tip = P(tTip)
  const tBase = flip((t) => Math.hypot(P(t)[0] - tip[0], P(t)[1] - tip[1]) < HEAD.len, t0, tTip)
  const start = P(t0)
  const base = P(tBase)
  // The control point of the piece of the curve between t0 and tBase.
  const k0 = (1 - t0) * (1 - tBase)
  const k1 = (1 - t0) * tBase + t0 * (1 - tBase)
  const k2 = t0 * tBase
  const ctrl: Pt = [k0 * A[0] + k1 * C[0] + k2 * B[0], k0 * A[1] + k1 * C[1] + k2 * B[1]]
  const dl = Math.hypot(tip[0] - base[0], tip[1] - base[1]) || 1
  const dir: Pt = [(tip[0] - base[0]) / dl, (tip[1] - base[1]) / dl]
  const head = [
    tip,
    [base[0] - dir[1] * HEAD.half, base[1] + dir[0] * HEAD.half],
    [base[0] + dir[1] * HEAD.half, base[1] - dir[0] * HEAD.half],
  ]
    .map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`)
    .join(' ')
  let length = 0
  let prev = start
  for (let i = 1; i <= 24; i++) {
    const q = P(t0 + ((tBase - t0) * i) / 24)
    length += Math.hypot(q[0] - prev[0], q[1] - prev[1])
    prev = q
  }
  const f = (v: number) => v.toFixed(2)
  return {
    d: `M${f(start[0])},${f(start[1])} Q${f(ctrl[0])},${f(ctrl[1])} ${f(base[0])},${f(base[1])}`,
    head,
    mid: P(t0 + (tTip - t0) * labelAt),
    normal: n,
    length,
  }
}

/**
 * An edge routed through corners. It leaves the first box straight out of the
 * side that faces the first corner, enters the last box the same way, and the
 * corners are rounded.
 */
function routedGeom(a: Pt, b: Pt, via: Pt[], labelSeg?: number): EdgeGeom {
  const first = via[0]
  const last = via[via.length - 1]
  const vertOut = Math.abs(first[0] - a[0]) <= HALF.w && Math.abs(first[1] - a[1]) > HALF.h
  const start: Pt = vertOut
    ? [first[0], a[1] + Math.sign(first[1] - a[1]) * (HALF.h + GAP)]
    : [a[0] + Math.sign(first[0] - a[0]) * (HALF.w + GAP), first[1]]
  const vertIn = Math.abs(last[0] - b[0]) <= HALF.w && Math.abs(last[1] - b[1]) > HALF.h
  const tip: Pt = vertIn
    ? [last[0], b[1] + Math.sign(last[1] - b[1]) * (HALF.h + GAP)]
    : [b[0] + Math.sign(last[0] - b[0]) * (HALF.w + GAP), last[1]]
  const dl = Math.hypot(tip[0] - last[0], tip[1] - last[1]) || 1
  const dir: Pt = [(tip[0] - last[0]) / dl, (tip[1] - last[1]) / dl]
  const base: Pt = [tip[0] - dir[0] * HEAD.len, tip[1] - dir[1] * HEAD.len]
  const pts: Pt[] = [start, ...via, base]
  const f = (v: number) => v.toFixed(2)
  let d = `M${f(start[0])},${f(start[1])}`
  let length = 0
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  for (let i = 1; i < pts.length - 1; i++) {
    const [p, c, q] = [pts[i - 1], pts[i], pts[i + 1]]
    const r = Math.min(8, Math.hypot(c[0] - p[0], c[1] - p[1]) / 2, Math.hypot(q[0] - c[0], q[1] - c[1]) / 2)
    const u = (from: Pt, to: Pt): Pt => {
      const l = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1
      return [(to[0] - from[0]) / l, (to[1] - from[1]) / l]
    }
    const ui = u(p, c)
    const uo = u(c, q)
    d += ` L${f(c[0] - ui[0] * r)},${f(c[1] - ui[1] * r)} Q${f(c[0])},${f(c[1])} ${f(c[0] + uo[0] * r)},${f(c[1] + uo[1] * r)}`
  }
  d += ` L${f(base[0])},${f(base[1])}`
  const head = [tip, [base[0] - dir[1] * HEAD.half, base[1] + dir[0] * HEAD.half], [base[0] + dir[1] * HEAD.half, base[1] - dir[0] * HEAD.half]]
    .map((p) => `${f(p[0])},${f(p[1])}`)
    .join(' ')
  // The label goes on the chosen segment, or else the longest.
  let best = labelSeg ?? 1
  for (let i = 1; i < pts.length && labelSeg === undefined; i++) {
    const li = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
    const lb = Math.hypot(pts[best][0] - pts[best - 1][0], pts[best][1] - pts[best - 1][1])
    if (li > lb) best = i
  }
  const mid: Pt = [(pts[best][0] + pts[best - 1][0]) / 2, (pts[best][1] + pts[best - 1][1]) / 2]
  return { d, head, mid, normal: [0, -1], length }
}

/** A dash pattern stretched so the line starts and ends with a dash: no gap before the arrowhead. */
function fitDash(length: number, [dash, gap]: [number, number]) {
  const n = Math.max(1, Math.round((length + gap) / (dash + gap)))
  if (n === 1) return `${length} 0`
  return `${dash} ${((length - n * dash) / (n - 1)).toFixed(2)}`
}

type Mode = 'designed' | 'patched' | 'pairs'

const MODES: { value: Mode; label: string }[] = [
  { value: 'designed', label: 'As designed' },
  { value: 'patched', label: 'As patched' },
  { value: 'pairs', label: 'With work items' },
]

const CAPTION: Record<Mode, string> = {
  designed:
    'The machine as first drawn. Stopped and Running are stable. The others, with the circling mark, are transitional: the controller is on its way to a stable state. Each status has the same color as in the diagram at the top of the page.',
  patched:
    'The same machine after the patches: a caught error, a crash on error, a resume on restart. Each one added a copy of a transitional state (dashed), because the code has to tell the copy apart from the original.',
  pairs:
    'Each node is ⟨status, work⟩: the status, and the work item the controller still owes. Copies that one work-item handler serves are drawn as one node. A crash or retried error keeps the pair, so it is a loop and not drawn. Terminating, error joins Stopping’s handler, so it is drawn as ⟨Stopping, stop⟩.',
}

export function StuckTransitionMachine() {
  const [mode, setMode] = useState<Mode>('designed')
  const data = useMemo(() => {
    if (mode === 'designed') return AS_DESIGNED
    if (mode === 'patched') return AS_PATCHED
    return asPairs(AS_PATCHED)
  }, [mode])
  const counts = useMemo(() => {
    return {
      designed: [AS_DESIGNED.nodes.length, AS_DESIGNED.edges.length],
      patched: [AS_PATCHED.nodes.length, AS_PATCHED.edges.length],
      pairs: [asPairs(AS_PATCHED).nodes.length, asPairs(AS_PATCHED).edges.length],
    } satisfies Record<Mode, [number, number]>
  }, [])
  const byId = new Map(data.nodes.map((n) => [n.id, n]))
  const [nodesN, edgesN] = counts[mode]

  return (
    <Lab className="st-machine tones" title="One pool's controller, as designed, as patched, and with work items">
      <div className="st-controls">
        <Segmented label="Machine" value={mode} onChange={setMode} options={MODES} />
      </div>
      <div className="st-svg-scroll">
      <svg
        className={`st-svg is-${mode}`}
        viewBox="0 0 860 520"
        role="img"
        aria-label={`${CAPTION[mode]} ${nodesN} states, ${edgesN} transitions.`}
      >
        {data.edges.map((e, i) => {
          const a = byId.get(e.from)
          const b = byId.get(e.to)
          if (!a || !b) return null
          // Opposite edges between the same nodes run side by side, each with its own label.
          const pair = data.edges.some((f) => f.from === e.to && f.to === e.from)
          const g = e.via
            ? routedGeom([a.x, a.y], [b.x, b.y], e.via, e.labelSeg)
            : edgeGeom([a.x, a.y], [b.x, b.y], e.bow ?? 0, pair ? PAIR : 0, e.labelAt)
          const dash: [number, number] | null = e.policy ? [2, 4] : e.patch ? [6, 4] : null
          const lw = e.label.length * 6.2 + 14
          // The label sits on the line when the line is long enough to show around it;
          // otherwise (and for a pair) it sits beside the line.
          const onLine = !!e.via || (!pair && g.length >= lw + 2 * HEAD.len + 16)
          // A short edge's label goes below a horizontal line (above would meet the
          // corner marks) and left of a vertical one.
          const down = g.normal[1] > 0 || (g.normal[1] === 0 && g.normal[0] < 0)
          const side: Pt = pair || down ? g.normal : [-g.normal[0], -g.normal[1]]
          const off = onLine ? 0 : Math.abs(side[0]) * (lw / 2) + Math.abs(side[1]) * 9 + 5
          const lp: Pt = [g.mid[0] + side[0] * off, g.mid[1] + side[1] * off]
          const cls = ['st-edge', e.patch ? 'is-patch' : '', e.policy ? 'is-policy' : ''].join(' ')
          return (
            <g key={i} className={cls}>
              <path d={g.d} style={dash ? { strokeDasharray: fitDash(g.length, dash) } : undefined} />
              <polygon points={g.head} className="st-arrowhead" />
              <g transform={`translate(${lp[0].toFixed(2)}, ${lp[1].toFixed(2)})`}>
                <rect x={-lw / 2} y={-9} width={lw} height={18} rx={9} className="st-edge-bg" />
                <text textAnchor="middle" dominantBaseline="central" className="st-edge-label">
                  {e.label}
                </text>
              </g>
            </g>
          )
        })}
        {data.nodes.map((n) => (
          <g
            key={n.id}
            transform={`translate(${n.x - HALF.w}, ${n.y - HALF.h})`}
            className={['st-node', `is-${STATUS_TONE[statusOf(n.title)] ?? 'ink'}`, n.patch ? 'is-patch' : ''].join(' ')}
          >
            <rect width={HALF.w * 2} height={HALF.h * 2} rx={8} />
            {n.kind === 'transitional' && (
              <g className="st-busy">
                <circle cx={HALF.w * 2 - 3} cy={3} r={8.5} />
                <OvBusy x={HALF.w * 2 - 3} y={3} r={4.2} />
              </g>
            )}
            <text x={HALF.w} y={HALF.h} textAnchor="middle" dominantBaseline="central">
              {n.title}
            </text>
          </g>
        ))}
      </svg>
      </div>
      <p className="st-caption" aria-live="polite">
        <strong>
          {nodesN} states, {edgesN} transitions.
        </strong>{' '}
        {CAPTION[mode]}
      </p>
    </Lab>
  )
}
