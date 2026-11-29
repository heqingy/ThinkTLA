'use client'

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { highlightLines, langOf } from './highlight.ts'
import { FullscreenIcon } from './BlockFullscreen.tsx'
import { useFullscreen } from './fit.tsx'
import {
  EXAMPLE_SETS,
  isExampleSet,
  readme,
  SPEC_SETS,
  type ExampleFile,
  type ExampleManifest,
  type ExampleSet,
  type ExampleSetName,
  type SpecFile,
  type SpecSetName,
} from '../lib/spec-files.ts'
import { EMBEDDED_SPECS } from '../lib/specs-embedded.ts'
import { OPEN_EVENT, openFile, previewFile } from '../lib/file-events.ts'
import { zip } from '../lib/zip.ts'

// A chapter's spec files, viewable in the page: a file list, the selected file
// with highlighting and line numbers (TLC reports line numbers), a download for
// that file, and one zip with every file plus a README with the commands.
//
//   <SpecFiles set="wire-transfer" />       a chapter's specs, from public/specs
//   <SpecFiles set="agentic-transfer" />    a whole example folder, from its manifest
//
// The sets are in lib/spec-files.ts. The single-file build embeds the files;
// the site fetches spec files from /specs/ the first time they're shown, and
// loads an example folder's manifest as a separate chunk.

// Where the site is served from: '' locally, '/<repo>' on GitHub Pages (next.config.mjs).
const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

const pending = new Map<string, Promise<string>>()

/** A chapter's spec file: embedded in the single file, fetched from /specs/ on the site. */
export function loadSpec(name: string): Promise<string> {
  const embedded = EMBEDDED_SPECS?.[name]
  if (embedded !== undefined) return Promise.resolve(embedded)
  let p = pending.get(name)
  if (!p) {
    p = fetch(`${BASE}/specs/${name}`).then((r) => {
      if (!r.ok) throw new Error(`${r.status}`)
      return r.text()
    })
    pending.set(name, p)
    p.catch(() => pending.delete(name))
  }
  return p
}

export function save(data: BlobPart, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

/** Backticks in a note become code. */
function inline(text: string): ReactNode {
  return text.split(/`([^`]+)`/).map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))
}

// Each file highlights by its extension: .tla as TLA+, .cfg with TLC's keywords, .go, .py, and so on.
/** A file with line numbers, highlighted by its language; `mark` is a line or a [first, last] range. */
export function FileView({ name, text, mark }: { name: string; text: string; mark?: number | [number, number] | null }) {
  const lines = text.replace(/\n$/, '').split('\n')
  const toks = useMemo(() => highlightLines(lines, langOf(name)), [text, name])
  const [m0, m1] = mark == null ? [0, -1] : typeof mark === 'number' ? [mark, mark] : mark
  const cls = (n: number) =>
    n < m0 || n > m1 ? 'tla-line' : `tla-line is-mark${n === m0 ? ' is-mark-first' : ''}${n === m1 ? ' is-mark-last' : ''}`
  return (
    <figure className="tla-code spf-figure">
      <pre>
        <code>
          {lines.map((line, i) => (
            <span key={i} className={cls(i + 1)} data-line={i + 1}>
              <span className="tla-gutter" aria-hidden data-pagefind-ignore>
                <span className="tla-ln">{i + 1}</span>
              </span>
              <span className="tla-src">
                {toks[i].map((tk, j) => (
                  <span key={j} className={tk.c}>
                    {tk.t}
                  </span>
                ))}
                {line === '' ? ' ' : null}
              </span>
            </span>
          ))}
        </code>
      </pre>
    </figure>
  )
}

const OPEN = OPEN_EVENT

/**
 * A link in the prose to one spec file. It opens that file in the page's
 * viewer instead of downloading it:
 *
 *   The spec is in <SpecLink set="cdc" file="CdcCache.tla" />.
 *
 * With `preview`, it shows the file in the page's FilePreviewHost dialog instead, where the reader
 * is; the folder viewer stays one click away from there.
 */
export function SpecLink({
  set,
  file,
  line,
  end,
  block,
  preview,
  children,
  className,
}: {
  set: SpecSetName | ExampleSetName
  file: string
  /** In a folder set or a preview: scroll to this line and mark it. */
  line?: number
  /** In a preview: mark through this line. */
  end?: number
  /** In a preview: `line` starts a function; mark its body. */
  block?: boolean
  preview?: boolean
  children?: ReactNode
  className?: string
}) {
  return (
    <a
      href={`#files-${set}`}
      className={`spf-link ${className ?? ''}`}
      onClick={(e) => {
        e.preventDefault()
        const ref = { set, file, line, end, block }
        if (preview) previewFile(ref)
        else openFile(ref)
      }}
    >
      {children ?? file}
    </a>
  )
}

export function SpecFiles({ set, first }: { set: SpecSetName | ExampleSetName; first?: string }) {
  return isExampleSet(set) ? <FolderFiles name={set} first={first} /> : <FlatFiles setName={set} />
}

function FlatFiles({ setName }: { setName: SpecSetName }) {
  const set = SPEC_SETS[setName]
  const files: SpecFile[] = set.files
  const [sel, setSel] = useState(0)
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    EMBEDDED_SPECS ? Object.fromEntries(files.map((f) => [f.name, EMBEDDED_SPECS![f.name] ?? ''])) : {},
  )
  const [failed, setFailed] = useState<Record<string, boolean>>({})
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  const id = useId()
  const file = files[sel]
  const text = texts[file.name]
  const root = useRef<HTMLElement>(null)
  const fs = useFullscreen(root)

  // A SpecLink elsewhere on the page selects its file here and scrolls the viewer into view.
  useEffect(() => {
    const open = (e: Event) => {
      const { set: s, file: name } = (e as CustomEvent<{ set: string; file: string }>).detail
      if (s !== setName) return
      const i = files.findIndex((f) => f.name === name)
      if (i < 0) return
      setSel(i)
      const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches
      root.current?.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' })
      tabs.current[i]?.focus({ preventScroll: true })
    }
    window.addEventListener(OPEN, open)
    return () => window.removeEventListener(OPEN, open)
  }, [setName, files])

  useEffect(() => {
    if (texts[file.name] !== undefined) return
    let live = true
    loadSpec(file.name)
      .then((t) => live && setTexts((m) => ({ ...m, [file.name]: t })))
      .catch(() => live && setFailed((m) => ({ ...m, [file.name]: true })))
    return () => {
      live = false
    }
  }, [file.name, texts])

  const zipName = `${set.zip}-specs.zip`
  const lineCount = useMemo(() => (text === undefined ? 0 : text.replace(/\n$/, '').split('\n').length), [text])

  const downloadAll = async () => {
    setBusy(true)
    setStatus('')
    try {
      const all = await Promise.all(files.map((f) => loadSpec(f.name)))
      const entries = [
        { name: `${set.zip}/README.txt`, data: readme(set) },
        ...files.map((f, i) => ({ name: `${set.zip}/${f.name}`, data: all[i] })),
      ]
      save(zip(entries) as BlobPart, 'application/zip', zipName)
      setStatus(`Saved ${zipName}: ${files.length} files and a README with the commands.`)
    } catch {
      setStatus('Could not load the files. Try downloading them one at a time.')
    } finally {
      setBusy(false)
    }
  }

  // A vertical tab list: arrow keys move between files, Home and End jump to the ends.
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const k = e.key
    const next =
      k === 'ArrowDown' || k === 'ArrowRight'
        ? (sel + 1) % files.length
        : k === 'ArrowUp' || k === 'ArrowLeft'
          ? (sel - 1 + files.length) % files.length
          : k === 'Home'
            ? 0
            : k === 'End'
              ? files.length - 1
              : null
    if (next === null) return
    e.preventDefault()
    setSel(next)
    tabs.current[next]?.focus()
  }

  return (
    <section
      className={`spf ${fs.full ? 'blk-full' : ''} ${fs.overlay ? 'is-overlay' : ''}`}
      id={`files-${setName}`}
      ref={root}
      aria-label={`Spec files: ${set.title}`}
    >
      <header className="spf-head">
        <span className="spf-title">
          Spec files <span className="spf-count">{files.length}</span>
        </span>
        <span className="spf-grow" />
        <button type="button" className="tla-btn is-primary spf-all" onClick={downloadAll} disabled={busy}>
          <DownloadIcon />
          Download all (.zip)
        </button>
        <FullscreenIcon full={fs.full} onClick={fs.toggle} />
      </header>
      <div className="spf-body">
        <div className="spf-list" role="tablist" aria-orientation="vertical" aria-label="Files">
          {files.map((f, i) => (
            <div key={f.name} className="spf-item" role="presentation">
              {f.group && (
                <div className="spf-group" aria-hidden>
                  {f.group}
                </div>
              )}
              <button
                ref={(el) => {
                  tabs.current[i] = el
                }}
                type="button"
                role="tab"
                id={`${id}-tab-${i}`}
                aria-selected={i === sel}
                aria-controls={`${id}-panel`}
                tabIndex={i === sel ? 0 : -1}
                className="spf-tab"
                onClick={() => setSel(i)}
                onKeyDown={onKey}
              >
                <span className="spf-tab-name">{f.name}</span>
                {f.note && <span className="spf-tab-note">{inline(f.note)}</span>}
              </button>
            </div>
          ))}
        </div>
        <div className="spf-view" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${sel}`}>
          <div className="spf-file">
            <span className="spf-file-name">{file.name}</span>
            {text !== undefined && <span className="spf-file-meta">{lineCount} lines</span>}
            <span className="spf-grow" />
            <button
              type="button"
              className="tla-btn spf-one"
              disabled={text === undefined}
              onClick={() => text !== undefined && save(text, 'text/plain;charset=utf-8', file.name)}
            >
              <DownloadIcon />
              Download
            </button>
          </div>
          {file.note && <p className="spf-file-note">{inline(file.note)}</p>}
          <div className="spf-code" tabIndex={0} aria-label={`${file.name}, ${lineCount} lines`}>
            {text !== undefined ? (
              <FileView name={file.name} text={text} />
            ) : failed[file.name] ? (
              <p className="spf-msg">
                Couldn’t load this file. <a href={`${BASE}/specs/${file.name}`}>Open {file.name}</a>.
              </p>
            ) : (
              <p className="spf-msg">Loading {file.name}…</p>
            )}
          </div>
        </div>
      </div>
      <p className="spf-status" aria-live="polite">
        {status}
      </p>
    </section>
  )
}

const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
const baseOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** The README first, then the other root files, then each folder after its parent, files by name within a folder. */
function ordered(files: ExampleFile[]): ExampleFile[] {
  const key = (f: ExampleFile) => {
    const d = dirOf(f.path)
    return [d === '' ? (/^README(\.|$)/i.test(f.path) ? '0' : '1') : '2', d, baseOf(f.path)] as const
  }
  return [...files].sort((a, b) => {
    const [x, y] = [key(a), key(b)]
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
    return 0
  })
}

type Row = { kind: 'dir'; dir: string; depth: number } | { kind: 'file'; file: ExampleFile; depth: number }

/** The list as a tree: a heading for each folder (and its parents), then the folder's files. */
function rowsOf(files: ExampleFile[], closed: Set<string>): Row[] {
  const hidden = (dir: string) => [...closed].some((c) => dir === c || dir.startsWith(c + '/'))
  const shown = new Set<string>()
  const rows: Row[] = []
  for (const f of files) {
    const d = dirOf(f.path)
    const parts = d ? d.split('/') : []
    for (let i = 1; i <= parts.length; i++) {
      const a = parts.slice(0, i).join('/')
      if (shown.has(a)) continue
      shown.add(a)
      // A folder's heading shows unless one of its parents is collapsed.
      if (!hidden(parts.slice(0, i - 1).join('/') || '\u0000')) rows.push({ kind: 'dir', dir: a, depth: i - 1 })
    }
    if (!d || !hidden(d)) rows.push({ kind: 'file', file: f, depth: parts.length })
  }
  return rows
}

/** A whole example folder: a collapsible tree of files, each highlighted by its language, and one zip. */
function FolderFiles({ name, first }: { name: ExampleSetName; first?: string }) {
  const set: ExampleSet = EXAMPLE_SETS[name]
  const [manifest, setManifest] = useState<ExampleManifest | null>(null)
  const [failed, setFailed] = useState(false)
  const [closed, setClosed] = useState<Set<string>>(() => new Set(set.collapsed ?? []))
  const [selPath, setSelPath] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  /** A line a SpecLink asked for: scrolled to and marked until another file is picked. */
  const [mark, setMark] = useState<{ path: string; line: number } | null>(null)
  const tabs = useRef(new Map<string, HTMLButtonElement | null>())
  const root = useRef<HTMLElement>(null)
  const fs = useFullscreen(root)
  const code = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => {
    let live = true
    set
      .load()
      .then((m) => live && setManifest(m))
      .catch(() => live && setFailed(true))
    return () => {
      live = false
    }
  }, [set])

  const files = useMemo(() => ordered(manifest?.files ?? []), [manifest])
  const rows = useMemo(() => rowsOf(files, closed), [files, closed])
  const visible = rows.flatMap((r) => (r.kind === 'file' ? [r.file] : []))
  const start = first ?? set.first
  const file =
    files.find((f) => f.path === selPath) ??
    files.find((f) => f.path === start) ??
    files.find((f) => f.path === 'README.md') ??
    files[0]

  const select = (path: string, focus = false) => {
    setSelPath(path)
    setMark(null)
    if (focus) tabs.current.get(path)?.focus()
  }

  // A SpecLink elsewhere on the page opens its file here: expand its folders, select it, scroll to it.
  useEffect(() => {
    const open = (e: Event) => {
      const { set: s, file: path, line } = (e as CustomEvent<{ set: string; file: string; line?: number }>).detail
      if (s !== name || !files.some((f) => f.path === path)) return
      setClosed((c) => new Set([...c].filter((d) => !(dirOf(path) === d || dirOf(path).startsWith(d + '/')))))
      setSelPath(path)
      setMark(line ? { path, line } : null)
      const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches
      root.current?.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' })
      requestAnimationFrame(() => tabs.current.get(path)?.focus({ preventScroll: true }))
    }
    window.addEventListener(OPEN, open)
    return () => window.removeEventListener(OPEN, open)
  }, [name, files])

  const zipName = `${set.zip}.zip`
  const downloadAll = () => {
    const entries = files.map((f) => ({ name: `${set.zip}/${f.path}`, data: f.text, mode: f.exec ? 0o755 : undefined }))
    if (set.readme && !files.some((f) => /^README(\.|$)/i.test(f.path)))
      entries.unshift({ name: `${set.zip}/README.txt`, data: set.readme, mode: undefined })
    save(zip(entries) as BlobPart, 'application/zip', zipName)
    setStatus(`Saved ${zipName}: ${entries.length} files in a folder named ${set.zip}.`)
  }

  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!file) return
    const i = visible.findIndex((f) => f.path === file.path)
    const k = e.key
    const next =
      k === 'ArrowDown' || k === 'ArrowRight'
        ? (i + 1) % visible.length
        : k === 'ArrowUp' || k === 'ArrowLeft'
          ? (i - 1 + visible.length) % visible.length
          : k === 'Home'
            ? 0
            : k === 'End'
              ? visible.length - 1
              : null
    if (next === null || !visible[next]) return
    e.preventDefault()
    select(visible[next].path, true)
  }

  const toggle = (dir: string) =>
    setClosed((c) => {
      const n = new Set(c)
      if (n.has(dir)) n.delete(dir)
      else n.add(dir)
      return n
    })

  const lineCount = file ? file.text.replace(/\n$/, '').split('\n').length : 0
  const markLine = mark && file && mark.path === file.path ? mark.line : undefined

  // Scroll the code pane (not the page) so the marked line sits near the top.
  useEffect(() => {
    if (!markLine || !code.current) return
    const el = code.current.querySelector<HTMLElement>(`[data-line="${markLine}"]`)
    if (el) code.current.scrollTop = Math.max(0, el.offsetTop - code.current.clientHeight / 4)
  }, [markLine, file?.path])
  const selectedVisible = !!file && visible.some((f) => f.path === file.path)

  return (
    <section
      className={`spf is-folder ${fs.full ? 'blk-full' : ''} ${fs.overlay ? 'is-overlay' : ''}`}
      id={`files-${name}`}
      ref={root}
      aria-label={`Files: ${set.title}`}
    >
      <header className="spf-head">
        <span className="spf-title">
          {set.zip}/ <span className="spf-count">{files.length}</span>
        </span>
        <span className="spf-grow" />
        <button type="button" className="tla-btn is-primary spf-all" onClick={downloadAll} disabled={!files.length}>
          <DownloadIcon />
          Download all (.zip)
        </button>
        <FullscreenIcon full={fs.full} onClick={fs.toggle} />
      </header>
      <div className="spf-body">
        <div className="spf-list" role="tablist" aria-orientation="vertical" aria-label="Files">
          {rows.map((r) =>
            r.kind === 'dir' ? (
              <button
                key={`d:${r.dir}`}
                type="button"
                className="spf-dir"
                style={{ paddingLeft: `${0.5 + r.depth * 0.8}rem` }}
                aria-expanded={!closed.has(r.dir)}
                onClick={() => toggle(r.dir)}
              >
                <span className="spf-dir-caret" aria-hidden>
                  {closed.has(r.dir) ? '▸' : '▾'}
                </span>
                {baseOf(r.dir)}/
              </button>
            ) : (
              <div key={r.file.path} className="spf-item" role="presentation">
                <button
                  ref={(el) => {
                    tabs.current.set(r.file.path, el)
                  }}
                  type="button"
                  role="tab"
                  id={`${id}-tab-${r.file.path}`}
                  aria-selected={r.file.path === file?.path}
                  aria-controls={`${id}-panel`}
                  // The selected file takes Tab focus; if its folder is collapsed, the first visible file does.
                  tabIndex={r.file.path === file?.path || (!selectedVisible && r.file === visible[0]) ? 0 : -1}
                  className="spf-tab"
                  title={r.file.path}
                  style={{ paddingLeft: `${0.6 + r.depth * 0.8}rem` }}
                  onClick={() => select(r.file.path)}
                  onKeyDown={onKey}
                >
                  <span className="spf-tab-name">{baseOf(r.file.path)}</span>
                  {set.notes?.[r.file.path] && <span className="spf-tab-note">{inline(set.notes[r.file.path])}</span>}
                </button>
              </div>
            ),
          )}
        </div>
        <div className="spf-view" role="tabpanel" id={`${id}-panel`}>
          {file ? (
            <>
              <div className="spf-file">
                <span className="spf-file-name">{file.path}</span>
                <span className="spf-file-meta">{lineCount} lines</span>
                <span className="spf-grow" />
                <button
                  type="button"
                  className="tla-btn spf-one"
                  onClick={() => save(file.text, 'text/plain;charset=utf-8', baseOf(file.path))}
                >
                  <DownloadIcon />
                  Download
                </button>
              </div>
              {set.notes?.[file.path] && <p className="spf-file-note">{inline(set.notes[file.path])}</p>}
              <div className="spf-code" ref={code} tabIndex={0} aria-label={`${file.path}, ${lineCount} lines`}>
                <FileView name={file.path} text={file.text} mark={markLine} />
              </div>
            </>
          ) : (
            <p className="spf-msg">
              {failed ? 'Couldn’t load the files.' : manifest ? 'This example has no files yet.' : 'Loading the files…'}
            </p>
          )}
        </div>
      </div>
      <p className="spf-status" aria-live="polite">
        {status}
      </p>
    </section>
  )
}

export function DownloadIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden className="spf-icon">
      <path d="M8 2v8M4.5 6.8 8 10.3l3.5-3.5M3 13h10" />
    </svg>
  )
}
