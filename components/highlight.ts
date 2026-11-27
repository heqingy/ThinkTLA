// Light, dependency-free syntax highlighting for every code block, the file
// viewer, and the diffs. TLA+/PlusCal has its own tokenizer (Shiki has no
// grammar for it); the other languages share one small scanner with a
// per-language table. Classes are the existing .tk-* ones in globals.css, plus
// .tk-type, .tk-heading and .tk-strong.
//
//   highlightLines(lines, 'go')   // tokens per line, with block comments and
//                                 // multi-line strings carried across lines
//   highlightLine(line, 'sql')    // one line on its own (diffs)
//   langOf('variants/x/main.go')  // 'go'

export type Tok = { t: string; c?: string }

export type Lang =
  | 'tla'
  | 'cfg'
  | 'go'
  | 'python'
  | 'rust'
  | 'proto'
  | 'json'
  | 'sql'
  | 'markdown'
  | 'shell'
  | 'toml'
  | 'gomod'
  | 'text'

// ---------- TLA+ / PlusCal (unchanged from the original Code.tsx) ----------

const KEYWORDS = new Set([
  'variables', 'variable', 'define', 'end', 'process', 'begin', 'fair', 'while',
  'do', 'if', 'then', 'else', 'elsif', 'await', 'with', 'either', 'or', 'assert',
  'skip', 'goto', 'call', 'return', 'procedure', 'macro', 'algorithm',
  'EXTENDS', 'CONSTANT', 'CONSTANTS', 'VARIABLE', 'VARIABLES', 'MODULE', 'IF',
  'THEN', 'ELSE', 'LET', 'IN', 'CHOOSE', 'EXCEPT', 'UNCHANGED', 'DOMAIN',
  'ENABLED', 'SUBSET', 'UNION', 'CASE', 'OTHER', 'INSTANCE', 'WITH', 'SF_vars',
  'WF_vars',
  // pseudo code
  'function', 'spawn', 'threads', 'for', 'in', 'test', 'start', 'wait',
  // C++
  'bool', 'int', 'struct', 'explicit',
])
const CONSTANTS = new Set(['self', 'TRUE', 'FALSE', 'N', 'Done'])

const RE = new RegExp(
  [
    String.raw`(?<comment>\\\*.*$|\(\*.*?\*\)|\(\*.*$|^.*\*\)|(?<=^|\s)\/\/.*$|^\s*#\s.*$)`,
    String.raw`(?<label>^\s*[A-Za-z_]\w*:\+?(?!=))`,
    String.raw`(?<string>"[^"]*")`,
    String.raw`(?<op>:=|==|\\in|\\notin|\\A|\\E|\|->|<>|\[\]|/\\|\\/|=>|~>|\.\.|<<|>>|/=|>=|<=|'|\|\||[=+\-<>~])`,
    String.raw`(?<num>\b\d+\b)`,
    String.raw`(?<word>[A-Za-z_]\w*)`,
  ].join('|'),
  'g',
)

/** One line of TLA+, PlusCal, or the tutorial's pseudo code. */
export function tokenize(line: string): Tok[] {
  const out: Tok[] = []
  let last = 0
  for (const m of line.matchAll(RE)) {
    const i = m.index ?? 0
    if (i > last) out.push({ t: line.slice(last, i) })
    const g = m.groups ?? {}
    const text = m[0]
    if (g.comment) out.push({ t: text, c: 'tk-comment' })
    else if (g.label) {
      const lead = text.match(/^\s*/)?.[0] ?? ''
      if (lead) out.push({ t: lead })
      out.push({ t: text.slice(lead.length), c: 'tk-label' })
    } else if (g.string) out.push({ t: text, c: 'tk-string' })
    else if (g.op) out.push({ t: text, c: 'tk-op' })
    else if (g.num) out.push({ t: text, c: 'tk-num' })
    else if (KEYWORDS.has(text)) out.push({ t: text, c: 'tk-kw' })
    else if (CONSTANTS.has(text)) out.push({ t: text, c: 'tk-const' })
    else out.push({ t: text, c: 'tk-id' })
    last = i + text.length
  }
  if (last < line.length) out.push({ t: line.slice(last) })
  return out
}

// A TLC .cfg file: TLA+ tokens, with the config's own keywords.
const CFG_KEYWORDS = new Set([
  'INIT', 'NEXT', 'SPECIFICATION', 'INVARIANT', 'INVARIANTS', 'PROPERTY', 'PROPERTIES', 'CONSTANT',
  'CONSTANTS', 'CONSTRAINT', 'CONSTRAINTS', 'ACTION_CONSTRAINT', 'ACTION_CONSTRAINTS', 'SYMMETRY',
  'VIEW', 'ALIAS', 'CHECK_DEADLOCK', 'POSTCONDITION',
])

function cfgLine(line: string): Tok[] {
  return tokenize(line).map((tk) => (tk.c === 'tk-id' && CFG_KEYWORDS.has(tk.t) ? { ...tk, c: 'tk-kw' } : tk))
}

// ---------- Everything else: one scanner, one table per language ----------

type Str = { open: string; close: string; multi?: boolean; escape?: boolean }

type Spec = {
  kw: Set<string>
  types?: Set<string>
  consts?: Set<string>
  /** Match keywords ignoring case (SQL). */
  nocase?: boolean
  line?: string[]
  /** A line comment starts only at the start of a line or after a space (shell's `#`). */
  lineAfterSpace?: boolean
  block?: [string, string]
  strings?: Str[]
  /** Language-specific tokens tried before words: decorators, macros, lifetimes. Return its length. */
  extra?: (line: string, i: number) => { n: number; c: string } | null
}

/** What carries over to the next line: an open block comment or an open string. */
type State = { comment?: string; str?: Str } | null

const set = (s: string) => new Set(s.split(/\s+/).filter(Boolean))

const SPECS: Partial<Record<Lang, Spec>> = {
  go: {
    kw: set(`break case chan const continue default defer else fallthrough for func go goto if import
      interface map package range return select struct switch type var`),
    types: set(`bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string
      uint uint8 uint16 uint32 uint64 uintptr any`),
    consts: set('true false nil iota'),
    line: ['//'],
    block: ['/*', '*/'],
    strings: [
      { open: '`', close: '`', multi: true },
      { open: '"', close: '"', escape: true },
      { open: "'", close: "'", escape: true },
    ],
  },
  python: {
    kw: set(`and as assert async await break class continue def del elif else except finally for from global
      if import in is lambda nonlocal not or pass raise return try while with yield match case`),
    types: set('int str float bool bytes dict list set tuple object Exception'),
    consts: set('True False None self cls'),
    line: ['#'],
    strings: [
      { open: '"""', close: '"""', multi: true, escape: true },
      { open: "'''", close: "'''", multi: true, escape: true },
      { open: '"', close: '"', escape: true },
      { open: "'", close: "'", escape: true },
    ],
    extra: (line, i) => {
      // @decorator at the start of a line
      if (line[i] === '@' && /^\s*$/.test(line.slice(0, i))) {
        const m = /^@[\w.]+/.exec(line.slice(i))
        if (m) return { n: m[0].length, c: 'tk-label' }
      }
      // f"…", b'…', r"…" prefixes: color the prefix like the string
      if (/[fbrFBR]/.test(line[i]) && /["']/.test(line[i + 1] ?? '') && !/\w/.test(line[i - 1] ?? '')) return { n: 1, c: 'tk-string' }
      return null
    },
  },
  rust: {
    kw: set(`as async await break const continue crate dyn else enum extern fn for if impl in let loop match
      mod move mut pub ref return static struct super trait type unsafe use where while`),
    types: set(`bool char str u8 u16 u32 u64 u128 usize i8 i16 i32 i64 i128 isize f32 f64 String Vec Option
      Result Box Self Arc Mutex HashMap`),
    consts: set('true false None Some Ok Err self'),
    line: ['//'],
    block: ['/*', '*/'],
    strings: [
      { open: 'r#"', close: '"#', multi: true },
      { open: 'b"', close: '"', escape: true, multi: true },
      { open: '"', close: '"', escape: true, multi: true },
    ],
    extra: (line, i) => {
      const rest = line.slice(i)
      // #[attribute] and #![attribute]
      if (rest.startsWith('#[') || rest.startsWith('#![')) {
        const end = rest.indexOf(']')
        return { n: end < 0 ? rest.length : end + 1, c: 'tk-label' }
      }
      // 'c' or '\n' is a char; 'a on its own is a lifetime
      const ch = /^'(?:\\.|[^\\'])'/.exec(rest)
      if (ch) return { n: ch[0].length, c: 'tk-string' }
      const life = /^'[A-Za-z_]\w*/.exec(rest)
      if (life) return { n: life[0].length, c: 'tk-label' }
      // macro!
      const mac = /^[A-Za-z_]\w*!/.exec(rest)
      if (mac && !/\w/.test(line[i - 1] ?? '')) return { n: mac[0].length, c: 'tk-label' }
      return null
    },
  },
  proto: {
    kw: set(`syntax package import option message enum service rpc returns stream repeated optional required
      oneof map reserved extend`),
    types: set(`double float int32 int64 uint32 uint64 sint32 sint64 fixed32 fixed64 sfixed32 sfixed64 bool
      string bytes`),
    consts: set('true false'),
    line: ['//'],
    block: ['/*', '*/'],
    strings: [
      { open: '"', close: '"', escape: true },
      { open: "'", close: "'", escape: true },
    ],
  },
  sql: {
    kw: set(`select from where insert into values update set delete create table index if not exists primary
      key references begin immediate commit rollback transaction and or as on join left inner order by
      group limit returning default unique check null is drop alter add constraint integer text real blob
      pragma with case when then else end`),
    nocase: true,
    line: ['--'],
    block: ['/*', '*/'],
    strings: [{ open: "'", close: "'" }],
  },
  shell: {
    kw: set('if then else elif fi for while do done case esac in function export local return set cd'),
    line: ['#'],
    lineAfterSpace: true,
    strings: [
      { open: '"', close: '"', escape: true },
      { open: "'", close: "'" },
    ],
    extra: (line, i) => {
      const rest = line.slice(i)
      const v = /^\$\{[^}]*\}|^\$[A-Za-z_]\w*|^\$[0-9@#?*]/.exec(rest)
      if (v) return { n: v[0].length, c: 'tk-const' }
      // flags: -x, --name (after a space)
      const f = /^--?[A-Za-z][\w-]*/.exec(rest)
      if (f && /\s/.test(line[i - 1] ?? ' ')) return { n: f[0].length, c: 'tk-label' }
      return null
    },
  },
  gomod: {
    kw: set('module go require replace exclude retract toolchain'),
    line: ['//'],
    strings: [{ open: '"', close: '"', escape: true }],
  },
}

const NUM = /^(?:0[xX][0-9a-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)/
const WORD = /^[A-Za-z_][A-Za-z0-9_]*/

/** Scan from `i` for the end of a string, honoring backslash escapes. Returns the index after the close, or -1. */
function closeAt(line: string, i: number, s: Str): number {
  for (let k = i; k < line.length; k++) {
    if (s.escape && line[k] === '\\') {
      k++
      continue
    }
    if (line.startsWith(s.close, k)) return k + s.close.length
  }
  return -1
}

function scan(line: string, spec: Spec, state: State): { toks: Tok[]; state: State } {
  const toks: Tok[] = []
  let plain = ''
  const flush = () => {
    if (plain) toks.push({ t: plain })
    plain = ''
  }
  const push = (t: string, c?: string) => {
    flush()
    toks.push(c ? { t, c } : { t })
  }
  let i = 0
  let st: State = state
  // Finish what the previous line left open.
  if (st?.comment) {
    const end = line.indexOf(st.comment)
    if (end < 0) return { toks: line ? [{ t: line, c: 'tk-comment' }] : [], state: st }
    push(line.slice(0, end + st.comment.length), 'tk-comment')
    i = end + st.comment.length
    st = null
  } else if (st?.str) {
    const end = closeAt(line, 0, st.str)
    if (end < 0) return { toks: line ? [{ t: line, c: 'tk-string' }] : [], state: st }
    push(line.slice(0, end), 'tk-string')
    i = end
    st = null
  }
  outer: while (i < line.length) {
    for (const lc of spec.line ?? []) {
      if (line.startsWith(lc, i) && (!spec.lineAfterSpace || i === 0 || /\s/.test(line[i - 1]))) {
        push(line.slice(i), 'tk-comment')
        break outer
      }
    }
    if (spec.block && line.startsWith(spec.block[0], i)) {
      const end = line.indexOf(spec.block[1], i + spec.block[0].length)
      if (end < 0) {
        push(line.slice(i), 'tk-comment')
        st = { comment: spec.block[1] }
        break
      }
      push(line.slice(i, end + spec.block[1].length), 'tk-comment')
      i = end + spec.block[1].length
      continue
    }
    for (const s of spec.strings ?? []) {
      if (!line.startsWith(s.open, i)) continue
      const end = closeAt(line, i + s.open.length, s)
      if (end < 0) {
        push(line.slice(i), 'tk-string')
        if (s.multi) st = { str: s }
        break outer
      }
      push(line.slice(i, end), 'tk-string')
      i = end
      continue outer
    }
    const x = spec.extra?.(line, i)
    if (x) {
      push(line.slice(i, i + x.n), x.c)
      i += x.n
      continue
    }
    const prevWord = /\w/.test(line[i - 1] ?? '')
    const num = prevWord ? null : NUM.exec(line.slice(i))
    if (num) {
      push(num[0], 'tk-num')
      i += num[0].length
      continue
    }
    const w = WORD.exec(line.slice(i))
    if (w) {
      const word = w[0]
      const key = spec.nocase ? word.toLowerCase() : word
      if (spec.kw.has(key)) push(word, 'tk-kw')
      else if (spec.types?.has(word)) push(word, 'tk-type')
      else if (spec.consts?.has(word)) push(word, 'tk-const')
      else plain += word
      i += word.length
      continue
    }
    plain += line[i]
    i++
  }
  flush()
  return { toks, state: st }
}

// ---------- Formats with their own small rules ----------

function jsonLine(line: string): Tok[] {
  const out: Tok[] = []
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|\b(true|false|null)\b/g
  let last = 0
  for (const m of line.matchAll(re)) {
    const i = m.index ?? 0
    if (i > last) out.push({ t: line.slice(last, i) })
    if (m[1]) {
      out.push({ t: m[1], c: m[2] ? 'tk-label' : 'tk-string' })
      if (m[2]) out.push({ t: m[2] })
    } else if (m[3]) out.push({ t: m[3], c: 'tk-num' })
    else out.push({ t: m[4], c: 'tk-const' })
    last = i + m[0].length
  }
  if (last < line.length) out.push({ t: line.slice(last) })
  return out
}

function tomlLine(line: string): Tok[] {
  if (/^\s*#/.test(line)) return [{ t: line, c: 'tk-comment' }]
  const sec = /^(\s*)(\[\[?[^\]]*\]\]?)(.*)$/.exec(line)
  if (sec) return [...(sec[1] ? [{ t: sec[1] }] : []), { t: sec[2], c: 'tk-kw' }, ...(sec[3] ? [{ t: sec[3] }] : [])]
  const kv = /^(\s*)([\w.\-"]+)(\s*=\s*)(.*)$/.exec(line)
  if (!kv) return line ? [{ t: line }] : []
  const value: Tok[] = []
  const re = /("(?:\\.|[^"\\])*"|'[^']*')|(\b\d[\d_.:-]*\b)|\b(true|false)\b|(#.*$)/g
  let last = 0
  for (const m of kv[4].matchAll(re)) {
    const i = m.index ?? 0
    if (i > last) value.push({ t: kv[4].slice(last, i) })
    value.push({ t: m[0], c: m[1] ? 'tk-string' : m[2] ? 'tk-num' : m[3] ? 'tk-const' : 'tk-comment' })
    last = i + m[0].length
  }
  if (last < kv[4].length) value.push({ t: kv[4].slice(last) })
  return [...(kv[1] ? [{ t: kv[1] }] : []), { t: kv[2], c: 'tk-label' }, { t: kv[3] }, ...value]
}

/** Markdown: headings, list markers, code spans, bold, links; fenced blocks stay plain code. */
function markdownLine(line: string, inFence: boolean): { toks: Tok[]; fence: boolean } {
  if (/^\s*(```|~~~)/.test(line)) return { toks: [{ t: line, c: 'tk-comment' }], fence: !inFence }
  if (inFence) return { toks: line ? [{ t: line, c: 'tk-string' }] : [], fence: true }
  const h = /^(#{1,6}\s.*)$/.exec(line)
  if (h) return { toks: [{ t: line, c: 'tk-heading' }], fence: false }
  const out: Tok[] = []
  let rest = line
  const lead = /^(\s*)([-*+]|\d+\.)(\s+)/.exec(rest) ?? /^(\s*)(>)(\s?)/.exec(rest)
  if (lead) {
    if (lead[1]) out.push({ t: lead[1] })
    out.push({ t: lead[2], c: 'tk-op' })
    if (lead[3]) out.push({ t: lead[3] })
    rest = rest.slice(lead[0].length)
  }
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)]+\))/g
  let last = 0
  for (const m of rest.matchAll(re)) {
    const i = m.index ?? 0
    if (i > last) out.push({ t: rest.slice(last, i) })
    out.push({ t: m[0], c: m[1] ? 'tk-string' : m[2] ? 'tk-strong' : 'tk-const' })
    last = i + m[0].length
  }
  if (last < rest.length) out.push({ t: rest.slice(last) })
  return { toks: out, fence: false }
}

// ---------- Entry points ----------

/** Tokens for every line, carrying block comments, multi-line strings, and fences across lines. */
export function highlightLines(lines: string[], lang: Lang = 'tla'): Tok[][] {
  if (lang === 'tla') return lines.map(tokenize)
  if (lang === 'cfg') return lines.map(cfgLine)
  if (lang === 'text') return lines.map((l) => (l ? [{ t: l }] : []))
  if (lang === 'json') return lines.map(jsonLine)
  if (lang === 'toml') return lines.map(tomlLine)
  if (lang === 'markdown') {
    let fence = false
    return lines.map((l) => {
      const r = markdownLine(l, fence)
      fence = r.fence
      return r.toks
    })
  }
  const spec = SPECS[lang]
  if (!spec) return lines.map((l) => (l ? [{ t: l }] : []))
  let state: State = null
  return lines.map((l) => {
    const r = scan(l, spec, state)
    state = r.state
    return r.toks
  })
}

/** One line on its own, as if it started fresh (for diffs, which show lines out of context). */
export function highlightLine(line: string, lang: Lang = 'tla'): Tok[] {
  return highlightLines([line], lang)[0]
}

/** The language for a file name, by extension. Unknown files are plain text. */
export function langOf(name: string): Lang {
  const base = name.split('/').pop() ?? name
  if (base === 'go.mod') return 'gomod'
  if (base === 'Makefile' || base === 'Dockerfile') return 'shell'
  const ext = base.includes('.') ? base.slice(base.lastIndexOf('.') + 1).toLowerCase() : ''
  const map: Record<string, Lang> = {
    tla: 'tla',
    cfg: 'cfg',
    go: 'go',
    py: 'python',
    rs: 'rust',
    proto: 'proto',
    json: 'json',
    sql: 'sql',
    md: 'markdown',
    sh: 'shell',
    bash: 'shell',
    toml: 'toml',
    lock: 'toml',
  }
  return map[ext] ?? 'text'
}
