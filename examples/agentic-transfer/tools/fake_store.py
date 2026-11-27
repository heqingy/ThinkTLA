"""TEST-ONLY: the fake build's interfaces and its one store (architecture.md, "Structure").

Store.atomically(fn) runs fn(tx) as one atomic step; Store.read(fn) runs fn(tx) on a snapshot.
MemoryStore serializes with a mutex and keeps a transaction's writes only if fn returns, so a
refusal changes nothing. It's in memory, so it can't be shared across processes.
"""

import copy
import threading
from typing import Callable, NamedTuple, Protocol, TypeVar

T = TypeVar("T")


class Row(NamedTuple):
    amount: int
    ok: bool
    phase: str  # started | checked | done (decided only in the fixture)


class Tx(Protocol):
    """The typed reads and writes the core may use, and nothing else."""

    def epoch(self) -> int: ...
    def set_epoch(self, n: int) -> None: ...
    def balance(self, account: str) -> int: ...
    def set_balance(self, account: str, value: int) -> None: ...
    def transfer(self, tid: int) -> Row | None: ...
    def put_transfer(self, tid: int, row: Row) -> None: ...
    def clear(self) -> None: ...
    def append_event(self, action: str, tid: int, state: dict) -> None: ...
    def events(self) -> list: ...


class Store(Protocol):
    def atomically(self, fn: Callable[[Tx], T]) -> T: ...
    def read(self, fn: Callable[[Tx], T]) -> T: ...


class MemoryTx:
    """The typed reads and writes the core uses."""

    def __init__(self, data: dict, writable: bool):
        self._d = data
        self._writable = writable

    def _write(self) -> dict:
        if not self._writable:
            raise RuntimeError("Store.read: this transaction is read-only")
        return self._d

    def epoch(self) -> int:
        return self._d["epoch"]

    def set_epoch(self, n: int) -> None:
        self._write()["epoch"] = n

    def balance(self, account: str) -> int:
        return self._d["balance"][account]

    def set_balance(self, account: str, value: int) -> None:
        self._write()["balance"][account] = value

    def transfer(self, tid: int):
        return self._d["transfers"].get(tid)

    def put_transfer(self, tid: int, row: Row) -> None:
        self._write()["transfers"][tid] = row

    def clear(self) -> None:
        d = self._write()
        d["transfers"] = {}
        d["events"] = []

    def append_event(self, action: str, tid: int, state: dict) -> None:
        d = self._write()
        d["seq"] += 1
        d["events"].append({"seq": d["seq"], "action": action, "id": tid, "state": copy.deepcopy(state)})

    def events(self) -> list:
        return copy.deepcopy(self._d["events"])


class MemoryStore:
    def __init__(self):
        self._lock = threading.Lock()
        self._data = {"epoch": 1, "balance": {"alice": 2, "bob": 0}, "transfers": {}, "events": [], "seq": 0}

    def atomically(self, fn):
        with self._lock:
            work = copy.deepcopy(self._data)
            result = fn(MemoryTx(work, writable=True))  # an exception leaves self._data as it was
            self._data = work
            return result

    def read(self, fn):
        with self._lock:
            return fn(MemoryTx(copy.deepcopy(self._data), writable=False))
