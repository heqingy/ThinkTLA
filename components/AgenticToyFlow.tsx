'use client'

import { useMemo, useState, type KeyboardEvent } from 'react'
import { toyModel, VARIANTS, type CoreAction, type ToyCard, type ToyFile, type VariantId } from '../lib/agentic.ts'
import { previewFile } from '../lib/file-events.ts'
import { Loading, useAgentic } from './agentic-ui.tsx'
import { OvArrow, OvChip, OvPanel, OvStep, SideScrollHint, useSideScroll, type Tone } from './Overview.tsx'
import { Lab, Segmented } from './ui.tsx'

// The workflow's seven stages, drawn for the toy example, with the example's
// files in each one. The panel in the middle follows one spec action from the
// TLA+ spec to the core function (through mapping.json) and to the tests
// (through TLC's state graph and spec/vectors.json). Every file name, line and
// count comes from the example folder's manifest (lib/agentic.ts, toyModel).
// Each file is a link: it opens in the page's preview dialog (FilePreviewHost),
// with the line or the range it points at marked.

const ACTIONS: CoreAction[] = ['Start', 'CheckAndWithdraw', 'Deposit']

const SET = 'agentic-transfer'
const open = (f: ToyFile) => previewFile({ set: SET, file: f.path, line: f.line, end: f.end, block: f.block })
const base = (p: string) => p.split('/').pop() ?? p
/** Width of a file box for its label: 11px Fira Code, the document glyph, and padding. */
const fw = (label: string) => Math.round(label.length * 6.65 + 20)

const activate = (go: () => void) => (e: KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    go()
  }
}

/**
 * A file, as a link: a tinted box with an accent border, a document glyph, and the name in the
 * accent color. Hover and keyboard focus strengthen the border and the tint.
 */
function FileBox({ x, y, w, f, h = 22 }: { x: number; y: number; w?: number; f: ToyFile; h?: number }) {
  const label = f.label ?? base(f.path)
  const go = () => open(f)
  const where = f.line ? `${f.path}, line ${f.line}` : f.path
  const gy = y + (h - 9) / 2
  return (
    <g className="tf-file" role="link" tabIndex={0} aria-label={`Open ${where}`} onClick={go} onKeyDown={activate(go)}>
      <title>{`Open ${where}`}</title>
      <rect x={x} y={y} width={w ?? fw(label)} height={h} rx={5} />
      <path className="tf-glyph" d={`M${x + 4.5} ${gy}h4.2l2.8 2.8v6.2h-7zM${x + 8.7} ${gy}v2.8h2.8`} aria-hidden />
      <text x={x + 15} y={y + h / 2 + 4}>
        {label}
      </text>
    </g>
  )
}

type Placed = ToyCard & { x: number; y: number; w: number }

function CardView({ c, h }: { c: Placed; h: number }) {
  return (
    <g>
      <OvPanel x={c.x} y={c.y} w={c.w} h={h} title={c.title} tone={c.tone} />
      <OvStep x={c.x + 4} y={c.y + 4} n={c.n} tone={c.tone} />
      {c.rows.map((r, i) => {
        const y = c.y + 34 + i * ROW
        let fx = c.x + 12
        return (
          <g key={r.cap}>
            <text x={c.x + 12} y={y + 11} className="tf-cap">
              {r.cap}
            </text>
            {r.fact && (
              <text x={c.x + 12} y={y + 33} className="tf-fact">
                {r.fact}
              </text>
            )}
            {r.files?.map((f) => {
              const w = r.files!.length === 1 ? c.w - 24 : fw(f.label ?? base(f.path))
              const el = <FileBox key={f.path} x={fx} y={y + 17} w={w} f={f} />
              fx += w + 6
              return el
            })}
          </g>
        )
      })}
      {c.foot &&
        (c.foot.file ? (
          <g
            className="tf-foot-link"
            role="link"
            tabIndex={0}
            aria-label={`Open ${c.foot.file.path}`}
            onClick={() => open(c.foot!.file!)}
            onKeyDown={activate(() => open(c.foot!.file!))}
          >
            <title>{`Open ${c.foot.file.path}`}</title>
            <text x={c.x + c.w / 2} y={c.y + h - 12} className="tf-foot">
              {c.foot.text}
            </text>
          </g>
        ) : (
          <text x={c.x + c.w / 2} y={c.y + h - 12} className={`tf-foot is-${c.foot.tone ?? 'muted'}`}>
            {c.foot.text}
          </text>
        ))}
    </g>
  )
}

/** A node of the middle panel: a caption, one or more files, and a note. */
function Node({ x, y, w, h, tone, cap, files, note }: { x: number; y: number; w: number; h: number; tone: Tone; cap: string; files: ToyFile[]; note: string }) {
  let fx = x + 12
  return (
    <g>
      <g className={`ov-box is-${tone}`}>
        <rect x={x} y={y} width={w} height={h} rx={10} />
      </g>
      <text x={x + 12} y={y + 18} className="tf-cap">
        {cap}
      </text>
      {files.map((f) => {
        const fwid = files.length === 1 ? w - 24 : fw(f.label ?? base(f.path))
        const el = <FileBox key={f.path} x={fx} y={y + 26} w={fwid} h={24} f={f} />
        fx += fwid + 6
        return el
      })}
      <text x={x + 12} y={y + 68} className="tf-note">
        {note}
      </text>
    </g>
  )
}

// ---------- Layout ----------

// Laid out to fit a 900px window with the controls and the caption: cards are
// as short as three rows allow, and the middle panel sits between the rows.
const TOP = 16
const H = 186
const ROW = 42
const TW = 186
const TX = [16, 214, 412, 610]
const BW = 230
const BX = [550, 295, 40] // stages 5, 6, 7, right to left
const P = { x: 230, y: TOP + H + 20, w: 570, h: 258 }
const NW = 224
const NH = 80
const A = { x: 246, y: P.y + 36 }
const B = { x: 560, y: P.y + 36 }
const C = { x: 246, y: A.y + NH + 44 }
const D = { x: 560, y: A.y + NH + 44 }
const BOT = P.y + P.h + 24
const PEOPLE = { x: 76, y: TOP + H + (BOT - TOP - H - 168) / 2, w: 138, h: 168 }
const VH = BOT + H + 50

export function AgenticToyFlow() {
  const data = useAgentic()
  const [id, setId] = useState<VariantId>('python-sqlite-json')
  const [action, setAction] = useState<CoreAction>('CheckAndWithdraw')
  const model = useMemo(() => (data ? toyModel(data, id, action) : null), [data, id, action])
  // Below 680px the diagram scrolls sideways, as the chapters' opening diagrams do.
  const { ref: scroller, overflow, atEnd } = useSideScroll()

  const controls = (
    <div className="ag-row">
      <Segmented label="Build" value={id} onChange={setId} options={VARIANTS.map((x) => ({ value: x.id, label: x.short }))} />
      <Segmented label="Spec action" value={action} onChange={setAction} options={ACTIONS.map((a) => ({ value: a, label: a }))} />
      <p className="tf-hint">
        <svg viewBox="0 0 12 14" width="11" height="13" aria-hidden className="tf-hint-glyph">
          <path d="M1 1h6l4 4v8H1zM7 1v4h4" />
        </svg>
        Click any file to open it.
      </p>
    </div>
  )
  if (!model) {
    return (
      <Lab className="tf" title="A toy example, stage by stage">
        {controls}
        <Loading />
      </Lab>
    )
  }

  const { cards, trace, verdict } = model
  const placed: Placed[] = cards.map((c, i) =>
    i < 4 ? { ...c, x: TX[i], y: TOP, w: TW } : { ...c, x: BX[i - 4], y: BOT, w: BW },
  )
  const v = VARIANTS.find((x) => x.id === id)!
  const dir = `variants/${id}/`
  const core = trace.core
  const midTop = TOP + H / 2
  const midBot = BOT + H / 2
  const file = (n: number, row: number) => cards[n - 1].rows[row].files?.map((f) => base(f.path)).join(', ')

  return (
    <Lab className="tf" title="A toy example, stage by stage">
      {controls}
      {overflow && <SideScrollHint atEnd={atEnd} />}
      <div
        className={`tf-scroll ${overflow && !atEnd ? 'is-cut' : ''}`}
        ref={scroller}
        tabIndex={overflow ? 0 : undefined}
        role={overflow ? 'region' : undefined}
        aria-label={overflow ? 'A toy example, stage by stage. Scrollable diagram.' : undefined}
      >
        <svg
          className="ov-svg tones tf-svg"
          viewBox={`0 0 820 ${VH}`}
          role="group"
          aria-label={`The workflow's seven stages for the toy example, with its files. 1, context: context.md. 2, design: design.md. 3, the contract: the behavior spec WireTransferFixed.tla, checked by TLC, and the implementation spec architecture.md. 4, the ${v.short} build: ${file(4, 0)}, ${file(4, 1)} and mapping.json. 5, generated checks: ${file(5, 0)}, tools/check.py and spec/AgentTransferTrace.tla. 6, independent review: ${file(6, 0)}, reviews/tools.md and reviews/core-refactor.md. 7, evidence: report.json and summary.txt, ${verdict}. In the middle, the spec action ${action}, at line ${trace.specLine} of WireTransferFixed.tla, maps through mapping.json to the core function ${core.function} at line ${core.line} of ${core.file}. TLC's state graph turns it into ${trace.edges} steps and ${trace.refusals} refused steps in spec/vectors.json, which ${base(trace.unit.path)} and check.py run against that function. The trace check maps recorded runs back to the spec. Each file is a link that opens it in the folder viewer.`}
          style={{ minWidth: 680, maxWidth: 984 }}
        >
          {placed.map((c) => (
            <CardView key={c.n} c={c} h={H} />
          ))}

          {/* The flow: top row left to right, then down, bottom row right to left. */}
          {TX.slice(0, 3).map((x) => (
            <OvArrow key={x} from={[x + TW, midTop]} to={[x + TW + 11, midTop]} />
          ))}
          <OvArrow from={[BX[0], midBot]} to={[BX[1] + BW + 2, midBot]} />
          <OvArrow from={[BX[1], midBot]} to={[BX[2] + BW + 2, midBot]} />
          <OvArrow from={[48, BOT]} to={[48, TOP + H + 2]} tone="muted" dashed label="findings" labelAt={0.9} labelDx={30} labelDy={4} />

          {/* People. */}
          <OvPanel x={PEOPLE.x} y={PEOPLE.y} w={PEOPLE.w} h={PEOPLE.h} title="People decide" tone="warn" />
          {['the design', 'the contract', 'disputes', 'the result'].map((t, i) => (
            <OvChip key={t} x={PEOPLE.x + 10} y={PEOPLE.y + 36 + i * 30} w={PEOPLE.w - 20} text={t} tone="warn" />
          ))}
          <OvArrow from={[150, PEOPLE.y]} to={[262, TOP + H + 2]} tone="warn" dashed />
          <OvArrow from={[150, PEOPLE.y + PEOPLE.h]} to={[150, BOT - 2]} tone="warn" dashed />

          {/* One spec action, traced. */}
          <g className="ov-box is-t1 is-dashed tf-panel">
            <rect x={P.x} y={P.y} width={P.w} height={P.h} rx={14} />
          </g>
          <text x={P.x + 18} y={P.y + 22} className="tf-ptitle">
            One spec action, traced
          </text>
          <OvArrow from={[488, TOP + H]} to={[440, A.y - 2]} tone="t1" dashed />
          <OvArrow from={[700, TOP + H]} to={[680, B.y - 2]} tone="t1" dashed />

          <Node
            x={A.x}
            y={A.y}
            w={NW}
            h={NH}
            tone="t1"
            cap="TLA+ action"
            files={[{ path: 'spec/WireTransferFixed.tla', line: trace.specLine, end: trace.specEnd, label: `${action}:` }]}
            note={`WireTransferFixed.tla, line ${trace.specLine}`}
          />
          <Node
            x={B.x}
            y={B.y}
            w={NW}
            h={NH}
            tone="ink"
            cap="core function"
            files={[{ path: dir + core.file, line: core.line, block: true, label: core.function }]}
            note={`${base(core.file)}, line ${core.line}`}
          />
          <Node
            x={C.x}
            y={C.y}
            w={NW}
            h={NH}
            tone="t1"
            cap="test vectors, from TLC"
            files={[{ path: 'spec/vectors.json' }]}
            note={`${trace.edges} steps, ${trace.refusals} refused steps`}
          />
          <Node x={D.x} y={D.y} w={NW} h={NH} tone="ink" cap="tests that call it" files={[trace.unit, { path: 'tools/check.py' }]} note="core in-process · service over HTTP" />

          <OvArrow from={[A.x + NW, A.y + 26]} to={[B.x - 2, B.y + 26]} tone="t1" label="mapping.json" />
          <OvArrow from={[B.x, B.y + 64]} to={[A.x + NW + 2, A.y + 64]} tone="t1" dashed label="trace check" labelDy={18} />
          <OvArrow from={[320, A.y + NH]} to={[320, C.y - 2]} tone="t1" label="TLC's state graph" labelDx={62} labelDy={5} />
          <OvArrow from={[C.x + NW, C.y + 40]} to={[D.x - 2, D.y + 40]} tone="t1" label="generated" />
          <OvArrow from={[716, D.y]} to={[716, B.y + NH + 2]} label="call it" labelDx={30} labelDy={5} />
          <OvArrow from={[640, D.y + NH]} to={[640, BOT - 2]} />

          <OvChip x={40} y={BOT + H + 20} w={740} h={24} text="All in one folder: every prompt as sent, every review, every report" tone="muted" />
        </svg>
      </div>
    </Lab>
  )
}
