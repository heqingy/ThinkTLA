//! The interfaces between the core and storage (architecture.md, "Structure"). `Store` runs a
//! function as one atomic step; `Tx` is the only way the core reads and writes.

use crate::core::Result;
use serde::{Deserialize, Serialize};

/// A transfer's stored phase.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Phase {
    Started,
    Checked,
    Done,
}

impl Phase {
    pub fn as_str(self) -> &'static str {
        match self {
            Phase::Started => "started",
            Phase::Checked => "checked",
            Phase::Done => "done",
        }
    }

    pub fn parse(s: &str) -> Option<Phase> {
        [Phase::Started, Phase::Checked, Phase::Done].into_iter().find(|p| p.as_str() == s)
    }
}

/// A stored transfer.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Row {
    pub amount: i64,
    pub ok: bool,
    pub phase: Phase,
}

/// The spec's state (architecture.md, section 3).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct State {
    pub balance: Balance,
    pub amount: [i64; 2],
    pub ok: [bool; 2],
    pub pc: [String; 2],
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Balance {
    pub alice: i64,
    pub bob: i64,
}

/// A committed action and the state it recorded.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Event {
    pub seq: i64,
    pub action: String,
    pub id: i64,
    pub state: State,
}

/// The typed reads and writes the core may use, and nothing else.
pub trait Tx {
    fn epoch(&self) -> Result<i64>;
    fn set_epoch(&mut self, n: i64) -> Result<()>;
    fn balance(&self, account: &str) -> Result<i64>;
    fn set_balance(&mut self, account: &str, value: i64) -> Result<()>;
    fn transfer(&self, id: i64) -> Result<Option<Row>>;
    fn put_transfer(&mut self, id: i64, row: Row) -> Result<()>;
    fn clear(&mut self) -> Result<()>; // remove every transfer and event
    fn append_event(&mut self, action: &str, id: i64, state: &State) -> Result<()>;
    fn events(&self) -> Result<Vec<Event>>;
}

pub trait Store {
    /// Runs `f(tx)` as one atomic step, serialized against every other `atomically` on the same
    /// storage. If `f` refuses or fails, none of its writes are kept.
    fn atomically<T>(&self, f: impl FnOnce(&mut dyn Tx) -> Result<T>) -> Result<T>;
    /// Runs `f(tx)` on one consistent snapshot. `tx` is read-only: `f` can't write.
    fn read<T>(&self, f: impl FnOnce(&dyn Tx) -> Result<T>) -> Result<T>;
}
