'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import type { Exploration } from '../lib/checker.ts'
import { FitBox, type FitSize } from './fit.tsx'
import { useReducedMotion } from './motion.ts'

// A state graph from the model checker, drawn row by row (row d = states d
// steps from the start). Small graphs draw each state as a box of values; big
// ones as dots. Works for any spec through a View that says how to show a state.

/** One slot in a state box. */
export type Cell = {
  text: string
  /** Color the value as this process's. */
  proc?: number
  /** A shared variable (gets a tinted background). */
  shared?: boolean
  /** Progress dots under the value: [steps done, steps total]. */
  dots?: [number, number]
  /** A small label under the value, e.g. the process's pc. */
  sub?: string
}

export type View<S> = {
  n: number
  /** Order states within a row (descending), e.g. by how far each process got. */
  sortKey: (s: S) => number[]
  cells: (s: S) => Cell[]
  /** A final state that satisfies the property (drawn green when the search is done). */
  good?: (s: S) => boolean
  describe?: (s: S) => string
}

type LayoutOpts = {
  width?: number
  /** Leave room on the left for "1 step", "2 steps"… labels. */
  depthLabels?: boolean
  dy?: number
  r?: number
  /** Draw small graphs (≤ 30 states) as boxes that show each state's values. */
  boxes?: boolean
  /**
   * Lay the graph out to fill a canvas of this many pixels: rows spread over
   * the height, states over the width, and the scale grows with the space.
   */
  fill?: { w: number; h: number }
}

export const BOX = { w: 66, h: 42 }

export type Layout<S> = ReturnType<typeof layoutGraph<S>>

export function layoutGraph<S>(ex: Exploration<S>, view: View<S>, opts: LayoutOpts = {}) {
  const { depthLabels = true } = opts
  const maxDepth = Math.max(...ex.nodes.map((x) => x.depth))
  const byDepth: number[][] = Array.from({ length: maxDepth + 1 }, () => [])
  for (const nd of ex.nodes) byDepth[nd.depth].push(nd.id)

  const big = ex.nodes.length > 200
  const box = opts.boxes && ex.nodes.length <= 30 ? BOX : null
  const r = ex.nodes.length > 1000 ? 1.6 : big ? 3 : ex.nodes.length > 30 ? 6 : (opts.r ?? 9)
  const top = box ? box.h / 2 + 8 : opts.r ? opts.r + 10 : 22
  const left = (big || !depthLabels ? 14 : 70) + (box ? box.w / 2 : 0)
  const right = 14 + (box ? box.w / 2 : 0)
  const bottom = box ? 18 : 0
  const widest = Math.max(...byDepth.map((ids) => ids.length))
  const minDy = box ? box.h + 20 : big ? 26 : 50
  let width = opts.width ?? 720
  let dy = box ? Math.max(opts.dy ?? 0, minDy) : big ? 26 : (opts.dy ?? 50)
  let maxStep = box ? 96 : 86

  if (opts.fill && opts.fill.w > 0 && opts.fill.h > 0) {
    // The smallest drawing that still reads well, then scale it up to the canvas
    // and hand any extra room to the gaps between rows and between states.
    const minStep = box ? box.w + 14 : big ? 2 : 2 * r + 8
    const minW = left + right + Math.max(0, widest - 1) * minStep
    const minH = top * 2 + maxDepth * minDy + bottom
    const scale = Math.max(0.5, Math.min(opts.fill.w / minW, opts.fill.h / minH, 1.7))
    width = opts.fill.w / scale
    const height = opts.fill.h / scale
    dy = maxDepth > 0 ? Math.min((height - top * 2 - bottom) / maxDepth, minDy * 2.2) : minDy
    maxStep = box ? 150 : 160
  }

  const pos: { x: number; y: number }[] = []
  const rows: number[] = []
  /** Where a "stays here forever" loop fits: outside the row's ends, or below. */
  const side: ('left' | 'right' | 'below')[] = []

  // Same spacing on every row, so the graph keeps its diamond shape as it grows.
  const span = width - left - right
  const step = widest > 1 ? Math.min(maxStep, span / (widest - 1)) : 0

  byDepth.forEach((ids, d) => {
    ids.sort((a, b) => {
      const pa = view.sortKey(ex.nodes[a].state)
      const pb = view.sortKey(ex.nodes[b].state)
      for (let i = 0; i < pa.length; i++) if (pa[i] !== pb[i]) return pb[i] - pa[i]
      return ex.nodes[a].key < ex.nodes[b].key ? -1 : 1
    })
    const y = top + d * dy
    rows.push(y)
    const cx = left + span / 2
    ids.forEach((id, j) => {
      pos[id] = { x: cx + (j - (ids.length - 1) / 2) * step, y }
      side[id] = j === 0 ? 'left' : j === ids.length - 1 ? 'right' : 'below'
    })
  })

  // When does each state show up (its parent is expanded) and get expanded itself?
  const expandedAt: number[] = []
  ex.order.forEach((id, i) => (expandedAt[id] = i))
  const discoveredAt = ex.nodes.map((nd) => (nd.parent < 0 ? 0 : expandedAt[nd.parent] + 1))
  // Edge indices leaving each state, in the order the checker generated them.
  const out: number[][] = ex.nodes.map(() => [])
  ex.edges.forEach((e, i) => out[e.from].push(i))
  // Pairs of states with steps both ways get curved edges so both stay visible.
  const pairs = new Set(ex.edges.map((e) => `${e.from}>${e.to}`))

  return {
    view,
    pos,
    rows,
    r,
    box,
    width,
    big,
    depthLabels,
    side,
    opts,
    // Filling a canvas: match its shape exactly, so nothing is letterboxed.
    height: opts.fill ? (opts.fill.h * width) / opts.fill.w : top * 2 + maxDepth * dy + bottom,
    expandedAt,
    discoveredAt,
    out,
    pairs,
  }
}

export type Phase = 'idle' | 'running' | 'done'

/**
 * Drive a breadth-first exploration animation: k is how many states have been
 * taken off the queue and expanded so far.
 */
export function useBfs(total: number, onDone?: () => void) {
  const reduce = useReducedMotion()
  const [phase, setPhase] = useState<Phase>('idle')
  const [k, setK] = useState(0)
  const raf = useRef<number | null>(null)
  const done = useRef(onDone)
  done.current = onDone

  const stop = () => {
    if (raf.current) cancelAnimationFrame(raf.current)
    raf.current = null
  }
  useEffect(() => stop, [])

  const finish = useCallback(() => {
    stop()
    setK(total)
    setPhase('done')
    done.current?.()
  }, [total])

  const reset = useCallback(() => {
    stop()
    setPhase('idle')
    setK(0)
  }, [])

  const run = useCallback(() => {
    if (phase === 'running' || reduce) return finish()
    setPhase('running')
    setK(0)
    const dur = Math.min(4200, Math.max(1600, total * 170))
    const start = performance.now()
    const tick = (now: number) => {
      const kk = Math.min(total, Math.floor(((now - start) / dur) * total) + 1)
      setK(kk)
      if (kk >= total) finish()
      else raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }, [phase, reduce, total, finish])

  return { phase, k, run, finish, reset }
}

/** Search progress after expanding the first k states, in TLC's terms. */
export function useProgress<S>(ex: Exploration<S>, layout: Layout<S>, k: number) {
  return useMemo(() => {
    let generated = ex.initCount
    for (let i = 0; i < k; i++) generated += ex.succ[ex.order[i]]
    const discovered = ex.nodes.filter((nd) => layout.discoveredAt[nd.id] <= k).length
    return { generated, discovered, queue: discovered - Math.min(k, ex.order.length) }
  }, [ex, k, layout])
}

/** Where an explained exploration is: k states fully expanded, and `shown` edges of the next one drawn. */
export type Focus = { node: number; shown: number } | null

/** Whether edge `idx` of `node` leads to a state that was already in the graph. */
export function edgeSeen<S>(ex: Exploration<S>, layout: Layout<S>, k: number, node: number, idx: number) {
  const edges = layout.out[node]
  const to = ex.edges[edges[idx]].to
  if (layout.discoveredAt[to] <= k) return true
  return edges.slice(0, idx).some((i) => ex.edges[i].to === to)
}

/**
 * Breadth-first exploration that can slow down and explain itself. In a slow
 * expansion the camera zooms in on the state taken off the queue, draws each
 * outgoing step one at a time (labeled with the action), then zooms back out.
 * `limit` stops the search early, after that many expansions (TLC stops at the
 * first state that breaks an invariant).
 */
export function useExplainedBfs<S>(
  ex: Exploration<S>,
  layout: Layout<S>,
  {
    slowFirst = 3,
    onDone,
    limit,
    startDelay = 350,
    edgeDelay = 1700,
  }: {
    slowFirst?: number
    onDone?: () => void
    limit?: number
    /** How long to linger on the initial state before the first expansion. */
    startDelay?: number
    /** How long each step of a slow expansion stays on screen. */
    edgeDelay?: number
  } = {},
) {
  const reduce = useReducedMotion()
  const total = Math.min(limit ?? ex.order.length, ex.order.length)
  const [k, setK] = useState(0)
  /** -1: no state in focus; otherwise how many of its edges are drawn. */
  const [j, setJ] = useState(-1)
  const [phase, setPhase] = useState<Phase>('idle')
  const [mode, setMode] = useState<'auto' | 'step' | null>(null)
  const [slowUntil, setSlowUntil] = useState(0)
  const done = useRef(onDone)
  done.current = onDone

  const finish = useCallback(() => {
    setK(total)
    setJ(-1)
    setMode(null)
    setPhase('done')
    done.current?.()
  }, [total])

  const reset = useCallback(() => {
    setK(0)
    setJ(-1)
    setMode(null)
    setPhase('idle')
  }, [])

  useEffect(() => {
    if (phase !== 'running' || !mode) return
    if (k >= total) return finish()
    const m = layout.out[ex.order[k]].length
    const slow = k < slowUntil
    let delay: number
    let apply: () => void
    if (!slow) {
      delay = 75
      apply = () => setK(k + 1)
    } else if (j === -1) {
      delay = k === 0 ? startDelay : 1000
      apply = () => setJ(0)
    } else if (j < m) {
      delay = j === 0 ? 1100 : edgeDelay
      apply = () => setJ(j + 1)
    } else {
      delay = edgeDelay
      apply = () => {
        setJ(-1)
        setK(k + 1)
        if (mode === 'step') setMode(null)
      }
    }
    const t = setTimeout(apply, reduce ? 0 : delay)
    return () => clearTimeout(t)
  }, [phase, mode, k, j, slowUntil, total, ex, layout, reduce, finish, startDelay, edgeDelay])

  /** Run the whole search: the first few expansions slowly, then the rest at speed. */
  const run = useCallback(() => {
    if (phase === 'running' && mode === 'auto') return finish()
    if (reduce) return finish()
    const fresh = phase !== 'running'
    if (fresh) {
      setK(0)
      setJ(-1)
    }
    setSlowUntil(fresh ? slowFirst : 0)
    setPhase('running')
    setMode('auto')
  }, [phase, mode, reduce, slowFirst, finish])

  /** Expand exactly one state, slowly, then pause. */
  const step = useCallback(() => {
    let at = k
    if (phase === 'done' || phase === 'idle') {
      at = 0
      setK(0)
      setJ(-1)
    }
    setSlowUntil(at + 1)
    setPhase('running')
    setMode('step')
  }, [phase, k])

  const paused = phase === 'running' && mode === null
  const focus: Focus = phase === 'running' && j >= 0 && k < total ? { node: ex.order[k], shown: j } : null
  return { phase, k, j, focus, paused, slow: k < slowUntil, run, step, finish, reset, total }
}

/** One piece of a formula being evaluated on a state (see Probe). */
export type ProbeTerm =
  | { op: string }
  | {
      name: string
      value: string
      /** Where the value comes from: a cell of the state box, its progress dots, or a model constant. */
      from: { cell: number } | 'dots' | 'const'
      proc?: number
    }

/** Evaluate a formula on one state: values fly out of the state's box into the formula. */
export type Probe = { node: number; terms: ProbeTerm[]; result: boolean; note?: string }

/** How long a probe takes before its result is known (ms), so callers can time the badge. */
export function probeDuration(p: Probe) {
  const vars = p.terms.filter((t) => 'name' in t).length
  return 450 + vars * 380 + 350
}

type Tone = 'bad' | 'ok' | 'off'

type GraphProps<S> = {
  ex: Exploration<S>
  layout: Layout<S>
  k: number
  phase: Phase
  /** A path to highlight, e.g. a counterexample. */
  trace?: number[]
  /** Color of the highlighted path. "neutral" draws the path dark and lets nodeTone color states. */
  traceTone?: 'bad' | 'ok' | 'neutral'
  /** Per-state color on the highlighted path (e.g. whether a formula holds there). */
  nodeTone?: Map<number, Tone>
  /** Color of the stutter loop, if different from traceTone. */
  stutterTone?: 'bad' | 'ok'
  /** States a counterexample circles through forever (drawn as a flowing loop). */
  loop?: number[]
  /** A state the counterexample stays in forever (drawn with a stutter loop). */
  stutterAt?: number | null
  bad?: number[]
  /** Invariant results so far: state id → holds. */
  badges?: Map<number, boolean>
  hover?: number | null
  onHover?: (id: number | null) => void
  /** A state the reader picked (click, tap, or Enter); stays highlighted. */
  selected?: number | null
  /**
   * Makes the graph interactive: one Tab stop, arrow keys move between states,
   * Enter or Space selects, Escape clears. Clicking a state selects it too.
   */
  onSelect?: (id: number | null) => void
  /** A state being expanded slowly, with its first `shown` edges drawn and labeled. */
  focus?: Focus
  /** Zoom the camera in on the focused state and its successors. */
  zoom?: boolean
  /** Zoom on exactly these states instead (overrides the focus framing). */
  frame?: number[] | null
  /** A formula being evaluated on one state, drawn as a card under it. */
  probe?: Probe | null
  /** Draw arrowheads (needed once the graph has cycles). */
  arrows?: boolean
}

type Pt = { x: number; y: number }

/** Where the segment from a box's center toward `to` leaves the box. */
function exit(c: Pt, to: Pt, hw: number, hh: number, gap: number): Pt {
  const dx = to.x - c.x
  const dy = to.y - c.y
  const tx = dx === 0 ? Infinity : (hw + gap) / Math.abs(dx)
  const ty = dy === 0 ? Infinity : (hh + gap) / Math.abs(dy)
  const t = Math.min(tx, ty, 1)
  return { x: c.x + dx * t, y: c.y + dy * t }
}

const unit = (dx: number, dy: number) => {
  const l = Math.hypot(dx, dy) || 1
  return { x: dx / l, y: dy / l }
}

const HEAD = { len: 9, half: 4.5 }

/** A filled arrowhead whose base sits at `base` and whose tip points along `dir`. */
function headPoints(base: Pt, dir: Pt) {
  const tip = { x: base.x + dir.x * HEAD.len, y: base.y + dir.y * HEAD.len }
  const l = { x: base.x - dir.y * HEAD.half, y: base.y + dir.x * HEAD.half }
  const r = { x: base.x + dir.y * HEAD.half, y: base.y - dir.x * HEAD.half }
  return `${tip.x},${tip.y} ${l.x},${l.y} ${r.x},${r.y}`
}

/** Card geometry for a probe: token positions, relative to the card's top-left. */
function probeLayout(p: Probe) {
  const pad = 7
  let x = pad
  const tokens = p.terms.map((t) => {
    const w = 'op' in t ? 13 : Math.max(t.name.length * 5.3, t.value.length * 6.5, 20) + 6
    const tok = { t, x: x + w / 2, w }
    x += w + 3
    return tok
  })
  const resultX = x + 9
  const width = resultX + 9 + pad
  const height = p.note ? 56 : 42
  return { tokens, width, height, resultX }
}

export function StateGraph<S>({
  ex,
  layout,
  k,
  phase,
  trace = [],
  traceTone = 'bad',
  nodeTone,
  stutterTone,
  loop = [],
  stutterAt = null,
  bad = [],
  badges,
  hover = null,
  onHover,
  selected = null,
  onSelect,
  focus = null,
  zoom = false,
  frame = null,
  probe = null,
  arrows = false,
}: GraphProps<S>) {
  const reduce = useReducedMotion()
  const interactive = !!onSelect
  const [cursor, setCursor] = useState<number | null>(null)
  /** Set while a pointer press is focusing the graph, so focus doesn't jump to the start state. */
  const pointerFocus = useRef(false)
  // A selection made anywhere (a click, a trace row) is where the keyboard continues from.
  useEffect(() => {
    if (selected !== null) setCursor(selected)
  }, [selected])
  const done = phase === 'done'
  const { big, box, width: W, height: H, view } = layout
  const traceSet = new Set(trace)
  const traceEdges = new Set(trace.slice(1).map((id, i) => `${trace[i]}>${id}`))
  const loopEdges = new Set(loop.length > 1 ? loop.map((id, i) => `${id}>${loop[(i + 1) % loop.length]}`) : [])
  const loopSet = new Set(loop)
  const badSet = new Set(bad)
  const terminals = new Set(ex.terminals)
  const loopTone = stutterTone ?? (traceTone === 'neutral' ? 'bad' : traceTone)

  const focusEdges = focus ? layout.out[focus.node] : []
  const shownEdges = new Set(focusEdges.slice(0, focus?.shown ?? 0))
  const revealed = new Set([...shownEdges].map((i) => ex.edges[i].to))
  const seenNow =
    focus && focus.shown > 0 && edgeSeen(ex, layout, k, focus.node, focus.shown - 1)
      ? ex.edges[focusEdges[focus.shown - 1]].to
      : null
  const current = focus ? focus.node : phase === 'running' ? ex.order[k - 1] : null
  const half = box ? box.h / 2 : 0
  const card = probe && box ? probeLayout(probe) : null

  // Camera: the whole graph, or a few states (and a probe card) up close.
  const camIds = frame ?? (zoom && focus ? [focus.node, ...focusEdges.map((i) => ex.edges[i].to)] : null)
  let vb = { x: 0, y: 0, w: W, h: H }
  if (camIds && camIds.length) {
    const xs = camIds.map((id) => layout.pos[id].x)
    const ys = camIds.map((id) => layout.pos[id].y)
    const pad = (box ? box.w / 2 : layout.r) + 18
    let x0 = Math.min(...xs) - pad
    let x1 = Math.max(...xs) + pad
    let y0 = Math.min(...ys) - half - 22
    let y1 = Math.max(...ys) + half + 22
    if (probe && card) {
      const p = layout.pos[probe.node]
      x0 = Math.min(x0, p.x - card.width / 2 - 10)
      x1 = Math.max(x1, p.x + card.width / 2 + 10)
      y1 = Math.max(y1, p.y + half + 10 + card.height + 12)
    }
    y0 = Math.min(y0, y1)
    let w = Math.max(x1 - x0, W * 0.58)
    let h = y1 - y0
    // Keep the full view's aspect ratio so the frame never changes size.
    if (w / h < W / H) w = (h * W) / H
    else h = (w * H) / W
    const cx = (x0 + x1) / 2
    const cy = (y0 + y1) / 2
    x0 = Math.min(Math.max(cx - w / 2, -W * 0.05), W * 1.05 - w)
    y0 = Math.min(Math.max(cy - h / 2, -H * 0.05), H * 1.05 - h)
    vb = { x: x0, y: y0, w, h }
  }

  // Roving focus: arrow keys move a cursor between visible states, row by row.
  const visibleIds = () => ex.nodes.filter((nd) => layout.discoveredAt[nd.id] <= k).map((nd) => nd.id)
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!interactive) return
    const ids = visibleIds()
    if (!ids.length) return
    const at = cursor ?? selected ?? ids[0]
    const here = layout.pos[at]
    const depth = ex.nodes[at].depth
    const row = (d: number) => ids.filter((id) => ex.nodes[id].depth === d).sort((a, b) => layout.pos[a].x - layout.pos[b].x)
    let next: number | undefined
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const r = row(depth)
      const i = r.indexOf(at) + (e.key === 'ArrowLeft' ? -1 : 1)
      next = r[Math.max(0, Math.min(r.length - 1, i))]
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const r = row(depth + (e.key === 'ArrowUp' ? -1 : 1))
      next = r.sort((a, b) => Math.abs(layout.pos[a].x - here.x) - Math.abs(layout.pos[b].x - here.x))[0] ?? at
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onSelect?.(at)
      return
    } else if (e.key === 'Escape') {
      setCursor(null)
      onSelect?.(null)
      onHover?.(null)
      return
    } else return
    e.preventDefault()
    setCursor(next)
    onHover?.(next)
  }

  /**
   * Geometry of edge i: the SVG path, its midpoint, whether it heads left, and
   * (with arrows) the arrowhead. The path stops at the head's base so the line
   * always runs straight into the head.
   */
  const geom = (i: number) => {
    const e = ex.edges[i]
    const a = layout.pos[e.from]
    const b = layout.pos[e.to]
    const hw = box ? box.w / 2 : layout.r
    const hh = box ? box.h / 2 : layout.r
    const pa = exit(a, b, hw, hh, 1)
    const tip = exit(b, a, hw, hh, 2)
    const curved = layout.pairs.has(`${e.to}>${e.from}`)
    // Steps both ways between two states: bow each edge to its own side.
    const n = unit(tip.x - pa.x, tip.y - pa.y)
    const c = curved
      ? { x: (pa.x + tip.x) / 2 - n.y * 16, y: (pa.y + tip.y) / 2 + n.x * 16 }
      : null
    const dir = c ? unit(tip.x - c.x, tip.y - c.y) : n
    const end = arrows ? { x: tip.x - dir.x * HEAD.len, y: tip.y - dir.y * HEAD.len } : tip
    const d = c ? `M${pa.x},${pa.y} Q${c.x},${c.y} ${end.x},${end.y}` : `M${pa.x},${pa.y} L${end.x},${end.y}`
    const mid = c
      ? { x: 0.25 * pa.x + 0.5 * c.x + 0.25 * tip.x, y: 0.25 * pa.y + 0.5 * c.y + 0.25 * tip.y }
      : { x: (pa.x + tip.x) / 2, y: (pa.y + tip.y) / 2 }
    const left = c ? mid.x < (a.x + b.x) / 2 : b.x < a.x - 1
    return { d, mid, left, head: arrows ? headPoints(end, dir) : null }
  }

  return (
    <motion.svg
      className={`sg ${big ? 'is-big' : ''} ${focus || camIds ? 'is-focusing' : ''}`}
      style={{ aspectRatio: `${W} / ${H}` }}
      viewBox={`0 0 ${W} ${H}`}
      initial={false}
      animate={{ viewBox: `${vb.x} ${vb.y} ${vb.w} ${vb.h}` }}
      transition={{ duration: reduce ? 0 : 0.8, ease: [0.4, 0, 0.2, 1] }}
      {...(interactive
        ? {
            role: 'application',
            tabIndex: 0,
            'aria-label': `State graph with ${ex.nodes.length} states. Use the arrow keys to move between states, Enter to select one, Escape to clear.`,
            onKeyDown,
            onPointerDown: () => {
              pointerFocus.current = true
            },
            onFocus: () => {
              if (pointerFocus.current) {
                pointerFocus.current = false
                return
              }
              const start = cursor ?? selected ?? visibleIds()[0] ?? null
              setCursor(start)
              onHover?.(start)
            },
            onBlur: () => {
              setCursor(null)
              onHover?.(null)
            },
          }
        : { role: 'img', 'aria-label': `State graph with ${ex.nodes.length} states` })}
    >
      <g className="sg-edges">
        {ex.edges.map((e, i) => {
          if (layout.expandedAt[e.from] >= k && !shownEdges.has(i)) return null
          const key = `${e.from}>${e.to}`
          const onTrace = traceEdges.has(key)
          const onLoop = loopEdges.has(key)
          const tone = onLoop ? 'bad' : onTrace ? traceTone : `t${e.proc}`
          const cls = `stroke-t${e.proc} ${onTrace ? `is-trace tone-${traceTone}` : ''} ${onLoop ? 'is-loop' : ''}`
          const width = onTrace || onLoop ? (box ? 3 : layout.r * 0.55 + 1.2) : big ? 0.5 : 1.4
          if (!box) {
            const a = layout.pos[e.from]
            const b = layout.pos[e.to]
            return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={cls} strokeWidth={width} />
          }
          const g = geom(i)
          const head = g.head && <polygon points={g.head} className={`sg-head is-${tone}`} />
          // Only the step being explained animates; everything else stays a plain path.
          if (shownEdges.has(i)) {
            return (
              <g key={i}>
                <motion.path
                  d={g.d}
                  className={`${cls} is-focus`}
                  strokeWidth={2.4}
                  initial={reduce ? false : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.5 }}
                />
                {g.head && <polygon points={g.head} className={`sg-head is-t${e.proc}`} />}
              </g>
            )
          }
          return (
            <g key={i}>
              {/* A loop gets a faint solid track under its moving dashes, so the head always has a line. */}
              {onLoop && <path d={g.d} className="sg-track" strokeWidth={width} />}
              <path d={g.d} className={cls} strokeWidth={width} />
              {head}
            </g>
          )
        })}
        {stutterAt !== null && box && <Stutter layout={layout} id={stutterAt} tone={loopTone} />}
      </g>
      <g className="sg-nodes">
        {ex.nodes.map((nd) => {
          if (layout.discoveredAt[nd.id] > k && !revealed.has(nd.id)) return null
          const { x, y } = layout.pos[nd.id]
          const toneOf = nodeTone?.get(nd.id)
          const onPath = traceSet.has(nd.id) || loopSet.has(nd.id)
          const cls = [
            'sg-node',
            layout.expandedAt[nd.id] < k || nd.id === current ? 'is-expanded' : 'is-queued',
            nd.id === current ? 'is-current' : '',
            terminals.has(nd.id) ? 'is-terminal' : '',
            badSet.has(nd.id) ? 'is-bad' : '',
            done && !nodeTone && terminals.has(nd.id) && view.good?.(nd.state) ? 'is-good' : '',
            toneOf
              ? `is-trace tone-${toneOf}`
              : onPath
                ? `is-trace tone-${loopSet.has(nd.id) ? 'bad' : traceTone === 'neutral' ? 'off' : traceTone}`
                : '',
            hover === nd.id || cursor === nd.id ? 'is-hover' : '',
            selected === nd.id ? 'is-selected' : '',
            nd.id === seenNow ? 'is-seen' : '',
            probe?.node === nd.id ? 'is-probed' : '',
          ].join(' ')
          const events = {
            onMouseEnter: onHover && (() => onHover(nd.id)),
            onMouseLeave: onHover && (() => onHover(null)),
            onClick:
              onSelect &&
              (() => {
                // Focus lands on the graph before the click; move the cursor to what was clicked.
                setCursor(nd.id)
                onHover?.(nd.id)
                onSelect(selected === nd.id ? null : nd.id)
              }),
          }
          if (box) {
            return (
              <StateBox
                key={nd.id}
                cells={view.cells(nd.state)}
                title={view.describe?.(nd.state)}
                badge={badges?.get(nd.id)}
                x={x}
                y={y}
                className={cls.replace('sg-node', 'sg-bn')}
                {...events}
              />
            )
          }
          return <circle key={nd.id} cx={x} cy={y} r={layout.r} className={cls} {...events} />
        })}
      </g>
      {focus && box && (
        <g className="sg-labels">
          {[...shownEdges].map((i, idx) => {
            const e = ex.edges[i]
            const g = geom(i)
            const text = `T${e.proc}: ${e.label}`
            const w = text.length * 5.6 + 10
            const lx = g.mid.x + (g.left ? -7 : 7)
            const seen = edgeSeen(ex, layout, k, focus.node, idx)
            return (
              <motion.g
                key={i}
                className={`t${e.proc} ${seen ? 'is-seen' : ''}`}
                initial={reduce ? false : { opacity: 0, scale: 0.7 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.3, delay: reduce ? 0 : 0.25 }}
                style={{ transformOrigin: `${lx}px ${g.mid.y}px` }}
              >
                <rect x={g.left ? lx - w : lx} y={g.mid.y - 8} width={w} height={16} rx={8} className="sg-label-bg" />
                <text x={g.left ? lx - w / 2 : lx + w / 2} y={g.mid.y + 3.4} className="sg-label">
                  {text}
                </text>
              </motion.g>
            )
          })}
        </g>
      )}
      {probe && card && box && (
        <ProbeCard
          key={`${probe.node}-${k}-${focus?.shown ?? -1}`}
          probe={probe}
          card={card}
          at={layout.pos[probe.node]}
          cells={view.cells(ex.nodes[probe.node].state).length}
        />
      )}
      {layout.depthLabels &&
        !big &&
        layout.rows.map((y, d) => (
          <text key={d} x={8} y={y + 4} className="sg-depth">
            {d === 0 ? 'start' : `${d} step${d > 1 ? 's' : ''}`}
          </text>
        ))}
    </motion.svg>
  )
}

/**
 * A state graph that fits the window: the usual fixed-ratio drawing inline,
 * and in full screen a layout that fills the whole canvas. `layout` is the
 * inline layout; the full-screen one is derived from it.
 */
export function FitGraph<S>({ min, ...graph }: GraphProps<S> & { min?: number }) {
  const { layout } = graph
  return (
    <FitBox ratio={layout.width / layout.height} min={min} fill>
      {(size) => <SizedGraph {...graph} size={size} />}
    </FitBox>
  )
}

function SizedGraph<S>({ size, ...graph }: GraphProps<S> & { size: FitSize }) {
  const { ex, layout } = graph
  const { w, h, full } = size
  const sized = useMemo(
    () => (full ? layoutGraph(ex, layout.view, { ...layout.opts, fill: { w, h } }) : layout),
    [ex, layout, full, w, h],
  )
  return <StateGraph {...graph} layout={sized} />
}

/** "Stays here forever": a loop beside or below a state, with its head drawn by hand. */
function Stutter<S>({ layout, id, tone }: { layout: Layout<S>; id: number; tone: 'bad' | 'ok' }) {
  const box = layout.box!
  const { x, y } = layout.pos[id]
  const where = layout.side[id]
  const hw = box.w / 2
  const hh = box.h / 2
  // A cubic from one point on the box edge, out and around, back to the box.
  let p0: Pt, c1: Pt, c2: Pt, tip: Pt, label: { x: number; y: number; anchor: 'start' | 'end' }
  if (where === 'right') {
    p0 = { x: x + hw + 1, y: y - 9 }
    c1 = { x: x + hw + 30, y: y - 32 }
    c2 = { x: x + hw + 30, y: y + 32 }
    tip = { x: x + hw + 2, y: y + 9 }
    label = { x: x + hw + 28, y: y + 3.5, anchor: 'start' }
  } else if (where === 'left') {
    p0 = { x: x - hw - 1, y: y - 9 }
    c1 = { x: x - hw - 30, y: y - 32 }
    c2 = { x: x - hw - 30, y: y + 32 }
    tip = { x: x - hw - 2, y: y + 9 }
    label = { x: x - hw - 28, y: y + 3.5, anchor: 'end' }
  } else {
    p0 = { x: x - 11, y: y + hh + 1 }
    c1 = { x: x - 30, y: y + hh + 30 }
    c2 = { x: x + 30, y: y + hh + 30 }
    tip = { x: x + 11, y: y + hh + 2 }
    label = { x: x + 26, y: y + hh + 24, anchor: 'start' }
  }
  const dir = unit(tip.x - c2.x, tip.y - c2.y)
  const end = { x: tip.x - dir.x * HEAD.len, y: tip.y - dir.y * HEAD.len }
  const d = `M${p0.x},${p0.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${end.x},${end.y}`
  return (
    <g className="sg-stutter">
      <path d={d} className={`sg-track tone-${tone}`} strokeWidth={3} />
      <path d={d} className={`is-loop tone-${tone}`} />
      <polygon points={headPoints(end, dir)} className={`sg-head is-${tone}`} />
      <text x={label.x} y={label.y} textAnchor={label.anchor} className={`sg-stutter-text tone-${tone}`}>
        forever
      </text>
    </g>
  )
}

/** The formula card under a probed state: values fly out of the box into the formula, then the verdict. */
function ProbeCard({
  probe,
  card,
  at,
  cells,
}: {
  probe: Probe
  card: ReturnType<typeof probeLayout>
  at: Pt
  cells: number
}) {
  const reduce = useReducedMotion()
  const box = BOX
  const ox = at.x - card.width / 2
  const oy = at.y + box.h / 2 + 10
  const rowF = 13
  const rowV = 31
  // Source of each value, in card coordinates.
  const source = (t: Extract<ProbeTerm, { name: string }>, slotX: number): Pt => {
    if (t.from === 'const') return { x: slotX, y: rowF }
    if (t.from === 'dots') return { x: at.x - ox, y: at.y + box.h / 2 - 8 - oy }
    const cx = at.x - box.w / 2 + (box.w * (t.from.cell + 0.5)) / cells
    return { x: cx - ox, y: at.y + 2 - oy }
  }
  let v = 0
  const vars = probe.terms.filter((t) => 'name' in t).length
  const resultDelay = reduce ? 0 : 0.45 + vars * 0.38
  return (
    <motion.g
      className={`sg-probe ${probe.result ? 'is-ok' : 'is-bad'}`}
      transform={`translate(${ox}, ${oy})`}
      initial={reduce ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.25 }}
    >
      <rect width={card.width} height={card.height} rx={8} className="sg-probe-bg" />
      {/* The card's border takes the verdict's color only once the verdict is in. */}
      <motion.rect
        width={card.width}
        height={card.height}
        rx={8}
        className="sg-probe-ring"
        initial={reduce ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: resultDelay, duration: 0.2 }}
      />
      {card.tokens.map(({ t, x, w }, i) => {
        if ('op' in t) {
          return (
            <g key={i}>
              <text x={x} y={rowF + 3} className="sg-probe-op">
                {t.op}
              </text>
              <text x={x} y={rowV + 4} className="sg-probe-op">
                {t.op}
              </text>
            </g>
          )
        }
        const delay = reduce ? 0 : 0.45 + v++ * 0.38
        const src = source(t, x)
        return (
          <g key={i} className={t.proc ? `t${t.proc}` : undefined}>
            <text x={x} y={rowF + 3} className={`sg-probe-name ${t.from === 'const' ? 'is-const' : ''}`}>
              {t.name}
            </text>
            <rect x={x - w / 2} y={rowV - 8} width={w} height={16} rx={4} className="sg-probe-slot" />
            <motion.g
              initial={reduce ? false : { x: src.x - x, y: src.y - rowV, opacity: 0, scale: 1.3 }}
              animate={{ x: 0, y: 0, opacity: 1, scale: 1 }}
              transition={{ delay, duration: 0.45, ease: [0.3, 0.7, 0.3, 1] }}
              style={{ transformOrigin: `${x}px ${rowV}px` }}
            >
              <rect x={x - w / 2} y={rowV - 8} width={w} height={16} rx={4} className="sg-probe-chip" />
              <text x={x} y={rowV + 4} className="sg-probe-value">
                {t.value}
              </text>
            </motion.g>
          </g>
        )
      })}
      <motion.g
        initial={reduce ? false : { scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ delay: resultDelay, type: 'spring', stiffness: 420, damping: 20 }}
        style={{ transformOrigin: `${card.resultX}px ${rowV}px` }}
        className="sg-probe-result"
      >
        <circle cx={card.resultX} cy={rowV} r={8} />
        <text x={card.resultX} y={rowV + 4}>
          {probe.result ? '✓' : '✗'}
        </text>
      </motion.g>
      {probe.note && (
        <motion.text
          x={card.width / 2}
          y={card.height - 6}
          className="sg-probe-note"
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: resultDelay }}
        >
          {probe.note}
        </motion.text>
      )}
    </motion.g>
  )
}

/** One state drawn as a box of values, with an optional invariant badge. */
function StateBox({
  cells,
  title,
  badge,
  x,
  y,
  className,
  onMouseEnter,
  onMouseLeave,
  onClick,
}: {
  cells: Cell[]
  title?: string
  badge?: boolean
  x: number
  y: number
  className: string
  onMouseEnter?: () => void
  onMouseLeave?: () => void
  onClick?: () => void
}) {
  const reduce = useReducedMotion()
  const { w, h } = BOX
  const slot = (i: number) => (w * (i + 0.5)) / cells.length
  return (
    <g
      transform={`translate(${x - w / 2}, ${y - h / 2})`}
      className={`${className} ${onClick ? 'is-clickable' : ''}`}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onClick={onClick}
    >
      {title && <title>{title}</title>}
      <rect className="sg-box" width={w} height={h} rx={7} />
      {cells.map((c, i) => {
        const cx = slot(i)
        const below = c.dots || c.sub
        return (
          <g key={i} className={c.proc ? `t${c.proc}` : undefined}>
            {c.shared && <rect className="sg-box-shared" x={cx - 11} y={4} width={22} height={h - 8} rx={4} />}
            <text x={cx} y={below ? h / 2 + 2 : h / 2 + 5.5} className={`sg-v ${c.shared ? 'is-shared' : ''}`}>
              {c.text}
            </text>
            {c.dots &&
              Array.from({ length: c.dots[1] }, (_, j) => {
                const dot = 5.2
                const start = cx - ((c.dots![1] - 1) * dot) / 2
                return (
                  <circle key={j} cx={start + j * dot} cy={h - 8.5} r={1.8} className={`sg-pip ${j < c.dots![0] ? 'is-on' : ''}`} />
                )
              })}
            {c.sub && (
              <text x={cx} y={h - 6} className="sg-sub">
                {c.sub}
              </text>
            )}
          </g>
        )
      })}
      {badge !== undefined && (
        <motion.g
          className={`sg-badge ${badge ? 'is-ok' : 'is-bad'}`}
          initial={reduce ? false : { scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ type: 'spring', stiffness: 500, damping: 22 }}
          style={{ transformOrigin: `${w - 2}px 2px` }}
        >
          <circle cx={w - 2} cy={2} r={7.5} />
          <text x={w - 2} y={5.6}>
            {badge ? '✓' : '✗'}
          </text>
        </motion.g>
      )}
    </g>
  )
}
