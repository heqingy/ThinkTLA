// The page order and the sidebar, read from the same _meta files that drive the Next.js site's
// sidebar: pages, folders (one level), and separators (a title is a group label; no title is a
// divider that ends the group above it).

import rootMeta from '../content/_meta.ts'
import advancedMeta from '../content/advanced/_meta.ts'
import counterMeta from '../content/counter/_meta.ts'

export type PageInfo = {
  /** "" for the first page, then "what", "counter/model", … */
  route: string
  label: string
  /** The sidebar folder this page is in, if any. */
  folder?: string
  /** MDX file, relative to content/. */
  file: string
}

export type NavItem =
  | { kind: 'page'; page: PageInfo }
  | { kind: 'separator'; title?: string }
  | { kind: 'folder'; label: string; pages: PageInfo[] }

type MetaEntry = string | { type: 'separator'; title?: string }

const FOLDERS = { counter: counterMeta, advanced: advancedMeta } as Record<string, Record<string, MetaEntry>>

export function navItems(): NavItem[] {
  const out: NavItem[] = []
  for (const [key, entry] of Object.entries(rootMeta as Record<string, MetaEntry>)) {
    if (typeof entry !== 'string') {
      out.push({ kind: 'separator', title: entry.title })
      continue
    }
    const folder = FOLDERS[key]
    if (!folder) {
      out.push({ kind: 'page', page: key === 'index' ? { route: '', label: entry, file: 'index.mdx' } : { route: key, label: entry, file: `${key}.mdx` } })
      continue
    }
    const pages: PageInfo[] = []
    for (const [child, label] of Object.entries(folder)) {
      if (typeof label !== 'string') continue
      // A folder's index page lives at the folder's own route, as in Nextra.
      pages.push(
        child === 'index'
          ? { route: key, label, folder: entry, file: `${key}/index.mdx` }
          : { route: `${key}/${child}`, label, folder: entry, file: `${key}/${child}.mdx` },
      )
    }
    out.push({ kind: 'folder', label: entry, pages })
  }
  return out
}

/** Every page, in sidebar order: the order of the previous and next links. */
export function pageList(): PageInfo[] {
  return navItems().flatMap((i) => (i.kind === 'page' ? [i.page] : i.kind === 'folder' ? i.pages : []))
}
