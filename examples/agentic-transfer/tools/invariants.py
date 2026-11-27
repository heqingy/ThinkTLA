"""Runtime checks: the spec's safety invariants, evaluated on what the service reports.

A sampler polls GET /invariants, which the service computes from one consistent snapshot, while a
scenario runs. Each sample is checked two ways: the service's own verdicts, and the same
invariants recomputed here from the sample's numbers. The invariants are also checked on every
recorded event state.

- NoOverdrafts: no balance below zero.
- MoneyConservedWithInFlight: alice + bob + in_flight = 2. Money in flight is normal, not an alarm.
- A transfer that stays pending for longer than `stall_after` seconds is a warning, not a verdict:
  a slow transfer isn't proof that it will never finish.

A monitor that saw nothing proves nothing: the verdict needs at least one good sample and no
failed or malformed ones. "Unavailable" and "violated" are reported separately; either one fails.

Runtime checks detect a violation after it happens. Preventing it is the code's job.
"""

import threading
import time

TOTAL = 2

# GET /invariants, field by field (architecture.md, section 1).
SCHEMA = {
    "no_overdrafts": bool,
    "conserved_with_in_flight": bool,
    "alice": int,
    "bob": int,
    "in_flight": int,
    "pending": list,
}


def schema_problems(r) -> list[str]:
    if not isinstance(r, dict):
        return [f"not an object: {r!r}"[:120]]
    bad = []
    for key, kind in SCHEMA.items():
        if key not in r:
            bad.append(f"missing {key}")
        elif type(r[key]) is not kind:  # exact: True is not an int, 1 is not a bool
            bad.append(f"{key} is {type(r[key]).__name__}, expected {kind.__name__}")
    if isinstance(r.get("pending"), list) and not all(type(x) is int for x in r["pending"]):
        bad.append("pending has a non-integer")
    return bad


def check_numbers(alice: int, bob: int, in_flight: int) -> list[str]:
    bad = []
    if alice < 0 or bob < 0:
        bad.append(f"NoOverdrafts: alice {alice}, bob {bob}")
    if alice + bob + in_flight != TOTAL:
        bad.append(f"MoneyConservedWithInFlight: {alice} + {bob} + {in_flight} in flight != {TOTAL}")
    return bad


def in_flight(state: dict) -> int:
    return sum(a for a, ok, pc in zip(state["amount"], state["ok"], state["pc"]) if ok and pc == "Deposit")


def check_state(state: dict) -> list[str]:
    b = state["balance"]
    return check_numbers(b["alice"], b["bob"], in_flight(state))


class Sampler:
    def __init__(self, client, interval: float = 0.005, stall_after: float = 2.0):
        self.client = client
        self.interval = interval
        self.stall_after = stall_after
        self.samples = 0
        self.failed_samples = 0
        self.violations: list[str] = []
        self.warnings: list[str] = []
        self.errors: list[str] = []
        self._pending_since: dict[int, float] = {}
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True)

    def _fail(self, why: str) -> None:
        self.failed_samples += 1
        if len(self.errors) < 3 and why not in self.errors:
            self.errors.append(why)

    def _sample(self) -> None:
        try:
            r = self.client.invariants()
        except Exception as e:  # report it, keep sampling
            self._fail(f"{type(e).__name__}: {e}"[:200])
            return
        bad = schema_problems(r)
        if bad:
            self._fail("malformed sample: " + "; ".join(bad))
            return
        self.samples += 1
        found = []
        if not r["no_overdrafts"]:
            found.append(f"service reports NoOverdrafts false (alice {r['alice']}, bob {r['bob']})")
        if not r["conserved_with_in_flight"]:
            found.append(f"service reports MoneyConservedWithInFlight false ({r['alice']} + {r['bob']} + {r['in_flight']})")
        found += check_numbers(r["alice"], r["bob"], r["in_flight"])
        for v in found:
            if v not in self.violations:
                self.violations.append(v)
        now = time.monotonic()
        for tid in r["pending"]:
            since = self._pending_since.setdefault(tid, now)
            if now - since > self.stall_after:
                w = f"transfer {tid} pending for over {self.stall_after:g}s (a warning, not a liveness verdict)"
                if w not in self.warnings:
                    self.warnings.append(w)
        for tid in list(self._pending_since):
            if tid not in r["pending"]:
                del self._pending_since[tid]

    def _run(self) -> None:
        while not self._stop.is_set():
            try:
                self._sample()
            except Exception as e:  # never let the sampling thread die quietly
                self._fail(f"monitor error: {type(e).__name__}: {e}"[:200])
            time.sleep(self.interval)

    def __enter__(self):
        self._thread.start()
        return self

    def __exit__(self, *exc):
        self._stop.set()
        self._thread.join()
        try:
            self._sample()  # one last look after the scenario finished
        except Exception as e:
            self._fail(f"monitor error: {type(e).__name__}: {e}"[:200])

    def result(self) -> dict:
        available = self.samples > 0 and self.failed_samples == 0
        return {
            "samples": self.samples,
            "failed_samples": self.failed_samples,
            "available": available,
            "violations": self.violations,
            "warnings": self.warnings,
            "errors": self.errors,
            "held": available and not self.violations,
        }
