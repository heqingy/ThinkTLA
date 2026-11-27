//! The unit tests (architecture.md, section 8): every vector in spec/vectors.json, run through the
//! core on a MemoryStore and on a SqliteStore in a temporary folder. In-process, no HTTP.
//! `cargo test`; vectors from $VECTORS or ../../spec/vectors.json; reports to $UNIT_REPORT_DIR.

use serde::Deserialize;
use std::{cell::Cell, collections::BTreeMap, env, fs, path::PathBuf};
use transfer::core::{self, Error};
use transfer::store::{Event, State, Store};
use transfer::{memory::MemoryStore, sqlite::SqliteStore};

#[derive(Deserialize)]
struct Step {
    action: String,
    id: i64,
    amount: Option<i64>,
}

#[derive(Deserialize)]
struct Edge {
    name: String,
    path: Vec<Step>,
    step: Step,
    before: State,
    after: State,
}

#[derive(Deserialize)]
struct Refusal {
    name: String,
    path: Vec<Step>,
    step: Step,
    state: State,
}

#[derive(Deserialize)]
struct Fixed {
    steps: Vec<Step>,
    states: Vec<State>,
}

#[derive(Deserialize)]
struct FailurePath {
    name: String,
    fixed: Fixed,
}

#[derive(Deserialize)]
struct Vectors {
    edges: Vec<Edge>,
    refusals: Vec<Refusal>,
    failure_paths: Vec<FailurePath>,
}

fn vectors() -> Vectors {
    let path = env::var("VECTORS").unwrap_or_else(|_| "../../spec/vectors.json".to_string());
    let text = fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path}: {e}"));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{path}: {e}"))
}

/// One spec step through the core: `epoch := Store.read(tx.epoch)`, then one `Store.atomically`.
fn run(store: &impl Store, s: &Step) -> Result<State, Error> {
    let epoch = store.read(|tx| tx.epoch())?;
    match s.action.as_str() {
        "Start" => store.atomically(|tx| core::start(tx, epoch, s.id, s.amount.unwrap_or(0))),
        "CheckAndWithdraw" => store.atomically(|tx| core::check_and_withdraw(tx, epoch, s.id)),
        "Deposit" => store.atomically(|tx| core::deposit(tx, epoch, s.id)).map(|(state, _)| state),
        other => Err(Error::Failed(format!("unknown step {other}"))),
    }
}

type Check = Result<(), String>;

fn ensure(ok: bool, why: impl FnOnce() -> String) -> Check {
    if ok { Ok(()) } else { Err(why()) }
}

fn replay(store: &impl Store, path: &[Step]) -> Check {
    for s in path {
        run(store, s).map_err(|e| format!("path step {}({}): {e:?}", s.action, s.id))?;
    }
    Ok(())
}

fn state(store: &impl Store) -> Result<State, String> {
    store.read(core::project).map_err(|e| format!("project: {e:?}"))
}

fn events(store: &impl Store) -> Result<Vec<Event>, String> {
    store.read(|tx| tx.events()).map_err(|e| format!("events: {e:?}"))
}

fn edge(store: &impl Store, v: &Edge) -> Check {
    replay(store, &v.path)?;
    let before = state(store)?;
    ensure(before == v.before, || format!("after the path: {before:?}"))?;
    let got = run(store, &v.step).map_err(|e| format!("the step: {e:?}"))?;
    ensure(got == v.after, || format!("the step returned {got:?}"))?;
    let after = state(store)?;
    ensure(after == v.after, || format!("after the step: {after:?}"))?;
    let events = events(store)?;
    let last = events.last().ok_or("no events")?;
    let ours = (last.action.as_str(), last.id) == (v.step.action.as_str(), v.step.id);
    ensure(ours && last.state == v.after, || format!("last event {last:?}"))
}

fn refusal(store: &impl Store, v: &Refusal) -> Check {
    replay(store, &v.path)?;
    let before = events(store)?;
    match run(store, &v.step) {
        Err(Error::Refused(_)) => {}
        other => return Err(format!("expected a refusal (not stale), got {other:?}")),
    }
    let after = state(store)?;
    ensure(after == v.state, || format!("the refusal changed the state to {after:?}"))?;
    ensure(events(store)? == before, || "the refusal changed the events".to_string())
}

fn fixed_path(store: &impl Store, p: &FailurePath) -> Check {
    for (i, (s, want)) in p.fixed.steps.iter().zip(&p.fixed.states).enumerate() {
        run(store, s).map_err(|e| format!("step {} {}({}): {e:?}", i + 1, s.action, s.id))?;
        let got = state(store)?;
        ensure(&got == want, || format!("step {} {}({}): {got:?}", i + 1, s.action, s.id))?;
    }
    Ok(())
}

type Named<'v> = (&'v str, Check);

/// Runs `test` on each vector and returns [passed, total]. Each failure goes into `bad`.
fn count<'v, V>(
    items: &'v [V],
    test: impl Fn(&'v V) -> Named<'v>,
    bad: &mut Vec<String>,
) -> [usize; 2] {
    let mut passed = 0;
    for v in items {
        match test(v) {
            (_, Ok(())) => passed += 1,
            (name, Err(e)) => bad.push(format!("{name}: {e}")),
        }
    }
    [passed, items.len()]
}

/// Every vector, each on a fresh store from `make`. Writes $UNIT_REPORT_DIR/<name>.json and
/// returns the failures.
fn check_store<S: Store>(name: &str, make: impl Fn() -> S) -> Vec<String> {
    let v = vectors();
    let mut bad = Vec::new();
    let counts = BTreeMap::from([
        ("edges", count(&v.edges, |e| (&e.name, edge(&make(), e)), &mut bad)),
        ("refusals", count(&v.refusals, |r| (&r.name, refusal(&make(), r)), &mut bad)),
        ("failure_paths", count(&v.failure_paths, |f| (&f.name, fixed_path(&make(), f)), &mut bad)),
    ]);
    if let Ok(dir) = env::var("UNIT_REPORT_DIR") {
        fs::create_dir_all(&dir).unwrap();
        let report = serde_json::to_string(&counts).unwrap();
        fs::write(PathBuf::from(dir).join(format!("{name}.json")), report).unwrap();
    }
    bad
}

#[test]
fn memory_store() {
    let bad = check_store("memory", MemoryStore::new);
    assert!(bad.is_empty(), "{} vectors failed: {:?}", bad.len(), &bad[..bad.len().min(5)]);
}

#[test]
fn sqlite_store() {
    let base = env::temp_dir().join(format!("transfer-unit-{}", std::process::id()));
    let n = Cell::new(0);
    let bad = check_store("sqlite", || {
        n.set(n.get() + 1);
        SqliteStore::open(&base.join(n.get().to_string())).expect("a temporary SqliteStore")
    });
    let _ = fs::remove_dir_all(&base);
    assert!(bad.is_empty(), "{} vectors failed: {:?}", bad.len(), &bad[..bad.len().min(5)]);
}
