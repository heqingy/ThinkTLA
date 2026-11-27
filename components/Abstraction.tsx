'use client'

import { useState } from 'react'
import { LayoutGroup, motion, AnimatePresence } from 'motion/react'
import { Lab, Thread } from './ui.tsx'
import { useReducedMotion } from './motion.ts'

type S = { text: string; kind?: 'read' | 'add' | 'write' }

const REAL: Record<number, S[]> = {
  1: [
    { text: 'parse request' },
    { text: 'check permissions' },
    { text: 'temp = counter', kind: 'read' },
    { text: 'log "incrementing"' },
    { text: 'temp = temp + 1', kind: 'add' },
    { text: 'emit metric' },
    { text: 'counter = temp', kind: 'write' },
    { text: 'send response' },
  ],
  2: [
    { text: 'parse request' },
    { text: 'load config' },
    { text: 'record latency' },
    { text: 'temp = counter', kind: 'read' },
    { text: 'temp = temp + 1', kind: 'add' },
    { text: 'log "incrementing"' },
    { text: 'counter = temp', kind: 'write' },
    { text: 'close connection' },
  ],
}

export function Abstraction() {
  const [abstract, setAbstract] = useState(false)
  const reduce = useReducedMotion()
  return (
    <Lab
      title="Real code does far more than touch the counter."
      footer={
        <label className="tla-switch">
          <input type="checkbox" checked={abstract} onChange={(e) => setAbstract(e.target.checked)} />
          <span>Keep only the steps that can change the answer</span>
        </label>
      }
    >
      <LayoutGroup>
        <div className="abs">
          {[1, 2].map((p) => (
            <div key={p} className="abs-lane">
              <Thread proc={p} />
              <motion.ol layout={!reduce} className="abs-steps">
                <AnimatePresence initial={false}>
                  {REAL[p]
                    .filter((s) => !abstract || s.kind)
                    .map((s) => (
                      <motion.li
                        layout={!reduce}
                        key={s.text}
                        className={s.kind ? `is-key t${p}` : 'is-noise'}
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.8 }}
                        transition={{ duration: reduce ? 0 : 0.3 }}
                      >
                        <code>{s.text}</code>
                      </motion.li>
                    ))}
                </AnimatePresence>
              </motion.ol>
            </div>
          ))}
        </div>
      </LayoutGroup>
      <p className="abs-note" aria-live="polite">
        {abstract
          ? 'Three steps per thread. This is the model: everything else is noise for the question “does the counter end at 2?”'
          : 'Logging, metrics, and permission checks matter in production, but none of them changes the final value of counter.'}
      </p>
    </Lab>
  )
}
