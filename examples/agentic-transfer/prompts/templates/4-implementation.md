# Template: implementation

Implement <variant> in variants/<variant>/, following architecture.md exactly: the required
structure (a core state machine with one function per spec action, the Store and Tx interfaces,
and the adapters), the API, the storage schema, the projection, the test interface, the gates, and
<the fixture, if any>. Write native unit tests that run spec/vectors.json against the core on every
store, and fill in mapping.json version 2. Don't change the contract; if it is unclear or wrong, stop and say what you'd
change and why. Done means `uv run --python 3.12 tools/check.py <variant>` exits 0. Report the
summary line, and anything you weren't sure about.
