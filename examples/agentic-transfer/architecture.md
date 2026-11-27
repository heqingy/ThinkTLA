# Architecture: the contract every build follows

Each build is a small HTTP service that moves money from Alice to Bob. `tools/check.py` drives every
build the same way, so this file is precise. If a rule here is unclear, ask the owner; don't guess.

The behavior is `spec/WireTransferFixed.tla`: two transfers (ids 1 and 2), amounts 1 or 2, Alice
starts with 2, Bob with 0. Each transfer takes three steps, and each step is one spec action:

| Spec action | What the service does | Storage boundary |
| --- | --- | --- |
| `Start(t)` | record transfer `t` with its amount | one transaction (or one locked append) |
| `CheckAndWithdraw(t)` | if Alice has at least the amount, take it from her; record `ok` | one transaction (or one locked read-check-append) |
| `Deposit(t)` | if `ok`, give the amount to Bob; mark the transfer done | one transaction (or one locked append) |

The three steps are three separate storage operations. Never merge them, and never split one.

Three rules hold everywhere below:

- **Epoch.** Storage keeps a reset counter, the epoch. A request reads it once when it arrives, and
  each of its actions checks it inside that action's transaction or lock. If a reset happened in
  between, the action changes nothing and the request answers `409 {"error": "stale"}`. So a request
  from before a reset can never act on a transfer created after it, even in another process.
- **Responses come from inside the action.** Build every response from values read inside the
  action's own transaction or lock, after its change. Never read storage again afterwards to build
  a response: by then another request, or a reset, may have changed it.
- **Errors are JSON.** Every error response, on every path and in every build (protobuf builds too),
  has `Content-Type: application/json` and the body `{"error": "<message>"}`.

## Structure: core, interfaces, adapters

Every build has three layers. The core is what a reviewer reads next to the spec, line by line.

**Core state machine** (one file: `core.py`, `core.go`, `src/core.rs`). One function per spec action,
plus two helpers:

| Function | Spec |
| --- | --- |
| `start(tx, epoch, id, amount)` | `Start` |
| `check_and_withdraw(tx, epoch, id)` | `CheckAndWithdraw` |
| `deposit(tx, epoch, id)` | `Deposit` |
| `project(tx)` | the state, as in section 3 |
| `reset(tx)` | the test reset: Init, and the epoch plus 1 |

Each action does, in this order:

1. the epoch guard: if `tx.epoch()` isn't the request's epoch, refuse as stale;
2. the spec's enabling condition, `pc[id] = "<its label>"`: if false, refuse;
3. the spec's assignments, in the spec's order, each with a comment quoting the spec line;
4. `state := project(tx)`, `tx.append_event(<action>, id, state)`, and return `state` (Deposit also
   returns the transfer's row).

A refusal comes before any write, so it changes nothing. The core does no I/O: it touches storage
only through `tx`. No SQL, files, HTTP, clocks, randomness, threads, gates, or logging. It reports a
refusal with its own error values (`Refused`, `Stale`).

**Interfaces** (one file):

- `Store.atomically(fn)` runs `fn(tx)` as one atomic step and returns `fn`'s value. Every
  `atomically` on the same storage is serialized against every other one, across processes for
  SQLite and the ledger. If `fn` refuses or fails, none of its writes are kept.
- `Store.read(fn)` runs `fn(tx)` on one consistent snapshot and writes nothing. It may simply call
  `atomically`.
- `Tx`, with typed reads and writes: `epoch() → int`, `set_epoch(int)`, `balance(account) → int`,
  `set_balance(account, int)`, `transfer(id) → Row or none`, `put_transfer(id, Row)`, `clear()`
  (remove every transfer and event), `append_event(action, id, state)`, `events() → [Event]`. A `Row`
  is `{amount: int, ok: bool, phase: "started" | "checked" | "done"}`.

Gates and the after-commit hook are not in the core or in `Tx`. They live in the service layer,
around `atomically` (section 5).

**Adapters:**

- **Storage:** the build's store (`SqliteStore` or `LedgerStore`), plus a `MemoryStore`, serialized by
  a mutex, for unit tests. The ledger's `Tx` collects the writes and, on commit, appends the one line
  that records them (section 2). It refuses a set of writes that isn't one of those lines.
- **Transport:** HTTP with JSON or protobuf (section 1).
- **Service layer:** for each request, read the epoch with `Store.read`. Then, for each action: the
  `withdraw-decision` gate (CheckAndWithdraw only), `Store.atomically(<core action>)`, the
  `after-commit` gate, and the response built from what the action returned.
- **Test hooks** (section 4), which call the same service layer.

Unit tests run the core against `MemoryStore` and against the build's real store (section 8). They
catch logic and ordering bugs in the core. They can't catch an adapter whose `atomically` isn't
really atomic across processes: that is what the overlap scenarios, with two processes, are for.

## 1. Production API

| Request | Body | Response |
| --- | --- | --- |
| `POST /transfers` | `{"id": 1, "amount": 2}` | `200 {"id": 1, "amount": 2, "ok": true, "phase": "done"}` |
| `GET /balances` | none | `200 {"alice": 0, "bob": 2}` |
| `GET /invariants` | none | `200 {"no_overdrafts": true, "conserved_with_in_flight": true, "alice": 0, "bob": 2, "in_flight": 0, "pending": []}` |

- `POST /transfers` reads the epoch, then runs Start, CheckAndWithdraw, Deposit, in that order, each
  checking that epoch. It answers when Deposit has committed, with the transfer's row as Deposit read
  it inside its own transaction or lock. `ok: false` means Alice had too little; the transfer still
  completes its steps.
- `id` must be 1 or 2, `amount` 1 or 2: otherwise `400`. Reusing an id that already started: `409`
  with any message except `"stale"`. A reset during the request: `409 {"error": "stale"}`.
- `GET /invariants` reads ONE consistent snapshot (one read transaction, or the ledger under a shared
  lock) and computes, from that snapshot only:
  - `in_flight`: the sum of `amount` over transfers in phase `checked` with `ok = true`;
  - `no_overdrafts`: `alice >= 0 and bob >= 0`;
  - `conserved_with_in_flight`: `alice + bob + in_flight == 2`;
  - `pending`: ids that have started and aren't done, ascending.
- Encoding: JSON for `*-json` builds. `*-protobuf` builds use the same paths with
  `Content-Type: application/x-protobuf` and the messages in `contract/transfer.proto`. A successful
  response's `Content-Type` names its encoding; error responses are JSON in every build.

## 2. Storage

Never keep storage state in memory between requests: another process may share the storage.

**SQLite** (`{data}/transfer.db`):

```sql
CREATE TABLE meta      (key TEXT PRIMARY KEY, value INTEGER NOT NULL);      -- one row: ('epoch', 1)
CREATE TABLE accounts  (name TEXT PRIMARY KEY, balance INTEGER NOT NULL);   -- 'alice', 'bob'
CREATE TABLE transfers (id INTEGER PRIMARY KEY, amount INTEGER NOT NULL,
                        ok INTEGER NOT NULL DEFAULT 0,                      -- 0 or 1
                        phase TEXT NOT NULL);                               -- started | checked | done
CREATE TABLE events    (seq INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL,
                        id INTEGER NOT NULL, state TEXT NOT NULL);          -- state: JSON, see 3
```

- Each action is ONE transaction that checks the epoch, changes its rows, and inserts its `events`
  row. The event's `state` is the projection (section 3) read inside that same transaction, after
  the change. The action returns that same projection, and Deposit also returns the transfer's row.
- Every action transaction and the reset transaction start with `BEGIN IMMEDIATE`. (A transaction
  that reads first and writes later can fail with `SQLITE_BUSY` instead of waiting.)
- The fixed CheckAndWithdraw is the core's read, compare and write (`tx.balance`, then
  `tx.set_balance` if `ok`), all inside the one `BEGIN IMMEDIATE` step that `Store.atomically`
  opens. That transaction is what makes the check and the debit one step. (A guarded
  `UPDATE … WHERE balance >= :amount` would be equally safe, but the core can't express it through
  `Tx`, so the builds don't use it.)
- Reset is one transaction: delete every transfer and event, set Alice 2 and Bob 0, add 1 to the
  epoch, and read the new state and epoch before committing.
- Set a busy timeout of at least 5 seconds on every connection.

**Text ledger** (`{data}/ledger.txt`, append-only, one record per line, fields `key=value`):

```text
op=epoch n=1                  # always the first line; not an event
op=start id=1 amount=2
op=debit id=1 amount=2        # CheckAndWithdraw, ok = true
op=refuse id=2 amount=2       # CheckAndWithdraw, ok = false
op=credit id=1 amount=2       # Deposit after ok = true
op=skip id=2 amount=2         # Deposit after ok = false
```

- The state is the fold of all lines, in file order, starting from Alice 2, Bob 0. The epoch is the
  `n` of the first line. A new ledger starts as the single line `op=epoch n=1`.
- Each action appends exactly one line with one `write` call. If the write fails or is short, the
  store truncates the file back to its old length before unlocking, and returns the error.
- The fixed build holds an exclusive `flock` on `{data}/ledger.lock` while it reads the ledger,
  checks the epoch, decides, and appends, and it computes its result before unlocking. Readers
  (`/balances`, `/invariants`, test hooks) hold a shared lock.
- Reset holds the exclusive lock while it reads the epoch `n`, writes the single line
  `op=epoch n=<n+1>` to a new file next to the ledger, and renames it over the ledger. A failed
  reset leaves the old ledger untouched. (Truncate-then-write is not all-or-nothing.)
- A ledger that exists but can't be read is an error, never an empty ledger. Only the constructor
  creates a missing ledger.
- The store rejects a set of writes that one ledger line can't represent, rather than dropping part
  of it: it folds the line it would write and checks that the result equals the requested state.
- An event is an action line: `seq` is its line number, `state` is the fold up to and including it.

## 3. Projection: storage to the spec's state

The projected state uses the spec's variable names. Read every value from storage; never fill one in
from what the spec expects. The epoch is not part of it: the spec has no resets.

```json
{"balance": {"alice": 2, "bob": 0}, "amount": [0, 0], "ok": [false, false], "pc": ["Start", "Start"]}
```

| Spec variable | From storage |
| --- | --- |
| `balance` | the stored balances (SQLite `accounts`; ledger: the fold) |
| `amount[t]` | the transfer's amount, or `0` if it hasn't started |
| `ok[t]` | the transfer's `ok`, or `false` if it hasn't started |
| `pc[t]` | no transfer → `"Start"`, `started` → `"CheckAndWithdraw"`, `checked` → `"Deposit"`, `done` → `"Done"` |

Ledger: a `start` line means phase `started`; `debit` or `refuse` means `checked`; `credit` or `skip`
means `done`.

## 4. Test interface (only with `--test-hooks`)

Test requests and responses are always JSON, even in protobuf builds. Errors are
`{"error": "<message>"}` with `Content-Type: application/json`, whatever the status: 400, 404, 409,
or 500 for a storage error such as a busy timeout.

| Request | Body | Response |
| --- | --- | --- |
| `POST /_test/reset` | none | `200 {"state": S, "epoch": N}`: Alice 2, Bob 0, no transfers, no events, epoch + 1 |
| `POST /_test/step` | `{"id": 1, "action": "Start", "amount": 2}` | `200 {"state": S}` or `409 {"error": "..."}` |
| `GET /_test/state` | none | `200 {"state": S, "epoch": N}`, one consistent snapshot |
| `GET /_test/events` | none | `200 {"events": [{"seq": 1, "action": "Start", "id": 1, "state": S}, ...]}` in commit order |

- `step` reads the epoch, then runs exactly ONE action, through the same function `POST /transfers`
  uses. `amount` is only for `Start`. If the action isn't possible now (wrong phase for that
  transfer), answer `409` with any message except `"stale"`, and change nothing. An unknown action,
  or an id or amount that isn't 1 or 2, is `400`. The response's `state` is the projection the
  action read inside its transaction or lock: the same value as its event's `state`.
- Reset's `state` and `epoch` are read inside the reset's transaction or lock.
- A reset may run while requests are in flight. The epoch makes that safe: every later action of
  an older request answers `stale` and changes nothing.
- `seq` strictly increases in commit order within an epoch. It may restart after a reset.

## 5. The gates (only with `--test-hooks --gate-url URL`)

Tests make requests overlap on purpose by holding them at gates. At a gate, the service calls
`POST {URL}/arrive` with `{"gate": G, "action": A, "id": t}` and waits for the answer (allow 10
seconds). The test tool decides whether to hold the call; the service never decides. Without
`--gate-url`, gates do nothing. Every build has two gates:

**`withdraw-decision`**, with action `"CheckAndWithdraw"`, inside CheckAndWithdraw:

- If the decision's read and the withdrawal's write are inside one critical section (a lock, a
  transaction, or a single statement), the gate goes immediately BEFORE that critical section.
- Otherwise (the fixtures), the gate goes BETWEEN the read and the write.

A gate inside a lock deadlocks the overlap: the tool waits 3 seconds, then releases, and the
scenario FAILS. A forced overlap counts only if both transfers reached the gate.

**`after-commit`**, after every action that succeeded and after every reset: immediately after the
transaction commits or the lock is released, and before anything else, including building the
response. Use the action's name, or `"Reset"` with `"id": 0`. Don't call it when an action is
refused. A build that follows the response rule answers the same whether or not this call is
held; a build that reads storage again after committing doesn't, and the response checks see it.

## 6. Fixtures: deliberate bugs, for the checks to catch

Fixtures are labeled bugs. They exist only so you can see each check fail. Never enable one by
default.

- `python-sqlite-json`: `--fixture read-then-debit`, a **core-level** bug. The core gets the unfixed
  spec's two steps instead of `check_and_withdraw`, each run in its own `atomically`, with the
  `withdraw-decision` gate between them:
  - `check(tx, epoch, id)` is `Check`: `ok[self] := balance["alice"] >= amount[self]`, stored, with
    phase `decided` (which projects as pc `"CheckAndWithdraw"`);
  - `withdraw(tx, epoch, id)` is `Withdraw`: if `ok`, debit with no guard; phase `checked`; it
    appends the `CheckAndWithdraw` event.

  The unit tests run the vectors' `split` schedules through these two functions (section 8).
- `go-ledger-json`: `--lock process` (fixture) vs `--lock file` (fixed), an **adapter-level** bug: a
  `LedgerStore` whose `atomically` locks only within its own process. Two processes share one ledger
  file. The core is unchanged, so its unit tests PASS, with `MemoryStore` and with the ledger in one
  process. Only the two-process overlap scenario catches it. In fixture mode only, the service layer
  calls the `withdraw-decision` gate inside `Atomically`, after the core's reads and before the ledger
  commit, so that both processes reliably hold a stale decision. This is the "between the read and
  the write" placement of section 5, and every line of it is marked `FIXTURE`.

## 7. Command line and `variant.json`

Every build accepts `--port N --data DIR [--test-hooks] [--gate-url URL]` plus its own flags, creates
its storage in `DIR` if missing (Alice 2, Bob 0), and serves on `127.0.0.1:N`.

`variants/<name>/variant.json` tells `check.py` how to build and run it:

```json
{
  "name": "go-ledger-json",
  "language": "go", "storage": "ledger", "encoding": "json",
  "build": [["go", "build", "-buildvcs=false", "-o", "bin/server", "."]],
  "run": ["bin/server", "--port", "{port}", "--data", "{data}", "--test-hooks", "--gate-url", "{gate_url}"],
  "processes": 2,
  "modes": {"fixed": ["--lock", "file"], "fixture": ["--lock", "process"]},
  "unit": [["go", "test", "./..."]],
  "stores": ["memory", "ledger"]
}
```

- Commands run inside `variants/<name>/`.
- `{port}`, `{data}` and `{gate_url}` are filled in, and `{python}` becomes the Python running
  `check.py`. Mode flags are appended.
- Optional `"versions"`: commands such as `[["go", "version"]]` whose first output line goes into
  the evidence.
- With `processes: 2`, both processes share `{data}`: transfer 1 goes to the first, transfer 2 to
  the second.
- A build with no fixture lists only `"fixed"`.
- `"unit"`: the commands that run the native unit tests (section 8), for example
  `[["go", "test", "./..."]]`. `"stores"`: the stores they test, for example `["memory", "ledger"]`.
  `"core_fixture": true` if the build's fixture is in its core (Python).
- `tools/selftest/variant.json` also has `"controls"`: deliberate bugs in the test-only fake server,
  each with the check that must catch it. Builds don't have them.

Also fill in `variants/<name>/mapping.json`, version 2 (schema: `mapping.schema.json`):

- `core`: `Start`, `CheckAndWithdraw`, `Deposit`, `project`, `reset` → the core function's
  `function`, `file`, `line`, all in one file;
- `interfaces`: `Store.atomically`, `Store.read`, and every `Tx` method above → where each is
  defined;
- `adapters`: `stores` (`MemoryStore` and the real one), `transport`, `test_hooks`, `service`, and
  the two `gates`, each → where it is defined;
- `variables`: where each spec variable is stored; `fixtures`: the marked lines.

`check.py` checks that each line contains its `function`. It also scans the core file for I/O
(imports and calls of SQL, files, HTTP, clocks, threads): a quick lint, not a proof. Mark each
fixture line with a comment containing `FIXTURE`.

`tools/selftest/` is a complete example: `variant.json` and `mapping.json` for `tools/fake_server.py`.

## 8. Test vectors and unit tests

`spec/vectors.json` is generated from TLC by `tools/gen_vectors.py`. Don't edit it: `check.py`
regenerates it and fails if the committed file differs. It is deterministic. A step is
`{"action": "Start", "id": 1, "amount": 2}`, with `amount` only for `Start`. A state is a projection
(section 3).

| Field | What it holds |
| --- | --- |
| `counts` | `{"states": 61, "edges": 96, "refusals": 284, "failure_paths": 3}` |
| `init` | the initial state |
| `edges[]` | `{name, path, step, before, after}`: `path` is the steps from `init` to `before`, a shortest path |
| `refusals[]` | `{name, path, step, state}`: after `path`, `step` must be refused, leaving `state` and the events as they were. A `Start` refusal uses amount 1 |
| `failure_paths[]` | `{name, about, source, split, fixed}`, below |

Each failure path is one schedule, written twice:

- `split`: in the unfixed `WireTransfer.tla`, with `Check` and `Withdraw` as separate steps.
  `{spec, steps, after, violates}`: `after[i]` is `{balance, ok}` after step `i`, and `violates` is
  `{"NoOverdrafts": i}` if step `i` overdraws.
- `fixed`: the same schedule in `WireTransferFixed.tla`. Each `Check(t)` becomes `CheckAndWithdraw(t)`
  at the same place, and `Withdraw(t)` disappears. `{spec, steps, states, declined}`: `states[i]` is
  the state after step `i`, and `declined` lists the transfers whose withdrawal sets `ok` to FALSE.

The paths are `overdraft` (TLC's counterexample to `NoOverdrafts` on `WireTransfer.tla`),
`both-fit` and `sequential-refusal` (the two other scenarios, every step checked against TLC's
graphs).

**Unit tests** use the language's own runner (`python -m unittest`, `go test ./...`, `cargo test`),
in-process, with no HTTP:

- Read the vectors from `$VECTORS` (check.py sets it), or else `../../spec/vectors.json`.
- For each store in `"stores"`: a fresh `MemoryStore`, or the real store on a temporary file or
  folder. Run each step as `epoch := Store.read(tx.epoch)` followed by `Store.atomically(<core action>)`.
  - Edge: after `path`, `project` gives `before`. The step returns `after`, `project` gives `after`,
    and the last event is the step's action and id with state `after`.
  - Refusal: the step is refused (not stale), `project` still gives `state`, and the events don't
    change.
  - Fixed failure path: after each step, `project` gives `states[i]`.
- With `"core_fixture": true`, also run every `split` schedule through the fixture's `check` and
  `withdraw` (and the real `start` and `deposit`), and compare `balance` and `ok` with `after[i]`.
  For `overdraft`, Alice must end below zero: the fixture reproduces the bug.
- Each store's test writes `$UNIT_REPORT_DIR/<store>.json`:
  `{"edges": [passed, total], "refusals": [p, t], "failure_paths": [p, t], "split_paths": [p, t]}`
  (`split_paths` only with a core fixture). It fails if any count is short.

`check.py` runs the unit tests before starting any server and records the counts.
