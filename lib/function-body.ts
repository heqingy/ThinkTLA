/**
 * The body of the function that starts at `line`: up to the next function definition at the
 * same or a lower indent (Python `def`, Go `func`, Rust `fn`), at most 80 lines.
 */
export function functionBody(text: string, line: number): string {
  const lines = text.split('\n')
  const first = lines[line - 1] ?? ''
  const indent = first.length - first.trimStart().length
  const out = [first]
  for (let i = line; i < lines.length && out.length < 80; i++) {
    const l = lines[i]
    const ind = l.length - l.trimStart().length
    if (l.trim() && ind <= indent && /^(\s*)(async\s+)?(def|func|fn|pub\s+fn|pub\(crate\)\s+fn|impl|class)\b/.test(l)) break
    out.push(l)
  }
  return out.join('\n')
}

/** The 1-based [first, last] lines of the function that starts at `line`, without trailing blank lines. */
export function functionRange(text: string, line: number): [number, number] {
  const body = functionBody(text, line).replace(/\s+$/, '')
  return [line, line + body.split('\n').length - 1]
}
