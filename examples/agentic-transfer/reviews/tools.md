Independent review: tools and shared contract

Reviewed on 2026-11-23. One blocker for the claimed trace evidence, three should-fix coverage gaps, and one nit documenting a verified limitation. The supplied trace checker **does reject an unmatched suffix**. Conformance **can pass with a wrong projection**; that limitation is already acknowledged in the README.

Read `architecture.md`, both relevant TLA+ modules and their configs, the as-sent prompts, `check.py`, `gen_conformance.py`, `scenarios.py`, `trace2tla.py`, `invariants.py`, and the supporting client, gate and TLC runner. Source outside `reviews/` was not changed. All builds, data, mutants and generated TLC files used for the review were under `/tmp`.

Commands below run from `examples/agentic-transfer`, except the baseline block explicitly changes directory. [reproduce.py](reproduce.py) is the review's standalone driver; it uses only Python's standard library and the supplied tools. It prints observations rather than treating a reproduced bug as a driver failure. Stress iteration numbers can vary.

For a fresh session, create the scratch copy once (use a fresh path if this one exists):

```sh
python3 - <<'PY'
from pathlib import Path
import shutil
source = Path.cwd()
target = Path('/tmp/agentic-transfer-review')
shutil.copytree(source, target, ignore=shutil.ignore_patterns(
    'target', 'bin', '.venv', '__pycache__', 'build'))
print(target)
PY
```

The unmodified baseline commands were:

```sh
cd /tmp/agentic-transfer-review
uv run --python 3.12 tools/check.py python-sqlite-json --tlc /tmp/tla-tools/tla2tools.jar
uv run --python 3.12 tools/check.py go-ledger-json --tlc /tmp/tla-tools/tla2tools.jar
PATH=$HOME/.cargo/bin:$PATH uv run --python 3.12 tools/check.py rust-sqlite-protobuf --tlc /tmp/tla-tools/tla2tools.jar
```

All three exited 0: 61 model states, 96/96 conformance edges, 284/284 disallowed steps refused, all three fixed scenarios passing, and both deliberate fixtures caught. The jar SHA-256 matched the shipped pin, `fdffef247f563ef6edbfd44958d2a82db79e7564e07cb673262d896353fa6713`; TLC identified itself as `2026.11.19.180144 (rev: bc1b506)`. The four source-tree spec copies also matched `public/specs/` byte-for-byte. The scratch run correctly reports that those originals are absent from the standalone copy.

**T1 — blocker: a completed scenario passes with no event observations.**

Spec actions: all three; completeness of the recorded implementation run. Locations: `tools/scenarios.py:91`, `tools/scenarios.py:96`, `tools/scenarios.py:128`; `tools/trace2tla.py:67`; `spec/AgentTransferTrace.tla:33`.

The scenario never requires the expected six events or reconciles the last event with a final observed state. TLC correctly accepts an empty finite trace from Init, but the scenario treats that as trace evidence for two completed transfers. A truncated valid prefix has the same problem. Event `seq` is written to TraceData but never checked for strict increase.

A wrapper probe keeps the service unchanged and replaces only the returned event list:

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review scenarios
```

Relevant observed output:

```text
empty_events:
  passed: true
  outcome.passed: true
  trace: {"accepted": true, "events": 0}
  runtime.held: true
```

I also ran the entire checker against a scratch-only mutation of the Python event endpoint, not just the helper. Reproduce from the example root with a fresh mutant directory:

```sh
python3 - <<'PY'
from pathlib import Path
import shutil
root = Path('/tmp/agentic-review-empty-events')
shutil.copytree(Path.cwd(), root, ignore=shutil.ignore_patterns(
    'target', 'bin', '.venv', '__pycache__', 'build', 'reviews'))
p = root / 'variants/python-sqlite-json/server.py'
s = p.read_text()
assert 'FROM events ORDER BY seq' in s
p.write_text(s.replace('FROM events ORDER BY seq', 'FROM events WHERE 0 ORDER BY seq'))
PY
cd /tmp/agentic-review-empty-events
uv run --python 3.12 tools/check.py python-sqlite-json --tlc /tmp/tla-tools/tla2tools.jar
```

Observed exit status: **0**. Relevant output:

```text
fixed PASS: 96/96 edges of the bounded model, 284/284 disallowed steps refused,
3/3 scenarios (outcome, TLC trace, runtime)
fixture CAUGHT by: overlap-overdraft outcome, overlap-overdraft runtime
```

The report contained `fixed_passed: true`, `fixture_caught: true`, fixed trace event counts `[0, 0, 0]`, and fixture trace acceptance `[true, true, true]`. Even the deliberately overdrawing fixture's trace was accepted, because the endpoint supplied no evidence. Mapping checks still passed: the mutation changed no line numbers.

Suggested fix: for these completed scenarios require one Start, CheckAndWithdraw and Deposit for each requested ID, in a six-event trace accepted by TLC. Require strictly increasing sequence numbers, and compare the final event to a final `/_test/state` snapshot and the completed responses/balances. Check that refused actions create no events during conformance as well. Add missing/prefix/duplicate-sequence negative controls. Preserve the general trace checker's ability to accept legitimate finite prefixes; enforce scenario completeness in the scenario layer.

The blocker is the public chapter's claim of checked run evidence, not a flaw in TLC or a claim that all runtime checks were bypassed.

**The unmatched-suffix check works.**

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review trace
```

Observed:

```text
valid         {"accepted": true,  "events": 6}
bad_suffix    {"accepted": false, "events": 7, "tlc": "Error: Deadlock reached.", "unmatched_event": 7}
duplicate_seq {"accepted": true,  "events": 6}
empty         {"accepted": true,  "events": 0}
```

The bad suffix is an extra Deposit(1) after both transfers are Done, with an unchanged observed state. `TraceNext` has no stuttering alternative while `i <= Len(Trace)`, so TLC deadlocks exactly at event 7. Do not add a pre-terminal unconditional stuttering branch; that would mask the suffix.

**T2 — should fix: runtime monitoring passes when every sample fails.**

Invariants: `NoOverdrafts`, `MoneyConservedWithInFlight`. Locations: `tools/invariants.py:53`, `tools/invariants.py:101`, `tools/scenarios.py:103`, and `tools/scenarios.py:128`.

`Sampler` records request errors but computes `held` only from the absence of violations. Zero successful observations therefore produce a successful runtime verdict.

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review scenarios
```

The `unavailable_invariants` probe makes every invariant request fail. Observed:

```text
passed: true
runtime: {"samples": 0, "violations": [],
          "errors": ["invariants unavailable", "invariants unavailable"], "held": true}
```

Suggested fix: require successful samples and no unaccounted sampling errors for a passing monitor verdict. Distinguish an unavailable monitor from a violated invariant; both must prevent the advertised all-checks-passed result. Add a negative control where the endpoint always returns an error. Validate the sample schema inside the error-handling boundary too, so malformed samples cannot silently terminate the sampling thread.

**T3 — should fix: successful transfer responses are barely checked.**

Spec action: `Deposit` and the completed transfer response. Locations: `tools/scenarios.py:93` and `tools/scenarios.py:94`.

The outcome check coerces `ok` to a bool and checks aggregate balances. It never validates response ID, amount or phase, nor even that `ok` is a JSON boolean. This misses real response races such as G2.

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review scenarios
```

The `wrong_response` probe changes only response fields after executing the real transfer. Observed:

```text
passed: true
responses:
  1: {"id": 99, "amount": 99, "ok": true,  "phase": "started"}
  2: {"id": 99, "amount": 99, "ok": false, "phase": "started"}
```

Suggested fix: require each response's ID and amount to match its request, `phase == "done"`, and a boolean `ok`; reconcile them with the final trace. Add production endpoint checks for invalid requests, duplicate IDs, and response Content-Type. The latter matters because the custom client decodes according to the configured encoding rather than checking the response header.

**T4 — should fix: a forced-overlap scenario can pass without a single gate arrival.**

Spec action: `CheckAndWithdraw`; coverage of its overlap schedule. Locations: `tools/scenarios.py:62`, `tools/scenarios.py:88`, `tools/scenarios.py:105`; `tools/gate.py:38`.

The scenario arms the coordinator but never verifies that either process called it. If neither arrives, there is no waiting call to time out, so there is no warning either.

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review scenarios
```

The `absent_gate` case launches the unchanged service without `--gate-url` but runs the normal `overlap-overdraft` scenario, which arms a coordinator. Observed:

```text
gate_arrivals: 0
passed: true
outcome.passed: true
trace.accepted: true
runtime.warnings: []
```

Suggested fix: verify that the expected two distinct transfer IDs reached `withdraw-decision` in the armed generation before counting the forced-overlap coverage. Keep timeout handling consistent with the contract's warning policy, but do not report a missing gate as a successfully forced overlap. Add ungated stress separately; the gate's schedule is only one schedule.

**T5 — nit / verified limitation: a fabricated projection passes every conformance edge.**

Spec action: `Deposit`; mapping of stored `balance`. Locations: `tools/gen_conformance.py:41`, `tools/gen_conformance.py:74`; the limitation is already disclosed in `README.md:58`. This is a negative-control mutation, not an allegation that a shipped build fabricates balances.

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review projection
```

The probe creates a temporary Python variant in which Deposit credits zero to Bob, and `project()` computes Bob as `2 - Alice - InFlight` instead of reading Bob's stored balance. It calls the unchanged conformance runner through an adapter to the actual service methods. Observed:

```text
wrong projection conformance:
  edges_passed: 96; edges_total: 96
  refused: 284; refused_total: 284; passed: true
projected balance: {"alice": 0, "bob": 2}
stored balance:    {"alice": 0, "bob": 0}
independent invariants: conserved_with_in_flight: false
```

Conformance alone does not validate the observation function. This mutant would be caught by the ordinary scenarios' separate balance/invariant reads; I am not claiming the whole checker accepts it. Suggested improvement: retain this negative control as an executable teaching example, and cross-check the projection against independently read storage/API values at action boundaries. Human inspection of the projection remains necessary. The existing README caveat is accurate.

Shared review observations: all supplied `mapping.json` function lines and fixture markers were checked against source, and none pointed at the wrong code. `check_mapping` only checks substrings/presence, as its schema documentation says; it is not an AST or atomicity verifier. The three fixed builds' events/ledger folds really derive from storage. Normal actions use the appropriate database transaction or cross-process lock. The production protobuf tags and types match the shared contract. Python and Go use only standard libraries; Rust's lockfile contains public registry sources and checksums. A fresh direct crates.io fetch was blocked by DNS in this environment, so public-network reproduction is not independently certified.

The review's 200 reset-separated stress batches per build each produced 400 HTTP 200s and 1,200 expected duplicate-ID 409s, with no sampled invariant failures or unmatched retained events. Go and Rust used their declared two-process topology. The additional overlapping-reset runs exposed lifecycle/response gaps described in the individual reviews. The original contract does not state that reset is idle-only; owners should settle that shared contract decision explicitly. No spec claim about arbitrary resets, retries, recovery, or liveness follows from the bounded model.

For a single concrete example in the chapter, G2 is easy to show: a perfectly legal transfer commits, reset clears the ledger, and the handler answers 200 with amount 0 and an empty phase. It makes the distinction between atomic storage actions and an unprotected response read visible without changing the money-safety spec.

Owner response / decision: pending; only review artifacts were added.

## Round 2

Rechecked current sources on 2026-11-23 in `/tmp/agentic-transfer-followup-tv37ka1e/examples/agentic-transfer`, copied without build artifacts. The tutorial's `public/specs/` was also copied so the original-spec comparison ran. Only the four review Markdown files were edited in the source folder. All four commands exited 0, using temporary uv/Go caches:

```sh
export PATH="$HOME/.cargo/bin:$PATH"
uv run --python 3.12 tools/check.py selftest --tlc /tmp/tla-tools/tla2tools.jar
uv run --python 3.12 tools/check.py python-sqlite-json --tlc /tmp/tla-tools/tla2tools.jar
uv run --python 3.12 tools/check.py go-ledger-json --tlc /tmp/tla-tools/tla2tools.jar
uv run --python 3.12 tools/check.py rust-sqlite-protobuf --tlc /tmp/tla-tools/tla2tools.jar
```

Each fixed mode passed 96/96 edges, 284/284 refusals, 3/3 scenarios and 5/5 probes. All deliberate fixtures were caught; selftest caught 12/12 controls by their designated checks. The pinned jar, 61 model states, spec-copy comparison and mapping checks passed. Function locations, projections, transaction/lock boundaries, fixture markers and protobuf fields were also inspected directly.

- **T1 resolved.** `tools/scenarios.py:87` requires all six ordered actions and strictly increasing sequence numbers; `tools/scenarios.py:112` reconciles the final event, snapshot, balances and responses. `tools/gen_conformance.py:49` checks event/state agreement, and `tools/gen_conformance.py:119` rejects events from refused steps. Selftest caught `events-missing`, `events-prefix`, `events-duplicate-seq` and `refused-step-event`. The existing `scenarios` reproducer independently rejected empty/prefix events and duplicate sequences.
- **T2 resolved.** `tools/invariants.py:35` validates samples, `tools/invariants.py:117` catches sampling-thread failures, and `tools/invariants.py:138` requires successful samples with zero failed samples. `tools/scenarios.py:210` makes unavailable monitoring fail the scenario. Selftest caught `invariants-down` and `invariants-schema`; the `unavailable_invariants` review case now fails `monitor` with `held: false`.
- **T3 still open — should fix, partial fix.** `tools/scenarios.py:71` now checks all response fields and requires boolean `ok`; `tools/client.py:186` validates production Content-Type, and `tools/probes.py:60` checks invalid requests and duplicates. Selftest caught `wrong-response`, and the original wrong-ID/amount/phase review case now fails. However, equality at `tools/scenarios.py:78` accepts JSON `true` as numeric `1`. The `scenarios` reproducer's `boolean_response` case returned `id: true` for transfer 1 and `amount: true` for transfer 2 and still reported `passed: true`, with no failed checks. Require exact integer types for both fields before comparing their values; add this case to selftest.
- **T4 resolved.** `tools/scenarios.py:187` requires arrivals from both IDs and rejects gate timeouts; `tools/gate.py:33` clears arrivals on each arming. Selftest caught both `no-gate` and `gate-in-lock`; the review's `absent_gate` case now fails `gate`.
- **T5 still open — nit / disclosed limitation.** `tools/gen_conformance.py:44` and `tools/gen_conformance.py:64` still trust the projection, as disclosed at `README.md:61`. The `projection` reproducer passed 96/96 edges and 284/284 refusals, including event checks, while projected Bob was 2, stored Bob was 0, and independent conservation was false. Retain this negative control and manual projection inspection; event agreement alone cannot establish a truthful projection.

**T6 — new, should fix: a response probe can pass without the competing action succeeding.** Locations: `tools/probes.py:193`, `tools/probes.py:215` and `tools/probes.py:247`; contract: `architecture.md:159` requires the after-commit gate outside the storage boundary. The existing `after-commit-control` reproducer moves only Python Start's gate inside its transaction in a temporary mutant. The competing Start(2) then returns **500** at the SQLite busy timeout, yet `step-response` reports **`passed: true`**, `problems: []`, and `meanwhile: "Start(2, amount 1): 500"`. The original response is correct because the intended interference never happened. Step/reset probes merely print the competing step's status. Require that the competing operation commits its expected state while the first call remains held, check its response/status and gate timeouts before release, and retain this mutation as a negative control. The shipped implementations place their gates correctly; this finding concerns the new probe's evidence.

The unmatched-suffix behavior remains correct at `spec/AgentTransferTrace.tla:29`: the `trace` reproducer accepted six valid events and rejected an extra Deposit at event 7. Empty traces and duplicate sequence numbers still pass the general trace checker; scenario/conformance checks now enforce completeness and sequence order separately.

Additional review commands used the same temporary root:

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-followup-tv37ka1e/examples/agentic-transfer scenarios
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-followup-tv37ka1e/examples/agentic-transfer projection
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-followup-tv37ka1e/examples/agentic-transfer trace
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-followup-tv37ka1e/examples/agentic-transfer after-commit-control
```

Also ran `reset-epoch <variant>`, `boundaries <variant>` and `http-errors <variant>` for all three builds, plus `python-observation` and `rust-test-error`, through that same driver. Logs and suite evidence remain in the temporary review tree. Still open: T3 and T6 (should fix), T5 (nit / known limitation). Python's existing P3 JSON-error finding also remains open in its own review.

## Round 3

Repeated all four `uv run --python 3.12 tools/check.py <name> --tlc /tmp/tla-tools/tla2tools.jar` runs in `/tmp/agentic-transfer-r3-hjvrj1bi/examples/agentic-transfer`, with Cargo on PATH. All exited 0: each fixed mode passed 96/96 edges, 284/284 refusals, 3/3 scenarios and 5/5 probes; fixtures were caught, and selftest caught **16/16 controls**. Mapping and spec-copy checks passed; tested source hashes match the current source.

- **T3 resolved.** `tools/client.py:131` compares nested values with exact types, and `tools/client.py:143` requires integer ID/amount and boolean `ok`. These checks are used at `tools/scenarios.py:78`, `tools/gen_conformance.py:44` and `tools/probes.py:336`. The earlier `scenarios` reproducer's `boolean_response` case now fails `responses` for both boolean fields. Selftest caught `boolean-response` through scenario response checks and `integer-ok-state` through conformance.
- **T6 resolved.** `tools/probes.py:251` rejects timeouts or a held call finishing early; `tools/probes.py:282` and `tools/probes.py:320` require successful competing requests and verify their committed state before release. The earlier `after-commit-control` reproducer now reports `passed: false` for the competing Start's 500 and missing committed state. Selftest's `gate-in-transaction` control fails all three response probes; all three pass on each fixed implementation.
- **P3 regression coverage verified.** `tools/probes.py:104` tests `OPTIONS` and `M'ETH`; `tools/probes.py:147` requires a valid JSON error. The earlier Python `http-errors` reproducer passes both cases, and selftest catches `json-template-errors` through `probe/api`.
- **T5 remains a disclosed limitation**, as documented at `README.md:61`: conformance still trusts the projection. It is not a blocker or should-fix.

The earlier reproducers were run with `uv run --python 3.12 reviews/reproduce.py --root <the temporary copy>` and the cases named above. No new blocker or should-fix was found in this follow-up.

converged
