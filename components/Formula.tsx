'use client'

import { useState, type ReactNode } from 'react'
import katex from 'katex'

/**
 * A TLA+ formula shown the way the Toolbox pretty-prints it, with a switch to
 * the ASCII you actually type.
 */
export function Formula({ tex, ascii, children }: { tex: string; ascii: string; children?: ReactNode }) {
  const [raw, setRaw] = useState(false)
  const html = katex.renderToString(tex, { displayMode: true, throwOnError: false })
  return (
    <figure className="formula">
      <div className="formula-row">
        {raw ? (
          <code className="formula-ascii">{ascii}</code>
        ) : (
          <div className="formula-tex" dangerouslySetInnerHTML={{ __html: html }} />
        )}
        <button type="button" className="formula-toggle" onClick={() => setRaw((r) => !r)} aria-pressed={raw}>
          {raw ? 'Show typeset' : 'Show ASCII'}
        </button>
      </div>
      {children && <figcaption>{children}</figcaption>}
    </figure>
  )
}
