Independent review: python-sqlite-json — Claude Fable 5.2

Verdict: two should-fix findings; no blocker in the three storage actions. Reviewed the supplied source and as-sent prompt on 2026-11-23. All locations below are relative to the example root. Reproducer setup and the common driver are in [tools.md](tools.md) and [reproduce.py](reproduce.py).

The unmodified check exited 0:

```sh
cd /tmp/agentic-transfer-review
uv run --python 3.12 tools/check.py python-sqlite-json --tlc /tmp/tla-tools/tla2tools.jar
```

```text
fixed PASS: 96/96 edges of the bounded model, 284/284 disallowed steps refused,
3/3 scenarios (outcome, TLC trace, runtime)
fixture CAUGHT by: overlap-overdraft outcome, overlap-overdraft TLC trace at event 5,
overlap-overdraft runtime
```

**P1 — should fix: a request can complete a replacement transfer after reset.**

Spec actions: `Start`, `CheckAndWithdraw`, `Deposit`, and the test reset to `Init`. Locations: `variants/python-sqlite-json/server.py:125`, `server.py:130`, `server.py:175`, and the ID-only phase lookup at `server.py:72`.

A request remembers an ID, but no identity for the run that started that ID. Reset removes its row while the request is between actions. If the ID is reused, the old request continues against the new row. A request for 1 can return success for 2. Reading the final row in a separate operation also lets reset remove or replace the result after Deposit committed.

Run from the example root after the scratch setup:

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review reset-epoch python-sqlite-json
```

Observed output, shortened to the relevant fields:

```text
old request {"id": 1, "amount": 1}
new epoch Start(1,2) [200, {"state": {"amount": [2, 0], ...}}]
old request response {"id": 1, "amount": 2, "ok": true, "phase": "done"}
balances {"alice": 0, "bob": 2}
```

This uses the existing gate only to make the schedule repeatable: old Start commits; pause before its withdrawal; another request resets and starts ID 1 with amount 2; resume. No implementation is modified. Ungated stress also reproduced the wrong amount: in the final 200 overlapping-reset batches, cycle 137 returned amount 1 for a request for amount 2. The command is:

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review stress python-sqlite-json --cycles 200 --reset-race
```

The invariant and event checks still passed: they describe the replacement run, not the old HTTP request. The ordinary gate always runs reset before launching requests, so it never tests this boundary.

Suggested fix: define reset's lifecycle contract. Either require and enforce quiescence across all processes sharing storage, or give each reset a generation and require every action to match the request's generation. Capture the response inside Deposit's transaction and return that value after commit. Keep the three action transactions separate. Merely returning the originally requested amount would hide the error, not prevent it.

This finding requires `--test-hooks` and an overlapping reset; it is not evidence that the normal two-transfer execution loses money. If the intended contract excludes overlapping reset, state and enforce that restriction rather than relying on the checker to happen to serialize it.

**P2 — should fix: the step response is read after the action's transaction.**

Spec actions: all three, demonstrated with `Start(1)`. Location: `variants/python-sqlite-json/server.py:143`; action functions at `server.py:91`, `server.py:99`, and `server.py:117` discard their transactional post-state. The event at `server.py:67` is correctly recorded inside the transaction.

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review python-observation
```

Observed:

```text
Start(1) committed {"amount": [2, 0], "balance": {"alice": 2, "bob": 0}, "ok": [false, false], "pc": ["CheckAndWithdraw", "Start"]}
Start(1) returned {"amount": [2, 1], "balance": {"alice": 2, "bob": 0}, "ok": [false, false], "pc": ["CheckAndWithdraw", "CheckAndWithdraw"]}
transfer after committed Deposit "ValueError: not enough values to unpack (expected 1, got 0)"
```

The first probe schedules a second service instance's `Start(2)` at the existing call to `state()`, after Start(1)'s commit. It changes no action implementation. The returned state is a real, consistent later snapshot, but it is not the post-state of the one action the step interface is meant to expose. Sequential conformance cannot notice this. The last line separately schedules reset at the final `read()` in `transfer()`; the HTTP handler would classify that internal ValueError as a 400 at `server.py:231`, after a valid request already committed.

Suggested fix: have each action return the projection it already records inside its transaction, after commit succeeds. Return that value from `step`. Use Deposit's captured result for the production reply. Resolve reset reuse as in P1 as well.

Other checks: the fixed withdrawal uses `BEGIN IMMEDIATE` and a guarded debit; event inserts share the action transaction; `/invariants` and `/_test/state` use read transactions. Every mapped action, projection, gate, and fixture line points to the claimed code. No third-party or private dependencies exist; the build uses Python's standard library.

Ungated validation, with reset only between batches:

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review stress python-sqlite-json --cycles 200
```

```text
cycles_completed: 200; status_counts: {"200": 400, "409": 1200}
bad_responses: []; invariant_failures: []; event_failures: []; errors: []
```

Eight concurrent requests compete for the two allowed IDs in each batch. Duplicate requests are expected to receive 409. This is bounded stress evidence, not a proof of every schedule.

Owner response / decision: pending; no implementation fixes applied by this review.

## Round 2

Verified the revised contract, fix prompt and implementation. The unmodified check again exited 0: 96/96 edges, 284/284 refusals, 3/3 scenarios and 5/5 probes; the fixture was still caught. The updated reproducer uses `/tmp/agentic-transfer-review-r2` (created with the scratch-copy procedure in tools.md).

- **P1 resolved.** `server.py:93` checks the request epoch inside every action's `BEGIN IMMEDIATE`; reset increments it in the same transaction at `server.py:189`. `reset-epoch python-sqlite-json` now returns `[409, {"error":"stale"}]`, epochs `[2,3]`, and `new run unchanged: true`. The additional `boundaries` probe also held an old withdrawal after commit, reset, and checked a replacement transfer: the old Deposit returned stale without changing the replacement's state or events.
- **P2 resolved.** `server.py:85` returns the recorded projection; `server.py:154` captures the Deposit row before commit; `server.py:116` gates only after leaving the transaction. `python-observation` returned `[2,0]` for Start(1) while the later stored amounts were `[2,1]`, and returned the original completed transfer after an intervening reset. All three HTTP response probes passed with successful interference.

Commands run from the example root:

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 reset-epoch python-sqlite-json
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 python-observation
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 boundaries python-sqlite-json
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 stress python-sqlite-json --processes 2 --cycles 200
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 stress python-sqlite-json --processes 2 --cycles 200 --reset-race
```

Two-process stress produced 400 successes/1,200 duplicate refusals without overlapping resets; with overlapping resets it produced 249 successes/1,151 refusals, including 798 stale responses, and 200 successful resets. Both runs had zero bad responses, invariant failures, event-transition failures or probe errors. Epoch increments and reset response snapshots were checked too. All mapping locations and fixture markers match the revised source.

**P3 — new, should fix: framework-generated errors can claim JSON while sending invalid JSON.** Spec concern: the shared error contract, before action dispatch; no transfer action executes. Location: `variants/python-sqlite-json/server.py:234` and `server.py:235`.

The new `error_message_format` interpolates a framework message directly into a JSON string. It does not JSON-escape that message. An apostrophe is legal in an HTTP extension method token; for `M'ETH`, the framework formats the unsupported method using double quotes, which break the JSON body.

```sh
uv run --python 3.12 reviews/reproduce.py --root /tmp/agentic-transfer-review-r2 http-errors python-sqlite-json
```

Observed for `M'ETH / HTTP/1.1`:

```text
status: HTTP/1.0 501 Unsupported method ("M'ETH")
Content-Type: application/json
body: {"error": "501 Unsupported method ("M'ETH")"}
valid_json_error: false
```

The ordinary `OPTIONS` control returned valid JSON. Suggested fix: override `send_error` to serialize the error object with `json.dumps`, respecting HTTP body rules, instead of interpolating a JSON template. Add an unsupported-method error containing a quote to the API probes. No implementation changes made by this review.

Still open: P3 (should fix).

## Round 2 — follow-up verification

Rechecked the current source on 2026-11-23. The requested `tools/check.py python-sqlite-json --tlc /tmp/tla-tools/tla2tools.jar` run exited 0: 96/96 edges, 284/284 refusals, 3/3 scenarios, 5/5 probes; the fixture was caught. Commands and the fresh temporary-copy location are recorded in [tools.md](tools.md).

- **P1 resolved.** `variants/python-sqlite-json/server.py:96` checks the captured epoch inside every action transaction; `server.py:189` advances it inside reset. The suite's `stale-epoch` probe and `reviews/reproduce.py reset-epoch python-sqlite-json` returned JSON 409 `stale`, with the replacement state/events unchanged. The `boundaries python-sqlite-json` reproducer also rejected stale Deposit without changing the replacement.
- **P2 resolved.** `variants/python-sqlite-json/server.py:85` captures the event projection, `server.py:162` captures Deposit's row, and `server.py:116` returns captured values after commit. The suite's three response probes passed; `python-observation` independently returned Start's original `[2,0]` amounts despite the later `[2,1]` state, and the original completed transfer after reset. The `boundaries` run confirmed successful competing actions.
- **P3 still open — should fix.** `variants/python-sqlite-json/server.py:235` still interpolates unescaped framework messages into JSON. The existing `http-errors python-sqlite-json` reproducer returned 501 with `application/json` but body `{"error": "501 Unsupported method ("M'ETH")"}`; JSON decoding failed. This violates `architecture.md:26`, although the suite's `api` probe passes. Override `send_error` to serialize with `json.dumps` while respecting HTTP body rules, and add this quoted-message case to the API probe.

All mapping function locations and fixture markers match the current source. No additional implementation finding was observed. Still open: P3 (should fix).

## Round 3

**P3 resolved.** `variants/python-sqlite-json/server.py:233` overrides `send_error`; `server.py:239` serializes the error object with `json.dumps` and preserves HTTP body rules. Rerunning the earlier `http-errors python-sqlite-json` reproducer returned 501 and valid `application/json` errors for both `OPTIONS` and `M'ETH`, with quotes correctly escaped. The expanded `api` probe passed, and selftest caught `json-template-errors` through `probe/api`.

The Python suite again exited 0: 96/96 edges, 284/284 refusals, 3/3 scenarios and 5/5 probes; the fixture was caught. See [tools.md](tools.md) for the Round 3 run location. No blocker or should-fix remains.

converged
