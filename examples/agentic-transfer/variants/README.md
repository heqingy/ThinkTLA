# Variants

One folder per build, each written by a separate agent from `../architecture.md`:

| Folder | Language | Storage | Encoding | Fixture |
| --- | --- | --- | --- | --- |
| `python-sqlite-json` | Python | SQLite | JSON over HTTP | `--fixture read-then-debit` |
| `go-ledger-json` | Go | text ledger file | JSON over HTTP | `--lock process` |
| `rust-sqlite-protobuf` | Rust | SQLite | protobuf over HTTP | none |

Each folder has `variant.json` (how `tools/check.py` builds and runs it) and `mapping.json`
(where each spec action lives in its code).
