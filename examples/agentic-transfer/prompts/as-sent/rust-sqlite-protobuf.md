# As sent: rust-sqlite-protobuf

Sent on 2026-11-23 to Claude Opus 5.5, as a fresh agent with no other context. The text
below the line is the whole prompt.

---

You're building one variant of a tiny wire-transfer service for a TLA+ tutorial. Two other
agents are building the other variants at the same time, from the same contract, without talking
to you. Work from `examples/agentic-transfer/` (all paths below are relative to it), and only inside
`variants/rust-sqlite-protobuf/`.

Implement rust-sqlite-protobuf in variants/rust-sqlite-protobuf/, following architecture.md exactly: the API, the storage
schema, the projection, the test interface, the gate, and no fixture (this variant has none). Keep the spec's three
actions as three storage operations, each in one function, and name those functions in
mapping.json. Don't change the contract; if it is unclear or wrong, stop and say what you'd
change and why. Done means `uv run --python 3.12 tools/check.py rust-sqlite-protobuf` exits 0. Report the
summary line, and anything you weren't sure about.

Read first: architecture.md (the contract, all of it), context.md, design.md,
spec/WireTransferFixed.tla, mapping.schema.json, and tools/selftest/variant.json and mapping.json as
examples of the two files you must write. tools/fake_server.py shows the test interface's behavior;
it is test-only, in memory, so don't copy its storage.

This variant:
- Language: Rust, stable. Use few crates and pin them in Cargo.lock: a small blocking HTTP server
  that can serve concurrent requests (the gate call blocks a request thread), `rusqlite` with the
  bundled SQLite, and `prost` for protobuf. Commit the generated protobuf code so that building
  doesn't need `protoc`; keep the command that regenerates it in the README.
- Storage: SQLite, one database file in the `--data` directory.
- Encoding: protobuf over HTTP for the production API (`contract/transfer.proto`, content type
  `application/x-protobuf`). The test interface stays JSON, as the contract says.
- Fixture: none. Only the fixed mode. Show that the encoding doesn't change the spec mapping.

Deliver in variants/rust-sqlite-protobuf/: the source, pinned dependencies with a lockfile from the public
registries, variant.json, mapping.json (every spec action and variable mapped to a function and
file:line in your code), and a README.md of at most 15 lines. Keep the code short and readable:
readers will open it in the tutorial's file viewer. Put a one-line comment `// TLA+: <Action>`
(or `# TLA+: <Action>`) where each spec action is implemented.

Rules:
- Don't edit anything outside variants/rust-sqlite-protobuf/. If the tools or the contract seem wrong, stop and
  report it instead of working around it.
- Pass `--tlc /tmp/tla-tools/tla2tools.jar` to check.py on this machine. Don't copy the jar.
- Go, Python 3.12 (through uv), Rust (cargo is at ~/.cargo/bin/cargo) and the package registries
  are already set up on this machine. Don't write registry or proxy settings into any file.
- When check.py exits 0, report: the summary line, the edge coverage, each mode's scenario results
  and TLC trace verdicts, the dependency list with versions, and anything you weren't sure about.
