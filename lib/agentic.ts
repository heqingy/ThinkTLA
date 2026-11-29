// Data for the "Build with AI agents" page (/agentic). Everything the widgets
// show comes from examples/agentic-transfer, through the folder's manifest
// (lib/examples/agentic-transfer.gen.ts): the artifacts, each build's
// mapping.json, and the evidence check.py recorded. Nothing here is typed in by
// hand except anchors that find lines, and lib/agentic.test.ts checks those
// against the folder.

import { EXAMPLE_SETS } from './spec-files.ts'
import { functionBody } from './function-body.ts'
import { inFlight, moneyWithInFlight, noOverdrafts, wireSpec, type Pc, type WireState } from './wire-transfer.ts'

export type VariantId = 'python-sqlite-json' | 'go-ledger-json' | 'rust-sqlite-protobuf'

export const VARIANTS: {
  id: VariantId
  label: string
  short: string
  /** The model the build prompt went to (prompts/as-sent/<id>.md). */
  model: string
  /** The deliberate bug's flags, if the build has one. */
  fixture?: string
  bug?: string
}[] = [
  {
    id: 'python-sqlite-json',
    label: 'Python · SQLite · JSON',
    short: 'Python',
    model: 'Claude Fable 5.2',
    fixture: '--fixture read-then-debit',
    bug: 'SQL: a read, then an unguarded debit',
  },
  {
    id: 'go-ledger-json',
    label: 'Go · text ledger · JSON',
    short: 'Go',
    model: 'Claude Sonnet 5.5',
    fixture: '--lock process',
    bug: 'Ledger: a lock per process, two processes',
  },
  { id: 'rust-sqlite-protobuf', label: 'Rust · SQLite · protobuf', short: 'Rust', model: 'Claude Opus 5.5' },
]

// ---------- The evidence, as check.py writes it ----------

export type RecState = { balance: { alice: number; bob: number }; amount: number[]; ok: boolean[]; pc: string[] }
export type RecEvent = { n: number; seq: number; action: string; id: number; state: RecState }

export type Scenario = {
  name: string
  about: string
  outcome: { passed: boolean; ok: boolean[]; balances: { alice: number; bob: number }; expected: string }
  trace: { accepted: boolean; events: number; tlc: string; unmatched_event?: number; unmatched?: string; output_tail?: string }
  runtime: { samples: number; violations: string[]; warnings: string[]; held: boolean; event_state_violations?: string[] }
  recorded: { initial: RecState; responses: Record<string, unknown>; events: RecEvent[] }
  passed: boolean
}

export type ModeResult = {
  flags: string[]
  conformance: { edges_passed: number; edges_total: number; refused: number; refused_total: number; passed: boolean; summary: string }
  scenarios: Scenario[]
  /** Targeted checks added after the review: errors, a stale epoch, and where responses come from. */
  probes?: { name: string; passed: boolean }[]
  /** The checks that failed, e.g. "scenario/overlap-overdraft/trace" or "probe/stale-epoch". */
  failed?: string[]
  passed: boolean
}

export type UnitCounts = { edges: [number, number]; refusals: [number, number]; failure_paths: [number, number]; split_paths?: [number, number] }

export type Report = {
  variant: string
  recorded_at: string
  /** The native unit tests, per store, from spec/vectors.json. */
  unit?: { commands: string[]; stores: Record<string, UnitCounts>; passed: boolean }
  /** The structure check of mapping.json version 2. */
  structure?: { passed: boolean; checked_places: number; core_io: string[] }
  tools: Record<string, string>
  model: { generated: number; distinct: number; depth: number; edges: number; result: string }
  mapping: { passed: boolean; checked_places: number }
  modes: { fixed: ModeResult; fixture?: ModeResult }
  verdict: { fixed_passed: boolean; fixture_caught?: boolean }
  summary: string
}

export type Agentic = {
  files: Record<string, string>
  reports: Partial<Record<VariantId, Report>>
  mappings: Partial<Record<VariantId, MappingV2>>
  /** reviews/*.md other than the README: the independent reviews, as they land. */
  reviews: string[]
}

export function fromFiles(files: Record<string, string>): Agentic {
  const json = <T,>(path: string): T | undefined => (files[path] ? (JSON.parse(files[path]) as T) : undefined)
  const reports: Agentic['reports'] = {}
  const mappings: Agentic['mappings'] = {}
  for (const v of VARIANTS) {
    reports[v.id] = json<Report>(`evidence/${v.id}/report.json`)
    mappings[v.id] = json<MappingV2>(`variants/${v.id}/mapping.json`)
  }
  const reviews = Object.keys(files)
    .filter((p) => p.startsWith('reviews/') && p.endsWith('.md') && p !== 'reviews/README.md')
    .sort()
  return { files, reports, mappings, reviews }
}

let loading: Promise<Agentic> | null = null

/** The example folder, loaded once per page (its manifest is a separate chunk). */
export function loadAgentic(): Promise<Agentic> {
  loading ??= EXAMPLE_SETS['agentic-transfer']
    .load()
    .then((m) => fromFiles(Object.fromEntries(m.files.map((f) => [f.path, f.text]))))
  return loading
}

// ---------- Trace and runtime checks, replayed in the browser ----------

export function toWire(s: RecState): WireState {
  return {
    alice: s.balance.alice,
    bob: s.balance.bob,
    amount: [s.amount[0], s.amount[1]],
    ok: [s.ok[0], s.ok[1]],
    pc: [s.pc[0] as Pc, s.pc[1] as Pc],
  }
}

const same = (a: WireState, b: WireState) => wireSpec('atomic').key(a) === wireSpec('atomic').key(b)

/**
 * Walk a recorded run against WireTransferFixed's next-state relation, the way
 * AgentTransferTrace.tla does: each event must be a step of its transfer, with
 * its action, that leads exactly to the observed state. TLC stops at the first
 * event that isn't; so does this.
 */
export function traceCheck(initial: RecState, events: RecEvent[]): { matched: boolean[]; firstUnmatched: number | null } {
  const spec = wireSpec('atomic')
  let s = toWire(initial)
  const matched: boolean[] = []
  for (const e of events) {
    const next = toWire(e.state)
    const ok = spec.next(s).some((a) => a.proc === e.id && a.label === e.action && same(a.next, next))
    matched.push(ok)
    if (!ok) return { matched, firstUnmatched: e.n }
    s = next
  }
  return { matched, firstUnmatched: null }
}

/** The runtime checks on one observed state: the spec's two invariants and the money in flight. */
export function runtimeOf(s: RecState) {
  const w = toWire(s)
  return { noOverdrafts: noOverdrafts(w), inFlight: inFlight(w), conserved: moneyWithInFlight(w), w }
}

// ---------- Anchors ----------

/** Find lines: the first line containing `from`, through the first line at or after it containing `to`. */
export type Anchor = { file: string; from: string; to?: string }

export type CoreAction = 'Start' | 'CheckAndWithdraw' | 'Deposit'

/** The 1-based [first, last] lines an anchor marks, or null if the file or a line is missing. */
export function findRange(text: string | undefined, a: Anchor): [number, number] | null {
  if (text === undefined) return null
  const lines = text.split('\n')
  const start = lines.findIndex((l) => l.includes(a.from))
  if (start < 0) return null
  if (!a.to) return [start + 1, start + 1]
  const end = lines.findIndex((l, i) => i >= start && l.includes(a.to!))
  return end < 0 ? null : [start + 1, end + 1]
}

/**
 * The 1-based [first, last] lines of a PlusCal label's step in the spec: from `  Action:` to the
 * line before the next label (or `end process`), without trailing blank lines.
 */
export function actionRange(spec: string, action: string): [number, number] | null {
  const lines = spec.split('\n')
  const i = lines.findIndex((l) => new RegExp(`^\\s*${action}:`).test(l))
  if (i < 0) return null
  const indent = lines[i].length - lines[i].trimStart().length
  let j = i + 1
  while (j < lines.length && !(lines[j].trim() && lines[j].length - lines[j].trimStart().length <= indent)) j++
  while (j - 1 > i && !lines[j - 1].trim()) j--
  return [i + 1, j]
}

// ---------- The code each mode runs ----------
// Each build has one function with both paths, chosen by a flag. These are the
// two paths with the `if` on the flag resolved and comments left out. Every line
// is a line of the build's source (lib/agentic.test.ts checks).

export const CODE_PATHS: { id: VariantId; file: string; fixtureFlags: string; fixedFlags: string; lang: 'python' | 'go'; fixture: string; fixed: string }[] = [
  {
    // A core-level bug: the service runs the unfixed spec's two steps, each in its own atomic step.
    id: 'python-sqlite-json',
    file: 'variants/python-sqlite-json/server.py',
    fixtureFlags: '--fixture read-then-debit',
    fixedFlags: 'no flag',
    lang: 'python',
    fixture: `def check_and_withdraw(self, epoch: int, tid: int) -> dict:
    self.store.atomically(lambda tx: core.check(tx, epoch, tid))
    self.gate("withdraw-decision", "CheckAndWithdraw", tid)
    return self.atomic_step("CheckAndWithdraw", tid, lambda tx: core.withdraw(tx, epoch, tid))`,
    fixed: `def check_and_withdraw(self, epoch: int, tid: int) -> dict:
    self.gate("withdraw-decision", "CheckAndWithdraw", tid)
    return self.atomic_step("CheckAndWithdraw", tid, lambda tx: core.check_and_withdraw(tx, epoch, tid))`,
  },
  {
    // An adapter-level bug: the ledger's lock excludes only this process. The core is the same.
    id: 'go-ledger-json',
    file: 'variants/go-ledger-json/ledger.go',
    fixtureFlags: '--lock process',
    fixedFlags: '--lock file',
    lang: 'go',
    fixture: `func (l *LedgerStore) lock(how int) (func(), error) {
	l.mu.Lock()
	return l.mu.Unlock, nil
}`,
    fixed: `func (l *LedgerStore) lock(how int) (func(), error) {
	l.mu.Lock()
	f, err := os.OpenFile(filepath.Join(l.dir, "ledger.lock"), os.O_CREATE|os.O_RDWR, 0o644)
	if err == nil {
		if err = syscall.Flock(int(f.Fd()), how); err != nil {
			f.Close()
		}
	}
	if err != nil {
		l.mu.Unlock()
		return nil, err
	}
	return func() { f.Close(); l.mu.Unlock() }, nil
}`,
  },
]

// ---------- Prompts ----------

/** The two refinement prompts for the race animation, verbatim, in the order they were applied. */
export const ANIMATION_PROMPTS = [
  'Give it concrete numbers: Alice has 2, Bob has 0, and both transfers send 2. Show each balance change as it happens.',
  'Show the money in flight between the withdraw and the deposit, and make the whole figure, controls included, fit the screen.',
] as const

/** Frame heights measured for each revision, played to the end (.plans/animation-prompts.md). */
export const REVISION_FIT = [
  { desk: '525px', phone: '671px' },
  { desk: '595px', phone: '883px, taller than the 780px a phone has' },
  { desk: '355px', phone: '582px' },
] as const

// ---------- Findings that went back into the artifacts ----------

export type Finding = {
  /** Who found it. */
  by: string
  title: string
  /** The spec action or invariant it breaks, or what it is about if not one. */
  action: string
  /** The file, and a piece of text that finds the line (line numbers move when files change). */
  where: { file: string; find?: string; label: string }
  reproducer: string
  decision: string
}

/** From the build log: real findings from the build agents, each sent back to the owner. */
export const FINDINGS: Finding[] = [
  {
    by: 'The Go build agent (Claude Sonnet 5.5)',
    title: 'The contract’s build command fails outside a git checkout',
    action: 'No spec action: the build step in the contract',
    where: { file: 'architecture.md', find: '-buildvcs=false', label: 'architecture.md, the variant.json example' },
    reproducer: '`go build -o bin/server .` in a folder that isn’t a git checkout stops with “error obtaining VCS status … Use -buildvcs=false”.',
    decision: 'The agent changed only its own variant.json and reported the rest instead of editing the contract. The owner updated architecture.md.',
  },
  {
    by: 'The Python build agent (Claude Fable 5.2)',
    title: 'The evidence left the lockfiles out of its hashes',
    action: 'No spec action: the evidence report',
    where: { file: 'tools/check.py', find: 'def hashes', label: 'tools/check.py, hashes()' },
    reproducer: '`report.json` listed no hash for `uv.lock` or `Cargo.lock` under `sources`: `hashes()` skipped every `*.lock` file.',
    decision: 'Reported, not fixed, because the tool is outside the build’s folder. The owner fixed check.py (only ledger.lock is skipped now) and reran every check.',
  },
]

/** The independent review's main finding, read from its review file so the page quotes it as written. */
export const REVIEW_FINDING = {
  file: 'reviews/go-ledger-json.md',
  marker: '**G2',
  by: 'The independent review (GPT-6 Astra)',
  decision:
    'The owner made it a rule of the contract: responses come from inside the action, built from values read inside the transaction or lock that ran it. A reset epoch and an after-commit gate went in with it, so a probe can force the schedule. All three builds were fixed against the new contract.',
}

/** A second finding, about the checker itself: one line on the page. */
export const TOOLS_FINDING = { file: 'reviews/tools.md', marker: '**T1' }

export type ReviewSection = {
  /** The finding's bold first line, without its id and severity. */
  title: string
  severity: string
  action?: string
  locations?: string
  commands: string[]
  observed?: string
  /** The 1-based line the finding starts on. */
  line: number
  /** Where a later round of the review says it is resolved, if it does. */
  resolved?: { line: number; text: string }
}

/** One finding of a review file: from its bold "**ID — severity: title**" line to the next one. */
export function reviewSection(md: string | undefined, marker: string): ReviewSection | null {
  if (!md) return null
  const lines = md.split('\n')
  const start = lines.findIndex((l) => l.startsWith(marker))
  if (start < 0) return null
  let end = lines.findIndex((l, i) => i > start && /^\*\*[A-Z]\d+ /.test(l))
  if (end < 0) end = lines.length
  const body = lines.slice(start, end)
  const head = /^\*\*[A-Z]\d+\s*[—-]\s*([^:]+):\s*(.*?)\*\*\s*$/.exec(body[0])
  const text = body.join('\n')
  const field = (name: string) => {
    const m = new RegExp(`${name}:\\s*(.*?)(?:\\.\\s|\\.?$)`, 'm').exec(text)
    return m ? m[1].trim() : undefined
  }
  const blocks = [...text.matchAll(/```(\w*)\n([\s\S]*?)```/g)]
  return {
    title: (head?.[2] ?? body[0].replace(/\*\*/g, '')).replace(/\.$/, ''),
    severity: head?.[1]?.trim() ?? '',
    action: field('Spec action'),
    locations: field('Locations?'),
    commands: blocks.filter((b) => b[1] === 'sh').map((b) => b[2].trim()),
    observed: blocks.find((b) => b[1] === 'json' || b[1] === 'text')?.[2].trim(),
    line: start + 1,
    resolved: resolvedLine(lines, marker),
  }
}

/** The first "- **G2 resolved.** …" line, from a later round of the same review. */
function resolvedLine(lines: string[], marker: string) {
  const id = marker.replace(/\*/g, '')
  const i = lines.findIndex((l) => l.replace(/^-\s*/, '').startsWith(`**${id} resolved.**`))
  return i < 0 ? undefined : { line: i + 1, text: lines[i].replace(/^-\s*\*\*[^*]+\*\*\s*/, '') }
}

// ---------- How the code follows the spec: core, interfaces, adapters (contract v3) ----------

export type Place = { function: string; file: string; line: number }

/** mapping.json version 2 (mapping.schema.json): where each layer of the required structure lives. */
export type MappingV2 = {
  variant: string
  version: 2
  core: Record<'Start' | 'CheckAndWithdraw' | 'Deposit' | 'project' | 'reset', Place>
  interfaces: Record<string, Place>
  adapters: {
    stores: (Place & { store: string })[]
    transport: Place
    test_hooks: Place
    service: Place
    gates: Record<string, Place>
  }
  variables: Record<string, string>
  fixtures?: Record<string, { file: string; line: number; what: string }[]>
}

export const isV2 = (m: unknown): m is MappingV2 => !!m && (m as { version?: number }).version === 2

/** The Tx methods, in the contract's order. */
export const TX_METHODS = ['epoch', 'set_epoch', 'balance', 'set_balance', 'transfer', 'put_transfer', 'clear', 'append_event', 'events'] as const

/**
 * What each action's spec assignments need from Tx, per the contract: the epoch guard, the
 * transfer's row, the balances it reads or writes, and the event. Used until a build's core
 * exists; then the calls are read from the core's own code.
 */
export const CONTRACT_CALLS: Record<'Start' | 'CheckAndWithdraw' | 'Deposit', string[]> = {
  Start: ['epoch', 'transfer', 'put_transfer', 'append_event'],
  CheckAndWithdraw: ['epoch', 'transfer', 'balance', 'set_balance', 'put_transfer', 'append_event'],
  Deposit: ['epoch', 'transfer', 'balance', 'set_balance', 'put_transfer', 'append_event'],
}

const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())

export { functionBody } from './function-body.ts'

const callsIn = (body: string) =>
  TX_METHODS.filter((m) => new RegExp(`\\btx\\.(${m}|${camel(m)}|${camel(m).replace(/^./, (c) => c.toUpperCase())})\\s*\\(`).test(body))

/** Functions defined at the top level of a core file: name → 1-based line. */
function definitions(text: string): Map<string, number> {
  const out = new Map<string, number>()
  text.split('\n').forEach((l, i) => {
    const m = /^(?:pub(?:\([^)]*\))?\s+)?(?:def|fn|func)\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/.exec(l)
    if (m && !out.has(m[1])) out.set(m[1], i + 1)
  })
  return out
}

/**
 * The Tx methods a core function calls, read from its code (`tx.set_balance(` or `tx.SetBalance(`),
 * including through the core's own helpers it calls, such as the guard and the event helper.
 */
export function txCalls(fileText: string, line: number): string[] {
  const d = txCallsDetail(fileText, line)
  return TX_METHODS.filter((m) => d.own.includes(m) || d.helpers.some((h) => h.calls.includes(m)))
}

/** The function's own Tx calls, and the core helpers it calls with theirs (guard, the event helper). */
export function txCallsDetail(fileText: string, line: number): { own: string[]; helpers: { name: string; calls: string[] }[] } {
  const defs = definitions(fileText)
  const own = callsIn(functionBody(fileText, line))
  const rest = functionBody(fileText, line).split('\n').slice(1).join('\n')
  const helpers: { name: string; calls: string[] }[] = []
  for (const [name, l] of defs) {
    if (l === line || !new RegExp(`(^|[^.\\w])${name}\\s*\\(`).test(rest)) continue
    helpers.push({ name, calls: txCallsAll(fileText, l) })
  }
  return { own, helpers }
}

function txCallsAll(fileText: string, line: number): string[] {
  const defs = definitions(fileText)
  const seen = new Set<number>()
  const found = new Set<string>()
  const visit = (at: number, depth: number) => {
    if (seen.has(at) || depth > 3) return
    seen.add(at)
    const body = functionBody(fileText, at)
    for (const m of callsIn(body)) found.add(m)
    for (const [name, l] of defs) if (l !== at && new RegExp(`(^|[^.\\w])${name}\\s*\\(`).test(body.split('\n').slice(1).join('\n'))) visit(l, depth + 1)
  }
  visit(line, 0)
  return TX_METHODS.filter((m) => found.has(m))
}

/** Which layer a build's fixture lives in: the core, a storage adapter, or elsewhere. */
export function fixtureLayer(m: MappingV2): { name: string; layer: 'core' | 'store' | 'other'; store?: string } | null {
  const [name, lines] = Object.entries(m.fixtures ?? {})[0] ?? []
  if (!name || !lines?.length) return null
  const files = new Set(lines.map((l) => l.file))
  if (files.has(m.core.Start.file)) return { name, layer: 'core' }
  const store = m.adapters.stores.find((s) => files.has(s.file) && s.store !== 'memory')
  return store ? { name, layer: 'store', store: store.store } : { name, layer: 'other' }
}

/** spec/vectors.json, as far as the chapter uses it. */
export type Vectors = {
  counts: { states: number; edges: number; refusals: number; failure_paths: number }
  failure_paths: {
    name: string
    about: string
    split: { steps: { action: string; id: number; amount?: number }[]; after: { balance: { alice: number; bob: number } }[]; violates?: Record<string, number> }
  }[]
}

// ---------- A toy example, stage by stage (AgenticToyFlow) ----------
// The workflow's seven stages, with the example's own files in each one, and
// one spec action traced from the TLA+ spec to the core and to its tests.
// Every path, line and count comes from the manifest; lib/agentic.test.ts
// checks that each path exists.

/** The unit-test file that runs spec/vectors.json through each build's core. */
export const UNIT_TESTS: Record<VariantId, string> = {
  'python-sqlite-json': 'test_vectors.py',
  'go-ledger-json': 'core_test.go',
  'rust-sqlite-protobuf': 'tests/vectors.rs',
}

export type ToyFile = { path: string; label?: string; line?: number; end?: number; block?: boolean }
export type ToyRow = { cap: string; files?: ToyFile[]; fact?: string }
export type ToyCard = {
  n: number
  title: string
  tone: 'ink' | 't1'
  rows: ToyRow[]
  foot?: { text: string; file?: ToyFile; tone?: 'warn' | 'muted' }
}
export type ToyModel = {
  cards: ToyCard[]
  /** The traced action: its spec line, its core function, its vectors, and the tests that call it. */
  trace: { specLine: number; specEnd: number; core: Place; edges: number; refusals: number; unit: ToyFile }
  verdict: string
  /** Every file the diagram links to, for tests. */
  files: ToyFile[]
}

const baseName = (p: string) => p.split('/').pop() ?? p

export function toyModel(data: Agentic, id: VariantId, action: CoreAction): ToyModel | null {
  const m = data.mappings[id]
  const r = data.reports[id]
  const spec = data.files['spec/WireTransferFixed.tla']
  const vtext = data.files['spec/vectors.json']
  if (!m || !isV2(m) || !r || !spec || !vtext) return null
  const vec = JSON.parse(vtext) as { counts: { states: number }; edges: { step: { action: string } }[]; refusals: { step: { action: string } }[] }
  const count = (list: { step: { action: string } }[]) => list.filter((e) => e.step.action === action).length
  const dir = `variants/${id}/`
  const vf = (file: string, line?: number, label?: string): ToyFile => ({ path: dir + file, line, label: label ?? baseName(file) })
  const core = m.core[action]
  const store = m.adapters.stores.find((s) => s.store !== 'memory') ?? m.adapters.stores[0]
  const transport = m.adapters.transport
  const specLine = spec.split('\n').findIndex((l) => new RegExp(`^\\s*${action}:`).test(l)) + 1
  const v = VARIANTS.find((x) => x.id === id)!
  const fixed = r.verdict.fixed_passed ? 'PASS' : 'FAIL'
  const verdict =
    r.verdict.fixture_caught === undefined || r.verdict.fixture_caught === null
      ? `fixed ${fixed} · no bug planted`
      : `fixed ${fixed} · bug ${r.verdict.fixture_caught ? 'CAUGHT' : 'MISSED'}`
  const unit = vf(UNIT_TESTS[id])
  const cards: ToyCard[] = [
    {
      n: 1,
      title: 'Context',
      tone: 'ink',
      rows: [
        { cap: 'decisions, exclusions', files: [{ path: 'context.md' }] },
        { cap: 'the example', fact: 'Alice 2, Bob 0, 2 transfers' },
      ],
      foot: { text: 'prompt: 1-context.md', file: { path: 'prompts/templates/1-context.md' } },
    },
    {
      n: 2,
      title: 'Design',
      tone: 'ink',
      rows: [
        { cap: 'what changes, per part', files: [{ path: 'design.md' }] },
        { cap: 'for people', fact: 'the race, animated' },
      ],
      foot: { text: 'prompt: 2-design.md', file: { path: 'prompts/templates/2-design.md' } },
    },
    {
      n: 3,
      title: 'Contract',
      tone: 't1',
      rows: [
        { cap: 'behavior spec, in TLA+', files: [{ path: 'spec/WireTransferFixed.tla' }] },
        { cap: 'checked by TLC', fact: `${vec.counts.states} states, no overdraft` },
        { cap: 'implementation spec', files: [{ path: 'architecture.md' }] },
      ],
      foot: { text: 'prompt: 3-contract.md', file: { path: 'prompts/templates/3-contract.md' } },
    },
    {
      n: 4,
      title: 'Build',
      tone: 'ink',
      rows: [
        { cap: 'core: a function per action', files: [vf(core.file)] },
        { cap: 'adapters: storage, HTTP', files: [vf(store.file), vf(transport.file)] },
        { cap: 'where each action lives', files: [vf('mapping.json')] },
      ],
      foot: { text: 'prompt: 4-implementation.md', file: { path: 'prompts/templates/4-implementation.md' } },
    },
    {
      n: 5,
      title: 'Generated checks',
      tone: 'ink',
      rows: [
        { cap: 'unit tests, from vectors.json', files: [unit] },
        { cap: 'conformance, overlaps, probes', files: [{ path: 'tools/check.py' }] },
        { cap: 'trace check of each recorded run', files: [{ path: 'spec/AgentTransferTrace.tla' }] },
      ],
      foot: { text: 'prompt: 5-checks.md', file: { path: 'prompts/templates/5-checks.md' } },
    },
    {
      n: 6,
      title: 'Independent review',
      tone: 'ink',
      rows: [
        { cap: 'this build, by another model', files: [{ path: `reviews/${id}.md` }] },
        { cap: 'the tools; after the refactor', files: [{ path: 'reviews/tools.md' }, { path: 'reviews/core-refactor.md' }] },
        { cap: 'outcome', fact: 'every review ended converged' },
      ],
      foot: { text: 'prompt: 6-review.md', file: { path: 'prompts/templates/6-review.md' } },
    },
    {
      n: 7,
      title: 'PR and evidence',
      tone: 'ink',
      rows: [
        { cap: 'what check.py recorded', files: [{ path: `evidence/${id}/report.json` }] },
        { cap: 'the one-line summary', files: [{ path: `evidence/${id}/summary.txt` }] },
        { cap: 'result', fact: verdict },
      ],
      foot: { text: `the ${v.short} build's prompt, as sent`, file: { path: `prompts/as-sent/${id}.md` } },
    },
  ]
  const specEnd = actionRange(spec, action)?.[1] ?? specLine
  const trace = { specLine, specEnd, core, edges: count(vec.edges), refusals: count(vec.refusals), unit }
  const files = [
    ...cards.flatMap((c) => [...c.rows.flatMap((r) => r.files ?? []), ...(c.foot?.file ? [c.foot.file] : [])]),
    { path: 'spec/WireTransferFixed.tla', line: specLine, end: specEnd },
    { ...vf(core.file, core.line), block: true },
    { path: 'spec/vectors.json' },
    unit,
  ]
  return { cards, trace, verdict, files }
}
