'use client'

import { Fragment, useMemo, useRef, useState, type ReactNode } from 'react'
import { FullscreenIcon } from './BlockFullscreen.tsx'
import { useFullscreen } from './fit.tsx'
import { highlightLine, tokenize, type Lang } from './highlight.ts'
import { Segmented } from './ui.tsx'
import { diffLines, foldRows, inlineChange, pairEdits, parseUnified, type DiffOp } from '../lib/diff.ts'

// What a fix changes in a spec, as a line diff: removed lines red with −,
// added lines green with +, unchanged lines plain, and long unchanged runs
// folded. The diff is the default view; a toggle shows the fixed code whole.
// Lines use the same highlighter and code-block styles as every <Code> block.
//
//   <SpecDiff before={ORIGINAL} after={FIXED} title="Spec.tla → SpecFixed.tla" />
//   <SpecDiff unified={HAND_WRITTEN_DIFF} compact />

type Props = {
  /** The original code. */
  before?: string
  /** The fixed code. */
  after?: string
  /** Or a hand-written diff: "+ " adds a line, "- " removes one, other lines are shared. */
  unified?: string
  /** Shown above the code, e.g. the two file names. */
  title?: ReactNode
  caption?: ReactNode
  /** The name of the second view. */
  afterLabel?: string
  /** Unchanged lines kept on each side of a change before the rest folds. */
  context?: number
  /** Diff only, with no toggle: for a widget that has its own controls. */
  compact?: boolean
  /**
   * Several versions to compare: a picker chooses one. A variant's `after` is diffed against
   * `before`; a variant may also bring its own `before`, or its own hand-written `unified` diff
   * (e.g. one revision of a document per prompt).
   */
  variants?: { value: string; label: string; after?: string; before?: string; unified?: string; title?: ReactNode; lang?: Lang }[]
  /** The picker's label. */
  variantLabel?: string
  /** The language, when it isn't PlusCal / TLA+ (components/highlight.ts). */
  lang?: Lang
}

type Range = [number, number][] | null

/** One line's tokens. Each run of characters inside `marks` is one <mark>: the changed words. */
function Tokens({ text, marks, lang }: { text: string; marks: Range; lang?: Lang }) {
  if (text === '') return <> </>
  const inMark = (k: number) => !!marks && marks.some(([p, q]) => k >= p && k < q)
  // Split the highlighter's tokens wherever a mark starts or ends.
  const pieces: { t: string; c?: string; on: boolean }[] = []
  let at = 0
  for (const tk of lang && lang !== 'tla' ? highlightLine(text, lang) : tokenize(text)) {
    for (let k = 0; k < tk.t.length; k++) {
      const on = inMark(at + k)
      const last = pieces[pieces.length - 1]
      if (last && last.c === tk.c && last.on === on && k > 0) last.t += tk.t[k]
      else pieces.push({ t: tk.t[k], c: tk.c, on })
    }
    at += tk.t.length
  }
  const out: ReactNode[] = []
  for (let k = 0; k < pieces.length; ) {
    if (!pieces[k].on) {
      out.push(
        <span key={k} className={pieces[k].c}>
          {pieces[k].t}
        </span>,
      )
      k++
      continue
    }
    const start = k
    const run: ReactNode[] = []
    while (k < pieces.length && pieces[k].on) {
      run.push(
        <span key={k} className={pieces[k].c}>
          {pieces[k].t}
        </span>,
      )
      k++
    }
    out.push(
      <mark key={`m${start}`} className="dif-word">
        {run}
      </mark>,
    )
  }
  return <>{out}</>
}

function Line({ op, marks, lang }: { op: DiffOp; marks: Range; lang?: Lang }) {
  const sign = op.kind === 'del' ? '−' : op.kind === 'add' ? '+' : ''
  const body = (
    <>
      <span className="dif-sign" aria-hidden>
        {sign}
      </span>
      <span className="tla-src">
        <Tokens text={op.text} marks={marks} lang={lang} />
      </span>
    </>
  )
  // <del> and <ins> carry the meaning for screen readers; the styles undo their default look.
  if (op.kind === 'del') return <del className="tla-line dif-line is-del">{body}</del>
  if (op.kind === 'add') return <ins className="tla-line dif-line is-add">{body}</ins>
  return <span className="tla-line dif-line is-same">{body}</span>
}

export function SpecDiff({
  before,
  after,
  unified,
  title,
  caption,
  afterLabel = 'Fixed version',
  context = 2,
  compact,
  variants,
  variantLabel = 'Compare with',
  lang: baseLang,
}: Props) {
  const [variant, setVariant] = useState(variants?.[0]?.value)
  const picked = variants?.find((v) => v.value === variant)
  const sides = useMemo(() => {
    // A picked variant wins: its own hand-written diff, or its own sides.
    if (picked?.unified !== undefined) return parseUnified(picked.unified)
    if (picked && (picked.after !== undefined || picked.before !== undefined))
      return { before: picked.before ?? before ?? '', after: picked.after ?? after ?? '' }
    return unified !== undefined ? parseUnified(unified) : { before: before ?? '', after: after ?? '' }
  }, [unified, before, after, picked])
  const shownTitle = picked?.title ?? title
  const lang = picked?.lang ?? baseLang
  const ops = useMemo(() => diffLines(sides.before, sides.after), [sides])
  const rows = useMemo(() => foldRows(ops, context), [ops, context])
  // The changed part of each edited line: add index → its removed line's index.
  const marks = useMemo(() => {
    const m = new Map<number, [number, number][]>()
    for (const [add, del] of pairEdits(ops)) {
      const c = inlineChange(ops[del].text, ops[add].text)
      if (!c) continue
      m.set(del, c.x)
      m.set(add, c.y)
    }
    return m
  }, [ops])
  const [view, setView] = useState<'diff' | 'after'>('diff')
  const box = useRef<HTMLDivElement>(null)
  const fs = useFullscreen(box)
  const [open, setOpen] = useState<Set<number>>(new Set())
  const removed = ops.filter((o) => o.kind === 'del').length
  const added = ops.filter((o) => o.kind === 'add').length
  const stat = `${removed} line${removed === 1 ? '' : 's'} removed, ${added} added`
  const statNode = (
    <span className="dif-stat" aria-label={stat}>
      <span className="dif-stat-del">−{removed}</span> <span className="dif-stat-add">+{added}</span>
    </span>
  )

  return (
    <div ref={box} className={`dif ${compact ? 'is-compact' : ''} ${fs.full ? 'blk-full' : ''} ${fs.overlay ? 'is-overlay' : ''}`}>
      {!compact && <div className="dif-bar">
        {variants && (
          <label className="dif-pick">
            <span>{variantLabel}</span>
            <select
              value={variant}
              onChange={(e) => {
                setVariant(e.target.value)
                setOpen(new Set())
              }}
            >
              {variants.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {!compact && (
          <Segmented
            label="Show"
            value={view}
            onChange={setView}
            options={[
              { value: 'diff', label: 'Diff' },
              { value: 'after', label: afterLabel },
            ]}
          />
        )}
        {shownTitle && <span className="dif-title">{shownTitle}</span>}
        {view === 'diff' && statNode}
        <FullscreenIcon full={fs.full} onClick={fs.toggle} className="dif-fs" />
      </div>}
      <figure className="tla-code no-numbers dif-code">
        <pre>
          {view === 'after' ? (
            <code>
              {ops
                .filter((o) => o.kind !== 'del')
                .map((o, i) => (
                  <span key={i} className="tla-line dif-line is-plain">
                    <span className="dif-sign" aria-hidden />
                    <span className="tla-src">
                      <Tokens text={o.text} marks={null} lang={lang} />
                    </span>
                  </span>
                ))}
            </code>
          ) : (
            <code>
              {rows.map((r) => {
                if (r.kind === 'op')
                  return <Line key={r.index} op={ops[r.index]} marks={marks.get(r.index) ?? null} lang={lang} />
                if (open.has(r.from))
                  return (
                    <Fragment key={`f${r.from}`}>
                      {ops.slice(r.from, r.to).map((op, k) => (
                        <Line key={r.from + k} op={op} marks={null} lang={lang} />
                      ))}
                    </Fragment>
                  )
                const n = r.to - r.from
                return (
                  <button
                    key={`f${r.from}`}
                    type="button"
                    className="dif-fold"
                    aria-expanded={false}
                    onClick={() => setOpen((s) => new Set(s).add(r.from))}
                  >
                    <span className="dif-sign" aria-hidden>
                      ⋯
                    </span>
                    <span>
                      {n} unchanged line{n === 1 ? '' : 's'}
                    </span>
                  </button>
                )
              })}
            </code>
          )}
        </pre>
        {/* Compact: no bar above the code, so the counts sit in the caption line. */}
        {(caption || compact) && (
          <figcaption className="dif-caption">
            {caption && <span>{caption}</span>}
            {compact && statNode}
          </figcaption>
        )}
      </figure>
    </div>
  )
}
