//! The service layer (architecture.md, "Structure" and section 5): each request reads the epoch
//! once, then each action is the gates around one `Store::atomically` of a core action. Results
//! come only from what the action returned. No encodings here: the transport is main.rs.

use crate::core::{self, Error, Result};
use crate::store::{Balance, Event, Row, State, Store, Tx};
use serde_json::json;
use std::io::{self, Read, Write};
use std::{net::TcpStream, time::Duration};

pub struct Service<S> {
    store: S,
    gate_url: Option<String>, // only with --test-hooks --gate-url
}

/// GET /invariants, from one snapshot.
pub struct Invariants {
    pub no_overdrafts: bool,
    pub conserved_with_in_flight: bool,
    pub alice: i64,
    pub bob: i64,
    pub in_flight: i64,
    pub pending: Vec<i32>,
}

impl<S: Store> Service<S> {
    pub fn new(store: S, gate_url: Option<String>) -> Self {
        Service { store, gate_url }
    }

    /// The epoch, which a request reads once, when it arrives.
    pub fn epoch(&self) -> Result<i64> {
        self.store.read(|tx| tx.epoch())
    }

    /// One atomic step, then the after-commit gate, then its result. Nothing is read again.
    fn commit<T>(
        &self,
        action: &str,
        id: i64,
        step: impl FnOnce(&mut dyn Tx) -> Result<T>,
    ) -> Result<T> {
        let value = self.store.atomically(step)?; // a refusal returns here, before the gate
        self.gate("after-commit", action, id)?;
        Ok(value)
    }

    pub fn start(&self, epoch: i64, id: i64, amount: i64) -> Result<State> {
        self.commit("Start", id, |tx| core::start(tx, epoch, id, amount))
    }

    pub fn check_and_withdraw(&self, epoch: i64, id: i64) -> Result<State> {
        self.gate("withdraw-decision", "CheckAndWithdraw", id)?; // just before the atomic step
        self.commit("CheckAndWithdraw", id, |tx| core::check_and_withdraw(tx, epoch, id))
    }

    pub fn deposit(&self, epoch: i64, id: i64) -> Result<(State, Row)> {
        self.commit("Deposit", id, |tx| core::deposit(tx, epoch, id))
    }

    pub fn reset(&self) -> Result<(State, i64)> {
        self.commit("Reset", 0, core::reset)
    }

    /// POST /transfers: the epoch, then the three actions. The answer is the row Deposit returned.
    pub fn transfer(&self, id: i64, amount: i64) -> Result<Row> {
        let epoch = self.epoch()?;
        self.start(epoch, id, amount)?;
        self.check_and_withdraw(epoch, id)?;
        Ok(self.deposit(epoch, id)?.1)
    }

    pub fn balances(&self) -> Result<Balance> {
        Ok(self.store.read(core::project)?.balance)
    }

    /// NoOverdrafts and MoneyConservedWithInFlight, on one snapshot.
    pub fn invariants(&self) -> Result<Invariants> {
        let s = self.store.read(core::project)?;
        let Balance { alice, bob } = s.balance;
        // InFlight == (IF pc[1] = "Deposit" /\ ok[1] THEN amount[1] ELSE 0) + (the same for 2)
        let flying = |i: usize| s.pc[i] == "Deposit" && s.ok[i];
        let in_flight = (0..2).filter(|&i| flying(i)).map(|i| s.amount[i]).sum();
        let started = |i: usize| !matches!(s.pc[i].as_str(), "Start" | "Done");
        let pending = (0..2).filter(|&i| started(i)).map(|i| i as i32 + 1).collect();
        let no_overdrafts = alice >= 0 && bob >= 0;
        let conserved_with_in_flight = alice + bob + in_flight == 2;
        Ok(Invariants { no_overdrafts, conserved_with_in_flight, alice, bob, in_flight, pending })
    }

    /// The projection and the epoch, on one snapshot.
    pub fn state(&self) -> Result<(State, i64)> {
        self.store.read(|tx| Ok((core::project(tx)?, tx.epoch()?)))
    }

    pub fn events(&self) -> Result<Vec<Event>> {
        self.store.read(|tx| tx.events())
    }

    /// A test gate: POST {gate_url}/arrive and wait for the answer (up to 10 s). The test tool
    /// decides how long to hold this request. Without --gate-url it does nothing.
    fn gate(&self, name: &str, action: &str, id: i64) -> Result<()> {
        let Some(url) = &self.gate_url else { return Ok(()) };
        let body = json!({"gate": name, "action": action, "id": id}).to_string();
        arrive(url, &body).map_err(|e| Error::Failed(format!("gate {name}: {e}")))
    }
}

fn arrive(url: &str, body: &str) -> io::Result<()> {
    let rest = url.trim_start_matches("http://");
    let (host, base) = rest.split_once('/').unwrap_or((rest, ""));
    let path = format!("/{base}").trim_end_matches('/').to_owned() + "/arrive";
    let mut conn = TcpStream::connect(host)?;
    conn.set_read_timeout(Some(Duration::from_secs(10)))?;
    write!(
        conn,
        "POST {path} HTTP/1.1\r\nHost: {host}\r\nContent-Type: application/json\r\n\
         Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )?;
    let mut answer = String::new();
    conn.read_to_string(&mut answer)?;
    let status = answer.lines().next().unwrap_or("");
    match status.split(' ').nth(1) {
        Some("200") => Ok(()),
        _ => Err(io::Error::other(format!("answered '{status}'"))),
    }
}
