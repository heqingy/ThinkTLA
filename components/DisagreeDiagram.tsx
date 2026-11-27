import { Overview } from './Overview.tsx'

// One behavior, drawn state by state, for "When the two definitions disagree".
// Top: each process's pc, with an arrow when that process takes the step.
// Middle: the variables in each state. The last state repeats forever (the
// faded copies), because behaviors in TLA+ never end.
// Bottom: the invariant on each state, and <>[](counter = 2) on the behavior.

type Verdict = 't' | 'f' | 'n'

type Col = {
  name: string
  /** temp[1], counter, temp[2]; null for a column that stands for several states. */
  vals: [number, number, number] | null
  inv: Verdict
  /** A repeat of the last state. */
  ghost?: boolean
}

type Lane = {
  name: string
  pcVar: string
  tone: 't1' | 't2' | 't3'
  pcs: string[]
  /** moves[i]: this process takes the step from column i to column i + 1. */
  moves: boolean[]
  /** waits[i]: the process can't take a step yet (its await is false). */
  waits?: boolean[]
}

type Example = {
  label: string
  caption: string
  cols: Col[]
  lanes: Lane[]
  note: string
  /** From this column on, <>[](counter = 2) is decided. */
  evFrom: number
  ev: Verdict
  evText: string
  forever: string
}

const EXAMPLES: Record<'stall' | 'repair', Example> = {
  stall: {
    label:
      'One behavior: Thread 1 runs read, add, and write. Thread 2 stays at read the whole time. The last state, s3, repeats forever with counter = 1. The invariant holds in every state; <>[](counter = 2) is undecided until s3 and then fails.',
    caption:
      'Thread 1 takes all three of its steps. Thread 2 could take its read step in any state, but never does. The faded copies are the behavior going on after s3.',
    cols: [
      { name: 's0', vals: [0, 0, 0], inv: 't' },
      { name: 's1', vals: [0, 0, 0], inv: 't' },
      { name: 's2', vals: [1, 0, 0], inv: 't' },
      { name: 's3', vals: [1, 1, 0], inv: 't' },
      { name: 's3', vals: [1, 1, 0], inv: 't', ghost: true },
      { name: 's3', vals: [1, 1, 0], inv: 't', ghost: true },
    ],
    lanes: [
      { name: 'Thread 1', pcVar: 'pc[1]', tone: 't1', pcs: ['read', 'add', 'write', 'Done', 'Done', 'Done'], moves: [true, true, true, false, false] },
      { name: 'Thread 2', pcVar: 'pc[2]', tone: 't2', pcs: ['read', 'read', 'read', 'read', 'read', 'read'], moves: [false, false, false, false, false] },
    ],
    note: 'Thread 2 is ready to run read in every state. It never takes the step.',
    evFrom: 3,
    ev: 'f',
    evText: 'counter is 1 forever',
    forever: 'the last state, s3, repeats forever',
  },
  repair: {
    label:
      'One behavior of the spec with the repair step: the threads lose an update, so at s6 both are done with counter = 1, and the invariant fails there. Then the repair step sets counter to 2, and s7 repeats forever, so <>[](counter = 2) holds.',
    caption:
      's1 to s5 are the lost update from earlier: both threads read 0, add 1, and write 1. A dashed FixUp means the repair can\'t run yet.',
    cols: [
      { name: 's0', vals: [0, 0, 0], inv: 't' },
      { name: 's1 … s5', vals: null, inv: 't' },
      { name: 's6', vals: [1, 1, 1], inv: 'f' },
      { name: 's7', vals: [1, 2, 1], inv: 't' },
      { name: 's7', vals: [1, 2, 1], inv: 't', ghost: true },
      { name: 's7', vals: [1, 2, 1], inv: 't', ghost: true },
    ],
    lanes: [
      { name: 'Thread 1', pcVar: 'pc[1]', tone: 't1', pcs: ['read', '…', 'Done', 'Done', 'Done', 'Done'], moves: [true, true, false, false, false] },
      { name: 'Thread 2', pcVar: 'pc[2]', tone: 't2', pcs: ['read', '…', 'Done', 'Done', 'Done', 'Done'], moves: [true, true, false, false, false] },
      {
        name: 'repair',
        pcVar: 'pc[0]',
        tone: 't3',
        pcs: ['FixUp', 'FixUp', 'FixUp', 'Done', 'Done', 'Done'],
        moves: [false, false, true, false, false],
        waits: [true, true, false, false, false, false],
      },
    ],
    note: 'The repair waits until both threads are Done, then sets counter to 2.',
    evFrom: 3,
    ev: 't',
    evText: 'counter is 2 forever',
    forever: 'the last state, s7, repeats forever',
  },
}

// Geometry, in SVG units.
const LW = 176 // row labels
const CW = 88 // one state column
const EW = 40 // the trailing "…" column
const BW = 60 // state box and verdict cell width
const CHIP = 56
const LANE0 = 46
const LANE_GAP = 32

function Arrow({ x0, x1, y, className, dashed }: { x0: number; x1: number; y: number; className: string; dashed?: boolean }) {
  const base = x1 - 7
  return (
    <g className={className}>
      <path d={`M${x0},${y} H${base}`} strokeDasharray={dashed ? '4 4' : undefined} />
      <polygon points={`${x1},${y} ${base},${y - 4} ${base},${y + 4}`} />
    </g>
  )
}

const MARK: Record<Verdict, string> = { t: '✓', f: '✗', n: '?' }

export function DisagreeDiagram({ example }: { example: 'stall' | 'repair' }) {
  const ex = EXAMPLES[example]
  const n = ex.cols.length
  const cx = (i: number) => LW + i * CW + CW / 2
  const endX = LW + n * CW + EW / 2 // center of the "…" column
  const width = LW + n * CW + EW + 8

  const laneY = (k: number) => LANE0 + k * LANE_GAP
  const noteY = laneY(ex.lanes.length - 1) + 30
  const boxTop = noteY + 16
  const boxH = 34
  const boxMid = boxTop + boxH / 2
  const braceY = boxTop + boxH + 12
  const invY = braceY + 40
  const evY = invY + 36
  const height = evY + 13 + 12

  const lastReal = ex.cols.findIndex((c) => c.ghost) - 1
  const braceX0 = cx(lastReal) - BW / 2
  const braceX1 = endX + 8

  return (
    <Overview label={ex.label} caption={ex.caption} viewBox={`0 0 ${width} ${height}`} minWidth={640}>
      <g className="dg">
        {/* State names */}
        {ex.cols.map((c, i) => (
          <text key={i} x={cx(i)} y={20} className={`dg-name ${c.ghost ? 'is-ghost' : ''}`}>
            {c.name}
          </text>
        ))}
        <text x={endX} y={20} className="dg-name is-ghost">
          …
        </text>

        {/* One lane per process: its pc in each state, and an arrow when it takes the step. */}
        {ex.lanes.map((lane, k) => {
          const y = laneY(k)
          return (
            <g key={lane.name} className={`is-${lane.tone}`}>
              <text x={12} y={y + 4} className="dg-label dg-lane-label">
                {lane.name}
                <tspan className="dg-mono" dx={7}>
                  {lane.pcVar}
                </tspan>
              </text>
              {lane.pcs.map((pc, i) => {
                const x = cx(i)
                const next = i + 1 < n ? cx(i + 1) : endX
                const ghost = ex.cols[i].ghost
                return (
                  <g key={i}>
                    {i + 1 < n && lane.moves[i] ? (
                      <Arrow x0={x + CHIP / 2 + 2} x1={next - CHIP / 2 - 2} y={y} className="dg-lane-step" />
                    ) : (
                      <path
                        d={`M${x + CHIP / 2 + 2},${y} H${i + 1 < n ? next - CHIP / 2 - 2 : next}`}
                        className={`dg-lane-stay ${ghost ? 'is-ghost' : ''}`}
                      />
                    )}
                    <g className={`dg-chip ${ghost ? 'is-ghost' : ''} ${lane.waits?.[i] ? 'is-wait' : ''}`}>
                      <rect x={x - CHIP / 2} y={y - 11} width={CHIP} height={22} rx={11} />
                      <text x={x} y={y + 4}>
                        {pc}
                      </text>
                    </g>
                  </g>
                )
              })}
            </g>
          )
        })}
        <text x={cx(0) - CHIP / 2} y={noteY} className={`dg-note is-${ex.lanes.at(-1)!.tone}`}>
          {ex.note}
        </text>

        {/* The variables in each state. */}
        <text x={12} y={boxMid + 4} className="dg-label">
          <tspan className="dg-t1">temp[1]</tspan> counter <tspan className="dg-t2">temp[2]</tspan>
        </text>
        {ex.cols.map((c, i) => {
          const x = cx(i)
          const next = i + 1 < n ? cx(i + 1) : endX
          const stutter = i >= lastReal
          return (
            <g key={i}>
              <Arrow
                x0={x + BW / 2 + 2}
                x1={i + 1 < n ? next - BW / 2 - 2 : next - 4}
                y={boxMid}
                className={`dg-link ${stutter ? 'is-stutter' : ''}`}
                dashed={stutter}
              />
              <g className={`dg-state ${c.ghost ? 'is-ghost' : ''} ${c.inv === 'f' ? 'is-bad' : ''}`}>
                <rect x={x - BW / 2} y={boxTop} width={BW} height={boxH} rx={7} />
                {c.vals ? (
                  <>
                    <text x={x - 17} y={boxMid + 5} className="dg-val dg-t1">
                      {c.vals[0]}
                    </text>
                    <text x={x} y={boxMid + 5} className="dg-val is-counter">
                      {c.vals[1]}
                    </text>
                    <text x={x + 17} y={boxMid + 5} className="dg-val dg-t2">
                      {c.vals[2]}
                    </text>
                  </>
                ) : (
                  <text x={x} y={boxMid + 5} className="dg-val is-more">
                    …
                  </text>
                )}
              </g>
            </g>
          )
        })}

        {/* The last state repeats forever. */}
        <g className="dg-brace">
          <path d={`M${braceX0},${braceY} v6 H${braceX1} v-6`} />
          <text x={(braceX0 + braceX1) / 2} y={braceY + 22}>
            {ex.forever}
          </text>
        </g>

        {/* The two definitions. */}
        <text x={12} y={invY + 4} className="dg-label dg-mono">
          CounterIsNWhenDone
        </text>
        {ex.cols.map((c, i) => (
          <g key={i} className={`dg-cell is-${c.inv} ${c.ghost ? 'is-ghost' : ''}`}>
            <rect x={cx(i) - BW / 2} y={invY - 13} width={BW} height={26} rx={6} />
            <text x={cx(i)} y={invY + 5}>
              {MARK[c.inv]}
            </text>
          </g>
        ))}
        <text x={endX} y={invY + 5} className="dg-name is-ghost">
          …
        </text>

        <text x={12} y={evY + 4} className="dg-label dg-mono">
          {'<>[](counter = 2)'}
        </text>
        {ex.cols.slice(0, ex.evFrom).map((_, i) => (
          <g key={i} className="dg-cell is-n">
            <rect x={cx(i) - BW / 2} y={evY - 13} width={BW} height={26} rx={6} />
            <text x={cx(i)} y={evY + 5}>
              ?
            </text>
          </g>
        ))}
        <g className={`dg-cell is-${ex.ev}`}>
          <rect x={cx(ex.evFrom) - BW / 2} y={evY - 13} width={braceX1 - (cx(ex.evFrom) - BW / 2)} height={26} rx={6} />
          <text x={(cx(ex.evFrom) - BW / 2 + braceX1) / 2} y={evY + 5}>
            {MARK[ex.ev]} <tspan className="dg-cell-note">{ex.evText}</tspan>
          </text>
        </g>
      </g>
    </Overview>
  )
}
