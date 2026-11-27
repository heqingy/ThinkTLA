import { TLC_COMMANDS } from './stuck-transition-sources.ts'
import { WIRE_RUN } from './wire-transfer-sources.ts'
import { NET_RUN } from './lossy-network-sources.ts'

// The spec files each chapter offers, for the file viewer (components/SpecFiles.tsx).
// Every name is a file in public/specs/. `commands` goes into the README.txt of the
// chapter's zip, so the download runs as it is.

export type SpecFile = {
  name: string
  /** What the file is, in a few words. Backticks mark code. */
  note?: string
  /** A heading in the file list, e.g. one design of several. Set on the group's first file. */
  group?: string
}

export type SpecSet = {
  /** The chapter, for the README. */
  title: string
  /** The zip is <zip>-specs.zip and unpacks into a folder named <zip>. */
  zip: string
  files: SpecFile[]
  commands: string
}

const JAR = `# the TLA+ tools (one jar)
curl -LO https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar`

const run = (cfg: string, tla: string, workers = true) =>
  `java -jar tla2tools.jar ${workers ? '-workers 1 ' : ''}-config ${cfg} ${tla}`
const translate = (tla: string) => `java -cp tla2tools.jar pcal.trans -nocfg ${tla}`

export const SPEC_SETS = {
  counter: {
    title: 'Example: a shared counter',
    zip: 'Counter',
    files: [
      { name: 'Counter.tla', note: 'the spec with the lost update', group: 'The counter' },
      { name: 'CounterFixed.tla', note: 'read, add, and write in one atomic step' },
      { name: 'Counter.cfg', note: 'N = 2, check the temporal property' },
      { name: 'CounterInvariant.cfg', note: 'N = 2, check the invariants instead (`TypeOK` and `CounterIsNWhenDone`)' },
      { name: 'CounterLeadsTo.cfg', note: 'N = 2, check that every thread that starts eventually finishes' },
      { name: 'Flags.tla', note: 'the fairness example', group: 'Fairness' },
      { name: 'Flags.cfg', note: '`BothEventuallyRun`' },
      { name: 'Deadlock.tla', note: 'two locks taken in opposite orders', group: 'Deadlock' },
      { name: 'Deadlock.cfg', note: 'no properties: TLC checks for deadlock on its own' },
    ],
    commands: [
      JAR,
      '',
      '# translate the PlusCal, then model check it',
      translate('Counter.tla'),
      run('Counter.cfg', 'Counter.tla', false),
      run('CounterInvariant.cfg', 'Counter.tla', false),
      run('CounterLeadsTo.cfg', 'Counter.tla', false),
      '',
      '# the fixed spec, with any of the three configs',
      translate('CounterFixed.tla'),
      run('Counter.cfg', 'CounterFixed.tla', false),
      '',
      '# fairness, and deadlock',
      translate('Flags.tla'),
      run('Flags.cfg', 'Flags.tla', false),
      translate('Deadlock.tla'),
      run('Deadlock.cfg', 'Deadlock.tla', false),
    ].join('\n'),
  },
  deadlock: {
    title: 'Run the model checker: deadlock',
    zip: 'Deadlock',
    files: [
      { name: 'Deadlock.tla', note: 'two locks taken in opposite orders' },
      { name: 'Deadlock.cfg', note: 'no properties: TLC checks for deadlock on its own' },
    ],
    commands: [JAR, '', translate('Deadlock.tla'), run('Deadlock.cfg', 'Deadlock.tla', false)].join('\n'),
  },
  'wire-transfer': {
    title: 'Wire transfer',
    zip: 'WireTransfer',
    files: [
      { name: 'WireTransfer.tla', note: 'check and withdraw as two steps', group: 'Specs' },
      { name: 'WireTransferFixed.tla', note: 'check and withdraw in one step' },
      { name: 'WireTransfer.cfg', note: '`NoOverdrafts`', group: 'Configs' },
      { name: 'WireTransferMoney.cfg', note: '`MoneyConserved`' },
      { name: 'WireTransferEventually.cfg', note: '`EventuallyConserved`' },
      { name: 'WireTransferInFlight.cfg', note: '`MoneyConservedWithInFlight`' },
    ],
    commands: WIRE_RUN,
  },
  'lossy-network': {
    title: 'Retries over a lossy network',
    zip: 'LossyNetwork',
    files: [
      { name: 'LossyNetwork.tla', note: 'the naive server: adds 1 for every request', group: 'Specs' },
      { name: 'LossyNetworkKey.tla', note: 'the request id as an idempotency key' },
      { name: 'LossyNetworkExpiry.tla', note: 'the key, with entries that expire at any time' },
      { name: 'LossyNetworkSafeExpiry.tla', note: 'an entry expires only when no copy can arrive later' },
      { name: 'LossyNetworkOnce.cfg', note: '`AppliedAtMostOnce`, on any spec', group: 'Configs' },
      { name: 'LossyNetwork.cfg', note: '`NoExtraIncrements`, the weaker bound on the total' },
      { name: 'LossyNetworkLive.cfg', note: '`EveryClientGetsAReply`, on the key and safe-expiry specs' },
      { name: 'LossyNetworkBound.cfg', note: 'explore the naive spec up to counter = 3, no property' },
    ],
    commands: NET_RUN,
  },
  'stuck-transition': {
    title: 'Stuck in a transition',
    zip: 'StuckTransition',
    files: [
      { name: 'StuckTransition.tla', note: 'the spec with two writes', group: 'Specs' },
      { name: 'StuckTransitionFixed.tla', note: 'the status and the work item in one step' },
      { name: 'StuckTransition.cfg', note: 'the two-writes spec, checking the property', group: 'Configs' },
      { name: 'StuckTransitionInvariant.cfg', note: 'the two-writes spec, checking the invariant' },
      { name: 'StuckTransitionFixed.cfg', note: 'the fixed spec, checking both' },
    ],
    commands: [JAR, '', TLC_COMMANDS].join('\n'),
  },
  'split-brain': {
    title: 'Two controllers, one restart',
    zip: 'SplitBrain',
    files: (
      [
        ['', 'Original', 'the original design'],
        ['Fix1', 'Fix 1: carry the IDs', 'the task lists the workers to remove'],
        ['Fix2', 'Fix 2: generation numbers', 'remove only workers from an older generation'],
      ] as const
    ).flatMap(([fix, group, note]) => {
      const base = `SplitBrain${fix}`
      const also = fix === 'Fix2' ? ', and `TaskGenMatches`' : ''
      return [
        { name: `${base}.tla`, note, group },
        { name: `${base}.cfg`, note: `\`CoordinatorProtected\`${also}` },
        { name: `${base}-outage.cfg`, note: `\`NoOutage\`${also}` },
        { name: `${base}-live.cfg`, note: `eventually a driver${also}` },
        { name: `${base}-onedriver.cfg`, note: `eventually one driver${also}` },
      ]
    }),
    commands: [
      JAR,
      ...['', 'Fix1', 'Fix2'].flatMap((fix) => {
        const tla = `SplitBrain${fix}.tla`
        return [
          '',
          `# ${fix ? fix.replace('Fix', 'Fix ') : 'Original'}`,
          translate(tla),
          ...['', '-outage', '-live', '-onedriver'].map((c) => run(`SplitBrain${fix}${c}.cfg`, tla)),
        ]
      }),
    ].join('\n'),
  },
  cdc: {
    title: 'A cache fed by change data capture',
    zip: 'CdcCache',
    files: [
      { name: 'CdcCache.tla', note: 'the spec, with every fix behind the `Fix` constant' },
      { name: 'CdcCache.cfg', note: 'the naive cache, checking `CacheNotAhead`' },
      { name: 'CdcCacheFixed.cfg', note: 'monotone and wait, checking all four properties' },
    ],
    commands: [
      JAR,
      '',
      '# translate the PlusCal, then run the naive cache and the fixed one',
      translate('CdcCache.tla'),
      run('CdcCache.cfg', 'CdcCache.tla'),
      run('CdcCacheFixed.cfg', 'CdcCache.tla'),
      '',
      '# to try the other rules, change the Fix line in a config to "monotone", "wait",',
      '# "readthrough", or "readcas"',
    ].join('\n'),
  },
  islanders: {
    title: 'Challenge: the blue-eyed islanders',
    zip: 'BlueEyes',
    files: [
      { name: 'BlueEyes.tla', note: 'plain TLA+: possible worlds, the announcement, the nights' },
      { name: 'BlueEyes.cfg', note: 'three islanders, the visitor speaks: the answer holds' },
      { name: 'BlueEyesSilent.cfg', note: 'no visitor: the answer fails' },
      { name: 'BlueEyesSilentNobody.cfg', note: 'no visitor: nobody ever leaves, though everyone knows' },
    ],
    commands: [
      JAR,
      '',
      '# plain TLA+, so there is nothing to translate',
      run('BlueEyes.cfg', 'BlueEyes.tla'),
      run('BlueEyesSilent.cfg', 'BlueEyes.tla'),
      run('BlueEyesSilentNobody.cfg', 'BlueEyes.tla'),
      '',
      '# for more islanders, change People in a config, e.g. People = {1, 2, 3, 4}',
    ].join('\n'),
  },
  orphan: {
    title: 'Cleaning up orphaned machines',
    zip: 'OrphanCleanup',
    files: [
      { name: 'OrphanCleanup.tla', note: 'the spec, in PlusCal, with the translation already in place', group: 'Spec' },
      { name: 'OrphanCleanupRace.cfg', note: 'the ownership race, with no fix', group: 'Configs' },
      { name: 'OrphanCleanupFixed.cfg', note: 'the epoch fence' },
      { name: 'OrphanCleanupFilter.cfg', note: 'fencing the machine reads, with separate re-reads (fails)' },
      { name: 'OrphanCleanupFilterAtomic.cfg', note: 'fencing the machine reads, with one consistent re-read' },
      { name: 'OrphanCleanupGrace.cfg', note: 'grace period of 2, staleness up to 2' },
      { name: 'OrphanCleanupGraceEpoch.cfg', note: 'the grace period with the epoch fence, which does not fix it' },
      { name: 'OrphanCleanupGraceBounded.cfg', note: 'grace period of 2, staleness up to 1' },
      { name: 'OrphanCleanupRecheck.cfg', note: 're-check with the epoch fence, grace period of 2, staleness up to 2' },
      { name: 'OrphanCleanupRecheckNoGrace.cfg', note: 'the same, with no grace period' },
      { name: 'OrphanCleanupGraceOne.cfg', note: 'grace period of 1, staleness 0, the fairness check' },
    ],
    commands: [
      JAR,
      '',
      '# translate the PlusCal, then check one config at a time',
      translate('OrphanCleanup.tla'),
      ...[
        'Race',
        'Fixed',
        'Filter',
        'FilterAtomic',
        'Grace',
        'GraceEpoch',
        'GraceBounded',
        'Recheck',
        'RecheckNoGrace',
        'GraceOne',
      ].map((c) => run(`OrphanCleanup${c}.cfg`, 'OrphanCleanup.tla')),
    ].join('\n'),
  },
} satisfies Record<string, SpecSet>

export type SpecSetName = keyof typeof SPEC_SETS

// ---------- Whole example folders ----------
// An example folder (e.g. examples/agentic-transfer) is shown from a manifest
// that scripts/gen-example-manifest.mjs writes before each build. The viewer
// loads it with a dynamic import, so it stays out of every other page's bundle;
// the single-file build inlines it.

export type ExampleFile = { path: string; text: string; exec?: boolean }
export type ExampleManifest = { root: string; files: ExampleFile[] }

export type ExampleSet = {
  title: string
  /** The zip is <zip>.zip and unpacks into a folder named <zip>. */
  zip: string
  load: () => Promise<ExampleManifest>
  /** A few words per path, shown under the file name. Backticks mark code. */
  notes?: Record<string, string>
  /** The file selected first. Defaults to README.md, then the first file. */
  first?: string
  /** Folders that start collapsed in the list, e.g. 'evidence'. */
  collapsed?: string[]
  /** An extra README.txt for the zip, when the folder has no README of its own. */
  readme?: string
}

export const EXAMPLE_SETS = {
  'agentic-transfer': {
    title: 'Agentic development with TLA+',
    zip: 'agentic-transfer',
    load: () => import('./examples/agentic-transfer.gen.ts').then((m) => m.MANIFEST),
    first: 'README.md',
    collapsed: ['tools', 'evidence', 'prompts', 'variants/python-sqlite-json', 'variants/go-ledger-json', 'variants/rust-sqlite-protobuf'],
    notes: {
      'README.md': 'what this is, and the four commands',
      'context.md': 'decisions, constraints, exclusions',
      'design.md': 'the short design a person reviews',
      'architecture.md': 'the contract every build follows',
      'mapping.schema.json': 'how a build says where each spec action is',
      'spec/WireTransferFixed.tla': 'the checked design',
      'spec/AgentTransferTrace.tla': 'checks a recorded run against the spec',
      'contract/transfer.proto': 'the protobuf messages',
      'tools/check.py': 'runs every check on one build',
      'variants/python-sqlite-json/server.py': 'the Python build',
      'variants/go-ledger-json/main.go': 'the Go build',
      'variants/rust-sqlite-protobuf/src/store.rs': 'the Rust build: the three actions',
    },
  },
} satisfies Record<string, ExampleSet>

export type ExampleSetName = keyof typeof EXAMPLE_SETS

export const isExampleSet = (name: string): name is ExampleSetName => name in EXAMPLE_SETS

/** The README.txt that goes into a chapter's zip. */
export function readme(set: SpecSet): string {
  const width = Math.max(...set.files.map((f) => f.name.length)) + 2
  return [
    `Spec files for "${set.title}", from Think TLA+.`,
    '',
    'You need Java 11 or newer and tla2tools.jar, the TLA+ tools 1.8.0',
    '(https://github.com/tlaplus/tlaplus/releases). Run these commands in this folder.',
    '`pcal.trans` translates the PlusCal into TLA+ and writes it into the same .tla file;',
    '`-nocfg` keeps it from overwriting the .cfg files.',
    '',
    set.commands,
    '',
    'Files:',
    ...set.files.map((f) => `  ${f.name.padEnd(width)}${(f.note ?? '').replace(/`/g, '')}`),
    '',
  ].join('\n')
}
