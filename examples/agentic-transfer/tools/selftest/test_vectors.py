"""TEST-ONLY: the fake build's unit tests (architecture.md, section 8).

    python -m unittest test_vectors        (from tools/selftest/)

Every vector in spec/vectors.json, run through the core (fake_core.py) on a MemoryStore, in-process.
Each step is `epoch := Store.read(tx.epoch)`, then `Store.atomically(<core action>)`.
"""

import json
import os
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import fake_core as core  # noqa: E402
from fake_store import MemoryStore  # noqa: E402

VECTORS = json.loads(Path(os.environ.get("VECTORS") or HERE.parent.parent / "spec" / "vectors.json").read_text())
REPORT_DIR = os.environ.get("UNIT_REPORT_DIR")
core.BUG = {"skips-guard": "skips-guard"}.get(os.environ.get("FAKE_CORE_BUG", ""))
STORES = {"memory": MemoryStore}


def same(a, b) -> bool:
    """Equal, with JSON types: true is not 1."""
    return json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)


def run(store, step: dict):
    """One spec step through the core: the epoch, then one atomic step."""
    epoch = store.read(lambda tx: tx.epoch())
    a, tid = step["action"], step["id"]
    if a == "Start":
        return store.atomically(lambda tx: core.start(tx, epoch, tid, step["amount"]))
    if a == "CheckAndWithdraw":
        return store.atomically(lambda tx: core.check_and_withdraw(tx, epoch, tid))
    if a == "Deposit":
        return store.atomically(lambda tx: core.deposit(tx, epoch, tid))[0]
    # The fixture's split steps: the unfixed spec's Check and Withdraw.
    if a == "Check":
        return store.atomically(lambda tx: core.check(tx, epoch, tid))
    if a == "Withdraw":
        return store.atomically(lambda tx: core.withdraw(tx, epoch, tid))
    raise ValueError(f"unknown step {step}")


def state(store) -> dict:
    return store.read(core.project)


def events(store) -> list:
    return store.read(lambda tx: tx.events())


def check_edge(make, v) -> None:
    store = make()
    for s in v["path"]:
        run(store, s)
    assert same(state(store), v["before"]), f"after the path: {state(store)}, expected {v['before']}"
    got = run(store, v["step"])
    assert same(got, v["after"]), f"{v['step']} returned {got}, expected {v['after']}"
    assert same(state(store), v["after"]), f"after {v['step']}: {state(store)}"
    last = events(store)[-1]
    assert (last["action"], last["id"]) == (v["step"]["action"], v["step"]["id"]) and same(last["state"], v["after"]), f"last event {last}"


def check_refusal(make, v) -> None:
    store = make()
    for s in v["path"]:
        run(store, s)
    before = events(store)
    try:
        run(store, v["step"])
    except core.Stale:
        raise AssertionError(f"{v['step']} was refused as stale; nothing reset in between")
    except core.Refused:
        pass
    else:
        raise AssertionError(f"{v['step']} wasn't refused")
    assert same(state(store), v["state"]), f"the refusal changed the state to {state(store)}"
    assert same(events(store), before), "the refusal changed the events"


def check_fixed_path(make, p) -> None:
    store = make()
    for i, (s, want) in enumerate(zip(p["fixed"]["steps"], p["fixed"]["states"])):
        run(store, s)
        assert same(state(store), want), f"step {i + 1} {s}: {state(store)}, expected {want}"


def check_split_path(make, p) -> None:
    store = make()
    for i, (s, want) in enumerate(zip(p["split"]["steps"], p["split"]["after"])):
        run(store, s)
        got = state(store)
        assert same({"balance": got["balance"], "ok": got["ok"]}, want), f"split step {i + 1} {s}: {got}, expected {want}"
    if p["split"]["violates"].get("NoOverdrafts"):
        assert state(store)["balance"]["alice"] < 0, "the fixture should reproduce the overdraft"


class VectorTests(unittest.TestCase):
    def check_store(self, name: str) -> None:
        make = STORES[name]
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
                    fn(make, v)
                    passed += 1
                except Exception as e:  # count it, keep going, report it below
                    failures.append(f"{label} {v['name']}: {type(e).__name__}: {e}"[:300])
            counts[label] = [passed, len(items)]
        if REPORT_DIR:
            Path(REPORT_DIR).mkdir(parents=True, exist_ok=True)
            (Path(REPORT_DIR) / f"{name}.json").write_text(json.dumps(counts) + "\n")
        self.assertEqual(failures[:5], [], f"{len(failures)} vectors failed on {name}; counts {counts}")

    def test_memory_store(self):
        self.check_store("memory")


if __name__ == "__main__":
    unittest.main()
