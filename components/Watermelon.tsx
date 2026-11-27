'use client'

import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Code } from './Code.tsx'
import { Lab } from './ui.tsx'
import { useReducedMotion } from './motion.ts'

// One sentence, two readings, two programs. With no apple seller at the
// market the programs agree; with one, they disagree.

type Kind = 'watermelon' | 'apple'

const READINGS: {
  key: 'meant' | 'heard'
  who: string
  gloss: string
  code: string
  basket: (apples: boolean) => Kind[]
}[] = [
  {
    key: 'meant',
    who: 'What she meant',
    gloss: 'Buy one watermelon. If someone is selling apples, also buy two apples.',
    code: `buy(watermelon, 1)
if market.sells(apples):
    buy(apples, 2)`,
    basket: (apples) => (apples ? ['watermelon', 'apple', 'apple'] : ['watermelon']),
  },
  {
    key: 'heard',
    who: 'What I heard',
    gloss: 'Buy one watermelon. If someone is selling apples, make it two watermelons.',
    code: `n = 1
if market.sells(apples):
    n = 2
buy(watermelon, n)`,
    basket: (apples) => (apples ? ['watermelon', 'watermelon'] : ['watermelon']),
  },
]

function Fruit({ kind }: { kind: Kind }) {
  if (kind === 'apple') {
    return (
      <svg viewBox="0 0 40 40" className="wm-fruit" aria-label="apple">
        <path d="M20 12 C 12 6, 4 12, 6 22 C 8 32, 15 36, 20 33 C 25 36, 32 32, 34 22 C 36 12, 28 6, 20 12 Z" className="wm-apple" />
        <path d="M20 12 C 20 8, 21 6, 23 4" className="wm-stem" />
        <path d="M22 8 C 26 4, 31 5, 32 7 C 28 10, 25 10, 22 8 Z" className="wm-leaf" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 56 40" className="wm-fruit is-wide" aria-label="watermelon">
      <ellipse cx="28" cy="21" rx="25" ry="16" className="wm-melon" />
      {[-12, -4, 4, 12].map((dx) => (
        <path key={dx} d={`M${28 + dx} 6 C ${28 + dx * 1.6} 14, ${28 + dx * 1.6} 28, ${28 + dx} 36`} className="wm-stripe" />
      ))}
    </svg>
  )
}

export function Watermelon() {
  const reduce = useReducedMotion()
  const [apples, setApples] = useState(true)
  const baskets = READINGS.map((r) => r.basket(apples))
  const same = baskets[0].join() === baskets[1].join()

  return (
    <Lab
      className="wm"
      title="One sentence, two programs."
      footer={
        <label className="tla-switch">
          <input type="checkbox" checked={apples} onChange={(e) => setApples(e.target.checked)} />
          <span>Someone at the market is selling apples</span>
        </label>
      }
    >
      <blockquote className="wm-quote">
        “Go to the market and buy one watermelon. If you see someone selling apples, <mark>buy two</mark>.”
      </blockquote>
      <div className="wm-grid">
        {READINGS.map((r, i) => (
          <section key={r.key} className={`wm-reading is-${r.key}`}>
            <h3>{r.who}</h3>
            <p className="wm-gloss">{r.gloss}</p>
            <Code code={r.code} />
            <div className="wm-basket" aria-label={`Basket: ${baskets[i].join(', ')}`}>
              <AnimatePresence initial={false} mode="popLayout">
                {baskets[i].map((kind, j) => (
                  <motion.span
                    key={`${kind}-${j}`}
                    layout={!reduce}
                    initial={reduce ? false : { y: -26, opacity: 0, scale: 0.6 }}
                    animate={{ y: 0, opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.6 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 24, delay: reduce ? 0 : j * 0.08 }}
                  >
                    <Fruit kind={kind} />
                  </motion.span>
                ))}
              </AnimatePresence>
            </div>
          </section>
        ))}
      </div>
      <p className={`wm-verdict ${same ? '' : 'is-bad'}`} aria-live="polite">
        {same
          ? 'No apple seller today, so both programs bring home one watermelon. The two readings agree, and nobody notices there were two.'
          : 'An apple seller shows up, and the two programs disagree: one watermelon and two apples, or two watermelons. Same sentence, different behavior, and it only shows on some days.'}
      </p>
    </Lab>
  )
}
