import { FitFrame } from './fit.tsx'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

/** The frame every interactive widget sits in: a title bar with a full-screen button. */
export function Lab({
  title,
  children,
  footer,
  className,
}: {
  title?: ReactNode
  children: ReactNode
  footer?: ReactNode
  className?: string
}) {
  return (
    <FitFrame className={`tla-lab ${className ?? ''}`} header={title}>
      <div className="tla-lab-body">{children}</div>
      {footer && <footer className="tla-lab-footer">{footer}</footer>}
    </FitFrame>
  )
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'quiet' | 'thread'
  proc?: number
}

export function Button({ variant = 'quiet', proc, className, ...rest }: BtnProps) {
  return (
    <button
      type="button"
      className={`tla-btn is-${variant} ${proc ? `t${proc}` : ''} ${className ?? ''}`}
      {...rest}
    />
  )
}

export function Thread({ proc, children }: { proc: number; children?: ReactNode }) {
  return <span className={`tla-thread t${proc}`}>{children ?? `Thread ${proc}`}</span>
}

/** Render a TLA+ value the way TLC prints it. */
export function tlaValue(v: unknown): string {
  if (Array.isArray(v)) return `<<${v.map(tlaValue).join(', ')}>>`
  if (typeof v === 'string') return `"${v}"`
  return String(v)
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: { value: T; label: ReactNode }[]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div className="tla-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'is-on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
