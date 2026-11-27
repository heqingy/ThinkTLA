"""Unit tests (architecture.md, section 8): every vector of spec/vectors.json through core.py,
in-process, on a MemoryStore and on a SqliteStore in a temporary folder. No HTTP.

    python -m unittest test_vectors        (from variants/python-sqlite-json/)

A step is `epoch := Store.read(tx.epoch)`, then `Store.atomically(<core action>)`, as the service
does. Each store's counts go to $UNIT_REPORT_DIR/<store>.json when check.py asks for them.
"""

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
import core  # noqa: E402
from store import MemoryStore, SqliteStore  # noqa: E402

HERE = Path(__file__).resolve().parent
VECTORS = json.loads(Path(os.environ.get("VECTORS") or HERE.parent.parent / "spec" / "vectors.json").read_text())
REPORT_DIR = os.environ.get("UNIT_REPORT_DIR")


def same(a, b) -> bool:
    """Equal as JSON: true is not 1."""
    return json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)


def run(store, step: dict):
    """One spec step through the core, the way the service runs it."""
    epoch = store.read(lambda tx: tx.epoch())
    tid = step["id"]
    action = {
        "Start": lambda tx: core.start(tx, epoch, tid, step["amount"]),
        "CheckAndWithdraw": lambda tx: core.check_and_withdraw(tx, epoch, tid),
        "Deposit": lambda tx: core.deposit(tx, epoch, tid)[0],
        "Check": lambda tx: core.check(tx, epoch, tid),  # the fixture's split steps (unfixed spec)
        "Withdraw": lambda tx: core.withdraw(tx, epoch, tid),
    }[step["action"]]
    return store.atomically(action)


def state(store) -> dict:
    return store.read(core.project)


def events(store) -> list:
    return store.read(lambda tx: tx.events())


def check_edge(store, v) -> None:
    for s in v["path"]:
        run(store, s)
    assert same(state(store), v["before"]), f"after the path: {state(store)}, expected {v['before']}"
    got = run(store, v["step"])
    assert same(got, v["after"]), f"{v['step']} returned {got}, expected {v['after']}"
    assert same(state(store), v["after"]), f"after {v['step']}: {state(store)}"
    last = events(store)[-1]
    assert (last["action"], last["id"]) == (v["step"]["action"], v["step"]["id"]), f"last event {last}"
    assert same(last["state"], v["after"]), f"last event's state {last['state']}"


def check_refusal(store, v) -> None:
    for s in v["path"]:
        run(store, s)
    before = events(store)
    try:
        run(store, v["step"])
    except core.Stale:
        raise AssertionError(f"{v['step']} was refused as stale; nothing was reset")
    except core.Refused:
        pass
    else:
        raise AssertionError(f"{v['step']} wasn't refused")
    assert same(state(store), v["state"]), f"the refusal changed the state to {state(store)}"
    assert same(events(store), before), "the refusal changed the events"


def check_fixed_path(store, p) -> None:
    for i, (s, want) in enumerate(zip(p["fixed"]["steps"], p["fixed"]["states"])):
        run(store, s)
        assert same(state(store), want), f"step {i + 1} {s}: {state(store)}, expected {want}"


def check_split_path(store, p) -> None:
    """The fixture: the unfixed spec's schedule through check and withdraw. It must reproduce the bug."""
    for i, (s, want) in enumerate(zip(p["split"]["steps"], p["split"]["after"])):
        run(store, s)
        got = state(store)
        seen = {"balance": got["balance"], "ok": got["ok"]}
        assert same(seen, want), f"split step {i + 1} {s}: {seen}, expected {want}"
    if p["split"]["violates"].get("NoOverdrafts"):
        assert state(store)["balance"]["alice"] < 0, "the fixture should reproduce the overdraft"


class VectorTests(unittest.TestCase):
    def check_store(self, name: str, make) -> None:
        counts, failures = {}, []
        for label, items, fn in (
            ("edges", VECTORS["edges"], check_edge),
            ("refusals", VECTORS["refusals"], check_refusal),
            ("failure_paths", VECTORS["failure_paths"], check_fixed_path),
            ("split_paths", VECTORS["failure_paths"], check_split_path),
        ):
            passed = 0
            for v in items:
                try:
                    fn(make(f"{label}-{v['name']}"), v)  # a fresh store per vector
                    passed += 1
                except Exception as e:  # count it, keep going, report below
                    failures.append(f"{label} {v['name']}: {type(e).__name__}: {e}"[:300])
            counts[label] = [passed, len(items)]
        if REPORT_DIR:
            Path(REPORT_DIR).mkdir(parents=True, exist_ok=True)
            (Path(REPORT_DIR) / f"{name}.json").write_text(json.dumps(counts) + "\n")
        self.assertEqual(failures[:5], [], f"{len(failures)} vectors failed on {name}; counts {counts}")

    def test_memory_store(self):
        self.check_store("memory", lambda name: MemoryStore())

    def test_sqlite_store(self):
        with tempfile.TemporaryDirectory(prefix="vectors-sqlite-") as tmp:
            self.check_store("sqlite", lambda name: SqliteStore(Path(tmp) / name))


if __name__ == "__main__":
    unittest.main()
