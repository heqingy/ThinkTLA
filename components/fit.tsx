'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'

// Widgets fit in the window by default: a FitBox (usually the state graph)
// shrinks so the whole frame around it fits on screen, and every frame has a
// full-screen button for a closer look.

type FitState = { frame: RefObject<HTMLElement | null>; full: boolean }

const FitContext = createContext<FitState | null>(null)

/** Full screen via the Fullscreen API, falling back to a fixed overlay where it isn't allowed. */
export function useFullscreen(ref: RefObject<HTMLElement | null>) {
  const [native, setNative] = useState(false)
  const [overlay, setOverlay] = useState(false)

  useEffect(() => {
    const on = () => setNative(document.fullscreenElement === ref.current)
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [ref])

  // Browsers leave full screen on Esc themselves; some embedded viewers pass the key to the page instead.
  useEffect(() => {
    if (!native) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.fullscreenElement === ref.current) document.exitFullscreen().catch(() => {})
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [native, ref])

  useEffect(() => {
    if (!overlay) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOverlay(false)
    window.addEventListener('keydown', key)
    document.documentElement.classList.add('has-overlay')
    return () => {
      window.removeEventListener('keydown', key)
      document.documentElement.classList.remove('has-overlay')
    }
  }, [overlay])

  const toggle = useCallback(async () => {
    if (overlay) return setOverlay(false)
    if (document.fullscreenElement) return document.exitFullscreen()
    const el = ref.current
    if (el?.requestFullscreen) {
      try {
        await el.requestFullscreen()
        return
      } catch {
        // Not allowed here (e.g. inside an iframe); use the overlay instead.
      }
    }
    setOverlay(true)
  }, [ref, overlay])

  return { full: native || overlay, overlay, toggle }
}

export function FullscreenButton({ full, onClick }: { full: boolean; onClick: () => void }) {
  return (
    <button type="button" className="fs-btn" onClick={onClick} aria-pressed={full}>
      <svg viewBox="0 0 16 16" aria-hidden width="14" height="14">
        {full ? (
          <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" />
        ) : (
          <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />
        )}
      </svg>
      {full ? 'Exit full screen' : 'Full screen'}
    </button>
  )
}

/**
 * A frame that can go full screen and lets FitBoxes inside it size themselves
 * so the whole frame fits in the window. `header` gets the full-screen button
 * appended on the right.
 */
export function FitFrame({
  className,
  header,
  children,
  as: Tag = 'section',
}: {
  className?: string
  header?: ReactNode
  children: ReactNode
  as?: 'section' | 'div'
}) {
  const ref = useRef<HTMLElement | null>(null)
  const { full, overlay, toggle } = useFullscreen(ref)
  return (
    <FitContext.Provider value={{ frame: ref, full }}>
      <Tag
        ref={ref as RefObject<HTMLElement & HTMLDivElement>}
        className={`fit-frame ${className ?? ''} ${full ? 'is-full' : ''} ${overlay ? 'is-overlay' : ''}`}
      >
        <header className="fit-bar">
          <div className="fit-bar-title">{header}</div>
          <FullscreenButton full={full} onClick={toggle} />
        </header>
        {children}
      </Tag>
    </FitContext.Provider>
  )
}

const NAVBAR = 64
const MARGIN = 24

/** The height of a frame's content: from its top to the bottom of its last child (margins included). */
function contentHeight(frame: HTMLElement) {
  const last = frame.lastElementChild
  if (!last) return frame.clientHeight
  const pad = parseFloat(getComputedStyle(frame).paddingBottom) || 0
  return last.getBoundingClientRect().bottom - frame.getBoundingClientRect().top + frame.scrollTop + pad
}

export type FitSize = { w: number; h: number; full: boolean }

/**
 * Holds content with a fixed aspect ratio (width / height). It fills the width
 * of its parent, but never grows so tall that the surrounding frame would no
 * longer fit in the window.
 *
 * With `fill`, a full-screen frame drops the aspect ratio: the box takes the
 * parent's whole width and all the height left over, and passes that size to
 * `children` so the content can lay itself out to use it.
 */
export function FitBox({
  ratio,
  min = 200,
  fill = false,
  className,
  children,
}: {
  ratio: number
  min?: number
  fill?: boolean
  className?: string
  children: ReactNode | ((size: FitSize) => ReactNode)
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const fit = useContext(FitContext)
  const full = !!fit?.full
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    const parent = el?.parentElement
    if (!el || !parent) return
    // Find the frame through the DOM: on first layout the frame's React ref isn't attached yet.
    const frame = el.closest<HTMLElement>('.fit-frame')
    const measure = () => {
      const cs = getComputedStyle(parent)
      const cw = parent.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      let maxH = Infinity
      if (frame) {
        const others = contentHeight(frame) - el.getBoundingClientRect().height
        maxH = window.innerHeight - (full ? 0 : NAVBAR + MARGIN) - others
      }
      let next: { w: number; h: number }
      if (fill && full) {
        next = { w: Math.floor(cw), h: Math.floor(Math.max(min, maxH)) }
      } else {
        const h = Math.max(min, Math.min(cw / ratio, maxH))
        const w = Math.min(cw, h * ratio)
        next = { w: Math.floor(w), h: Math.floor(w / ratio) }
      }
      setSize((s) => (s && s.w === next.w && s.h === next.h ? s : next))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(parent)
    if (frame) {
      ro.observe(frame)
      for (const child of Array.from(frame.children)) ro.observe(child)
    }
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [ratio, min, full, fill])

  return (
    <div
      ref={ref}
      className={`fit-box ${className ?? ''}`}
      style={size ? { width: size.w, height: size.h } : { width: '100%', aspectRatio: String(ratio) }}
    >
      {typeof children === 'function' ? (size ? children({ ...size, full }) : null) : children}
    </div>
  )
}
