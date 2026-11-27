'use client'

import { useEffect, useMemo, useState } from 'react'
import { loadAgentic, type Agentic } from '../lib/agentic.ts'
import { highlightLines, langOf } from './highlight.ts'
import { SpecLink } from './SpecFiles.tsx'

// Shared pieces for the agentic chapter's widgets.

/** The example folder: null while its manifest loads. */
export function useAgentic(): Agentic | null {
  const [data, setData] = useState<Agentic | null>(null)
  useEffect(() => {
    let live = true
    loadAgentic().then((d) => live && setData(d))
    return () => {
      live = false
    }
  }, [])
  return data
}

export function Loading() {
  return <p className="ag-loading">Loading the example’s files…</p>
}

/**
 * A reference to code: the function name in code style and where it is ("core.py, line 51") in
 * small muted text, as one quiet link that underlines on hover. Use this everywhere a function and
 * its file:line appear together, so they all look the same.
 */
export function CodeRef({
  file,
  path,
  line,
  name,
  stacked,
}: {
  /** The file as shown, e.g. "core.py". */
  file: string
  /** The path inside the example folder, for the viewer. */
  path: string
  line: number
  name?: React.ReactNode
  /** Name above the location (table cells) instead of on one line. */
  stacked?: boolean
}) {
  return (
    <span className={`ag-coderef ${stacked ? 'is-stacked' : ''}`}>
      <SpecLink set="agentic-transfer" file={path} line={line}>
        {name !== undefined && <span className="ag-fn">{name}</span>}
        <span className="ag-fnloc">
          {file}, line {line}
        </span>
      </SpecLink>
    </span>
  )
}

/** A link that opens a file of the example in the folder viewer, at a line. */
export function FileLink({ file, line, children }: { file: string; line?: number; children?: React.ReactNode }) {
  return (
    <SpecLink set="agentic-transfer" file={file} line={line}>
      {children ?? (line ? `${file}:${line}` : file)}
    </SpecLink>
  )
}

/**
 * Lines `from`..`to` of a file, with `pad` lines of context on each side, highlighted by the
 * file's language. Line numbers are the file's own; the marked range is in full color and the
 * context is dimmed.
 */
export function Excerpt({ file, text, range, pad = 1 }: { file: string; text: string; range: [number, number]; pad?: number }) {
  const all = useMemo(() => text.replace(/\n$/, '').split('\n'), [text])
  // Highlight the whole file, so a block comment or a string opened above still colors right.
  const toks = useMemo(() => highlightLines(all, langOf(file)), [all, file])
  const first = Math.max(1, range[0] - pad)
  const last = Math.min(all.length, range[1] + pad)
  const rows = []
  for (let n = first; n <= last; n++) {
    const on = n >= range[0] && n <= range[1]
    rows.push(
      <span key={n} className={`tla-line ${on ? 'is-focus' : 'is-dim'}`} data-line={n}>
        <span className="tla-gutter" aria-hidden data-pagefind-ignore>
          <span className="tla-ln">{n}</span>
        </span>
        <span className="tla-src">
          {toks[n - 1].map((tk, j) => (
            <span key={j} className={tk.c}>
              {tk.t}
            </span>
          ))}
          {all[n - 1] === '' ? ' ' : null}
        </span>
      </span>,
    )
  }
  return (
    <figure className="tla-code ag-excerpt">
      <figcaption className="ag-excerpt-head">
        <FileLink file={file} line={range[0]}>
          {file}
        </FileLink>
        <span className="ag-excerpt-lines">
          {range[0] === range[1] ? `line ${range[0]}` : `lines ${range[0]}–${range[1]}`}
        </span>
      </figcaption>
      <pre>
        <code>{rows}</code>
      </pre>
    </figure>
  )
}
