import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { navItems, pageList, type PageInfo } from './routes.ts'
import { HOST_OWNS_HASH, movedHash, navigate, onNavigate, parseHash, rewriteHref, routeHref, type Route } from './links.ts'
import { Search, sectionsOf } from './Search.tsx'
import { TlGlyph } from '../components/Tl.tsx'
import { GitHubIcon, SOURCE_URL, SourceLink } from '../components/SourceLink.tsx'

import '@fontsource/fira-sans/latin-400.css'
import '@fontsource/fira-sans/latin-400-italic.css'
import '@fontsource/fira-sans/latin-500.css'
import '@fontsource/fira-sans/latin-600.css'
import '@fontsource/fira-sans/latin-700.css'
import '@fontsource/fira-code/latin-400.css'
import '@fontsource/fira-code/latin-500.css'
import '@fontsource/fira-code/latin-600.css'
import 'katex/dist/katex.min.css'
import '../styles/globals.css'
import '../styles/advanced/wire-transfer.css'
import '../styles/advanced/lossy-network.css'
import '../styles/advanced/stuck-transition.css'
import '../styles/advanced/split-brain-restart.css'
import '../styles/advanced/cdc-cache.css'
import '../styles/advanced/orphan-cleanup.css'
import '../styles/advanced/islanders.css'
import '../styles/advanced/agentic-development.css'
import '../styles/spec-files.css'
import '../styles/spec-diff.css'
import './single.css'

type MdxModule = { default: ComponentType<{ components?: Record<string, unknown> }>; frontmatter?: { title?: string } }

const modules = import.meta.glob<MdxModule>('../content/**/*.mdx', { eager: true })
const PAGES = pageList().map((p) => ({ ...p, mod: modules[`../content/${p.file}`] }))
const BY_ROUTE = new Map(PAGES.map((p) => [p.route, p]))
const NAV = navItems()

const PageContext = createContext('')

/** h2/h3 with a "#" link that copies cleanly, like the docs site. */
function heading(Tag: 'h2' | 'h3') {
  return function Heading({ id, children, ...rest }: { id?: string; children?: ReactNode }) {
    const page = useContext(PageContext)
    return (
      <Tag id={id} {...rest}>
        {children}
        {id && (
          <a className="sf-anchor" href={routeHref(page, id)} aria-label="Link to this section">
            #
          </a>
        )}
      </Tag>
    )
  }
}

const MDX_COMPONENTS = {
  a({ href, children, ...rest }: { href?: string; children?: ReactNode }) {
    // A link to a section of this page (#id) becomes this page's route with that heading.
    const page = useContext(PageContext)
    const link = href?.startsWith('#') && !href.startsWith('#/') ? { href: routeHref(page, href.slice(1)) } : rewriteHref(href)
    return (
      <a
        {...rest}
        href={link.href}
        download={link.download}
        {...(link.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      >
        {children}
      </a>
    )
  },
  h2: heading('h2'),
  h3: heading('h3'),
  table: ({ children }: { children?: ReactNode }) => (
    <div className="sf-table-wrap">
      <table>{children}</table>
    </div>
  ),
}

type Theme = 'system' | 'light' | 'dark'

function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return (localStorage.getItem('sf-theme') as Theme) || 'system'
    } catch {
      return 'system'
    }
  })
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && media.matches)
      document.documentElement.classList.toggle('dark', dark)
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
    }
    apply()
    media.addEventListener('change', apply)
    try {
      localStorage.setItem('sf-theme', theme)
    } catch {
      // Storage can be unavailable for files opened from disk; the theme still works for this visit.
    }
    return () => media.removeEventListener('change', apply)
  }, [theme])
  const next = () => setTheme((t) => (t === 'system' ? 'light' : t === 'light' ? 'dark' : 'system'))
  return [theme, next]
}

/** An old fragment (a moved page or section) becomes the new one in the address bar too. */
function fixMovedHash() {
  const now = HOST_OWNS_HASH ? null : movedHash(location.hash)
  if (now) history.replaceState(null, '', now)
}

function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash))
  useEffect(() => {
    fixMovedHash()
    const fromHash = () => {
      if (HOST_OWNS_HASH) return
      setRoute(parseHash(location.hash))
      fixMovedHash()
    }
    // A fresh object each time, so going to the same heading again still scrolls.
    const stop = onNavigate((r) => setRoute({ ...r }))
    // Route every #/… link through navigate(), so links work whoever owns the fragment.
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest?.('a[href^="#/"]')
      if (!a) return
      e.preventDefault()
      navigate(a.getAttribute('href')!)
    }
    window.addEventListener('hashchange', fromHash)
    document.addEventListener('click', click)
    return () => {
      stop()
      window.removeEventListener('hashchange', fromHash)
      document.removeEventListener('click', click)
    }
  }, [])
  return route
}

/** Which section of the page is at the top of the window, for the "On this page" highlight. */
function useActiveSection(ids: string[], page: string) {
  const [active, setActive] = useState('')
  useEffect(() => {
    let raf = 0
    const on = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        let cur = ''
        for (const id of ids) {
          const el = document.getElementById(id)
          if (el && el.getBoundingClientRect().top < 120) cur = id
        }
        setActive(cur)
      })
    }
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', on)
    }
  }, [ids, page])
  return active
}

function Sidebar({ current, onNavigate }: { current: string; onNavigate: () => void }) {
  const link = (p: PageInfo) => (
    <li key={p.route}>
      <a href={routeHref(p.route)} aria-current={p.route === current ? 'page' : undefined} onClick={onNavigate}>
        {p.label}
      </a>
    </li>
  )
  return (
    <nav className="sf-nav" aria-label="Chapters">
      <ul>
        {NAV.map((item, i) =>
          item.kind === 'page' ? (
            link(item.page)
          ) : item.kind === 'separator' ? (
            // A titled separator labels the group below it; an untitled one is a divider.
            item.title ? (
              <li key={`s${i}`} className="sf-nav-sep" role="presentation">
                {item.title}
              </li>
            ) : (
              <li key={`s${i}`} className="sf-nav-divider" role="separator" />
            )
          ) : (
            <li key={`f${i}`} className="sf-nav-group">
              <span className="sf-nav-group-label">{item.label}</span>
              <ul>{item.pages.map(link)}</ul>
            </li>
          ),
        )}
      </ul>
    </nav>
  )
}

function App() {
  const route = useRoute()
  const [theme, cycleTheme] = useTheme()
  const [menu, setMenu] = useState(false)
  const page = BY_ROUTE.get(route.page)
  const at = page ? PAGES.indexOf(page) : -1
  const prev = at > 0 ? PAGES[at - 1] : null
  const next = at >= 0 && at < PAGES.length - 1 ? PAGES[at + 1] : null
  const toc = useMemo(() => (page ? sectionsOf(page.route) : []), [page])
  const tocIds = useMemo(() => toc.map((s) => s.id), [toc])
  const active = useActiveSection(tocIds, route.page)

  useEffect(() => {
    document.title = page
      ? page.route === ''
        ? 'Think TLA+: an interactive TLA+ tutorial for software engineers in the age of AI agents'
        : `${page.mod?.frontmatter?.title ?? page.label} – Think TLA+`
      : 'Think TLA+'
  }, [page])

  // Scroll to the heading in the URL, or to the top when the page changes.
  useLayoutEffect(() => {
    if (!route.heading) {
      window.scrollTo(0, 0)
      return
    }
    const el = document.getElementById(route.heading)
    if (!el) return
    el.scrollIntoView({ block: 'start' })
    el.classList.remove('sf-flash')
    void el.getBoundingClientRect()
    el.classList.add('sf-flash')
  }, [route])

  const Content = page?.mod?.default
  return (
    <PageContext.Provider value={route.page}>
      <a className="sf-skip" href={`${routeHref(route.page)}`} onClick={(e) => {
        e.preventDefault()
        document.querySelector<HTMLElement>('article')?.focus()
      }}>
        Skip to content
      </a>
      <header className="sf-bar">
        <button type="button" className="sf-menu-btn" aria-label="Chapters" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
          <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
            <path d="M3 5h14M3 10h14M3 15h14" />
          </svg>
        </button>
        <a className="site-logo" href="#/">
          <span className="site-logo-glyph" aria-hidden>
            <TlGlyph kind="diamond" />
            <TlGlyph kind="box" />
          </span>
          Think TLA+
          <span className="site-logo-tag">An interactive TLA+ tutorial for software engineers in the age of AI agents</span>
        </a>
        <span className="sf-bar-grow" />
        <Search />
        <a className="sf-source" href={SOURCE_URL} target="_blank" rel="noopener noreferrer" aria-label="Source code on GitHub" title="Source code on GitHub">
          <GitHubIcon size={17} />
        </a>
        <button type="button" className="sf-theme" onClick={cycleTheme} aria-label={`Theme: ${theme}. Change theme.`} title={`Theme: ${theme}`}>
          {theme === 'light' ? '☀' : theme === 'dark' ? '☾' : '◐'}
        </button>
      </header>
      <div className={`sf-layout ${menu ? 'is-menu' : ''}`}>
        <aside className="sf-side">
          <Sidebar current={route.page} onNavigate={() => setMenu(false)} />
        </aside>
        <main className="sf-main">
          <article key={route.page} tabIndex={-1}>
            {Content ? (
              <Content components={MDX_COMPONENTS} />
            ) : (
              <>
                <h1>Page not found</h1>
                <p>
                  There is no page at <code>{route.page}</code>. <a href="#/">Go to the first page</a>.
                </p>
              </>
            )}
          </article>
          {(prev || next) && (
            <nav className="sf-pager" aria-label="Previous and next">
              {prev ? (
                <a href={routeHref(prev.route)} className="is-prev">
                  <span>Previous</span>
                  {prev.label}
                </a>
              ) : (
                <span />
              )}
              {next && (
                <a href={routeHref(next.route)} className="is-next">
                  <span>Next</span>
                  {next.label}
                </a>
              )}
            </nav>
          )}
          <footer className="sf-footer">
            By <a href="https://www.linkedin.com/in/heqing-ya" target="_blank" rel="noopener noreferrer">Heqing Ya</a>, using <a href="https://www.databricks.com/blog/introducing-omnigent-meta-harness-combine-control-and-share-your-agents" target="_blank" rel="noopener noreferrer">Omnigent</a>{' '}
            and <a href="https://www.databricks.com/product/artificial-intelligence/unity-gateway" target="_blank" rel="noopener noreferrer">Databricks Unity Gateway</a>.{' '}
            <SourceLink newTab />
          </footer>
        </main>
        {toc.length > 0 && (
          <aside className="sf-toc" aria-label="On this page">
            <span className="sf-toc-title">On this page</span>
            <ul>
              {toc.map((s) => (
                <li key={s.key} className={`d${s.depth} ${active === s.id ? 'is-active' : ''}`}>
                  <a href={routeHref(s.page, s.id)}>{s.heading}</a>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </PageContext.Provider>
  )
}

declare const __BUILD_DATE__: string

createRoot(document.getElementById('root')!).render(<App />)
