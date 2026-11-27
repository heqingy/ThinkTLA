# go-ledger-json

Go (standard library only) wire-transfer service on an append-only text ledger, JSON over HTTP.

- `core.go`: the spec's actions as functions on a `Tx`, each line quoting the spec. No I/O.
- `store.go`: the `Store` and `Tx` interfaces, and `MemoryStore`. `ledger.go`: `LedgerStore`.
- `service.go`: gates around `Atomically`. `main.go`: HTTP and test hooks.
- `core_test.go`: every vector in `spec/vectors.json` against the core on both stores (`go test`).
- The ledger is `{data}/ledger.txt`: first line `op=epoch n=K`, then one line per action.
- `--lock file` (fixed): an exclusive `flock` on `ledger.lock` around each `Atomically`.
- `--lock process` (fixture): only this process's mutex, so two processes can both see Alice with 2.
- Lines marked `FIXTURE` are the bug; unit tests pass with it, only two processes catch it.
- No dependencies, so `go.mod` has no requires and no `go.sum`.
- Run the checks: `uv run --python 3.12 tools/check.py go-ledger-json --tlc /tmp/tla-tools/tla2tools.jar`
