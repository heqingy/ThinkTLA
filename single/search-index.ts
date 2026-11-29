// Build-time search index for the single-file build: one entry per h2/h3
// section of every page, with the section's plain text.
//
// Heading ids must match the ones rehype-slug puts on the rendered page, so
// this parses the MDX with the same remark plugins, then slugs every heading
// in document order with a fresh GitHub slugger per page, as rehype-slug does.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import GithubSlugger from 'github-slugger'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkMdx from 'remark-mdx'
import remarkParse from 'remark-parse'
import remarkSmartypants from 'remark-smartypants'
import { unified } from 'unified'
import { pageList } from './routes.ts'
import { customHeadingId } from './remark-heading-id.ts'

export type Section = {
  /** Unique: `${page}:${id}`. */
  key: string
  /** Route of the page, e.g. "counter/check" ("" for the first page). */
  page: string
  pageTitle: string
  heading: string
  /** Heading id on the page ("" for the text above the first h2). */
  id: string
  depth: number
  text: string
}

type Node = {
  type: string
  value?: string
  depth?: number
  children?: Node[]
  attributes?: { type: string; name?: string; value?: unknown }[]
}

/** JSX props whose text readers see, so they're worth finding: <Challenge question=…>, <Cards.Card title=…>. */
const TEXT_PROPS = new Set(['question', 'hint', 'title', 'summary', 'caption'])

const processor = unified()
  .use(remarkParse)
  .use(remarkMdx)
  .use(remarkFrontmatter)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkSmartypants)

function propText(node: Node): string[] {
  return (node.attributes ?? [])
    .filter((a) => a.type === 'mdxJsxAttribute' && a.name && TEXT_PROPS.has(a.name) && typeof a.value === 'string')
    .map((a) => a.value as string)
}

/** Text of phrasing content, the way it reads on the page. */
function inline(node: Node): string {
  switch (node.type) {
    case 'text':
    case 'inlineCode':
      return node.value ?? ''
    case 'inlineMath':
    case 'mdxTextExpression':
    case 'html':
      return ''
    case 'break':
      return ' '
    case 'mdxJsxTextElement':
      return [...propText(node), ...(node.children ?? []).map(inline)].join(' ')
    default:
      return (node.children ?? []).map(inline).join('')
  }
}

const PHRASING = new Set(['text', 'inlineCode', 'emphasis', 'strong', 'delete', 'link', 'mdxJsxTextElement'])

export function buildSearchIndex(contentDir: string) {
  const sections: Section[] = []
  const files: string[] = []

  for (const { route, label, file } of pageList()) {
    const path = join(contentDir, file)
    files.push(path)
    const tree = processor.runSync(processor.parse(readFileSync(path, 'utf8'))) as Node
    const slugger = new GithubSlugger()
    let cur: Section = { key: `${route}:`, page: route, pageTitle: label, heading: label, id: '', depth: 1, text: '' }
    const parts: string[] = []
    const flush = () => {
      cur.text = parts.join(' ').replace(/\s+/g, ' ').trim()
      parts.length = 0
      if (cur.text || cur.id) sections.push(cur)
    }

    const block = (node: Node) => {
      switch (node.type) {
        case 'yaml':
        case 'mdxjsEsm':
        case 'mdxFlowExpression':
        case 'code':
        case 'math':
        case 'html':
          return
        case 'heading': {
          // A custom id ([#id] at the end) wins, and doesn't take a slug, as with rehype-slug.
          const custom = customHeadingId(inline(node))
          const text = custom ? custom.text : inline(node)
          const id = custom ? custom.id : slugger.slug(text)
          if (node.depth === 2 || node.depth === 3) {
            flush()
            cur = { key: `${route}:${id}`, page: route, pageTitle: label, heading: text, id, depth: node.depth, text: '' }
          } else if (node.depth === 1) {
            // The page's own title: the top section scrolls to it.
            cur.id = id
            cur.key = `${route}:${id}`
            parts.push(text)
          } else parts.push(text)
          return
        }
        case 'paragraph':
        case 'tableCell':
          parts.push(inline(node))
          return
        case 'mdxJsxFlowElement':
          parts.push(...propText(node))
          for (const c of node.children ?? []) block(c)
          return
        default:
          if (PHRASING.has(node.type)) parts.push(inline(node))
          else for (const c of node.children ?? []) block(c)
      }
    }
    block(tree)
    flush()
  }
  return { sections, files }
}
