import nextra from 'nextra'

const withNextra = nextra({
  latex: true,
  defaultShowCopyCode: true,
  search: { codeblocks: false },
})

// GitHub Pages serves a project site under /<repo>/; the publish workflow passes that prefix in
// PAGES_BASE_PATH (empty for a custom domain, and for local builds).
const basePath = process.env.PAGES_BASE_PATH || ''

export default withNextra({
  reactStrictMode: true,
  // Static export: `npm run build` writes a self-contained site to out/.
  output: 'export',
  images: { unoptimized: true },
  basePath,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
})
