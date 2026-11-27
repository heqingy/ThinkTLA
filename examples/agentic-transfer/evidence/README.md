# Evidence

`tools/check.py <variant>` writes `<variant>/report.json` and `<variant>/summary.txt` here.
`build/` is scratch space for one run (translated specs, logs, traces); it is safe to delete.

A report records the source hashes, tool versions, and commands, so a stale result can be spotted.
