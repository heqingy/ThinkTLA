# As sent: rust-sqlite-protobuf, after review

Sent on 2026-11-23 to Claude Opus 5.5, the same agent that wrote the build, after the independent
review. The text below the line is the whole prompt.

---

Your build, rust-sqlite-protobuf, came back from an independent review by a different model (GPT-6 Astra).
The review is in reviews/rust-sqlite-protobuf.md; the tools review is reviews/tools.md. The contract was updated
because of what the review found: read architecture.md again, all of it. The main changes are a
reset epoch checked inside every action, responses built only from state read inside the action's
transaction or lock (with a new `after-commit` gate), JSON errors everywhere, and `BEGIN IMMEDIATE`
for every SQLite action. The tools now check much more, so `check.py rust-sqlite-protobuf` fails today.

Fix your build against the new contract. Work only inside variants/rust-sqlite-protobuf/. Keep the spec's three
actions as three storage operations, keep mapping.json accurate (lines move when you edit), and
keep the code short and readable. Don't change the contract or the tools; if something in them
looks wrong, stop and say why.

Done means `uv run --python 3.12 tools/check.py rust-sqlite-protobuf --tlc /tmp/tla-tools/tla2tools.jar` exits 0
(for Rust, put ~/.cargo/bin on PATH). Then report: the new summary line, each review finding and
how you fixed it (file:line), and anything you weren't sure about.
