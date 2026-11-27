// In the single file every page lives behind the URL fragment:
//   #/                       first page
//   #/counter/check          a page
//   #/counter/check:heading  a heading on that page

import { EMBEDDED_SPECS } from '../lib/specs-embedded.ts'

export type Route = { page: string; heading: string }

/** True if the fragment is one of ours (#/…). Anything else belongs to whatever opened the file. */
export function isRouteHash(hash: string) {
  return hash === '' || hash === '#' || hash.startsWith('#/')
}

/**
 * Some viewers that open HTML files put their own data in the fragment, such as
 * #{"parentUri":…}. Then the fragment isn't ours to use: switch pages in memory
 * and leave the viewer's fragment alone.
 */
export const HOST_OWNS_HASH = typeof location !== 'undefined' && !isRouteHash(location.hash)

const listeners = new Set<(r: Route) => void>()

export function onNavigate(fn: (r: Route) => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Go to a #/… route, through the URL when we own the fragment, in memory otherwise. */
export function navigate(href: string) {
  if (!HOST_OWNS_HASH) {
    try {
      if (location.hash === href) {
        // Same route again (e.g. the same search result): still scroll to it.
        listeners.forEach((fn) => fn(parseHash(href)))
      } else location.hash = href
      return
    } catch {
      // Some sandboxes refuse fragment changes; fall back to memory.
    }
  }
  listeners.forEach((fn) => fn(parseHash(href)))
}

export function parseHash(hash: string): Route {
  if (!isRouteHash(hash)) return { page: '', heading: '' }
  let h = hash.replace(/^#\/?/, '')
  try {
    h = decodeURIComponent(h)
  } catch {
    // A malformed escape: use it as written.
  }
  const i = h.indexOf(':')
  return i < 0 ? { page: h.replace(/\/$/, ''), heading: '' } : { page: h.slice(0, i).replace(/\/$/, ''), heading: h.slice(i + 1) }
}

export function routeHref(page: string, heading = '') {
  return `#/${page}${heading ? `:${heading}` : ''}`
}

/** The spec files offered for download, embedded at build time (once, in lib/specs-embedded.ts). */
export const SPECS: Record<string, string> = EMBEDDED_SPECS ?? {}

/**
 * Rewrite a link written for the Next.js site. Site paths become fragment
 * routes; /specs/* files become embedded downloads; anything else is left alone.
 */
export function rewriteHref(href: string | undefined): { href?: string; download?: string; external?: boolean } {
  if (!href) return {}
  if (/^[a-z]+:/i.test(href) || href.startsWith('//')) return { href, external: /^https?:|^\/\//.test(href) }
  if (href.startsWith('#')) return { href }
  const spec = href.match(/^\/specs\/(.+)$/)
  if (spec && SPECS[spec[1]] !== undefined) {
    return { href: `data:text/plain;charset=utf-8,${encodeURIComponent(SPECS[spec[1]])}`, download: spec[1] }
  }
  if (href.startsWith('/')) {
    const [path, heading = ''] = href.slice(1).split('#')
    return { href: routeHref(path.replace(/\/$/, ''), heading) }
  }
  return { href }
}
