# As sent: go-ledger-json, refactor to a core state machine

Sent on 2026-11-24 to Claude Sonnet 5.5, the same agent that wrote the build, after the author asked for
the spec→code mapping to be a reviewable core state machine. The text below the line is the whole
prompt.

---

The contract changed again, this time on purpose rather than because of a bug: the author wants
the code to follow the spec as a reviewable core state machine. Read architecture.md again, all of
it, especially the new Structure section, section 6 (fixtures), section 7 (variant.json and
mapping.json version 2) and section 8 (spec/vectors.json and the unit tests). tools/fake_core.py,
tools/fake_store.py and tools/selftest/test_vectors.py show the shape in Python. They are test-only;
write your own in your language.

Refactor go-ledger-json to that structure. Work only inside variants/go-ledger-json/:
- a core file with one function per spec action, plus project and reset, mirroring the spec's guard
  and assignments in order, with a comment quoting each spec line, and no I/O;
- the Store and Tx interfaces in one file, with your real store and a MemoryStore as adapters;
- the service layer holding both gates around `atomically`, and the transport and test hooks on top;
- native unit tests with the standard runner that read the vectors and run every edge, refusal and
  failure path against core + MemoryStore and core + your real store, writing the per-store reports;
- `variant.json` with `unit`, `stores` and `core_fixture`, and `mapping.json` version 2.

Your fixture stays an adapter-level bug: a Store whose lock isn't shared across processes. Your core unit tests should pass with MemoryStore and with the fixture store in one process; only the two-process checks catch it. That is expected, and the contract explains why.

Keep the code short and readable: the chapter will show the core next to the spec. Don't change the
contract, the tools or the vectors; if something in them looks wrong, stop and say why.

Done means `uv run --python 3.12 tools/check.py go-ledger-json --tlc /tmp/tla-tools/tla2tools.jar` exits 0
(for Rust, put ~/.cargo/bin on PATH). Then report: the new summary line, the core file with its
function lines, the unit-test counts per store, and anything you weren't sure about.
