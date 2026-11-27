// Stand-ins for the three Nextra components the pages use, so the same MDX
// renders in the single-file build. Styled in single.css.

import type { ReactNode } from 'react'
import { rewriteHref } from './links.ts'

const ICONS: Record<string, string> = { default: '💡', info: 'ℹ', warning: '⚠', error: '⛔', important: '❗' }

export function Callout({ type = 'default', emoji, children }: { type?: string; emoji?: ReactNode; children: ReactNode }) {
  return (
    <div className={`sf-callout is-${type}`} role="note">
      <span className="sf-callout-icon" aria-hidden>
        {emoji ?? ICONS[type] ?? ICONS.default}
      </span>
      <div className="sf-callout-body">{children}</div>
    </div>
  )
}

function Card({ title, href, children }: { title: ReactNode; href: string; icon?: ReactNode; children?: ReactNode }) {
  const link = rewriteHref(href)
  return (
    <a className="sf-card" href={link.href} download={link.download}>
      <span className="sf-card-title">{title}</span>
      {children}
      <span className="sf-card-arrow" aria-hidden>
        →
      </span>
    </a>
  )
}

export function Cards({ num = 3, children }: { num?: number; children: ReactNode }) {
  return (
    <div className="sf-cards" style={{ ['--sf-cols' as string]: num }}>
      {children}
    </div>
  )
}
Cards.Card = Card

export function Steps({ children }: { children: ReactNode }) {
  return <div className="sf-steps">{children}</div>
}
