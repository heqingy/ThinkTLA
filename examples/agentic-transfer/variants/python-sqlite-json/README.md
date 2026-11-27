# python-sqlite-json
The wire-transfer service of `../../architecture.md` in Python 3.12, standard library only (no
dependencies; `pyproject.toml` and `uv.lock` pin that), in the contract's three layers:
- `core.py`: the spec. One function per action (`start`, `check_and_withdraw`, `deposit`), plus
  `project` and `reset`; guards first, then the spec's assignments with their lines quoted. No I/O.
- `store.py`: the `Tx`/`Store` interfaces, `SqliteStore` (`{data}/transfer.db`, every step one
  `BEGIN IMMEDIATE` transaction on its own connection) and `MemoryStore` for the unit tests.
- `server.py`: the service (epoch once per request, both gates around `Store.atomically`, responses
  from what the core returned inside the step), the JSON transport and the `/_test/*` hooks.

    python server.py --port 8080 --data ./data [--test-hooks] [--gate-url URL] [--fixture read-then-debit]
    python -m unittest test_vectors   # every TLC vector against core + MemoryStore and core + SqliteStore

`--fixture read-then-debit` is a core-level bug: the unfixed spec's `check` and `withdraw` as two atomic
steps with the gate between them (marked `FIXTURE`); the unit tests reproduce its overdraft. `mapping.json` has every line.
