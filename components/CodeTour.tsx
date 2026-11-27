'use client'

import { Children, isValidElement, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Code } from './Code.tsx'
import { Button, Lab } from './ui.tsx'
import { useReducedMotion } from './motion.ts'

type StopProps = { lines: string; title: ReactNode; children: ReactNode }

/** One stop on a code tour. Rendered by CodeTour, not on its own. */
export function Stop(_: StopProps) {
  return null
}

function parseLines(spec: string): number[] {
  return spec.split(',').flatMap((part) => {
    const [a, b] = part.split('-').map((x) => parseInt(x.trim(), 10))
    if (Number.isNaN(a)) return []
    return Array.from({ length: (b || a) - a + 1 }, (_, i) => a + i)
  })
}

/** Code on one side, explanations on the other; each stop highlights its lines. */
export function CodeTour({
  code,
  title,
  scroll,
  children,
}: {
  code: string
  title?: ReactNode
  /** For a long spec: the code pane gets a fixed height and scrolls itself to each stop's lines. */
  scroll?: boolean
  children: ReactNode
}) {
  const reduce = useReducedMotion()
  const stops = Children.toArray(children)
    .filter((c): c is ReactElement<StopProps> => isValidElement(c))
    .map((c) => ({ ...c.props, lineList: parseLines(c.props.lines) }))
  const [i, setI] = useState(0)
  const stop = stops[i]
  const pane = useRef<HTMLDivElement>(null)

  // In scroll mode, bring the stop's first line near the top of the pane (never the page).
  useEffect(() => {
    if (!scroll || !pane.current || !stop) return
    const first = pane.current.querySelector<HTMLElement>(`[data-line="${stop.lineList[0]}"]`)
    const box = pane.current.querySelector<HTMLElement>('pre') ?? pane.current
    if (!first) return
    const top = first.offsetTop - box.offsetTop - 12
    box.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' })
  }, [i, scroll, stop, reduce])

  return (
    <Lab title={title}>
      <div className="tour">
        <div
          ref={pane}
          className={`tour-code ${scroll ? 'is-scroll' : ''}`}
          onClick={(e) => {
            const line = (e.target as HTMLElement).closest('[data-line]')?.getAttribute('data-line')
            if (!line) return
            const at = stops.findIndex((s) => s.lineList.includes(Number(line)))
            if (at >= 0) setI(at)
          }}
        >
          <Code code={code} focus={stop?.lineList} />
        </div>
        <div className="tour-side">
          <ol className="tour-index" aria-label="Parts of the spec">
            {stops.map((s, k) => (
              <li key={k}>
                <button
                  type="button"
                  className={k === i ? 'is-on' : ''}
                  aria-current={k === i ? 'step' : undefined}
                  onClick={() => setI(k)}
                >
                  {s.title}
                </button>
              </li>
            ))}
          </ol>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={i}
              className="tour-body"
              initial={reduce ? false : { opacity: 0, x: 8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduce ? undefined : { opacity: 0, x: -8 }}
              transition={{ duration: 0.18 }}
            >
              {stop?.children}
            </motion.div>
          </AnimatePresence>
          <div className="tour-nav">
            <Button onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0}>
              Previous
            </Button>
            <span className="tour-count">
              {i + 1} of {stops.length}
            </span>
            <Button variant="primary" onClick={() => setI(Math.min(stops.length - 1, i + 1))} disabled={i === stops.length - 1}>
              Next
            </Button>
          </div>
        </div>
      </div>
    </Lab>
  )
}
