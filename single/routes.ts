// The page order and sidebar labels, read from the same _meta files that
// drive the Next.js site's sidebar.

import advancedMeta from '../content/advanced/_meta.ts'
import counterMeta from '../content/counter/_meta.ts'
import rootMeta from '../content/_meta.ts'

export type PageInfo = {
  /** "" for the first page, then "what", "counter/model", … */
  route: string
  label: string
  /** Sidebar group this page belongs to, if any. */
  group?: string
  /** A separator heading inside the group, from a `{ type: 'separator' }` entry in _meta. */
  section?: string
  /** MDX file, relative to content/. */
  file: string
}

type MetaEntry = string | { type: 'separator'; title: string }

const folders = { counter: counterMeta, advanced: advancedMeta } as Record<string, Record<string, MetaEntry>>

export function pageList(): PageInfo[] {
  const out: PageInfo[] = []
  for (const [key, label] of Object.entries(rootMeta as Record<string, string>)) {
    const folder = folders[key]
    if (folder) {
      let section: string | undefined
      for (const [child, entry] of Object.entries(folder)) {
        // A separator starts a titled section of the group, as in Nextra's sidebar; it isn't a page.
        if (typeof entry !== 'string') {
          section = entry.title
          continue
        }
        // A folder's index page lives at the folder's own route, as in Nextra.
        out.push(
          child === 'index'
            ? { route: key, label: entry, group: label, file: `${key}/index.mdx` }
            : { route: `${key}/${child}`, label: entry, group: label, section, file: `${key}/${child}.mdx` },
        )
      }
    } else if (key === 'index') {
      out.push({ route: '', label, file: 'index.mdx' })
    } else {
      out.push({ route: key, label, file: `${key}.mdx` })
    }
  }
  return out
}
