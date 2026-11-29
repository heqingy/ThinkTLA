// Builds the whole tutorial as one self-contained HTML file that opens from
// disk: dist-single/think-tla.html. Same content/ and components/ as the
// Next.js site; scripts, styles, fonts, spec files, and a search index are all
// inlined.
//
//   npm run build:single

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import mdx from '@mdx-js/rollup'
import react from '@vitejs/plugin-react'
import rehypeKatex from 'rehype-katex'
import rehypeSlug from 'rehype-slug'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkMdxFrontmatter from 'remark-mdx-frontmatter'
import remarkSmartypants from 'remark-smartypants'
import remarkHeadingId from './remark-heading-id.ts'
import { defineConfig, type Plugin } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { buildSearchIndex } from './search-index.ts'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

/** Serve the search index, built from the MDX sources, as a virtual module. */
function searchIndex(): Plugin {
  const id = 'virtual:search-index'
  return {
    name: 'search-index',
    resolveId: (source) => (source === id ? '\0' + id : null),
    load(loaded) {
      if (loaded !== '\0' + id) return null
      const { sections, files } = buildSearchIndex(resolve(root, 'content'))
      for (const f of files) this.addWatchFile(f)
      return `export default ${JSON.stringify(sections)}`
    },
  }
}

/** KaTeX ships every font as woff2, woff, and ttf. Browsers that run this page take woff2, so drop the rest. */
function katexWoff2Only(): Plugin {
  return {
    name: 'katex-woff2-only',
    enforce: 'pre',
    transform(code, file) {
      if (!file.includes('katex') || !file.split('?')[0].endsWith('.css')) return null
      return code.replace(/,url\([^)]*\.woff\) format\("woff"\),url\([^)]*\.ttf\) format\("truetype"\)/g, '')
    },
  }
}

export default defineConfig({
  root: here,
  base: './',
  // Nothing is fetched at runtime, so there is no public directory to copy.
  publicDir: false,
  resolve: {
    alias: {
      // The MDX pages import a few Nextra components; this build supplies its own.
      'nextra/components': resolve(here, 'nextra-shim.tsx'),
    },
  },
  plugins: [
    searchIndex(),
    katexWoff2Only(),
    {
      enforce: 'pre',
      ...mdx({
        remarkPlugins: [
          remarkFrontmatter,
          [remarkMdxFrontmatter, { name: 'frontmatter' }],
          remarkGfm,
          remarkMath,
          remarkHeadingId,
          remarkSmartypants,
        ],
        rehypePlugins: [rehypeSlug, rehypeKatex],
      }),
    },
    react({ include: /\.(mdx|tsx|ts)$/ }),
    viteSingleFile({ removeViteModuleLoader: true }),
  ],
  build: {
    outDir: resolve(root, 'dist-single'),
    emptyOutDir: true,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 10_000,
    rollupOptions: {
      input: resolve(here, 'think-tla.html'),
      onwarn(warning, warn) {
        // The shared components are marked 'use client' for Next.js; it means nothing here.
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE') return
        warn(warning)
      },
    },
  },
  define: {
    // The single file embeds its specs; it never fetches from a base path.
    'process.env.NEXT_PUBLIC_BASE_PATH': JSON.stringify(''),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
    __SPECS__: JSON.stringify(
      Object.fromEntries(
        readdirSync(resolve(root, 'public/specs')).map((f) => [
          f,
          readFileSync(resolve(root, 'public/specs', f), 'utf8'),
        ]),
      ),
    ),
  },
})
