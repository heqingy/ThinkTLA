Independent review: core refactor — 2026-11-24

Five **should fix** findings, all in the Go storage adapters; no blocker. The fixed cores implement the bounded spec correctly. The findings concern the stronger Store/Tx contract and one blind spot in the refusal tests.

Locations below are relative to `examples/agentic-transfer/`. Only `reviews/` was edited. Builds, generated evidence, fault probes and mutations ran in temporary copies under `/tmp/core-refactor-review-4w3fdmuw/`.

**Validation performed**

Ran each requested command from an unmodified temporary copy, preserving the source-tree spec comparison:

```sh
uv run --python 3.12 tools/check.py selftest --tlc /tmp/tla-tools/tla2tools.jar
uv run --python 3.12 tools/check.py python-sqlite-json --tlc /tmp/tla-tools/tla2tools.jar
uv run --python 3.12 tools/check.py go-ledger-json --tlc /tmp/tla-tools/tla2tools.jar
PATH="$HOME/.cargo/bin:$PATH" uv run --python 3.12 tools/check.py rust-sqlite-protobuf --tlc /tmp/tla-tools/tla2tools.jar
```

All four exited **0**. Each fixed build passed 96/96 conformance edges, 284/284 refusals, 3/3 scenarios and 5/5 probes. Both fixtures were caught; selftest caught 18/18 controls. The first sandboxed attempts could not create HTTP sockets; the complete runs used permission to start the local test services.

Every native store reported 96/96 edges, 284/284 refusals and 3/3 fixed paths. Python also ran 3/3 split paths on both stores. In separate copies, changing the withdrawal comparison from `>=` to `>` made all three native suites fail on **both** stores: 44/96 edges, 130/284 refusals and 1/3 fixed paths passed. These are real tests, although finding CR1 demonstrates a specific mutation they miss.

**CR1 — should fix: Go's memory events share mutable state across transaction boundaries.**

Locations: `variants/go-ledger-json/store.go:60`, `store.go:81`, `store.go:86`; affected assertion: `variants/go-ledger-json/core_test.go:124` and `core_test.go:131`.

Contract: `Store.read` writes nothing; a failed `Atomically` keeps none of its writes; a refused action leaves events unchanged.

`data.clone` and `Events` copy the event slice but retain each `Event.State.Balance` map. `AppendEvent` also retains the map supplied by the core, which is returned to the caller. I reproduced all three leaks after a successful `Start(1, 1)`:

- Changing the returned state's `Balance["alice"]` to `123` changed the already committed event to `123`.
- Assigning `tx.Events()[0].State.Balance["alice"] = 456` inside `Read` changed the committed event.
- Making that assignment inside `Atomically` and then returning `errors.New("abort")` still changed the committed event.

The refusal test's `before` snapshot aliases that same map. To demonstrate the resulting false pass, I inserted this into `guard`, immediately before its `return Refused(...)` at `core.go:44`, in a temporary copy:

```go
if ev := tx.Events(); len(ev) > 0 {
    ev[0].State.Balance["alice"] = 123
}
```

`go test -count=1 ./...` still passed all 96 edges, 284 refusals and 3 paths on both stores. Memory events were corrupted on refusal; the saved comparison value changed with them. Ledger events are reconstructed values, so that mutation did not persist there.

Suggested fix: deep-copy `State.Balance` when storing, cloning and returning events. Add store tests for all three alias paths above, and make the refusal test retain an independent deep copy of its baseline events so it can detect an adapter that violates snapshot isolation.

**CR2 — should fix: the ledger accepts write sets that its chosen record cannot represent.**

Locations: `variants/go-ledger-json/ledger.go:199` and `ledger.go:217`.

Contract: the ledger must refuse a set of writes that is not represented by one permitted ledger record.

Two direct `Atomically` probes returned success while silently discarding requested state:

1. On a fresh ledger, call `PutTransfer(1, Row{Amount: 1, Ok: true, Phase: "started"})`, then `AppendEvent("Start", 1, project(tx))`. The start branch accepts it, but `op=start` folds to `Ok: false`. The state visible inside the callback and the committed state differ.
2. In one callback call `reset(tx)`, then `start(tx, newEpoch, 1, 1)`. The reset branch accepts this and writes only the epoch line. The callback's state contains transfer 1, while the committed state contains no transfers or events. This deliberately invalid combination should be rejected under the contract's one-action rule.

Suggested fix: derive the candidate record, fold it against the original state, and require that it reproduces the complete requested state before writing. Validate reset's empty transfers/events and absence of additional writes too. Add rejection tests for these cases; the current valid-action vectors cannot exercise this adapter promise.

**CR3 — should fix: a failed ledger read is reported as a valid initial state.**

Location: `variants/go-ledger-json/ledger.go:91`; callers at `ledger.go:131` and `ledger.go:142`.

Contract: projections come from stored values, and storage errors produce JSON error responses rather than successful invented snapshots.

After initializing a ledger and committing `Start(1, 2)`, I renamed `ledger.txt` aside and created a directory at that path. `os.ReadFile` then fails with `EISDIR`, but `load` discards the error. `Read` returned success with Alice 2, Bob 0, no transfers and **epoch 0**. The service consequently reports these values as a successful snapshot. The same path is used before action callbacks.

Suggested fix: return and propagate load errors through `Read`, `Atomically`, the service and the transport. Treat a missing ledger as initialization only in the constructor; an existing store must not interpret an unreadable ledger as empty. Add an I/O-error test that requires an error and preserves the previous data.

**CR4 — should fix: a lock-file open failure leaves the Go process mutex locked forever.**

Location: `variants/go-ledger-json/ledger.go:77` through `ledger.go:85`.

Contract: storage failures are handled errors; a failed operation must not prevent every subsequent operation from running.

`lock` acquires `l.mu`, then panics if opening `ledger.lock` fails. The caller's `defer l.lock(...)()` has not obtained its unlock function yet, so no cleanup releases the mutex. The HTTP handler recovers the panic, leaving a running server with a permanently locked store.

I initialized a store, replaced its `ledger.lock` with a directory, called `Read`, and recovered the resulting open error just as the handler does. `s.mu.TryLock()` then returned false with no other operation running. Restoring the lock file cannot release that mutex; subsequent requests wait indefinitely.

Suggested fix: have lock acquisition return an error and release the mutex on every failure before returning. Check `syscall.Flock`'s return value as well; currently its error is ignored and execution proceeds without a confirmed file lock. Test that a failed acquisition is followed by a successful operation after the fault is removed.

**CR5 — should fix: a failed reset commit can erase the entire ledger.**

Locations: `variants/go-ledger-json/ledger.go:203` and `ledger.go:124`.

Contract: reset is one atomic storage operation. Holding the exclusive lock provides serialization, but the truncate-then-write sequence does not provide all-or-nothing behavior on a synchronous write error.

In an isolated Go test process, I created a ledger containing:

```text
op=epoch n=1
op=start id=1 amount=2
```

I then temporarily set the process's soft `RLIMIT_FSIZE` to zero, ignored `SIGXFSZ` so the write returned an error, and invoked `Atomically` with `reset`. Truncation succeeded; writing the new epoch failed with `file too large`. After recovering the panic, the ledger was **empty**, rather than retaining the old state. The test restored the limit on exit. No process crash or power failure was involved. Normal appends also need to consider a write that returns a short count and an error after leaving a partial record.

Suggested fix: prepare reset's replacement file completely, then rename it over the ledger while holding the existing separate `ledger.lock`. For appends, retain the original length and undo a failed partial append before unlocking, propagating any repair failure. Update section 2's reset procedure accordingly and add synchronous write-failure tests. This finding concerns live-process I/O failures, not the crash/recovery guarantees excluded by `context.md`.

**Results for the remaining review questions**

- **Core actions and order:** Python `core.py:51`, Go `core.go:56` and Rust `src/core.rs:59` begin their action groups. Each checks the epoch before the phase and before writes. Start chooses the supplied, transport-validated amount; CheckAndWithdraw computes the new `ok` before conditionally debiting; Deposit conditionally credits Bob, then advances the phase. The new `ok` is a local value until the final row write; using it for the branch preserves the PlusCal assignment dependency within the atomic action. Each records and returns its post-state; Deposit also returns its row. Refusals perform no explicit writes. The fixed core files contain no direct I/O or gates. Reset and the marked Python split fixture are distinct from the fixed actions.
- **Mappings:** all three version-2 mappings point to the correct core definitions, interface declarations, stores, service, transport, hooks and gate sites. Each structure check inspected 23 locations successfully. I also checked the referenced code and variable descriptions; no stale location or misleading adapter target was found.
- **Stores under normal concurrency:** both SQLite adapters use `BEGIN IMMEDIATE`, five-second busy timeouts and rollback on callback failure. Their reads use one transaction snapshot. Fixed Go holds `flock` across load, callback and commit, and a shared lock for reads. The fixed Go and Rust two-process scenarios passed. The Go findings above qualify its broader adapter guarantees; the native vectors alone are not store-contract tests.
- **Vectors and generator:** regeneration was byte-for-byte equal in every suite: 61 states, 96 edges, 284 refusals and 3 paths. The generator uses content-ordered BFS for shortest paths and the complement of enabled action/id pairs for refusals, with Start amount 1 as specified. The unfixed counterexample and both written schedules are walked through TLC's graph; the fixed schedules replace Check at its original position and remove Withdraw. I separately replayed all committed edge/refusal vectors and fixed paths against a freshly dumped graph. The overdraft is at split step 6, and its fixed schedule declines transfer 2; both-fit declines neither, and sequential-refusal declines transfer 2. No vector or generator defect was found.
- **Go fixture gate:** sound for the intended two-process test. At `service.go:48`, the unchanged core has finished operating on the transaction's private state, but the append at `ledger.go:235` has not happened. Each process holds only its own mutex, so both can reach the gate with stale decisions. Fixed mode uses the gate before `Atomically` at `service.go:44`. The fixture field, inner gate, enabling flag and missing-flock branch are marked `FIXTURE` and mapped. No gate is in the core or Tx interface. I additionally ran the native vectors with the test factory changed to `NewLedgerStore(..., false)` in a temporary copy: both stores still passed, confirming that the fixture requires cross-process testing. A sentence in architecture section 6 explaining this service-layer placement would help readers reconcile it with the general “gates around atomically” description, but the implementation is clear.
- **Rust's `core` name:** no defect. `src/lib.rs:3` declares the application module; imports use `crate::core` or `transfer::core`. In this Rust 2024 crate, the standard library crate remains accessible as `::core`. The qualified paths are unambiguous. Keeping the module name also matches the tutorial's prescribed `src/core.rs` structure.

The five should-fix findings remain open; implementation files were not changed.

## Round 2 — 2026-11-24

Rechecked the current Go implementation in `/tmp/core-refactor-r2-3t0nx7jo/`. The full `check.py go-ledger-json --tlc /tmp/tla-tools/tla2tools.jar` run exited **0**, including both stores' vectors, all fixed scenarios/probes, mapping checks and fixture detection. The new store tests and all original review reproducers passed; the latter needed only adaptation to the constructor's new error return. Other implementations and shared test tools are unchanged from Round 1.

- **CR1 — resolved.** `variants/go-ledger-json/store.go:60`, `store.go:99` and `store.go:104` now deep-copy event states. All three original alias probes leave committed events unchanged. The independent baseline at `core_test.go:125` is effective: temporarily restoring the old shallow copies and the earlier refusal-corruption mutation now fails 280/284 refusal vectors, instead of falsely passing.
- **CR2 — still open, should fix.** The original bad-start and reset-then-start cases are correctly rejected by `variants/go-ledger-json/ledger.go:265` and `ledger.go:283`. However, validation still excludes event writes: `ledger.go:234` retains only the last event's action/id and discards its state, and the reset branch ignores events entirely. I reproduced three accepted, unrepresentable write sets: `reset(tx); tx.AppendEvent("Start", 1, project(tx)); return nil` commits only the epoch line; calling `start(...)` and then appending the same event again commits one event instead of two; supplying an event state with Alice 123 commits a reconstructed state with Alice 2. Each returned nil and changed the ledger, rather than rejecting the callback's writes. Collect pending events, clear them on `Clear`, and validate their count and state against the candidate record: zero for reset, exactly one matching event for an action. Add these three rejection cases to `ledger_test.go:36`. This is the remaining part of CR2's original requirement to reject write sets the ledger cannot represent.
- **CR3 — resolved.** `variants/go-ledger-json/ledger.go:107` propagates read errors through the store, service and transport. The original directory-at-`ledger.txt` probe now returns an error. Additional handler tests verified JSON 500 errors on all seven production/test routes; restoring the file makes reads succeed with the original data intact.
- **CR4 — resolved.** `variants/go-ledger-json/ledger.go:88` releases the mutex on open/flock errors and closes the file on flock failure. The original lock-path fault no longer strands the mutex. An invalid flock-operation probe also returns an error, releases the mutex, and permits a subsequent read.
- **CR5 — resolved.** `variants/go-ledger-json/ledger.go:139` rolls back failed/short appends; `ledger.go:162` writes reset's replacement before renaming. The original zero-size-limit reset probe preserves the old ledger byte-for-byte. The new partial-append test also passes, and the failed reset leaves no temporary file.

Architecture section 6 now clearly explains the fixture gate placement, and updated mappings match the code. No separate regression introduced by the fixes was found. CR2 remains open; no implementation files were edited.

## Round 3 — 2026-11-24

**CR2 — resolved.** `variants/go-ledger-json/ledger.go:236` collects deep-copied pending events, and `ledger.go:233` clears them on `Clear`. Reset requires zero pending events at `ledger.go:269`; an action requires exactly one event matching the candidate line's action, id and folded projection at `ledger.go:288`.

Reran the unchanged Round 2 reproducers in `/tmp/core-refactor-r3-92limlw9/`: reset followed by an event, a duplicate event, and an event claiming Alice 123 now all return errors and leave the ledger byte-for-byte unchanged. The added rejection tests and earlier CR1–CR5 reproducers also pass. The full `check.py go-ledger-json --tlc /tmp/tla-tools/tla2tools.jar` run exited **0**: both stores' vectors passed, fixed conformance/scenarios/probes passed, mappings passed, and the fixture was caught.

No new blocker or should-fix issue was found. All CR1–CR5 findings are resolved; only this review was edited.

converged
