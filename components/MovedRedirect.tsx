'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { movedTo } from '../lib/moved.ts'

// Old links to a section that moved to another page (say /next#advanced-examples, now /advanced)
// land on the new page. Retired pages have static stubs instead (scripts/redirect-stubs.mjs). Each
// page that lost a section also links to where it went, for readers without scripts.

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

export function MovedRedirect() {
  const pathname = usePathname()
  useEffect(() => {
    const go = () => {
      let path = location.pathname
      if (BASE && path.startsWith(BASE)) path = path.slice(BASE.length)
      const to = movedTo(path, location.hash)
      if (to !== null) location.replace(`${BASE}/${to}`)
    }
    go()
    window.addEventListener('hashchange', go)
    return () => window.removeEventListener('hashchange', go)
  }, [pathname])
  return null
}
