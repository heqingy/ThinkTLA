'use client'

import { useEffect, useState } from 'react'
import { loadAgentic, type Agentic } from '../lib/agentic.ts'
import { SpecLink } from './SpecFiles.tsx'

// Shared pieces for the agentic chapter's widgets.

/**
 * The widgets above a linked section grow once the folder loads, which pushes the section down
 * after the browser has scrolled to it. Once, after the first load, bring it back to the top.
 */
let settled = false
function rescrollToHash() {
  if (settled) return
  settled = true
  requestAnimationFrame(() => {
    // The site's #id, or the single file's #/page:id.
    const h = location.hash
    const id = h.startsWith('#/') ? h.split(':')[1] : h.slice(1)
    const el = id ? document.getElementById(decodeURIComponent(id)) : null
    if (!el) return
    const top = el.getBoundingClientRect().top
    if (top < 0 || top > 200) el.scrollIntoView({ block: 'start' })
  })
}

/** The example folder: null while its manifest loads. */
export function useAgentic(): Agentic | null {
  const [data, setData] = useState<Agentic | null>(null)
  useEffect(() => {
    let live = true
    loadAgentic().then((d) => {
      if (!live) return
      setData(d)
      rescrollToHash()
    })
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
 * small muted text, as one quiet link. Hovering or focusing it tints it and colors the name, so it
 * reads as clickable. Use this everywhere a function and its file:line appear together, so they
 * all look the same. It opens the file in the page's preview dialog, with the line marked (or,
 * with `block`, the function's body).
 */
export function CodeRef({
  file,
  path,
  line,
  name,
  stacked,
  block,
}: {
  /** The file as shown, e.g. "core.py". */
  file: string
  /** The path inside the example folder. */
  path: string
  line: number
  name?: React.ReactNode
  /** Name above the location (table cells) instead of on one line. */
  stacked?: boolean
  /** `line` starts a function: mark its whole body. */
  block?: boolean
}) {
  return (
    <span className={`ag-coderef ${stacked ? 'is-stacked' : ''}`}>
      <SpecLink set="agentic-transfer" file={path} line={line} block={block} preview>
        {name !== undefined && <span className="ag-fn">{name}</span>}
        <span className="ag-fnloc">
          {file}, line {line}
        </span>
      </SpecLink>
    </span>
  )
}

/**
 * A link to a file of the example. It opens the file in the page's preview dialog, at a line
 * (through `end`, or a function's body with `block`). A link to a folder (`folder`) opens the
 * folder viewer instead, so the reader sees the folder's other files.
 */
export function FileLink({
  file,
  line,
  end,
  block,
  folder,
  children,
}: {
  file: string
  line?: number
  end?: number
  block?: boolean
  folder?: boolean
  children?: React.ReactNode
}) {
  return (
    <SpecLink set="agentic-transfer" file={file} line={line} end={end} block={block} preview={!folder}>
      {children ?? (line ? `${file}:${line}` : file)}
    </SpecLink>
  )
}
