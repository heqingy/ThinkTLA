import type { ReactNode } from 'react'

// Code blocks: PlusCal / TLA+ by default, with room in the gutter for
// program-counter markers. `lang` picks another highlighter (components/highlight.ts).

import { highlightLines, tokenize, type Lang } from './highlight.ts'
import { CodeFullscreen } from './BlockFullscreen.tsx'

export { tokenize }
export type { Lang }

export type Marker = { line: number; proc: number; title?: string }

type Props = {
  code: string
  /** Program-counter markers: a colored pill per process at a line. */
  markers?: Marker[]
  /** 1-based lines to emphasize; everything else dims when set. */
  focus?: number[]
  /** 1-based lines to tint (e.g. the step that just ran), keyed to a process. */
  tint?: Record<number, number>
  caption?: ReactNode
  /** Show line numbers. Off everywhere in this tutorial, so every block looks the same. */
  numbers?: boolean
  /** Render something at the end of a line, e.g. a toggle. */
  lineExtra?: (line: number) => ReactNode
  className?: string
  /** Keep room for markers even when there are none, so the code doesn't shift. */
  reserveMarkers?: boolean
  /** The language, when it isn't PlusCal / TLA+. */
  lang?: Lang
  /** The full-screen button (hidden anyway inside a widget frame, which has its own). */
  fullscreen?: boolean
}

export function Code({
  code,
  markers = [],
  focus,
  tint = {},
  caption,
  numbers = false,
  lineExtra,
  className,
  reserveMarkers = false,
  lang,
  fullscreen = true,
}: Props) {
  const lines = code.replace(/\n$/, '').split('\n')
  // PlusCal / TLA+ lines are tokenized one by one, exactly as before; other languages carry state across lines.
  const toks = lang && lang !== 'tla' ? highlightLines(lines, lang) : null
  const focusSet = focus ? new Set(focus) : null
  const hasMarkers = reserveMarkers || markers.length > 0
  const showGutter = numbers || hasMarkers
  return (
    <figure
      className={`tla-code ${hasMarkers ? 'has-markers' : ''} ${numbers ? '' : 'no-numbers'} ${className ?? ''}`}
    >
      <pre>
        <code>
          {lines.map((line, idx) => {
            const n = idx + 1
            const here = markers.filter((m) => m.line === n)
            const cls = [
              'tla-line',
              focusSet && !focusSet.has(n) ? 'is-dim' : '',
              focusSet && focusSet.has(n) ? 'is-focus' : '',
              tint[n] ? `is-tint t${tint[n]}` : '',
            ].join(' ')
            return (
              <span key={n} className={cls} data-line={n}>
                {showGutter && (
                  <span className="tla-gutter" aria-hidden data-pagefind-ignore>
                    <span className="tla-pcs">
                      {here.map((m) => (
                        <span key={m.proc} className={`tla-pc t${m.proc}`} title={m.title}>
                          {m.proc}
                        </span>
                      ))}
                    </span>
                    {numbers && <span className="tla-ln">{n}</span>}
                  </span>
                )}
                <span className="tla-src">
                  {(toks ? toks[idx] : tokenize(line)).map((tk, j) => (
                    <span key={j} className={tk.c}>
                      {tk.t}
                    </span>
                  ))}
                  {line === '' ? ' ' : null}
                </span>
                {lineExtra?.(n)}
              </span>
            )
          })}
        </code>
      </pre>
      {caption && <figcaption>{caption}</figcaption>}
      {fullscreen && <CodeFullscreen />}
    </figure>
  )
}
