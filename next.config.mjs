import nextra from 'nextra'

const withNextra = nextra({
  latex: true,
  defaultShowCopyCode: true,
  search: { codeblocks: false },
})

export default withNextra({
  reactStrictMode: true,
  // Static export: `npm run build` writes a self-contained site to out/.
  output: 'export',
  images: { unoptimized: true },
})
