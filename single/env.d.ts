/// <reference types="vite/client" />

declare module 'virtual:search-index' {
  const sections: import('./search-index.ts').Section[]
  export default sections
}

declare module '*.mdx' {
  import type { ComponentType } from 'react'
  const Content: ComponentType<{ components?: Record<string, unknown> }>
  export default Content
  export const frontmatter: { title?: string; description?: string }
}
