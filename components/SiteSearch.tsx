'use client'

import { usePathname } from 'next/navigation'
import { Search } from 'nextra/components'

/** Remount Search on route changes so previous queries don't linger across pages. */
export function SiteSearch() {
  const pathname = usePathname()
  return <Search key={pathname} />
}
