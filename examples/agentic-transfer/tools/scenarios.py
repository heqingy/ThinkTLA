"""Concurrency scenarios through the production API.

Each scenario resets, sends two transfers, and is checked six ways:

1. responses: each one has its request's id and amount, a boolean `ok`, and phase "done";
2. outcome: which transfers succeeded, and the final balances, are what the spec allows;
3. events: the run recorded exactly one Start, CheckAndWithdraw and Deposit per transfer (six
   events), in order, with strictly increasing `seq`;
4. final state: the last event's state equals a final /_test/state snapshot, the balances, and
   the responses;
5. trace: TLC accepts the events as a behavior of the spec (trace2tla);
6. runtime: the monitor had good samples, and the invariants held in every sample and every event.

The gate holds both withdrawals at `withdraw-decision` until both have arrived, so the overlap
happens every run. A forced overlap counts only if both transfers reached the gate and it didn't
time out. With two processes, transfer 1 goes to the first and transfer 2 to the second.

The trace check alone accepts any prefix of a behavior, including an empty one. Items 3 and 4 are
what make it evidence that this run, all of it, was recorded.
"""

import threading
import time
from pathlib import Path

import invariants
import trace2tla
from client import check_response, same
from gate import Gate

ACTIONS = ("Start", "CheckAndWithdraw", "Deposit")

SCENARIOS = [
    {
        "name": "overlap-overdraft",
        "about": "both transfers want 2 and both reach the decision before either withdraws",
        "requests": [(1, 2), (2, 2)],
        "concurrent": True,
        "gate": True,
        "expect_ok": "exactly one",
        "expect_balances": {"alice": 0, "bob": 2},
    },
    {
        "name": "overlap-both-fit",
        "about": "both transfers want 1 and overlap; there is enough for both",
        "requests": [(1, 1), (2, 1)],
        "concurrent": True,
        "gate": True,
        "expect_ok": "both",
        "expect_balances": {"alice": 0, "bob": 2},
    },
    {
        "name": "sequential-refusal",
        "about": "transfer 1 takes 2, then transfer 2 asks for 1 and is refused",
        "requests": [(1, 2), (2, 1)],
        "concurrent": False,
        "gate": False,
        "expect_ok": "first only",
        "expect_balances": {"alice": 0, "bob": 2},
    },
]


def _outcome_ok(expect: str, oks: list[bool]) -> bool:
    return {
        "exactly one": sum(oks) == 1,
        "both": all(oks),
        "first only": oks == [True, False],
    }[expect]


def response_problems(requests, results) -> list[str]:
    bad = []
    for tid, amount in requests:
        if tid not in results:
            bad.append(f"transfer {tid}: no response")
        else:
            bad += check_response(results[tid], tid, amount)
    return bad


def event_problems(requests, events) -> list[str]:
    ids = [tid for tid, _ in requests]
    bad = []
    if not isinstance(events, list):
        return [f"events is not a list: {events!r}"[:200]]
    if len(events) != 3 * len(ids):
        bad.append(f"{len(events)} events recorded, expected {3 * len(ids)}: one Start, CheckAndWithdraw and Deposit per transfer")
    last = None
    for e in events:
        if not isinstance(e, dict) or type(e.get("seq")) is not int:
            bad.append(f"event without an integer seq: {e!r}"[:200])
            return bad
        if last is not None and e["seq"] <= last:
            bad.append(f"seq {e['seq']} after {last}: not strictly increasing")
        last = e["seq"]
    for tid in ids:
        mine = [e.get("action") for e in events if e.get("id") == tid]
        if mine != list(ACTIONS):
            bad.append(f"transfer {tid}: events {mine}, expected {list(ACTIONS)}")
    strangers = sorted({e.get("id") for e in events} - set(ids), key=str)
    if strangers:
        bad.append(f"events for ids nobody requested: {strangers}")
    return bad


def final_problems(requests, results, events, final: dict, balances: dict) -> list[str]:
    bad = []
    if events and not same(events[-1].get("state"), final):
        bad.append(f"last event's state {events[-1].get('state')} differs from /_test/state {final}")
    if not events:
        bad.append("no events to compare with /_test/state")
    if not same(final.get("balance"), balances):
        bad.append(f"/_test/state balance {final.get('balance')} differs from /balances {balances}")
    for tid, amount in requests:
        r = results.get(tid) or {}
        i = tid - 1
        if not same(final.get("pc", [None, None])[i], "Done"):
            bad.append(f"transfer {tid}: pc {final.get('pc')} after its response")
        if not same(final.get("amount", [None, None])[i], amount):
            bad.append(f"transfer {tid}: stored amount {final.get('amount')}, requested {amount}")
        if type(r.get("ok")) is bool and not same(final.get("ok", [None, None])[i], r["ok"]):
            bad.append(f"transfer {tid}: response ok {r['ok']}, stored ok {final.get('ok')}")
    paid = sum(amount for tid, amount in requests if (results.get(tid) or {}).get("ok") is True)
    if not same(balances, {"alice": 2 - paid, "bob": paid}):
        bad.append(f"the responses moved {paid}, but the balances are {balances}")
    return bad


def run_one(scn: dict, clients: list, gate: Gate, jar: Path, spec_dir: Path, workdir: Path) -> dict:
    main = clients[0]
    initial = main.reset()
    if scn["gate"]:
        gate.arm("withdraw-decision", parties=2, timeout=3.0)
    else:
        gate.disarm()

    results, errors = {}, []

    def send(tid, amount):
        client = clients[0] if tid == 1 or len(clients) == 1 else clients[-1]
        try:
            results[tid] = client.transfer(tid, amount)
        except Exception as e:
            errors.append(f"transfer {tid}: {e}"[:300])

    t0 = time.monotonic()
    with invariants.Sampler(main) as sampler:
        if scn["concurrent"]:
            threads = [threading.Thread(target=send, args=r) for r in scn["requests"]]
            for t in threads:
                t.start()
            for t in threads:
                t.join()
        else:
            for r in scn["requests"]:
                send(*r)
    elapsed = time.monotonic() - t0
    hits = [h for h in gate.hits if h["gate"] == "withdraw-decision"]
    timeouts = gate.timeouts
    gate.disarm()

    checks: dict[str, list[str]] = {}
    try:
        balances = main.balances()
        events = main.events()
        final = main.state()
    except Exception as e:
        balances, events, final = {}, [], {}
        checks["final-state"] = [f"couldn't read the final state: {e}"[:300]]

    oks = [(results.get(tid) or {}).get("ok") is True for tid, _ in scn["requests"]]
    checks["responses"] = errors + response_problems(scn["requests"], results)
    checks["outcome"] = (
        []
        if _outcome_ok(scn["expect_ok"], oks) and same(balances, scn["expect_balances"])
        else [f"ok {oks}, balances {balances}; expected {scn['expect_ok']} accepted, balances {scn['expect_balances']}"]
    )
    checks["events"] = event_problems(scn["requests"], events)
    checks.setdefault("final-state", final_problems(scn["requests"], results, events, final, balances) if final else [])

    gate_bad = []
    if scn["gate"]:
        arrived = sorted({h["id"] for h in hits}, key=str)
        if arrived != [1, 2]:
            gate_bad.append(f"transfers {arrived} reached withdraw-decision; the overlap needs [1, 2]")
        if timeouts:
            gate_bad.append(f"the gate timed out {timeouts} time(s): is it inside the lock?")
    checks["gate"] = gate_bad

    try:
        trace = trace2tla.check(jar, spec_dir, workdir / scn["name"], initial, events)
    except (KeyError, TypeError, ValueError) as e:  # an event without the contract's fields
        trace = {"accepted": False, "events": len(events), "tlc": f"not run: malformed event ({type(e).__name__}: {e})"[:200]}
    checks["trace"] = [] if trace["accepted"] else [f"TLC: {trace.get('tlc')}; {trace.get('unmatched', '')}".strip("; ")]

    state_violations = []
    for e in events:
        if isinstance(e, dict) and isinstance(e.get("state"), dict) and "balance" in e["state"]:
            for v in invariants.check_state(e["state"]):
                state_violations.append(f"event {e.get('seq')} {e.get('action')}({e.get('id')}): {v}")
    runtime = sampler.result()
    runtime["event_state_violations"] = state_violations
    runtime["held"] = runtime["held"] and not state_violations
    checks["monitor"] = [] if runtime["available"] else [
        f"the monitor had {runtime['samples']} good and {runtime['failed_samples']} failed samples: {runtime['errors'][:1]}"
    ]
    checks["runtime"] = runtime["violations"] + state_violations

    failed = [name for name, problems in checks.items() if problems]
    return {
        "name": scn["name"],
        "about": scn["about"],
        "outcome": {
            "passed": not checks["outcome"] and not checks["responses"],
            "ok": oks,
            "balances": balances,
            "expected": f"{scn['expect_ok']} accepted, balances {scn['expect_balances']}",
            "errors": errors,
        },
        "checks": checks,
        "failed": failed,
        "gate": {"armed": scn["gate"], "arrived": sorted({h["id"] for h in hits}, key=str), "timeouts": timeouts},
        "trace": trace,
        "runtime": runtime,
        "recorded": {
            "initial": initial,
            "responses": {str(tid): results.get(tid) for tid, _ in scn["requests"]},
            "events": [{"n": i + 1, **e} for i, e in enumerate(events) if isinstance(e, dict)],
            "final": final,
        },
        "warnings": list(runtime["warnings"]),
        "seconds": round(elapsed, 3),
        "passed": not failed,
    }


def run(clients: list, gate: Gate, jar: Path, spec_dir: Path, workdir: Path) -> list[dict]:
    out = []
    for scn in SCENARIOS:
        try:
            out.append(run_one(scn, clients, gate, jar, spec_dir, workdir))
        except Exception as e:  # a scenario that can't run is a failed scenario
            gate.disarm()
            why = f"couldn't run: {type(e).__name__}: {e}"[:300]
            out.append({"name": scn["name"], "about": scn["about"], "checks": {"run": [why]}, "failed": ["run"], "passed": False,
                        "outcome": {"passed": False}, "trace": {"accepted": False}, "runtime": {"held": False}, "recorded": {}})
    return out
