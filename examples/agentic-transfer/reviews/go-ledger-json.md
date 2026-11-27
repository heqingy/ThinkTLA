Independent review: go-ledger-json — Claude Sonnet 5.5

Verdict: two should-fix findings; no blocker in the three locked ledger actions. Reviewed source and as-sent prompt on 2026-11-23. Locations are relative to the example root. Scratch setup and the common driver are in [tools.md](tools.md) and [reproduce.py](reproduce.py).

The unmodified check exited 0:

```sh
cd /tmp/agentic-transfer-review
uv run --python 3.12 tools/check.py go-ledger-json --tlc /tmp/tla-tools/tla2tools.jar
```

```text
fixed PASS: 96/96 edges of the bounded model, 284/284 disallowed steps refused,
3/3 scenarios (outcome, TLC trace, runtime)
fixture CAUGHT by: overlap-overdraft outcome, overlap-overdraft TLC trace at event 4,
overlap-overdraft runtime
```

**G1 — should fix: an old request can execute a transfer created after reset.**

Spec actions: `Start`, `CheckAndWithdraw`, `Deposit`, and the test reset to `Init`. Locations: `variants/go-ledger-json/main.go:287`, `main.go:291`, `main.go:186`, and `main.go:232`.

Each action takes the correct file lock, but a production request carries only an ID between actions. Reset can erase that ID, and a new Start can reuse it before the old request reaches its next action. The old request then operates on the replacement transfer.

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review reset-epoch go-ledger-json
```

Observed, with the fixed `--lock file` mode and two processes sharing one ledger:

```text
old request {"id": 1, "amount": 1}
new epoch Start(1,2) [200, {"state": {"amount": [2, 0], ...}}]
old request response {"amount": 2, "id": 1, "ok": true, "phase": "done"}
balances {"alice": 0, "bob": 2}
```

The existing gate pauses only the first request, after its Start. The second process resets and starts the replacement. Releasing the first request completes the replacement. No source change is needed. The shipped scenarios reset only while idle, so their gate never tests this schedule.

Suggested fix: explicitly define and enforce reset quiescence across the processes, or carry a storage generation through the request and reject an action from an obsolete generation. A shared lifecycle lock for requests and an exclusive lifecycle lock for reset can coexist with the three separate action-level locks. Do not make the whole transfer one ledger action.

This concerns overlapping reset with `--test-hooks`, not an overdraft in normal operation. If reset is intended to be idle-only, make that an explicit, enforceable contract.

**G2 — should fix: a completed transfer can return HTTP 200 with no transfer result.**

Spec action: `Deposit`, specifically its production response; the same observation boundary affects the step interface. Locations: `variants/go-ledger-json/main.go:295`, `main.go:296`, `main.go:305`, and `main.go:340`.

Deposit releases its lock before the handler calls `snapshot()` for the result. Reset can truncate the ledger in that interval. The next snapshot contains the zero-value transfer, and the handler sends it as a successful completed transfer. This is separate from G1: even with no ID reuse, the response can be wrong.

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review stress go-ledger-json --cycles 200 --reset-race
```

The ungated stress uses two processes, seven concurrent valid transfer requests and one reset per batch. In the final 200-batch run, cycle 8 returned:

```json
{"status": 200, "body": {"amount": 0, "id": 2, "ok": false, "phase": ""}}
```

There were further examples at cycles 52, 132 and 152. Storage invariants and retained event transitions all passed. The schedule is Deposit commits and unlocks, reset truncates and unlocks, then the response snapshot reads the empty ledger. This violates the response contract's amount and `phase: "done"` despite a successful HTTP status. The tools currently inspect only `ok` and final balances, so even a malformed successful response can pass; see tools finding T3.

The test-step and reset handlers also reacquire a read lock for their response after releasing the write lock. A concurrent action can therefore change the returned state between the requested operation and its observation.

Suggested fix: capture and return the post-action state/result while the action still holds its lock; send that value after releasing the lock. Return reset's Init projection from inside its reset lock as well. Address the cross-reset request identity separately as in G1.

Other checks: Start, CheckAndWithdraw and Deposit each hold an exclusive flock around their fold/decision/append; each append is one `Write` call. Readers use shared flocks. Events are actual ledger prefixes, not reconstructed from expected spec outcomes. The fixed gate is before the lock. Mapping locations and fixture markers are correct. Go has no third-party dependencies; absence of `go.sum` is appropriate here. Ignored filesystem/lock errors deserve hardening for a broader service, but crashes and recovery are explicitly outside this example; I did not label hypothetical I/O failures as findings.

Ungated reset-separated stress:

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review stress go-ledger-json --cycles 200
```

```text
cycles_completed: 200; status_counts: {"200": 400, "409": 1200}
bad_responses: []; invariant_failures: []; event_failures: []; errors: []
```

Both processes shared the ledger throughout. Eight concurrent requests competed for the two IDs in each batch; only two could start. I found no money-safety failure in that supported execution.

Owner response / decision: pending; no implementation fixes applied by this review.

## Round 2

Verified the revised contract, fix prompt and implementation. The unmodified check exited 0: 96/96 edges, 284/284 refusals, 3/3 scenarios and 5/5 probes; the two-process fixture still overdraws and is caught.

- **G1 resolved.** `main.go:184` checks the captured epoch under the exclusive file lock for every action. `main.go:288` replaces the ledger with the next epoch while holding that lock. The old reset-reuse reproducer now returns `[409, {"error":"stale"}]`, with epochs `[2,3]` and unchanged replacement state/events. A separate stale-Deposit schedule also passed across the two processes.
- **G2 resolved.** `main.go:195` folds the stored result before unlocking, and the handler at `main.go:356` uses that captured row. Step and reset responses also use captured values. The after-commit deferred calls run after `unlock()` because of Go's reverse defer order. All response probes forced successful interference and returned their original snapshots, including a completed transfer whose ledger was reset before its reply.

Commands run from the example root, using the fresh scratch copy:

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 reset-epoch go-ledger-json
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 boundaries go-ledger-json
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 http-errors go-ledger-json
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 stress go-ledger-json --processes 2 --cycles 200
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 stress go-ledger-json --processes 2 --cycles 200 --reset-race
```

Two-process stress produced 400 successes/1,200 refusals with resets between batches, and 399 successes/1,001 refusals with overlapping resets, including 344 stale responses and 200 successful resets. Both runs reported zero bad responses, invariant failures, event-transition failures or probe errors; no empty successful response recurred. Reset snapshots and epoch increments matched. Unsupported methods returned valid JSON errors. Mapped functions, fixture markers, epoch-line exclusion from events, and both gate placements match the contract. No new blocker or should-fix found in this build.

converged

## Round 2 — follow-up verification

Rechecked the current source on 2026-11-23. The requested `tools/check.py go-ledger-json --tlc /tmp/tla-tools/tla2tools.jar` run exited 0: 96/96 edges, 284/284 refusals, 3/3 scenarios, 5/5 probes; the two-process fixture was caught. Commands and the fresh temporary-copy location are recorded in [tools.md](tools.md).

- **G1 resolved.** `variants/go-ledger-json/main.go:184` checks the request epoch under the exclusive file lock before each action; `main.go:288` advances it under reset's lock. The suite's `stale-epoch` probe and `reviews/reproduce.py reset-epoch go-ledger-json` returned JSON 409 `stale` without changing the replacement state/events. `boundaries go-ledger-json` also verified stale Deposit across the two processes.
- **G2 resolved.** `variants/go-ledger-json/main.go:195` captures the projection and transfer before unlock; `main.go:356` uses that transfer for the response. Reset captures its state at `main.go:294`, and step returns the captured projection at `main.go:401`. All three suite response probes and the `boundaries` reproducer passed with successful interference. Go's deferred unlock runs before the deferred after-commit gate.

All mapping locations and fixture markers match the source. The API probe and `http-errors go-ledger-json` returned JSON errors. No new blocker or should-fix finding was observed.

converged
