//! MemoryStore: the Store in memory, for the unit tests. One mutex serializes every step, and a
//! step works on a copy that replaces the data only if it succeeds, so a refusal changes nothing.

use crate::core::{Error, Result};
use crate::store::{Event, Row, State, Store, Tx};
use std::collections::BTreeMap;
use std::sync::Mutex;

#[derive(Clone)]
struct Data {
    epoch: i64,
    balance: BTreeMap<String, i64>,
    transfers: BTreeMap<i64, Row>,
    events: Vec<Event>,
    seq: i64,
}

pub struct MemoryStore(Mutex<Data>);

impl MemoryStore {
    pub fn new() -> Self {
        let balance = BTreeMap::from([("alice".to_string(), 2), ("bob".to_string(), 0)]);
        let data = Data { epoch: 1, balance, transfers: BTreeMap::new(), events: vec![], seq: 0 };
        MemoryStore(Mutex::new(data))
    }
}

impl Store for MemoryStore {
    fn atomically<T>(&self, f: impl FnOnce(&mut dyn Tx) -> Result<T>) -> Result<T> {
        let mut data = self.0.lock().unwrap();
        let mut work = data.clone();
        let value = f(&mut MemoryTx(&mut work))?; // a refusal or failure leaves `data` as it was
        *data = work;
        Ok(value)
    }

    fn read<T>(&self, f: impl FnOnce(&dyn Tx) -> Result<T>) -> Result<T> {
        f(&MemoryTx(&mut self.0.lock().unwrap()))
    }
}

struct MemoryTx<'a>(&'a mut Data);

impl Tx for MemoryTx<'_> {
    fn epoch(&self) -> Result<i64> {
        Ok(self.0.epoch)
    }

    fn set_epoch(&mut self, n: i64) -> Result<()> {
        self.0.epoch = n;
        Ok(())
    }

    fn balance(&self, account: &str) -> Result<i64> {
        let balance = self.0.balance.get(account).copied();
        balance.ok_or_else(|| Error::Failed(format!("no account '{account}'")))
    }

    fn set_balance(&mut self, account: &str, value: i64) -> Result<()> {
        self.0.balance.insert(account.to_string(), value);
        Ok(())
    }

    fn transfer(&self, id: i64) -> Result<Option<Row>> {
        Ok(self.0.transfers.get(&id).copied())
    }

    fn put_transfer(&mut self, id: i64, row: Row) -> Result<()> {
        self.0.transfers.insert(id, row);
        Ok(())
    }

    fn clear(&mut self) -> Result<()> {
        self.0.transfers.clear();
        self.0.events.clear();
        Ok(())
    }

    fn append_event(&mut self, action: &str, id: i64, state: &State) -> Result<()> {
        self.0.seq += 1;
        let event = Event { seq: self.0.seq, action: action.to_string(), id, state: state.clone() };
        self.0.events.push(event);
        Ok(())
    }

    fn events(&self) -> Result<Vec<Event>> {
        Ok(self.0.events.clone())
    }
}
