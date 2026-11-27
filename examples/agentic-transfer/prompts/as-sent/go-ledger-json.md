# As sent: go-ledger-json

Sent on 2026-11-23 to Claude Sonnet 5.5, as a fresh agent with no other context. The text
below the line is the whole prompt.

---

You're building one variant of a tiny wire-transfer service for a TLA+ tutorial. Two other
agents are building the other variants at the same time, from the same contract, without talking
to you. Work from `examples/agentic-transfer/` (all paths below are relative to it), and only inside
`variants/go-ledger-json/`.

Implement go-ledger-json in variants/go-ledger-json/, following architecture.md exactly: the API, the storage
schema, the projection, the test interface, the gate, and the process-lock fixture. Keep the spec's three
actions as three storage operations, each in one function, and name those functions in
mapping.json. Don't change the contract; if it is unclear or wrong, stop and say what you'd
change and why. Done means `uv run --python 3.12 tools/check.py go-ledger-json` exits 0. Report the
summary line, and anything you weren't sure about.

Read first: architecture.md (the contract, all of it), context.md, design.md,
spec/WireTransferFixed.tla, mapping.schema.json, and tools/selftest/variant.json and mapping.json as
examples of the two files you must write. tools/fake_server.py shows the test interface's behavior;
it is test-only, in memory, so don't copy its storage.

This variant:
- Language: Go, standard library only (`net/http`, `encoding/json`, `syscall` for `flock`). No
  third-party modules. Set the `go` directive in go.mod to a released version that the code needs
  (1.22 or later is fine).
- Storage: the append-only text ledger from architecture.md, shared by two service processes.
- Encoding: JSON.
- Fixture: `--lock process` (each process has only its own `sync.Mutex`) vs. `--lock file` (the fixed
  path: one exclusive `flock` around read, check, and append, shared by both processes). Mark every
  fixture-only line with `FIXTURE`. The fixture must pass every single-process test, and only the
  two-process overlap scenario should catch it.

Deliver in variants/go-ledger-json/: the source, pinned dependencies with a lockfile from the public
registries, variant.json, mapping.json (every spec action and variable mapped to a function and
file:line in your code), and a README.md of at most 15 lines. Keep the code short and readable:
readers will open it in the tutorial's file viewer. Put a one-line comment `// TLA+: <Action>`
(or `# TLA+: <Action>`) where each spec action is implemented.

Rules:
- Don't edit anything outside variants/go-ledger-json/. If the tools or the contract seem wrong, stop and
  report it instead of working around it.
- Pass `--tlc /tmp/tla-tools/tla2tools.jar` to check.py on this machine. Don't copy the jar.
- Go, Python 3.12 (through uv), Rust (cargo is at ~/.cargo/bin/cargo) and the package registries
  are already set up on this machine. Don't write registry or proxy settings into any file.
- When check.py exits 0, report: the summary line, the edge coverage, each mode's scenario results
  and TLC trace verdicts, the dependency list with versions, and anything you weren't sure about.
