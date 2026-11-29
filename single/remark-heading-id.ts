// `## Tools beyond TLC [#tools]` gives the heading the id "tools", as Nextra's custom heading ids
// do on the site. rehype-slug leaves headings that already have an id alone.

type Heading = { type: string; children?: { type: string; value?: string }[]; data?: { hProperties?: Record<string, unknown> } }

const CUSTOM_ID = /\s*\[#([^\]]+?)]\s*$/

/** The custom id at the end of a heading's text, and the text without it. */
export function customHeadingId(text: string): { id: string; text: string } | null {
  const m = text.match(CUSTOM_ID)
  return m ? { id: m[1], text: text.slice(0, m.index) } : null
}

function visit(node: Heading) {
  if (node.type === 'heading') {
    const last = node.children?.at(-1)
    if (last?.type === 'text' && last.value) {
      const found = customHeadingId(last.value)
      if (found) {
        last.value = found.text
        node.data ??= {}
        node.data.hProperties = { ...node.data.hProperties, id: found.id }
      }
    }
  }
  for (const c of (node.children ?? []) as Heading[]) visit(c)
}

export default function remarkHeadingId() {
  return (tree: Heading) => visit(tree)
}
