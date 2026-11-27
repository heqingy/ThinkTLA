'use client'

import { useState, type ReactNode } from 'react'

/** A prediction to make before looking: the question, an optional hint, then the answer. */
export function Challenge({ question, hint, children }: { question: ReactNode; hint?: ReactNode; children: ReactNode }) {
  const [shown, setShown] = useState<'none' | 'hint' | 'answer'>('none')
  return (
    <aside className="chal" aria-label="Challenge">
      <p className="chal-q">
        <span className="chal-mark" aria-hidden>
          ?
        </span>
        {question}
      </p>
      {shown !== 'none' && hint && shown === 'hint' && <div className="chal-hint">{hint}</div>}
      {shown === 'answer' && <div className="chal-a">{children}</div>}
      <div className="chal-actions">
        {hint && shown === 'none' && (
          <button type="button" className="chal-btn" onClick={() => setShown('hint')}>
            Show a hint
          </button>
        )}
        {shown !== 'answer' ? (
          <button type="button" className="chal-btn" onClick={() => setShown('answer')}>
            Show the answer
          </button>
        ) : (
          <button type="button" className="chal-btn" onClick={() => setShown('none')}>
            Hide the answer
          </button>
        )}
      </div>
    </aside>
  )
}
