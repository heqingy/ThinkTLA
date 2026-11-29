# Think TLA+

By Heqing Ya.

An interactive introduction to TLA+, built with Nextra 4 (MDX + Next.js + React) and `motion` for
animation. The first example is a thread-safe counter. It walks through all four steps: specify,
define correctness, run TLC, and fix. Seven advanced examples follow.

## Run it

Requires Node 22 (`nvm use 22`).

```sh
npm install
npm run dev            # http://localhost:3000
npm run build          # static export to out/, plus the Pagefind search index
npm run serve          # serve out/ on http://localhost:3124
npm test               # model-checker unit tests (Node's built-in runner)
```

`scripts/dev-bg.sh` starts the dev server in the background on port 3123. `scripts/shoot.mjs`
takes screenshots with the system Chrome (add `--dark`, `--mobile`, or `--only=<name>`).

## Publish

`.github/workflows/pages.yml` publishes the site to GitHub Pages on every push to `main`, and can
also be run by hand from the Actions tab. It runs `npm ci`, the typecheck and the tests, builds
the site with search, builds the single file, and adds it to the site as `/think-tla.html`.

One-time setup: in the repository's Settings → Pages, set **Source** to **GitHub Actions**.

A project site lives under `/<repo>/`, so the workflow passes that prefix to the build as
`PAGES_BASE_PATH` (from `actions/configure-pages`). With a custom domain the prefix is empty. To
check a subpath build locally:

```sh
PAGES_BASE_PATH=/ThinkTLA npm run build
node scripts/serve.mjs 3125 --base /ThinkTLA                 # out/ only under /ThinkTLA/
node scripts/check-links.mjs http://localhost:3125/ThinkTLA      # every internal link and #fragment
node scripts/check-redirects.mjs http://localhost:3125/ThinkTLA  # no failed requests, old URLs, search
```

Plain `npm run build` stays at the root, and the same two checks run against
`http://localhost:3124`.

## Layout

| Path | What it is |
| --- | --- |
| `content/` | The chapters (`.mdx`) and the sidebar order (`_meta.ts`) |
| `components/` | Interactive widgets used from MDX |
| `lib/checker.ts` | A generic breadth-first model checker, the same search TLC does |
| `lib/counter.ts` | The counter spec: label placements, fairness, the property check, schedules |
| `lib/liveness.ts` | `<>P` under no / weak / strong fairness: finds a fair loop of non-P states (a lasso) |
| `lib/flags.ts` | The fairness example (`has_run[i]`, with and without a contended lock) |
| `components/views.ts` | How each spec's states are drawn as boxes in the state graph |
| `lib/sources.ts` | Code shown on the pages (PlusCal, the TLA+ translation, model config) |
| `styles/globals.css` | Design tokens (one color per process) and all widget styles |

## TODO: coming chapters

Listed under "Coming chapters" in Further reading (`/next#coming-chapters`), not written yet:

1. **Reading plain TLA+:** the counter as plain TLA+ (no PlusCal): `Init`/`Next`, `\A`/`\E`,
   `UNCHANGED`, `EXCEPT`, records, sequences, and an operator cheat sheet.
2. **Refinement:** TLC checks that the fixed counter implements a one-step atomic-increment spec
   (`INSTANCE` plus a refinement mapping, checked as a `PROPERTY`).
3. **Making big models checkable:** model values, symmetry sets, `CONSTRAINT`, and `-simulate`.

## Single-file edition

```
npm run build:single      # → dist-single/think-tla.html (about 2.2 MB)
node scripts/check-single.mjs
```

One HTML file with every page, widget, font, and spec download inside it. It opens straight from
disk (file://) with no network. `single/` holds a small Vite + MDX build of the same `content/`
and `components/`:

- pages switch by URL fragment (`#/counter/check`, or `#/counter/check:heading-id` for a heading)
- the three Nextra components the pages use (Callout, Cards, Steps) have stand-ins in
  `single/nextra-shim.tsx`
- the sidebar order and labels come from the same `_meta.ts` files as the site

Search works offline. Pagefind can't, because it fetches its index and WebAssembly as separate
files, which browsers block for pages opened from disk. Instead, `single/search-index.ts` builds an
index of every h2/h3 section from the MDX at build time, and `single/Search.tsx` searches it with
MiniSearch (prefix and typo-tolerant matching, highlighted snippets; `/` or Ctrl+K focuses it).
Section ids are slugged the same way as the rendered headings, so a result scrolls to its heading.
Text that only the widgets render, such as their captions, isn't indexed.

`scripts/check-single.mjs` opens the file from disk with all network access blocked and checks
every page, search, a model-checker run, the downloads, and dark mode.

File links (`SpecLink`) open the page's folder viewer (`spec-files:open`). In the agentic chapter
they open a preview dialog instead (`spec-files:preview`, `components/FilePreview.tsx`, mounted
once in the chapter): the file with its line or range marked, where the reader is, with the
folder viewer one button away. `node scripts/check-preview.mjs [http://localhost:3124 | single]`
checks it in a browser, and that other pages' links still open their viewer.

## Pages

The sidebar (`content/_meta.ts`) has four groups, labeled by separators; a separator without a
title is a divider. Groups are labels, not pages. URLs are stable: only three pages moved, and
their old URLs redirect (see below).

- `/`: **Start here.** The statement (agents write code fast; you define correct by specifying it),
  what the guide teaches, and three reading paths.
- **Foundations**
  - `/what`: **See model checking work.** The lost update, test vs. check, the four steps, what
    TLA+ can and can't do, and one next step: the counter.
  - `/counter/*`: **Shared counter.** Model the system, Read the PlusCal spec, Define correctness,
    Run the model checker, Fix the design, Leads-to and fairness.
  - `/wire-transfer`: sets, `with` nondeterminism, a check-then-act overdraft, and an invariant vs.
    an eventually-property for money in flight. Its fixed spec is the contract in `/agentic`.
- **Use specs with AI agents**
  - `/why`: **Why precise specs matter.** Natural language is ambiguous (the watermelon joke), code
    isn't (C++ aside, collapsed), and more code now starts as words. Covers "consistent" and
    "isolation level", then spec-driven development.
  - `/agentic`: **Build with AI agents.** A workflow of seven stages, each with a gate, run on
    `WireTransferFixed.tla` as a contract for three agent-written builds
    (Python/SQLite/JSON, Go/text ledger/JSON, Rust/SQLite/protobuf) in `examples/agentic-transfer/`,
    and how to reproduce it and apply it to your project.
    `tools/check.py` runs a test per edge of TLC's graph, forced overlaps, TLC trace checks of
    recorded runs, and runtime checks. The page reads the folder through a manifest that
    `scripts/gen-example-manifest.mjs` writes before each build (honoring `.shipignore`); its
    widgets are `components/Agentic*.tsx` (`AgenticWorkflow` at a glance, `AgenticToyFlow` for the
    example's files at each stage) and `RaceAnimation.tsx`, its data `lib/agentic.ts`
- **Deep dives**
  - `/advanced/*`: **Case studies**, in rising difficulty. `/advanced` is **Choose an example**: each
    chapter's problem, prerequisite and new idea, and reading paths. Each chapter has its own spec in
    `public/specs/`, a browser model in `lib/<slug>.ts` whose counts are pinned to TLC in
    `lib/<slug>.test.ts`, widgets in `components/`, and styles in `styles/advanced/<slug>.css`:
    - `stuck-transition`: the hidden work-item state; a crash between two writes leaves a resource
      stuck; fixed by writing both atomically
    - `split-brain-restart`: two controllers run one restart; two fixes (task-carried IDs,
      generation numbers) as spec diffs
    - `cdc-cache`: a binlog-first two-phase commit lets the cache get ahead of the table; five
      rule sets compared
    - `lossy-network`: the counter as a service over a network that loses messages; a retry counted
      twice, an idempotency key, an unsafe and a safe key expiry, and fair loss as `fair+`
    - `orphan-cleanup` (the capstone): a sharded control plane's orphan collector kills a healthy
      machine after an ownership move; fencing-token fix; a grace period that only works if
      staleness is bounded
    - `blue-eyed-islanders` (optional): a challenge. The puzzle in plain TLA+ (`BlueEyes.tla`):
      knowledge as possible worlds, the announcement and each night as public updates. TLC checks
      every eye coloring of 3 islanders (4 and 5 by editing the config); a worlds explorer in
      `lib/islanders.ts`, pinned to TLC in `lib/islanders.test.ts`
- **Resources**
  - `/run-tlc`: **Run TLC locally.** The counter in real TLC: the spec-file viewer, the commands,
    the results. Fix the design and every chapter's "Run it in real TLC" section link here.
  - `/next`: **Further reading.** The reading list (`#learn-more`), tools beyond TLC (`#tools`), and
    the coming chapters (`#coming-chapters`).
- `/acknowledgements`: **About and acknowledgements.** About the author (`#about-the-author`), how
  I learned TLA+, and how this tutorial was made.

### Moved pages and sections

`lib/moved.ts` lists them. `npm run build` writes a static redirect page at each retired URL
(`scripts/redirect-stubs.mjs`: a script for the fragment, a meta refresh, `rel=canonical`, the
`PAGES_BASE_PATH` prefix); moved sections of live pages redirect in the browser
(`components/MovedRedirect.tsx`); the single file's hash router resolves the same aliases.

| Old | New |
| --- | --- |
| `/advanced/wire-transfer` | `/wire-transfer` |
| `/advanced/agentic-development` | `/agentic` |
| `/counter/run-tlc` | `/run-tlc` |
| `/counter/run-tlc#beyond-tlc` | `/next#tools` |
| `/next#advanced-examples` | `/advanced` |
| `/advanced#tla-practice` | `/agentic` |
| `/advanced#coming-chapters` | `/next#coming-chapters` |
| `/#about-me` | `/acknowledgements#about-the-author` |

## Widgets

Every widget sits in a frame with a **Full screen** button. In full screen, state graphs
(`FitGraph`) re-lay themselves out to fill the whole canvas: rows spread over the height, states
over the width, and the scale grows with the space. Graphs draw past their viewBox (loops,
labels, highlight strokes), and only the visible canvas clips them. That uses the Fullscreen API, or a
fixed overlay where the API isn't allowed. Graphs sit in a `FitBox` (`components/fit.tsx`) that
shrinks them until the whole frame fits in the window. `node scripts/fitcheck.mjs [height]` reports
each frame's height against the window, before and after running it. At 900px every frame fits.
At 800px the error-trace view of the model checker and the test-vs-check widget run slightly over,
and both fit in full screen.

- `Watermelon`: one sentence, two readings as pseudo code, two baskets. An "apple seller" switch
  shows the readings only diverge on some days.
- `ConsistencyTimeline`: a writer and two readers against one database, step by step. Ends with
  three meanings of "consistent" (read-after-write ✓, reads agree ✗, eventual ✓) on the same run.
- `SddDiagram`: straight from words to code (two guesses) vs. through a spec (TLC checks the spec,
  and the code is checked against it).
- `LostUpdate`: the "What is TLA+?" opening animation. Language-neutral pseudo code next to a timeline (Thread 1,
  shared counter, Thread 2) where every read and write is an arrow carrying its value.
- `TestVsCheck`: a flaky CI test (200 runs on a realistic scheduler, red failures, passing
  retries) next to TLC's breadth-first search of the 22-state graph, which fails the same way
  every run. Each state is a box (`temp[1] | counter | temp[2]` plus progress dots). The first
  three expansions zoom in and draw each step with its action label (`T1: read`), marking
  steps that reach an already-seen state. "Expand one state" steps through by hand.
- `StateGraph` (with `layoutGraph`, `useBfs`, `useExplainedBfs`, `useProgress`): the state-graph
  SVG, the camera zoom, and the BFS drivers, shared by `TestVsCheck` and `ModelChecker`.
- `Abstraction`: hides the steps that can't affect the counter.
- `Interleaver`: you schedule the threads, and the behavior builds up as a strip of states
  (`view="pseudo"` or `view="pluscal"`, which adds `pc` markers).
- `CodeTour` / `Stop`: an annotated walk through a spec.
- `Code`: the only code-block component. No line numbers; a gutter appears only for `pc` markers.
- `Formula`: switches between the typeset (KaTeX) and ASCII forms.
- `InvariantCheck`: BFS that checks each state as it's found and stops at the first violation, like
  TLC (21 states found, 3 left on queue for `CounterIsNWhenDone`). In slow steps, a card under the
  new state pulls its values into the formula (`no ⇒ 0 = 2`) before the box gets its ✓/✗
  (`Probe` in `StateGraph`).
- `BehaviorCheck`: walks the counter's 20 behaviors (paths plus a stuttering tail) through the
  graph and evaluates `counter = 2`, `[]`, and `<>[]` along each one. States on the path are gray
  where `counter = 2` is false and green where it's true; the "forever" loop shows the verdict.
- `FairnessLab`: two threads setting `has_run[i]`, in a simple version and one where Thread 1
  keeps taking a lock, under no fairness / `fair` / `fair+`. Draws TLC's counterexample as a
  lasso (prefix plus a flowing loop, or a stutter loop).
- `ModelChecker`: animated BFS over the state graph, with TLC-style console output and error
  trace. Props: `pickN`, `fairness`, `editLabels`.

## Accuracy

The counts in the text and the widgets match TLC 1.8.0 run on the translated PlusCal: distinct
states, states generated, and verdicts for N = 2–4 and all four label placements, the invariant
early stop, and all six fairness cases (simple/lock × none/`fair`/`fair+`). They are pinned in
`lib/counter.test.ts` and `lib/flags.test.ts`.

The fix assigns `temp[self] := counter + 1` under a single `atomicAdd:` label. Keeping all three
original statements under one label fails PlusCal translation ("Missing label"), because a step may
assign a variable only once.

## Adding a chapter

Write a `Spec<S>` (`init`, `next`, `key`, `isTerminal`) for the new example and explore it with
`explore()` from `lib/checker.ts`. Add a `View<S>` in `components/views.ts` to draw its states, and
`StateGraph` with `useExplainedBfs` gives you the animated, zoomable search. Use `checkEventually`
from `lib/liveness.ts` for liveness under fairness. `ModelChecker`'s trace table is still
counter-specific.

## Run it in real TLC

"TLC 1.8.0" in the text means the `tla2tools.jar` from the TLA+ GitHub release tagged v1.8.0.
That release is a rolling pre-release. The copy everything here was verified with reports
`Version 2026.11.19.180144` (rev `bc1b506`), so a later download may print a newer build number.

`public/specs/` holds downloadable `Counter.tla`, `CounterFixed.tla`, and `Flags.tla`, with their
`.cfg` files. Each has been verified with `pcal.trans -nocfg` and TLC 1.8.0. The commands and the
expected output are on the "Run TLC locally" page (`/run-tlc`).

## Review

Independent model reviews of the counter chapters and of the advanced examples were each debated
to convergence. Changes from the first review:

- the safety vs. liveness explanation now uses a stalled behavior
- implementation advice is precise (atomic increment, compare-and-set with retry, lock, or a
  transaction with the right isolation level)
- the model's assumptions are stated explicitly
- the CI run is labeled as simulated
- mobile grid overflow is fixed
- the model-checker graph has a keyboard and touch inspector
- a skip link and a short route cover the property chapter, and the `fair`/`fair+` deep dive is
  collapsible
- there are three prediction challenges
- real-TLC downloads and checker captions are added

## Notes

- `zod` is pinned to 4.1.13 through `overrides`. Nextra 4.6.1's schemas fail on zod 4.6
  ("expected nonoptional" on `children`).
- Next writes `AGENTS.md` on first `dev`. It's safe to delete.
