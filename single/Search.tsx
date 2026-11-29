import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import MiniSearch, { type SearchResult } from 'minisearch'
import index from 'virtual:search-index'
import { navigate, onNavigate, routeHref } from './links.ts'

// Full-text search over every page, entirely in the browser. The index is
// built from the MDX at build time and embedded in the file, so it works
// offline and from file://.

export type Section = {
  key: string
  page: string
  pageTitle: string
  heading: string
  id: string
  depth: number
  text: string
}

const SECTIONS = index as Section[]

function makeEngine() {
  const ms = new MiniSearch<Section>({
    idField: 'key',
    fields: ['heading', 'text', 'pageTitle'],
    storeFields: ['key'],
    searchOptions: { boost: { heading: 3, pageTitle: 1.5 }, prefix: true, fuzzy: 0.2 },
  })
  ms.addAll(SECTIONS)
  return ms
}

const BY_KEY = new Map(SECTIONS.map((s) => [s.key, s]))

/** A window of text around the first match, with every matched term marked. */
function snippet(text: string, terms: string[]): ReactNode[] {
  if (!text) return []
  const lower = text.toLowerCase()
  const hits = terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0)
  const at = hits.length ? Math.min(...hits) : 0
  const start = Math.max(0, at - 50)
  const end = Math.min(text.length, start + 150)
  const piece = (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')
  if (!terms.length) return [piece]
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
  return piece.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
}

export function Search() {
  const engine = useMemo(makeEngine, [])
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)

  const results: (SearchResult & { section: Section })[] = useMemo(() => {
    const query = q.trim()
    if (query.length < 2) return []
    let found = engine.search(query, { combineWith: 'AND' })
    if (!found.length) found = engine.search(query, { combineWith: 'OR' })
    return found.slice(0, 8).map((r) => ({ ...r, section: BY_KEY.get(r.id as string)! }))
  }, [engine, q])

  useEffect(() => setActive(0), [q])

  // "/" or Ctrl/Cmd+K focuses the box from anywhere on the page.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable], [role="application"]')
      if ((e.key === '/' && !typing) || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault()
        input.current?.focus()
        input.current?.select()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', away)
    return () => window.removeEventListener('pointerdown', away)
  }, [open])

  useEffect(() => {
    const stop = onNavigate(() => {
      setQ('')
      setOpen(false)
    })
    return () => {
      stop()
    }
  }, [])

  const go = (s: Section) => {
    navigate(routeHref(s.page, s.id))
    setQ('')
    setOpen(false)
    input.current?.blur()
  }

  const show = open && q.trim().length >= 2
  return (
    <div className="sf-search" ref={box}>
      <input
        ref={input}
        type="search"
        placeholder="Search"
        value={q}
        role="combobox"
        aria-expanded={show}
        aria-controls="sf-search-results"
        aria-activedescendant={show && results[active] ? `sf-r-${active}` : undefined}
        aria-label="Search the tutorial"
        onChange={(e) => {
          setQ(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((a) => Math.min(results.length - 1, a + 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => Math.max(0, a - 1))
          } else if (e.key === 'Enter' && results[active]) {
            e.preventDefault()
            go(results[active].section)
          } else if (e.key === 'Escape') {
            setOpen(false)
            input.current?.blur()
          }
        }}
      />
      <kbd className="sf-search-kbd" aria-hidden>
        /
      </kbd>
      {show && (
        <ul className="sf-results" id="sf-search-results" role="listbox">
          {results.length === 0 && <li className="sf-result-none">No results for “{q.trim()}”.</li>}
          {results.map((r, i) => (
            <li
              key={r.section.key}
              id={`sf-r-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'is-active' : ''}
              onPointerEnter={() => setActive(i)}
              onPointerDown={(e) => {
                e.preventDefault()
                go(r.section)
              }}
            >
              <span className="sf-result-where">
                {r.section.pageTitle}
                {r.section.depth > 1 && <> › {r.section.heading}</>}
              </span>
              <span className="sf-result-text">{snippet(r.section.text, r.terms)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The h2/h3 sections of one page, for its "On this page" list. */
export function sectionsOf(page: string) {
  return SECTIONS.filter((s) => s.page === page && s.depth > 1)
}
