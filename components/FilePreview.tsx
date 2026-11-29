'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type SyntheticEvent } from 'react'
import { addPreviewHost, markedRange, openFile, PREVIEW_EVENT, type FileRef } from '../lib/file-events.ts'
import { EXAMPLE_SETS, isExampleSet } from '../lib/spec-files.ts'
import { useFullscreen } from './fit.tsx'
import { DownloadIcon, FileView, loadSpec, save } from './SpecFiles.tsx'

// A file, shown where the reader is. Mount one host per page:
//
//   <FilePreviewHost />
//
// A file reference on the page (SpecLink with `preview`, the agentic chapter's FileLink and
// CodeRef, the toy example's file boxes) dispatches `spec-files:preview`; the host opens a modal
// <dialog> with the file, its line numbers and highlighting, and the line or range it points at
// marked and scrolled into view. Esc, the close button or a click on the backdrop closes it and
// gives focus back to the reference, with the page where it was. The folder viewer is one
// button away. Files come from the same places as the folder viewer's: an example folder's
// manifest (embedded in the single file, a chunk on the site) or a chapter's spec files.

type Shown = { ref: FileRef; text: string | null; range: [number, number] | null }

async function textOf(ref: FileRef): Promise<string | null> {
  if (isExampleSet(ref.set)) {
    const m = await EXAMPLE_SETS[ref.set].load()
    return m.files.find((f) => f.path === ref.file)?.text ?? null
  }
  return loadSpec(ref.file)
}

const baseOf = (p: string) => p.split('/').pop() ?? p

export function FilePreviewHost() {
  const dlg = useRef<HTMLDialogElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const code = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState<Shown | null>(null)
  /** Where the reader was: the reference to refocus and the page's scroll position. */
  const back = useRef<{ el: HTMLElement | null; x: number; y: number } | null>(null)
  /** "Show in the folder viewer": open this once the dialog has closed. */
  const then = useRef<FileRef | null>(null)
  const pressed = useRef<EventTarget | null>(null)
  // Expand: the Fullscreen API on the dialog's content (a <dialog> itself can't go full screen),
  // or the dialog filling the window where the API isn't allowed.
  const fs = useFullscreen(box)
  /** Whether an Esc press started in full screen: then it restores, and doesn't close. */
  const escFull = useRef(false)
  const titleId = useId()

  useEffect(() => {
    const off = addPreviewHost()
    let latest = 0
    const show = async (e: Event) => {
      const ref = (e as CustomEvent<FileRef>).detail
      const n = ++latest
      if (!dlg.current?.open) {
        const el = document.activeElement
        back.current = { el: el instanceof HTMLElement || el instanceof SVGElement ? (el as HTMLElement) : null, x: scrollX, y: scrollY }
      }
      const text = await textOf(ref).catch(() => null)
      if (n !== latest) return
      setShown({ ref, text, range: text === null ? null : markedRange(text, ref) })
    }
    window.addEventListener(PREVIEW_EVENT, show)
    return () => {
      off()
      window.removeEventListener(PREVIEW_EVENT, show)
    }
  }, [])

  // Open once the file is rendered, then bring the marked lines into view inside the code pane.
  useLayoutEffect(() => {
    const d = dlg.current
    if (!d || !shown) return
    const opening = !d.open
    if (opening) d.showModal()
    const pane = code.current
    if (!pane) return
    // Focus the file, so the arrow keys scroll it; Tab reaches the buttons.
    if (opening) pane.focus({ preventScroll: true })
    const first = shown.range ? pane.querySelector<HTMLElement>(`[data-line="${shown.range[0]}"]`) : null
    if (!first) {
      pane.scrollTop = 0
      return
    }
    const lineH = first.offsetHeight || 20
    pane.scrollTop = Math.max(0, first.offsetTop - Math.min(pane.clientHeight / 4, lineH * 3))
  }, [shown])

  const close = () => {
    if (document.fullscreenElement && document.fullscreenElement === box.current) document.exitFullscreen().catch(() => {})
    dlg.current?.close()
  }

  const onClose = () => {
    if (fs.overlay) fs.toggle()
    const b = back.current
    back.current = null
    b?.el?.focus?.({ preventScroll: true })
    if (b && (scrollX !== b.x || scrollY !== b.y)) scrollTo(b.x, b.y)
    setShown(null)
    const next = then.current
    then.current = null
    if (next) requestAnimationFrame(() => openFile(next))
  }

  // Esc leaves full screen first; the next Esc closes. The key is seen here before the
  // full-screen hook handles it, so remember whether it started in full screen.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') escFull.current = fs.full
  }
  const onCancel = (e: SyntheticEvent<HTMLDialogElement>) => {
    const wasFull = escFull.current || fs.full
    escFull.current = false
    if (!wasFull) return
    e.preventDefault()
    if (document.fullscreenElement === box.current) document.exitFullscreen().catch(() => {})
  }

  // A click on the backdrop lands on the dialog itself; one that starts inside (selecting text) doesn't count.
  const onMouseDown = (e: MouseEvent) => {
    pressed.current = e.target
  }
  const onClick = (e: MouseEvent) => {
    if (e.target === dlg.current && pressed.current === dlg.current) close()
  }

  const ref = shown?.ref
  const range = shown?.range
  const lineCount = shown?.text ? shown.text.replace(/\n$/, '').split('\n').length : 0
  const where = range ? (range[0] === range[1] ? `line ${range[0]}` : `lines ${range[0]}–${range[1]}`) : null
  const hasViewer = !!ref && typeof document !== 'undefined' && !!document.getElementById(`files-${ref.set}`)

  return (
    <dialog
      ref={dlg}
      className={`fpv ${fs.overlay ? 'is-full' : ''}`}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={onCancel}
      onKeyDown={onKeyDown}
      onMouseDown={onMouseDown}
      onClick={onClick}
      data-pagefind-ignore
    >
      {ref && (
        <div className={`fpv-box ${fs.full ? 'is-full' : ''}`} ref={box}>
          <header className="fpv-head">
            <span className="fpv-title" id={titleId}>
              <span className="fpv-path">{ref.file}</span>
              {where && <span className="fpv-where">{where}</span>}
            </span>
            <span className="fpv-tools">
              <button
                type="button"
                className="tla-btn fpv-btn fpv-expand"
                onClick={fs.toggle}
                aria-pressed={fs.full}
                title={fs.full ? 'Restore (Esc)' : 'Expand to full screen'}
              >
                <svg viewBox="0 0 16 16" aria-hidden width="14" height="14" className="fpv-icon">
                  {fs.full ? <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" /> : <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />}
                </svg>
                <span className="fpv-label">{fs.full ? 'Restore' : 'Expand'}</span>
              </button>
              {hasViewer && (
                <button
                  type="button"
                  className="tla-btn fpv-btn"
                  onClick={() => {
                    then.current = { set: ref.set, file: ref.file, line: ref.line }
                    close()
                  }}
                >
                  <span className="fpv-label-long">Show in the folder viewer</span>
                  <span className="fpv-label-short">Folder</span>
                </button>
              )}
              <button
                type="button"
                className="tla-btn fpv-btn"
                disabled={!shown?.text}
                onClick={() => shown?.text && save(shown.text, 'text/plain;charset=utf-8', baseOf(ref.file))}
                aria-label={`Download ${baseOf(ref.file)}`}
              >
                <DownloadIcon />
                <span className="fpv-label">Download</span>
              </button>
              <button type="button" className="tla-btn fpv-btn fpv-close" onClick={close} aria-label="Close" title="Close (Esc)">
                <svg viewBox="0 0 16 16" aria-hidden width="14" height="14" className="fpv-icon">
                  <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
                </svg>
              </button>
            </span>
          </header>
          <div
            className="spf-code fpv-code"
            ref={code}
            tabIndex={0}
            aria-label={shown?.text ? `${ref.file}, ${lineCount} lines${where ? `, ${where} marked` : ''}` : ref.file}
          >
            {shown?.text != null ? (
              <FileView name={ref.file} text={shown.text} mark={range} />
            ) : (
              <p className="spf-msg">Couldn’t load {ref.file}.</p>
            )}
          </div>
        </div>
      )}
    </dialog>
  )
}
