'use client'

import { useEffect, useState, type ReactNode } from 'react'

// "The system at a glance": the diagram each advanced chapter opens with.
// One frame and a few SVG parts, so every chapter's diagram uses the same
// shapes, colors, and arrows. Styled in globals.css (.ov-*).
//
//   <Overview label="…" caption="…" viewBox="0 0 640 300">
//     <OvBox x={20} y={40} w={150} h={64} title="Controller" lines={['drives restarts']} />
//     <OvStore x={260} y={40} w={130} h={80} title="Database" />
//     <OvArrow from={[170, 72]} to={[258, 72]} label="write task" step={1} />
//     <OvProblem x={300} y={200} text="removes the new workers" />
//   </Overview>

export type Tone = 'ink' | 't1' | 't2' | 't3' | 't4' | 'good' | 'bad' | 'warn' | 'muted'

type Pt = [number, number]

/**
 * A box that scrolls sideways on narrow screens: whether it overflows, and whether it's scrolled
 * to the end, so the caller can say so (`ov-hint`) and fade the cut-off edge.
 */
export function useSideScroll() {
  // A callback ref, so a scroller that mounts after the first render (once data loads) is seen.
  const [el, ref] = useState<HTMLDivElement | null>(null)
  const [overflow, setOverflow] = useState(false)
  const [atEnd, setAtEnd] = useState(false)
  useEffect(() => {
    if (!el) return
    const check = () => {
      setOverflow(el.scrollWidth > el.clientWidth + 2)
      setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2)
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    el.addEventListener('scroll', check, { passive: true })
    return () => {
      ro.disconnect()
      el.removeEventListener('scroll', check)
    }
  }, [el])
  return { ref, overflow, atEnd }
}

/** Says the diagram scrolls sideways, or that it's scrolled to the end. */
export function SideScrollHint({ atEnd }: { atEnd: boolean }) {
  return (
    <p className="ov-hint" aria-hidden>
      {atEnd ? 'Scrolled to the end' : 'Scroll sideways to see the whole diagram'} <span>→</span>
    </p>
  )
}

/**
 * The frame. `viewBox` is the SVG's own coordinate system. On narrow screens
 * the diagram keeps at least `minWidth` pixels and scrolls sideways, so its
 * text stays readable.
 */
export function Overview({
  label,
  caption,
  viewBox,
  minWidth = 520,
  legend,
  children,
}: {
  /** What the diagram shows, for screen readers. */
  label: string
  caption?: ReactNode
  viewBox: string
  minWidth?: number
  /** Optional key under the diagram: e.g. [{ tone: 'bad', text: 'what goes wrong' }]. */
  legend?: { tone: Tone; text: string; dashed?: boolean }[]
  children: ReactNode
}) {
  // Grow with the column, but never past ~1.2× the drawing's own size, so text
  // reads the same size in every chapter's diagram.
  const vbWidth = Number(viewBox.split(/\s+/)[2]) || 640
  const { ref: scroller, overflow, atEnd } = useSideScroll()
  return (
    <figure className={`ov ${overflow ? 'is-overflow' : ''} ${overflow && !atEnd ? 'is-cut' : ''}`}>
      {overflow && <SideScrollHint atEnd={atEnd} />}
      <div
        className="ov-scroll"
        ref={scroller}
        // Focusable only when there is something to scroll to, so keyboard users can reach it.
        tabIndex={overflow ? 0 : undefined}
        role={overflow ? 'region' : undefined}
        aria-label={overflow ? `${label} Scrollable diagram.` : undefined}
      >
        <svg
          className="ov-svg"
          viewBox={viewBox}
          role="img"
          aria-label={label}
          style={{ minWidth, maxWidth: Math.round(vbWidth * 1.2) }}
        >
          {children}
        </svg>
      </div>
      {(caption || legend) && (
        <figcaption>
          {legend && (
            <span className="ov-legend">
              {legend.map((l) => (
                <span key={l.text} className={`ov-key is-${l.tone} ${l.dashed ? 'is-dashed' : ''}`}>
                  {l.text}
                </span>
              ))}
            </span>
          )}
          {caption}
        </figcaption>
      )}
    </figure>
  )
}

/** A service, process, or actor: a rounded box with a title and up to three short lines. */
export function OvBox({
  x,
  y,
  w,
  h,
  title,
  lines = [],
  tone = 'ink',
  dashed,
}: {
  x: number
  y: number
  w: number
  h: number
  title: string
  lines?: string[]
  tone?: Tone
  /** Dashed outline: something outside your control (a cloud provider, the network). */
  dashed?: boolean
}) {
  return (
    <g className={`ov-box is-${tone} ${dashed ? 'is-dashed' : ''}`}>
      <rect x={x} y={y} width={w} height={h} rx={10} />
      <text x={x + w / 2} y={y + (lines.length ? 24 : h / 2 + 5)} className="ov-title">
        {title}
      </text>
      {lines.map((l, i) => (
        <text key={i} x={x + w / 2} y={y + 44 + i * 16} className="ov-line">
          {l}
        </text>
      ))}
    </g>
  )
}

/** A data store (database, log, cache): a cylinder with a title and up to three short lines. */
export function OvStore({
  x,
  y,
  w,
  h,
  title,
  lines = [],
  tone = 'ink',
  children,
}: {
  x: number
  y: number
  w: number
  h: number
  title: string
  lines?: string[]
  tone?: Tone
  /** Parts drawn inside (a table, log entries); the title then sits at the top. */
  children?: ReactNode
}) {
  const ry = Math.min(9, h / 6)
  return (
    <g className={`ov-box ov-store is-${tone}`}>
      <path
        d={`M${x},${y + ry} A${w / 2},${ry} 0 0 1 ${x + w},${y + ry} V${y + h - ry} A${w / 2},${ry} 0 0 1 ${x},${y + h - ry} Z`}
      />
      <path d={`M${x},${y + ry} A${w / 2},${ry} 0 0 0 ${x + w},${y + ry}`} className="ov-store-lip" />
      <text x={x + w / 2} y={y + ry + (lines.length || children ? 24 : (h - ry) / 2 + 5)} className="ov-title">
        {title}
      </text>
      {lines.map((l, i) => (
        <text key={i} x={x + w / 2} y={y + ry + 44 + i * 16} className="ov-line">
          {l}
        </text>
      ))}
      {children}
    </g>
  )
}

/**
 * An arrow from `from` to `to`, optionally bowed (`bend`, in px; positive bows
 * to the left of the direction of travel), with a label and a numbered step.
 * The head is drawn by hand so the line always ends at its base.
 */
export function OvArrow({
  from,
  to,
  label,
  step,
  tone = 'ink',
  dashed,
  bend = 0,
  labelAt = 0.5,
  labelDx = 0,
  labelDy = -8,
}: {
  from: Pt
  to: Pt
  label?: string
  /** A numbered circle at the arrow's start: the order of the normal flow. */
  step?: number
  tone?: Tone
  dashed?: boolean
  bend?: number
  /** Where along the arrow the label sits, 0 to 1. */
  labelAt?: number
  labelDx?: number
  labelDy?: number
}) {
  const [x0, y0] = from
  const [x1, y1] = to
  const len = Math.hypot(x1 - x0, y1 - y0) || 1
  const c = { x: (x0 + x1) / 2 - ((y1 - y0) / len) * bend, y: (y0 + y1) / 2 + ((x1 - x0) / len) * bend }
  const dl = Math.hypot(x1 - c.x, y1 - c.y) || 1
  const dx = (x1 - c.x) / dl
  const dy = (y1 - c.y) / dl
  const base = { x: x1 - dx * 10, y: y1 - dy * 10 }
  const t = labelAt
  const lx = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * c.x + t * t * x1
  const ly = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * c.y + t * t * y1
  return (
    <g className={`ov-arrow is-${tone}`}>
      <path d={`M${x0},${y0} Q${c.x},${c.y} ${base.x},${base.y}`} strokeDasharray={dashed ? '6 5' : undefined} />
      <polygon points={`${x1},${y1} ${base.x - dy * 5},${base.y + dx * 5} ${base.x + dy * 5},${base.y - dx * 5}`} />
      {label && (
        <text x={lx + labelDx} y={ly + labelDy} className="ov-label">
          {label}
        </text>
      )}
      {step !== undefined && <OvStep x={x0} y={y0} n={step} tone={tone} />}
    </g>
  )
}

/** A numbered circle, for the steps of the normal flow. */
export function OvStep({ x, y, n, tone = 'ink' }: { x: number; y: number; n: number | string; tone?: Tone }) {
  return (
    <g className={`ov-step is-${tone}`}>
      <circle cx={x} cy={y} r={10} />
      <text x={x} y={y + 4}>
        {n}
      </text>
    </g>
  )
}

/**
 * The problem: a red marker with a short note, placed where things go wrong.
 * Put "\n" in `text` to break the note onto more lines.
 */
export function OvProblem({ x, y, text, anchor = 'start' }: { x: number; y: number; text: string; anchor?: 'start' | 'middle' | 'end' }) {
  const lines = text.split('\n')
  const tx = anchor === 'start' ? x + 18 : anchor === 'end' ? x - 18 : x
  const ty = anchor === 'middle' ? y + 28 : y + 5 - ((lines.length - 1) * 16) / 2
  return (
    <g className="ov-problem">
      <circle cx={x} cy={y} r={11} />
      <text x={x} y={y + 5} className="ov-problem-mark">
        !
      </text>
      <text x={tx} y={ty} textAnchor={anchor} className="ov-problem-text">
        {lines.map((l, i) => (
          <tspan key={i} x={tx} dy={i === 0 ? 0 : 16}>
            {l}
          </tspan>
        ))}
      </text>
    </g>
  )
}

/** Free text in the diagram (a group label, a time axis, a note). */
export function OvText({
  x,
  y,
  children,
  anchor = 'middle',
  tone = 'muted',
  size = 'sm',
}: {
  x: number
  y: number
  children: ReactNode
  anchor?: 'start' | 'middle' | 'end'
  tone?: Tone
  size?: 'sm' | 'md'
}) {
  return (
    <text x={x} y={y} textAnchor={anchor} className={`ov-text is-${tone} is-${size}`}>
      {children}
    </text>
  )
}

/** A dashed boundary around a group of parts, e.g. "one replica" or "the database". */
export function OvGroup({ x, y, w, h, label }: { x: number; y: number; w: number; h: number; label?: string }) {
  return (
    <g className="ov-group">
      <rect x={x} y={y} width={w} height={h} rx={14} />
      {label && (
        <text x={x + 12} y={y + 18} className="ov-group-label">
          {label}
        </text>
      )}
    </g>
  )
}

// ---------- Parts that go inside a box ----------
// A box's details are drawn as small parts of their own, not as loose text:
// numbered steps, state chips, database rows, machines.

/** A box whose inside is laid out by the caller: the title sits at the top. */
export function OvPanel({
  x,
  y,
  w,
  h,
  title,
  tone = 'ink',
  dashed,
}: {
  x: number
  y: number
  w: number
  h: number
  title: string
  tone?: Tone
  dashed?: boolean
}) {
  return (
    <g className={`ov-box is-${tone} ${dashed ? 'is-dashed' : ''}`}>
      <rect x={x} y={y} width={w} height={h} rx={10} />
      <text x={x + w / 2} y={y + 22} className="ov-title">
        {title}
      </text>
    </g>
  )
}

/** One step or one fact inside a box, optionally numbered. */
export function OvItem({
  x,
  y,
  w,
  h = 26,
  text,
  n,
  tone = 'ink',
  mono,
  faded,
  children,
}: {
  x: number
  y: number
  w: number
  h?: number
  text: string
  /** The step number, drawn in a circle at the left. */
  n?: number | string
  tone?: Tone
  mono?: boolean
  /** Not reached, or no longer there. */
  faded?: boolean
  /** Extra marks drawn on top, e.g. a pause sign. */
  children?: ReactNode
}) {
  const cy = y + h / 2
  return (
    <g className={`ov-item is-${tone} ${faded ? 'is-faded' : ''}`}>
      <rect x={x} y={y} width={w} height={h} rx={6} />
      {n !== undefined && (
        <g className="ov-item-n">
          <circle cx={x + 13} cy={cy} r={8} />
          <text x={x + 13} y={cy + 3.8}>
            {n}
          </text>
        </g>
      )}
      <text x={x + (n !== undefined ? 27 : 9)} y={cy + 4.2} className={`ov-item-text ${mono ? 'is-mono' : ''}`}>
        {text}
      </text>
      {children}
    </g>
  )
}

/** The "in progress" mark: three quarters of a circle. */
export function OvBusy({ x, y, r = 5 }: { x: number; y: number; r?: number }) {
  return <path className="ov-busy" d={`M${x},${y - r} A${r},${r} 0 1 1 ${x - r},${y}`} />
}

/** A state or a role, as a pill. `busy` adds the in-progress mark: a transitional state. */
export function OvChip({
  x,
  y,
  w,
  h = 22,
  text,
  tone = 'ink',
  busy,
  mono,
}: {
  x: number
  y: number
  w: number
  h?: number
  text: string
  tone?: Tone
  busy?: boolean
  mono?: boolean
}) {
  const cy = y + h / 2
  const tx = busy ? x + w / 2 + 7 : x + w / 2
  return (
    <g className={`ov-chip is-${tone}`}>
      <rect x={x} y={y} width={w} height={h} rx={h / 2} />
      {busy && <OvBusy x={tx - text.length * 3.3 - 9} y={cy} r={4.5} />}
      <text x={tx} y={cy + 4} className={mono ? 'is-mono' : undefined}>
        {text}
      </text>
    </g>
  )
}

export type OvCell = string | { text: string; tone?: Tone; busy?: boolean }

/** A small table, e.g. a database record: a header row, then rows of values. */
export function OvTable({
  x,
  y,
  cols,
  rows,
  rowH = 28,
}: {
  x: number
  y: number
  cols: { label: string; w: number }[]
  rows: OvCell[][]
  rowH?: number
}) {
  const headH = 20
  const w = cols.reduce((s, c) => s + c.w, 0)
  const h = headH + rows.length * rowH
  const xs = cols.reduce<number[]>((acc, c, i) => [...acc, (acc[i] ?? x) + c.w], [x])
  return (
    <g className="ov-table">
      <rect x={x} y={y} width={w} height={h} rx={5} className="ov-table-frame" />
      <path d={`M${x},${y + headH} H${x + w}`} className="ov-table-rule" />
      {rows.map((_, r) => r > 0 && <path key={r} d={`M${x},${y + headH + r * rowH} H${x + w}`} className="ov-table-rule" />)}
      {xs.slice(1, -1).map((cx, i) => (
        <path key={i} d={`M${cx},${y} V${y + h}`} className="ov-table-rule" />
      ))}
      {cols.map((c, i) => (
        <text key={c.label} x={xs[i] + c.w / 2} y={y + 14} className="ov-table-head">
          {c.label}
        </text>
      ))}
      {rows.map((row, r) =>
        row.map((cell, i) => {
          const cy = y + headH + r * rowH
          if (typeof cell === 'string')
            return (
              <text key={i} x={xs[i] + cols[i].w / 2} y={cy + rowH / 2 + 4.5} className="ov-table-cell">
                {cell}
              </text>
            )
          const cw = Math.min(cols[i].w - 10, cell.text.length * 7.4 + (cell.busy ? 34 : 20))
          return (
            <OvChip
              key={i}
              x={xs[i] + (cols[i].w - cw) / 2}
              y={cy + (rowH - 20) / 2}
              w={cw}
              h={20}
              text={cell.text}
              tone={cell.tone}
              busy={cell.busy}
              mono
            />
          )
        }),
      )}
    </g>
  )
}

/** A machine: a small server tile with its name and its state. */
export function OvVm({
  x,
  y,
  w = 80,
  h = 52,
  name,
  state,
  tone = 'ink',
  busy,
}: {
  x: number
  y: number
  w?: number
  h?: number
  name: string
  state: string
  tone?: Tone
  busy?: boolean
}) {
  return (
    <g className={`ov-vm is-${tone}`}>
      <rect x={x} y={y} width={w} height={h} rx={7} />
      {/* the server glyph: two drive bays with a light each */}
      <rect x={x + 9} y={y + 9} width={16} height={5} rx={1.5} className="ov-vm-bay" />
      <rect x={x + 9} y={y + 17} width={16} height={5} rx={1.5} className="ov-vm-bay" />
      <text x={x + 31} y={y + 20} className="ov-vm-name">
        {name}
      </text>
      {busy && <OvBusy x={x + 14} y={y + 38} r={4.5} />}
      <text x={busy ? x + 24 : x + 9} y={y + 42} className="ov-vm-state">
        {state}
      </text>
    </g>
  )
}
