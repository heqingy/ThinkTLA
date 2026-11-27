'use client'

import { useMemo, useState, type KeyboardEvent } from 'react'
import { checkAll, exploreCdc, FIXES, FIX_NAME, type CdcState, type Fix } from '../lib/cdc-cache.ts'
import { FitBox } from './fit.tsx'
import { BOX, layoutGraph, type View } from './StateGraph.tsx'
import { Lab, Segmented } from './ui.tsx'

// The state graph for one rule set. Each state is a box (small graphs) or a dot (large ones).
// The property decides what is marked:
//   (b) a state invariant: the states that break it are red;
//   (c) an action property: the transitions that go back (the cache's version drops) are red.
// The dark path is TLC's shortest counterexample. Click a state, or focus the graph and use the
// arrow keys, to read its values.

const VIEW: View<CdcState> = {
  n: 3,
  sortKey: (s) => [s.tbl, s.cache, s.binlog.length],
  cells: (s) => [
    { text: String(s.binlog.length), proc: 1 },
    { text: String(s.tbl), shared: true },
    { text: String(s.cache), shared: true },
  ],
  describe: (s) =>
    `binlog = <<${s.binlog.join(', ')}>>, table = ${s.tbl}, cache = ${s.cache}, poll ${s.pc.poll === 'Done' ? 'stopped' : 'running'}`,
}

const FIX_OPTIONS = FIXES.map((f) => ({ value: f, label: FIX_NAME[f] }))
const PROPS: { value: 'b' | 'c'; label: string }[] = [
  { value: 'b', label: '(b) cache ≤ table, in every state' },
  { value: 'c', label: '(c) never goes back, on every transition' },
]

type Pt = { x: number; y: number }

export function CdcCacheGraph() {
  const [fix, setFix] = useState<Fix>('naive')
  const [prop, setProp] = useState<'b' | 'c'>('b')
  const [selected, setSelected] = useState(0)

  const ex = useMemo(() => exploreCdc(fix), [fix])
  const small = ex.nodes.length <= 30
  const layout = useMemo(
    () => layoutGraph(ex, VIEW, small ? { boxes: true, dy: 66, depthLabels: false } : { dy: 30, depthLabels: false }),
    [ex, small],
  )
  const r = useMemo(() => checkAll(fix), [fix])

  // Transitions as unique (from, to) pairs. A pair goes back when the cache's version drops along it.
  const pairs = useMemo(() => {
    const seen = new Map<string, { from: number; to: number; back: boolean }>()
    for (const e of ex.edges) {
      const key = `${e.from}>${e.to}`
      const back = ex.nodes[e.to].state.cache < ex.nodes[e.from].state.cache
      if (!seen.has(key)) seen.set(key, { from: e.from, to: e.to, back })
    }
    return [...seen.values()]
  }, [ex])
  const reverse = useMemo(() => new Set(pairs.map((p) => `${p.from}>${p.to}`)), [pairs])

  const bad = useMemo(
    () => (prop === 'b' ? ex.nodes.filter((nd) => nd.state.cache > nd.state.tbl).map((nd) => nd.id) : []),
    [ex, prop],
  )
  const backPairs = pairs.filter((p) => p.back)
  const trace = prop === 'b' ? r.traceB : r.traceC
  const holds = prop === 'b' ? r.notAhead : r.neverBack
  const traceEdges = new Set((trace ?? []).slice(1).map((id, i) => `${(trace ?? [])[i]}>${id}`))
  const badSet = new Set(bad)

  // Geometry: the segment between two states, trimmed to their outlines, bent apart when both ways exist.
  const hw = BOX.w / 2
  const hh = BOX.h / 2
  const geom = (from: number, to: number) => {
    const a = layout.pos[from]
    const b = layout.pos[to]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = Math.hypot(dx, dy) || 1
    const ux = dx / len
    const uy = dy / len
    const trim = (ux: number, uy: number) => {
      if (!small) return 3.5
      const tx = ux === 0 ? Infinity : hw / Math.abs(ux)
      const ty = uy === 0 ? Infinity : hh / Math.abs(uy)
      return Math.min(tx, ty) + 2
    }
    const bend = reverse.has(`${to}>${from}`) ? 12 : 0
    const nx = -uy
    const ny = ux
    const s0 = trim(ux, uy)
    const p0: Pt = { x: a.x + ux * s0, y: a.y + uy * s0 }
    const s1 = trim(-ux, -uy) + 5
    const p1: Pt = { x: b.x - ux * s1, y: b.y - uy * s1 }
    const c: Pt = { x: (p0.x + p1.x) / 2 + nx * bend, y: (p0.y + p1.y) / 2 + ny * bend }
    const ax = p1.x - c.x
    const ay = p1.y - c.y
    const al = Math.hypot(ax, ay) || 1
    const vx = ax / al
    const vy = ay / al
    const base: Pt = { x: p1.x - vx * 7, y: p1.y - vy * 7 }
    const head = `${p1.x},${p1.y} ${base.x - vy * 3.5},${base.y + vx * 3.5} ${base.x + vy * 3.5},${base.y - vx * 3.5}`
    return { d: `M${p0.x},${p0.y} Q${c.x},${c.y} ${p1.x},${p1.y}`, head }
  }

  const row = (d: number) =>
    ex.nodes
      .filter((nd) => nd.depth === d)
      .sort((p, q) => layout.pos[p.id].x - layout.pos[q.id].x)
      .map((nd) => nd.id)

  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const at = selected
    const depth = ex.nodes[at].depth
    let next: number | undefined
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const rr = row(depth)
      const i = rr.indexOf(at) + (e.key === 'ArrowLeft' ? -1 : 1)
      next = rr[Math.max(0, Math.min(rr.length - 1, i))]
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const rr = row(depth + (e.key === 'ArrowUp' ? -1 : 1))
      const x = layout.pos[at].x
      next = rr.sort((p, q) => Math.abs(layout.pos[p].x - x) - Math.abs(layout.pos[q].x - x))[0]
    } else return
    if (next !== undefined) {
      e.preventDefault()
      setSelected(next)
    }
  }

  const verdict = holds
    ? prop === 'b'
      ? `✓ Holds in every state (${ex.nodes.length} states).`
      : `✓ Holds on every transition (${pairs.length} transitions checked).`
    : prop === 'b'
      ? `✗ Fails in ${bad.length} state${bad.length === 1 ? '' : 's'} (red). TLC’s shortest counterexample has ${(trace?.length ?? 1) - 1} steps (dark path).`
      : `✗ Fails on ${backPairs.length} transition${backPairs.length === 1 ? '' : 's'} (red arrows), each one moving the cache to an older version. TLC’s shortest counterexample has ${(trace?.length ?? 1) - 1} steps, and its last arrow is red.`

  const sel = ex.nodes[selected]
  const { width: W, height: H } = layout

  return (
    <Lab className="cc-graph" title="The state graph for each rule set.">
      <div className="cc-controls">
        <Segmented label="Rules for the cache" value={fix} onChange={(v) => { setFix(v); setSelected(0) }} options={FIX_OPTIONS} />
        <Segmented label="Property" value={prop} onChange={setProp} options={PROPS} />
      </div>
      <p className="cc-key" aria-hidden>
        <span>each box:</span>
        <span className="t1">binlog length</span>
        <span>table version</span>
        <span>cache version</span>
      </p>
      <div className="cc-graph-frame">
        <FitBox ratio={W / H} min={250}>
          <svg
            viewBox={`${-8} ${-8} ${W + 16} ${H + 16}`}
            className="cc-g-svg"
            role="group"
            aria-label={`State graph with ${ex.nodes.length} states. ${verdict} Arrow keys move between states.`}
            tabIndex={0}
            onKeyDown={onKey}
          >
            {pairs.map((p) => {
              const g = geom(p.from, p.to)
              const onTrace = traceEdges.has(`${p.from}>${p.to}`)
              const cls = p.back && prop === 'c' ? 'is-back' : onTrace ? 'is-trace' : ''
              return (
                <g key={`${p.from}>${p.to}`} className={`cc-g-edge ${cls}`}>
                  <path d={g.d} />
                  <polygon points={g.head} />
                </g>
              )
            })}
            {ex.nodes.map((nd) => {
              const pt = layout.pos[nd.id]
              const isBad = badSet.has(nd.id)
              const isSel = nd.id === selected
              const label = VIEW.describe!(nd.state)
              if (!small) {
                return (
                  <g
                    key={nd.id}
                    className={`cc-g-dot ${isBad ? 'is-bad' : ''} ${isSel ? 'is-sel' : ''}`}
                    onClick={() => setSelected(nd.id)}
                  >
                    <title>{label}</title>
                    <circle cx={pt.x} cy={pt.y} r={isSel ? 6 : 3.4} />
                  </g>
                )
              }
              const cells = VIEW.cells(nd.state)
              return (
                <g
                  key={nd.id}
                  className={`cc-g-node ${isBad ? 'is-bad' : ''} ${isSel ? 'is-sel' : ''}`}
                  transform={`translate(${pt.x - hw}, ${pt.y - hh})`}
                  onClick={() => setSelected(nd.id)}
                >
                  <title>{label}</title>
                  <rect width={BOX.w} height={BOX.h} rx={7} />
                  {cells.map((c, i) => (
                    <text
                      key={i}
                      x={(BOX.w * (i + 0.5)) / cells.length}
                      y={BOX.h / 2 + 5.5}
                      className={`cc-g-val ${c.proc ? `t${c.proc}` : ''}`}
                    >
                      {c.text}
                    </text>
                  ))}
                </g>
              )
            })}
          </svg>
        </FitBox>
      </div>
      <p className="cc-selected" aria-live="polite">
        {sel ? VIEW.describe!(sel.state) : ''}
      </p>
      <p className={`cc-verdict ${holds ? 'is-ok' : 'is-bad'}`} aria-live="polite">
        {verdict}
      </p>
      <p className="checker-note is-block">
        {ex.nodes.length} distinct states, {r.generated} generated, verified against TLC 1.8.0 on the same spec.
      </p>
    </Lab>
  )
}
