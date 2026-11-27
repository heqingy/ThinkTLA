//! SqliteStore: the Store on `{data}/transfer.db` (architecture.md, section 2). Each `atomically`
//! is one BEGIN IMMEDIATE transaction on a fresh connection, so it is serialized across processes.

use crate::core::{Error, Result};
use crate::store::{Event, Phase, Row, State, Store, Tx};
use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior};
use std::path::{Path, PathBuf};
use std::time::Duration;

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS meta      (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS accounts  (name TEXT PRIMARY KEY, balance INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS transfers (id INTEGER PRIMARY KEY, amount INTEGER NOT NULL,
                                      ok INTEGER NOT NULL DEFAULT 0, phase TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events    (seq INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT NOT NULL,
                                      id INTEGER NOT NULL, state TEXT NOT NULL);
INSERT OR IGNORE INTO meta VALUES ('epoch', 1);
INSERT OR IGNORE INTO accounts VALUES ('alice', 2), ('bob', 0);";

impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        Error::Failed(format!("storage: {e}"))
    }
}

pub struct SqliteStore {
    path: PathBuf,
}

impl SqliteStore {
    /// Opens `{data}/transfer.db`, creating the folder, tables, epoch and accounts if missing.
    /// Safe from two processes at once.
    pub fn open(data: &Path) -> Result<Self> {
        let folder = |e| Error::Failed(format!("{}: {e}", data.display()));
        std::fs::create_dir_all(data).map_err(folder)?;
        let store = SqliteStore { path: data.join("transfer.db") };
        let mut conn = store.connect()?;
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute_batch(SCHEMA)?;
        tx.commit()?;
        Ok(store)
    }

    /// A fresh connection for every step: no storage state stays in this process.
    fn connect(&self) -> Result<Connection> {
        let conn = Connection::open(&self.path)?;
        conn.busy_timeout(Duration::from_secs(5))?;
        Ok(conn)
    }
}

impl Store for SqliteStore {
    fn atomically<T>(&self, f: impl FnOnce(&mut dyn Tx) -> Result<T>) -> Result<T> {
        let mut conn = self.connect()?;
        let mut tx = SqliteTx(conn.transaction_with_behavior(TransactionBehavior::Immediate)?);
        let value = f(&mut tx)?; // a refusal or failure drops tx, which rolls it back
        tx.0.commit()?;
        Ok(value)
    }

    fn read<T>(&self, f: impl FnOnce(&dyn Tx) -> Result<T>) -> Result<T> {
        let mut conn = self.connect()?;
        f(&SqliteTx(conn.transaction()?)) // a read transaction: one snapshot, never committed
    }
}

struct SqliteTx<'c>(Transaction<'c>);

impl Tx for SqliteTx<'_> {
    fn epoch(&self) -> Result<i64> {
        Ok(self.0.query_row("SELECT value FROM meta WHERE key = 'epoch'", [], |r| r.get(0))?)
    }

    fn set_epoch(&mut self, n: i64) -> Result<()> {
        self.0.execute("UPDATE meta SET value = ?1 WHERE key = 'epoch'", [n])?;
        Ok(())
    }

    fn balance(&self, account: &str) -> Result<i64> {
        let sql = "SELECT balance FROM accounts WHERE name = ?1";
        Ok(self.0.query_row(sql, [account], |r| r.get(0))?)
    }

    fn set_balance(&mut self, account: &str, value: i64) -> Result<()> {
        self.0.execute("UPDATE accounts SET balance = ?2 WHERE name = ?1", (account, value))?;
        Ok(())
    }

    fn transfer(&self, id: i64) -> Result<Option<Row>> {
        let sql = "SELECT amount, ok, phase FROM transfers WHERE id = ?1";
        let row = |r: &rusqlite::Row| Ok((r.get(0)?, r.get(1)?, r.get::<_, String>(2)?));
        let Some((amount, ok, phase)) = self.0.query_row(sql, [id], row).optional()? else {
            return Ok(None);
        };
        match Phase::parse(&phase) {
            Some(phase) => Ok(Some(Row { amount, ok, phase })),
            None => Err(Error::Failed(format!("transfer {id}: unknown phase '{phase}'"))),
        }
    }

    fn put_transfer(&mut self, id: i64, row: Row) -> Result<()> {
        let sql = "REPLACE INTO transfers (id, amount, ok, phase) VALUES (?1, ?2, ?3, ?4)";
        self.0.execute(sql, (id, row.amount, row.ok, row.phase.as_str()))?;
        Ok(())
    }

    fn clear(&mut self) -> Result<()> {
        Ok(self.0.execute_batch("DELETE FROM transfers; DELETE FROM events;")?)
    }

    fn append_event(&mut self, action: &str, id: i64, state: &State) -> Result<()> {
        // events.state is JSON text (architecture.md, section 2)
        let state = serde_json::to_string(state).map_err(|e| Error::Failed(e.to_string()))?;
        let sql = "INSERT INTO events (action, id, state) VALUES (?1, ?2, ?3)";
        self.0.execute(sql, (action, id, state))?;
        Ok(())
    }

    fn events(&self) -> Result<Vec<Event>> {
        let mut stmt = self.0.prepare("SELECT seq, action, id, state FROM events ORDER BY seq")?;
        let row = |r: &rusqlite::Row| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get::<_, String>(3)?));
        let mut events = Vec::new();
        for row in stmt.query_map([], row)? {
            let (seq, action, id, state): (i64, String, i64, String) = row?;
            let bad = |e| Error::Failed(format!("event {seq}: {e}"));
            let state = serde_json::from_str(&state).map_err(bad)?;
            events.push(Event { seq, action, id, state });
        }
        Ok(events)
    }
}
