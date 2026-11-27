//! The core state machine: spec/WireTransferFixed.tla, one function per action, plus project and
//! reset. Each action checks the request's epoch, then the spec's guard pc[self] = <label>, then
//! makes the spec's assignments in the spec's order, then records its event. A refusal comes
//! before any write. No I/O: storage is reached only through `tx`. Read it next to the spec.

use crate::store::{Balance, Phase, Row, State, Tx};

/// Why an action changed nothing.
#[derive(Debug)]
pub enum Error {
    Stale,           // a reset happened after the request read the epoch
    Refused(String), // the spec's enabling condition is false
    Failed(String),  // something outside the core failed: storage, or a gate
}

pub type Result<T> = std::result::Result<T, Error>;

/// pc[t], from the transfer's stored phase (architecture.md, section 3).
fn pc(row: &Option<Row>) -> &'static str {
    match row.map(|r| r.phase) {
        None => "Start",
        Some(Phase::Started) => "CheckAndWithdraw",
        Some(Phase::Checked) => "Deposit",
        Some(Phase::Done) => "Done",
    }
}

/// The spec's variables, read through `tx`. A transfer with no row: amount 0, ok FALSE, pc "Start".
pub fn project(tx: &dyn Tx) -> Result<State> {
    let rows = [tx.transfer(1)?, tx.transfer(2)?];
    Ok(State {
        balance: Balance { alice: tx.balance("alice")?, bob: tx.balance("bob")? },
        amount: rows.map(|r| r.map_or(0, |r| r.amount)),
        ok: rows.map(|r| r.is_some_and(|r| r.ok)),
        pc: rows.each_ref().map(|r| pc(r).to_string()),
    })
}

/// The guards, before any write. Returns amount[self] and ok[self].
fn guard(tx: &dyn Tx, epoch: i64, id: i64, label: &str) -> Result<(i64, bool)> {
    if tx.epoch()? != epoch {
        return Err(Error::Stale);
    }
    let row = tx.transfer(id)?;
    if pc(&row) != label {
        return Err(Error::Refused(format!("transfer {id} can't run {label} now")));
    }
    Ok(row.map_or((0, false), |r| (r.amount, r.ok)))
}

/// After the assignments: the new state, recorded as this action's event.
fn record(tx: &mut dyn Tx, action: &str, id: i64) -> Result<State> {
    let state = project(tx)?;
    tx.append_event(action, id, &state)?;
    Ok(state)
}

// TLA+: Start
pub fn start(tx: &mut dyn Tx, epoch: i64, id: i64, a: i64) -> Result<State> {
    guard(tx, epoch, id, "Start")?; // pc[self] = "Start"
    // with a \in 1..2 do amount[self] := a; end with;   (the request picks a)
    // and on to the next label: pc[self] := "CheckAndWithdraw"
    tx.put_transfer(id, Row { amount: a, ok: false, phase: Phase::Started })?;
    record(tx, "Start", id)
}

// TLA+: CheckAndWithdraw
pub fn check_and_withdraw(tx: &mut dyn Tx, epoch: i64, id: i64) -> Result<State> {
    let (amount, _) = guard(tx, epoch, id, "CheckAndWithdraw")?; // pc[self] = "CheckAndWithdraw"
    // ok[self] := balance["alice"] >= amount[self];
    let ok = tx.balance("alice")? >= amount;
    // if ok[self] then
    if ok {
        // balance["alice"] := balance["alice"] - amount[self];
        tx.set_balance("alice", tx.balance("alice")? - amount)?;
    } // end if;
    // store ok[self], and on to the next label: pc[self] := "Deposit"
    tx.put_transfer(id, Row { amount, ok, phase: Phase::Checked })?;
    record(tx, "CheckAndWithdraw", id)
}

// TLA+: Deposit
pub fn deposit(tx: &mut dyn Tx, epoch: i64, id: i64) -> Result<(State, Row)> {
    let (amount, ok) = guard(tx, epoch, id, "Deposit")?; // pc[self] = "Deposit"
    // if ok[self] then
    if ok {
        // balance["bob"] := balance["bob"] + amount[self];
        tx.set_balance("bob", tx.balance("bob")? + amount)?;
    } // end if;
    // and on to the end: pc[self] := "Done"
    let row = Row { amount, ok, phase: Phase::Done };
    tx.put_transfer(id, row)?;
    Ok((record(tx, "Deposit", id)?, row))
}

/// The test reset, which the spec doesn't have: Init again, in the next epoch.
pub fn reset(tx: &mut dyn Tx) -> Result<(State, i64)> {
    tx.set_epoch(tx.epoch()? + 1)?;
    // amount = [t \in 1..2 |-> 0], ok = [t \in 1..2 |-> FALSE]: no transfers, and no events
    tx.clear()?;
    // balance = [a \in {"alice", "bob"} |-> IF a = "alice" THEN 2 ELSE 0]
    tx.set_balance("alice", 2)?;
    tx.set_balance("bob", 0)?;
    Ok((project(tx)?, tx.epoch()?))
}
