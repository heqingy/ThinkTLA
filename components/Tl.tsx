import { Children, type ReactNode } from 'react'

// ◇ and □ live in the Unicode "geometric shapes" block, which few text fonts
// cover. Browsers pick a fallback font for each one separately, so on most
// systems the two glyphs come from different fonts and have different stroke
// weights. Draw them instead: same stroke, same center, and bolder inside
// <strong>. The real character stays in the DOM (visually hidden) so copy,
// search, and screen readers still see "◇□".

type Kind = 'box' | 'diamond'

const CHAR: Record<Kind, string> = { box: '□', diamond: '◇' }

export function TlGlyph({ kind }: { kind: Kind }) {
  return (
    <span className={`tl-glyph tl-${kind}`}>
      {kind === 'box' ? (
        <svg viewBox="0 0 18 20" aria-hidden focusable="false">
          <rect x="2" y="3" width="14" height="14" />
        </svg>
      ) : (
        <svg viewBox="0 0 20 20" aria-hidden focusable="false">
          <path d="M10 1.2 L18.8 10 L10 18.8 L1.2 10 Z" />
        </svg>
      )}
      <span className="tl-char">{CHAR[kind]}</span>
    </span>
  )
}

/** Replace every ◇ and □ in a string with a drawn glyph. */
export function withGlyphs(text: string): ReactNode {
  if (!/[◇□]/.test(text)) return text
  return text.split(/([◇□])/).map((part, i) =>
    part === '◇' ? <TlGlyph key={i} kind="diamond" /> : part === '□' ? <TlGlyph key={i} kind="box" /> : part,
  )
}

/** Temporal-logic text, e.g. <Tl>◇□P</Tl>, with matched ◇ and □. */
export function Tl({ children }: { children: ReactNode }) {
  return <>{Children.map(children, (c) => (typeof c === 'string' ? withGlyphs(c) : c))}</>
}
