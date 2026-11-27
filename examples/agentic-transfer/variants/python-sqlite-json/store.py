"""The interfaces the core uses (Row, Tx, Store) and two adapters that implement them:
SqliteStore, the build's storage, and MemoryStore, for the unit tests. Only this file knows SQL.

Store.atomically(fn) runs fn(tx) as one atomic step, serialized against every other step on the
same storage; if fn raises (a refusal, a stale epoch, an error), none of its writes are kept.
Store.read(fn) runs fn(tx) on one consistent snapshot and writes nothing.
"""

import copy
import json
import sqlite3
import threading
from contextlib import closing
from pathlib import Path
from typing import Callable, NamedTuple, Protocol, TypeVar

T = TypeVar("T")


class Row(NamedTuple):
    amount: int
    ok: bool
    phase: str  # started | checked | done ("decided" only in the fixture)


class Tx(Protocol):
    """The typed reads and writes the core may use, and nothing else."""

    def epoch(self) -> int: ...
    def set_epoch(self, n: int) -> None: ...
    def balance(self, account: str) -> int: ...
    def set_balance(self, account: str, value: int) -> None: ...
    def transfer(self, tid: int) -> Row | None: ...
    def put_transfer(self, tid: int, row: Row) -> None: ...
    def clear(self) -> None: ...  # remove every transfer and event
    def append_event(self, action: str, tid: int, state: dict) -> None: ...
    def events(self) -> list: ...


class Store(Protocol):
    def atomically(self, fn: Callable[[Tx], T]) -> T: ...
    def read(self, fn: Callable[[Tx], T]) -> T: ...


# ---------- SQLite: {data}/transfer.db (architecture.md, section 2) ----------

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta      (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS accounts  (name TEXT PRIMARY KEY, balance INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS transfers (id INTEGER PRIMARY KEY, amount INTEGER NOT NULL,
                                      ok INTEGER NOT NULL DEFAULT 0, phase TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events    (seq INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL,
                                      id INTEGER NOT NULL, state TEXT NOT NULL);
INSERT OR IGNORE INTO meta VALUES ('epoch', 1);
INSERT OR IGNORE INTO accounts VALUES ('alice', 2), ('bob', 0);
"""


class SqliteTx:
    """Tx over one open SQLite transaction: each method is one statement on its connection."""

    def __init__(self, conn: sqlite3.Connection):
        self.conn = conn

    def epoch(self) -> int:
        return self.conn.execute("SELECT value FROM meta WHERE key = 'epoch'").fetchone()[0]

    def set_epoch(self, n: int) -> None:
        self.conn.execute("UPDATE meta SET value = ? WHERE key = 'epoch'", (n,))

    def balance(self, account: str) -> int:
        return self.conn.execute("SELECT balance FROM accounts WHERE name = ?", (account,)).fetchone()[0]

    def set_balance(self, account: str, value: int) -> None:
        self.conn.execute("UPDATE accounts SET balance = ? WHERE name = ?", (value, account))

    def transfer(self, tid: int) -> Row | None:
        r = self.conn.execute("SELECT amount, ok, phase FROM transfers WHERE id = ?", (tid,)).fetchone()
        return Row(amount=r[0], ok=bool(r[1]), phase=r[2]) if r else None

    def put_transfer(self, tid: int, row: Row) -> None:
        values = (tid, row.amount, int(row.ok), row.phase)
        self.conn.execute("INSERT OR REPLACE INTO transfers (id, amount, ok, phase) VALUES (?, ?, ?, ?)", values)

    def clear(self) -> None:
        self.conn.execute("DELETE FROM transfers")
        self.conn.execute("DELETE FROM events")

    def append_event(self, action: str, tid: int, state: dict) -> None:
        self.conn.execute("INSERT INTO events (action, id, state) VALUES (?, ?, ?)", (action, tid, json.dumps(state)))

    def events(self) -> list:
        rows = self.conn.execute("SELECT seq, action, id, state FROM events ORDER BY seq")
        return [{"seq": seq, "action": action, "id": tid, "state": json.loads(state)}
                for seq, action, tid, state in rows]


class SqliteStore:
    """Every step opens its own connection (busy timeout 5 s), so nothing lives in memory between
    requests and other processes may share the file. atomically is BEGIN IMMEDIATE ... COMMIT: the
    write lock is taken first, so steps never interleave and a waiter waits instead of failing busy."""

    def __init__(self, data: Path):
        data.mkdir(parents=True, exist_ok=True)
        self.db = data / "transfer.db"
        with closing(self._connect()) as conn:
            conn.executescript(f"BEGIN IMMEDIATE; {SCHEMA} COMMIT;")  # Alice 2, Bob 0, epoch 1, unless it exists

    def _connect(self) -> sqlite3.Connection:
        return sqlite3.connect(self.db, timeout=5.0, autocommit=True)  # we write BEGIN and COMMIT ourselves

    def atomically(self, fn):
        return self._transaction(fn, "BEGIN IMMEDIATE")

    def read(self, fn):
        return self._transaction(fn, "PRAGMA query_only = 1; BEGIN")  # one snapshot, and writes are refused

    def _transaction(self, fn, begin: str):
        with closing(self._connect()) as conn:
            conn.executescript(begin)
            try:
                result = fn(SqliteTx(conn))
                conn.execute("COMMIT")
                return result
            except BaseException:  # a refusal, a stale epoch, or an error: keep nothing
                if conn.in_transaction:
                    conn.execute("ROLLBACK")
                raise


# ---------- Memory: for the unit tests; one process only ----------


class MemoryTx:
    """Tx over a dict. A read-only one refuses writes."""

    def __init__(self, data: dict, writable: bool):
        self.d, self.writable = data, writable

    def _w(self) -> dict:
        if not self.writable:
            raise RuntimeError("Store.read: this transaction is read-only")
        return self.d

    def epoch(self) -> int:
        return self.d["epoch"]

    def set_epoch(self, n: int) -> None:
        self._w()["epoch"] = n

    def balance(self, account: str) -> int:
        return self.d["balance"][account]

    def set_balance(self, account: str, value: int) -> None:
        self._w()["balance"][account] = value

    def transfer(self, tid: int) -> Row | None:
        return self.d["transfers"].get(tid)

    def put_transfer(self, tid: int, row: Row) -> None:
        self._w()["transfers"][tid] = row

    def clear(self) -> None:
        self._w().update(transfers={}, events=[])

    def append_event(self, action: str, tid: int, state: dict) -> None:
        d = self._w()
        d["seq"] += 1
        d["events"].append({"seq": d["seq"], "action": action, "id": tid, "state": copy.deepcopy(state)})

    def events(self) -> list:
        return copy.deepcopy(self.d["events"])


class MemoryStore:
    """Serialized by a mutex. atomically works on a copy and keeps it only if fn returns normally."""

    def __init__(self):
        self.lock = threading.Lock()
        self.data = {"epoch": 1, "balance": {"alice": 2, "bob": 0}, "transfers": {}, "events": [], "seq": 0}

    def atomically(self, fn):
        with self.lock:
            work = copy.deepcopy(self.data)
            result = fn(MemoryTx(work, writable=True))  # an exception leaves self.data as it was
            self.data = work
            return result

    def read(self, fn):
        with self.lock:
            return fn(MemoryTx(copy.deepcopy(self.data), writable=False))
