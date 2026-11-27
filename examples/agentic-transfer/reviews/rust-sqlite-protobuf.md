Independent review: rust-sqlite-protobuf — Claude Opus 5.5

Verdict: two should-fix findings; no blocker in the three SQLite actions or the production protobuf schema. Reviewed source and as-sent prompt on 2026-11-23. Locations are relative to the example root. See [tools.md](tools.md) for scratch setup and [reproduce.py](reproduce.py) for the probes.

The unmodified check exited 0:

```sh
cd /tmp/agentic-transfer-review
PATH=$HOME/.cargo/bin:$PATH uv run --python 3.12 tools/check.py rust-sqlite-protobuf --tlc /tmp/tla-tools/tla2tools.jar
```

```text
fixed PASS: 96/96 edges of the bounded model, 284/284 disallowed steps refused,
3/3 scenarios (outcome, TLC trace, runtime)
```

**R1 — should fix: a request can continue against a transfer from a later reset.**

Spec actions: `Start`, `CheckAndWithdraw`, `Deposit`, and the test reset to `Init`. Locations: `variants/rust-sqlite-protobuf/src/main.rs:102`, `src/main.rs:105`, `src/store.rs:85`, and `src/store.rs:173`.

The request passes only an ID between its three transactions. Reset deletes the row; a new transfer can reuse the ID. The phase lookup then accepts the replacement row, so the old request can withdraw and deposit the replacement's amount. Separate final lookup at `src/store.rs:136` also permits a response from a later reset generation.

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review reset-epoch rust-sqlite-protobuf
```

Observed with two processes sharing one database:

```text
old request {"id": 1, "amount": 1}
new epoch Start(1,2) [200, {"state": {"amount": [2, 0], ...}}]
old request response {"id": 1, "amount": 2, "ok": true, "phase": "done"}
balances {"alice": 0, "bob": 2}
```

The unmodified test gate pauses the first request after Start. The second process resets and starts ID 1 with amount 2; resuming the first request completes that replacement. Every individual event remains a valid model step within the new run. The checker cannot establish which HTTP request owns it.

Suggested fix: define reset as an operation that requires enforced cross-process quiescence, or persist a generation and verify it for every action of a request. Use the result captured by Deposit for the HTTP reply after commit. Keep Start, CheckAndWithdraw and Deposit as separate transactions. Merely echoing the requested amount would misreport what storage actually did.

This requires `--test-hooks` and overlapping reset. It does not establish a money-safety failure in ordinary two-transfer execution. If reset is deliberately idle-only, document and enforce that lifecycle requirement.

**R2 — should fix: test-interface database errors are plain text, contrary to the JSON contract.**

Spec action: any action/snapshot that encounters storage contention; demonstrated on the `/_test/state` projection. Location: `variants/rust-sqlite-protobuf/src/main.rs:57` and `src/main.rs:61`. Architecture section 4 says test requests and responses are always JSON, including in protobuf builds.

Only `Error::Refused` receives a JSON test response. A database or gate error instead uses `text(500, ...)`, even for `/_test/*`.

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review rust-test-error
```

The probe holds an exclusive SQLite lock on the temporary database and requests `GET /_test/state`, allowing the configured five-second busy timeout to expire. Observed:

```json
{"status": 500, "content_type": "text/plain", "body": "storage: database is locked"}
```

No corrupted database or implementation mutation is involved. The ungated overlapping-reset stress also encountered this path. `tools/client.py:174` turns undecodable JSON into a `raw` field, and the standard scenarios never force this error response, so the green baseline does not check this part of the encoding contract.

Suggested fix: choose the test-interface encoding for every error branch, returning a JSON error object and `application/json` for `/_test/*`. Leave the HTTP status appropriate to the error. Add a contention/error-path contract check; the five-second timeout itself meets the storage contract.

Other checks: all three action changes and events share `BEGIN IMMEDIATE` transactions. The gate is before the transaction. Step responses correctly return the transactional projection, unlike the two JSON builds. Read snapshots are consistent; all mapped functions and source lines are correct.

The committed protobuf fields, numbers, signed balance types, and repeated pending IDs match `contract/transfer.proto`. An independent `protoc --decode=transfer.v1.Invariants` check of a live in-flight response returned `in_flight: 2` and `pending: 1`, with both invariants true and `application/x-protobuf`. A request encoded with `protoc` returned ID 1, amount 2, `ok: true`, `phase: "done"`; duplicate ID gave 409 and invalid ID/amount gave 400. I found no production wire-schema drift.

Dependencies are pinned by `Cargo.lock`, all registry sources name public crates.io, and the build uses `--locked`. Direct versions are prost 0.14.6, rusqlite 0.43.0, serde_json 1.0.154, and tiny_http 0.12.0. The clean scratch build succeeded with the machine's configured cache/registry. A separate fetch using an empty `CARGO_HOME` failed with `Could not resolve host: index.crates.io`; therefore public-network availability was not independently established from this environment. That DNS failure is a validation limitation, not evidence of a private dependency. No missing generated code was found.

Ungated stress with reset only between batches:

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review stress rust-sqlite-protobuf --cycles 200
```

```text
cycles_completed: 200; status_counts: {"200": 400, "409": 1200}
bad_responses: []; invariant_failures: []; event_failures: []; errors: []
```

Two processes shared the database. An additional 200-batch overlapping-reset run completed with six transfer HTTP 500s and one reset busy-timeout error, with no sampled invariant or retained-event failure. A longer 2,000-batch attempt aborted at a reset busy timeout and is not counted as completed coverage. These outcomes do not prove eventual completion or crash recovery.

Owner response / decision: pending; no implementation fixes applied by this review.

## Round 2

Verified the revised contract, fix prompt and implementation. With Cargo on PATH, the unmodified check exited 0: 96/96 edges, 284/284 refusals, 3/3 scenarios and 5/5 probes.

- **R1 resolved.** `src/store.rs:122` begins an immediate transaction and checks the request epoch before any action; all three actions use it. `src/store.rs:192` increments reset's epoch atomically. The original reset-reuse schedule now returns `[409, {"error":"stale"}]`, epochs `[2,3]`, and unchanged replacement state/events. The additional stale-Deposit schedule also passed across processes. Deposit captures its returned row with `UPDATE ... RETURNING` at `src/store.rs:181`; all four after-commit gates follow successful commit and precede response construction.
- **R2 resolved.** `src/main.rs:34` serializes error objects, and `src/main.rs:58`/`:59` route action and storage failures through it. The original exclusive-lock reproducer now returns `500`, `application/json`, and `{"error":"storage: database is locked"}`. The supplied API probe and the additional unsupported-method checks also passed.

Commands run from the example root, using the fresh scratch copy:

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 reset-epoch rust-sqlite-protobuf
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 boundaries rust-sqlite-protobuf
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 rust-test-error
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 http-errors rust-sqlite-protobuf
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 stress rust-sqlite-protobuf --processes 2 --cycles 200
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 stress rust-sqlite-protobuf --processes 2 --cycles 200 --reset-race
```

Two-process stress produced 400 successes/1,200 refusals with resets between batches. Overlapping resets produced 394 successes/1,006 refusals, including 428 stale responses, and 200 successful resets. Both runs had zero bad responses, invariant failures, event-transition failures or probe errors; no busy-timeout 500 recurred. Step, transfer and reset responses survived successful interference; reset snapshots and epoch increments matched. Mapping lines, immediate transactions, gate placement and protobuf tags/types were checked against source. No new blocker or should-fix found. The earlier public-registry DNS verification limitation remains an environment limitation.

converged

## Round 2 — follow-up verification

Rechecked the current source on 2026-11-23. With `$HOME/.cargo/bin` on PATH, the requested `tools/check.py rust-sqlite-protobuf --tlc /tmp/tla-tools/tla2tools.jar` run exited 0: 96/96 edges, 284/284 refusals, 3/3 scenarios, 5/5 probes. Commands and the fresh temporary-copy location are recorded in [tools.md](tools.md).

- **R1 resolved.** `variants/rust-sqlite-protobuf/src/store.rs:122` checks the captured epoch inside every immediate action transaction; `src/store.rs:192` advances reset's epoch atomically. Deposit captures its row at `src/store.rs:181` before commit. The suite's `stale-epoch` and response probes passed. `reviews/reproduce.py reset-epoch rust-sqlite-protobuf` and `boundaries rust-sqlite-protobuf` independently rejected stale withdrawal and stale Deposit with JSON 409 `stale`, leaving replacement state/events unchanged; response interference also succeeded.
- **R2 resolved.** `variants/rust-sqlite-protobuf/src/main.rs:34` serializes JSON errors, and `src/main.rs:59` routes storage failures through it. The suite's `api` probe and `rust-test-error` reproducer both forced the SQLite busy timeout and received 500, `application/json`, and `{"error":"storage: database is locked"}`. `http-errors rust-sqlite-protobuf` also returned valid JSON errors.

All mapping locations match the source; protobuf tags/types match `contract/transfer.proto`. No new blocker or should-fix finding was observed.

converged
