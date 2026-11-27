# As sent: go-ledger-json, after the core-refactor review

Sent on 2026-11-24 to Claude Sonnet 5.5, the same agent that wrote the build, after the reviewer's
pass over the core refactor. The text below the line is the whole prompt.

---

The reviewer checked the core refactor. All three cores, the mappings, the vectors and your fixture
gate are fine. It found five should-fix issues, all in your stores: CR1 to CR5 in
reviews/core-refactor.md. Read them, and read architecture.md section 2 again: the ledger rules
now say how a failed append and a reset must behave, that an unreadable ledger is an error, and that
a write set one line can't represent is rejected.

Fix all five inside variants/go-ledger-json/. Add a store test for each finding that fails before
your fix, and make the refusal test keep an independent deep copy of its baseline (CR1). Keep the
core unchanged unless a finding needs it, keep mapping.json accurate, and keep the code short.
Don't change the contract, the tools or the vectors; if something in them looks wrong, stop and
say why.

Done means `uv run --python 3.12 tools/check.py go-ledger-json --tlc /tmp/tla-tools/tla2tools.jar`
exits 0. Report each finding with its fix (file:line), the new test that shows it, and anything you
weren't sure about.
