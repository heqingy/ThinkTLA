// Pages and sections that moved when the site was reorganized, and where they went. Three things
// read this table, so old links keep working everywhere:
//   scripts/redirect-stubs.mjs    a static stub page at each retired URL (the site has no server)
//   components/MovedRedirect.tsx  moved sections of pages that still exist (client-side)
//   single/links.ts               the same aliases in the single file's hash router
// Routes have no leading slash; "" is the first page.

/** Retired page routes, and their new routes. Every other page kept its URL. */
export const MOVED_PAGES: Record<string, string> = {
  'advanced/wire-transfer': 'wire-transfer',
  'advanced/agentic-development': 'agentic',
  'counter/run-tlc': 'run-tlc',
}

/** Moved sections: "route#id" to "route" or "route#id". These win over MOVED_PAGES. */
export const MOVED_SECTIONS: Record<string, string> = {
  'counter/run-tlc#beyond-tlc': 'next#tools',
  'next#advanced-examples': 'advanced',
  'advanced#tla-practice': 'agentic',
  'advanced#coming-chapters': 'next#coming-chapters',
  '#about-me': 'acknowledgements#about-the-author',
  // The agentic page's sections before it was restructured.
  'advanced/agentic-development#keep-the-decisions': 'agentic#seven-stages-each-with-a-gate',
  'advanced/agentic-development#make-the-reviewer-show-a-failure': 'agentic#what-the-run-showed',
  'advanced/agentic-development#run-it-yourself': 'agentic#reproduce-it-then-apply-it-to-your-project',
  'advanced/agentic-development#what-the-evidence-covers': 'agentic#what-each-gate-establishes',
}

/**
 * Where an old route and fragment live now, as "route" or "route#id", or null if they didn't move.
 * A moved section wins; otherwise a moved page keeps its fragment.
 */
export function movedTo(route: string, hash = ''): string | null {
  const r = route.replace(/^\/+|\/+$/g, '').replace(/\.html$/, '')
  const h = decodeURIComponentSafe(hash.replace(/^#/, ''))
  const section = h ? MOVED_SECTIONS[`${r}#${h}`] : undefined
  if (section !== undefined) return section
  const page = MOVED_PAGES[r]
  if (page !== undefined) return h ? `${page}#${h}` : page
  return null
}

function decodeURIComponentSafe(s: string) {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}
