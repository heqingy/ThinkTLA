# Agentic development with TLA+: a wire transfer, three ways

One checked spec, three agent-written builds, and the tools that check each build against the spec.
This folder goes with the "Build with AI agents" page of Think TLA+.

| Folder or file | What it is |
| --- | --- |
| `context.md` | the decisions, constraints, and exclusions |
| `design.md` | the short design a person reviews |
| `spec/` | `WireTransferFixed.tla`, the behavior TLC checked, and the trace-check module |
| `architecture.md`, `contract/` | the contract every build follows: API, storage, test interface |
| `mapping.schema.json` | how a build says where each spec action lives in its code |
| `variants/` | the builds: `python-sqlite-json`, `go-ledger-json`, `rust-sqlite-protobuf` |
| `tools/` | `check.py` and its parts |
| `prompts/` | reusable prompt templates, numbered by stage, and the prompts the builds were made with |
| `reviews/` | independent reviews of the builds |
| `evidence/` | what `check.py` recorded: `evidence/<variant>/report.json` |

## Run it

You need Java 11 or newer, [uv](https://docs.astral.sh/uv/), and TLC's `tla2tools.jar` in this
folder:

```sh
curl -LO https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar
```

Each build also needs its own toolchain: Go for `go-ledger-json`, and Rust (`cargo`) for
`rust-sqlite-protobuf`. The Python build needs nothing beyond uv.

```sh
uv run --python 3.12 tools/check.py selftest              # the tools, on a test-only fake server
uv run --python 3.12 tools/check.py python-sqlite-json
uv run --python 3.12 tools/check.py go-ledger-json
uv run --python 3.12 tools/check.py rust-sqlite-protobuf
```

`tools/gen_vectors.py` regenerates `spec/vectors.json` from TLC; `check.py` fails if the committed
file differs.

Each run prints one summary line and writes `evidence/<variant>/report.json`. It exits 0 when the
fixed build passes every check and the deliberate bug, if the build has one, is caught. `selftest`
also runs 18 deliberate bugs ("controls") in the fake server, and each must be caught by the
check written for it: proof that the checks can fail.

The v1.8.0 download is a rolling build. If yours differs from the one these results were recorded
with, `check.py` says so; add `--any-tlc` to run anyway.

## What each check establishes

| Check | What it shows | What it doesn't |
| --- | --- | --- |
| Model check | `WireTransferFixed` has no overdraft in any of its 61 states | anything about code |
| Test vectors | `spec/vectors.json` is exactly what TLC's state graphs give: 96 edges, 284 refused steps, 3 failure paths | anything about code; they are the input to the unit tests |
| Unit tests | the build's core state machine, run in-process on its stores, takes every edge, refuses every refused step, and follows every failure path | an adapter that isn't atomic across processes |
| Structure | each spec action is one core function, the core does no I/O, and the mapping points at real lines | that the core is right: read it next to the spec |
| Conformance | each of the 96 steps of the bounded model gives the same state and the same event in the build, and every step the spec forbids is refused with no change and no event | races: the steps run one at a time |
| Concurrency scenarios | the risky overlap, forced every run with a gate that both transfers must reach, ends the way the spec allows; the responses, the six events, and a final snapshot all agree | schedules the scenarios don't force |
| TLC trace check | each recorded run is a behavior of the spec; the scenario checks that the run is complete | runs you didn't record |
| Runtime checks | `NoOverdrafts` and `Alice + Bob + InFlight = 2` held in every sample, and the monitor had good samples | they detect a violation; the code must prevent it |
| Probes | a reset makes older requests answer `stale`; responses describe their own action even when storage changes right after; errors are JSON | other schedules of the same kind |
| `mapping.json` check | the functions it names are where it says | that the mapping is right in every way |

## What this doesn't guarantee

- TLC checks the bounded design: two transfers, amounts 1 or 2. It doesn't check the code.
- Conformance checks that the code agrees with the spec on those states, through the projection in
  `mapping.json`. A wrong projection can hide a wrong build.
- Trace checks cover the recorded runs. Runtime checks detect; the conditional debit prevents.
- An agent's review can miss things, like any review.
- Crashes, recovery, retries, authentication, and real banking are out of scope. Finite traces say
  nothing about whether every transfer eventually finishes.

## Fixtures

Two builds have a deliberate bug behind a flag, so you can watch the checks catch it:

- **python-sqlite-json:** `--fixture read-then-debit` reads the balance, then debits in a separate
  step.
- **go-ledger-json:** `--lock process` gives each of two processes its own lock on a shared ledger
  file.

`check.py` runs each build in both modes. The fixture code is marked `FIXTURE` in the source.
