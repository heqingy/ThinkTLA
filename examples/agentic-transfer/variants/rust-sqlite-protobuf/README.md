# rust-sqlite-protobuf

The wire transfer in Rust, on SQLite (`{data}/transfer.db`), with protobuf over HTTP, following
`../../architecture.md`. No fixture: `check.py` runs it in fixed mode, as two processes.

- `src/core.rs`: the core state machine. One function per spec action, plus `project` and `reset`;
  each quotes the spec lines it implements. No I/O: it reaches storage only through `Tx`.
- `src/store.rs`: the `Store` and `Tx` interfaces. `src/sqlite.rs` and `src/memory.rs`: the stores.
- `src/service.rs`: the epoch, and the two gates around each `Store::atomically`.
- `src/main.rs`: the transport (protobuf for the API, JSON for `/_test/*` and errors) and the test
  hooks. Only this file knows protobuf. `src/transfer.v1.rs` is generated: rerun with `protoc` and
  `cargo install protoc-gen-prost --version 0.5.0`:
  `protoc --prost_out=src --prost_opt=flat_output_dir -I ../../contract transfer.proto`
- `tests/vectors.rs`: every vector in `../../spec/vectors.json`, on both stores (`cargo test`).
- Build: `cargo build --release --locked`. Check, from `../..`: `uv run --python 3.12 tools/check.py rust-sqlite-protobuf`.
