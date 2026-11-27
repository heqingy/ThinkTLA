'use client'

import { useEffect, useRef, useState } from 'react'
import { useFullscreen } from './fit.tsx'

// Full screen for code, file and diff blocks: a small icon button. The block
// fills the screen (the Fullscreen API, or a fixed overlay where the API isn't
// allowed), keeps scrolling inside, and closes with Esc or the same button.
// Blocks inside a widget frame don't show it: the frame has its own.

/** The icon button, for a block that owns its full-screen state. */
export function FullscreenIcon({ full, onClick, className }: { full: boolean; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      className={`blk-fs ${className ?? ''}`}
      onClick={onClick}
      aria-pressed={full}
      aria-label={full ? 'Exit full screen' : 'Full screen'}
      title={full ? 'Exit full screen (Esc)' : 'Full screen'}
      data-pagefind-ignore
    >
      <svg viewBox="0 0 16 16" aria-hidden width="14" height="14">
        {full ? <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" /> : <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />}
      </svg>
    </button>
  )
}

/**
 * For a block rendered without client state (a <Code> block): the button finds its block, the
 * nearest `.tla-code`, and toggles full screen on it, marking it with classes while it's full.
 */
export function CodeFullscreen() {
  const self = useRef<HTMLButtonElement>(null)
  const block = useRef<HTMLElement | null>(null)
  const [, setReady] = useState(false)
  useEffect(() => {
    block.current = self.current?.closest<HTMLElement>('.tla-code') ?? null
    setReady(true)
  }, [])
  const { full, overlay, toggle } = useFullscreen(block)
  useEffect(() => {
    const el = block.current
    if (!el) return
    el.classList.toggle('blk-full', full)
    el.classList.toggle('is-overlay', overlay)
  }, [full, overlay])
  return (
    <button
      ref={self}
      type="button"
      className="blk-fs is-float"
      onClick={toggle}
      aria-pressed={full}
      aria-label={full ? 'Exit full screen' : 'Show this code full screen'}
      title={full ? 'Exit full screen (Esc)' : 'Full screen'}
      data-pagefind-ignore
    >
      <svg viewBox="0 0 16 16" aria-hidden width="14" height="14">
        {full ? <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" /> : <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />}
      </svg>
    </button>
  )
}
