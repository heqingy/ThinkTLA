//! The transport: HTTP, with protobuf for the production API (contract/transfer.proto) and JSON
//! for the test hooks and every error. The only file that knows an encoding. Under it: the
//! service layer (service.rs), the core (core.rs), and the store (sqlite.rs).

mod pb {
    include!("transfer.v1.rs"); // generated from ../../contract/transfer.proto, see README.md
}

use prost::Message;
use serde_json::{Value, json};
use std::{path::PathBuf, sync::Arc};
use tiny_http::{Header, Method, Request, Response, Server};
use transfer::core::Error;
use transfer::store::State;
use transfer::{service::Service, sqlite::SqliteStore};

type Svc = Service<SqliteStore>;
type Reply = (u16, &'static str, Vec<u8>);

fn proto(msg: &impl Message) -> Reply {
    (200, "application/x-protobuf", msg.encode_to_vec())
}

fn json(status: u16, v: Value) -> Reply {
    (status, "application/json", v.to_string().into_bytes())
}

/// Every error, on every path: JSON {"error": "..."}.
fn error(status: u16, msg: &str) -> Reply {
    json(status, json!({"error": msg}))
}

fn main() {
    let (port, data, hooks, gate_url) = parse_args();
    let store = SqliteStore::open(&data).unwrap_or_else(|e| panic!("can't open the store: {e:?}"));
    let svc = Arc::new(Service::new(store, gate_url));
    let server = Server::http(("127.0.0.1", port)).expect("can't listen");
    for req in server.incoming_requests() {
        let svc = Arc::clone(&svc);
        std::thread::spawn(move || handle(&svc, hooks, req)); // a gate blocks only its own thread
    }
}

fn handle(svc: &Svc, hooks: bool, mut req: Request) {
    let mut body = Vec::new();
    let result = match req.as_reader().read_to_end(&mut body) {
        Ok(_) => route(svc, hooks, req.method(), req.url(), &body),
        Err(e) => Ok(error(400, &e.to_string())),
    };
    let (status, ctype, data) = match result {
        Ok(reply) => reply,
        Err(Error::Stale) => error(409, "stale"),
        Err(Error::Refused(why)) => error(409, &why),
        Err(Error::Failed(why)) => error(500, &why),
    };
    let header = Header::from_bytes("Content-Type", ctype).unwrap();
    let _ = req.respond(Response::from_data(data).with_status_code(status).with_header(header));
}

/// The production API (architecture.md, section 1): protobuf in and out.
fn route(svc: &Svc, hooks: bool, method: &Method, url: &str, body: &[u8]) -> Result<Reply, Error> {
    match (method, url) {
        (Method::Post, "/transfers") => {
            // An undecodable body reads as id 0, so it is a 400 too.
            let r = pb::TransferRequest::decode(body).unwrap_or_default();
            let (id @ 1..=2, amount @ 1..=2) = (i64::from(r.id), i64::from(r.amount)) else {
                return Ok(error(400, "id and amount must be 1 or 2"));
            };
            let row = svc.transfer(id, amount)?;
            let (id, amount, phase) = (id as i32, row.amount as i32, row.phase.as_str().into());
            Ok(proto(&pb::TransferResult { id, amount, ok: row.ok, phase }))
        }
        (Method::Get, "/balances") => {
            let b = svc.balances()?;
            Ok(proto(&pb::Balances { alice: b.alice, bob: b.bob }))
        }
        (Method::Get, "/invariants") => {
            let i = svc.invariants()?;
            Ok(proto(&pb::Invariants {
                no_overdrafts: i.no_overdrafts,
                conserved_with_in_flight: i.conserved_with_in_flight,
                alice: i.alice,
                bob: i.bob,
                in_flight: i.in_flight,
                pending: i.pending,
            }))
        }
        _ if hooks && url.starts_with("/_test/") => test_hooks(svc, method, url, body),
        _ => Ok(error(404, "not found")),
    }
}

/// The test hooks (architecture.md, section 4): JSON in and out, through the same service layer.
fn test_hooks(svc: &Svc, method: &Method, url: &str, body: &[u8]) -> Result<Reply, Error> {
    let with_epoch =
        |(state, epoch): (State, i64)| json(200, json!({"state": state, "epoch": epoch}));
    match (method, url) {
        (Method::Post, "/_test/reset") => Ok(with_epoch(svc.reset()?)),
        (Method::Get, "/_test/state") => Ok(with_epoch(svc.state()?)),
        (Method::Get, "/_test/events") => Ok(json(200, json!({"events": svc.events()?}))),
        (Method::Post, "/_test/step") => step(svc, body),
        _ => Ok(error(404, "not found")),
    }
}

/// POST /_test/step: the epoch, then exactly one action, through the same service functions.
fn step(svc: &Svc, body: &[u8]) -> Result<Reply, Error> {
    let b: Value = serde_json::from_slice(body).unwrap_or_default();
    let Some(id @ 1..=2) = b["id"].as_i64() else {
        return Ok(error(400, "id must be 1 or 2"));
    };
    let epoch = svc.epoch()?;
    let state = match (b["action"].as_str(), b["amount"].as_i64()) {
        (Some("Start"), Some(amount @ 1..=2)) => svc.start(epoch, id, amount)?,
        (Some("Start"), _) => return Ok(error(400, "amount must be 1 or 2")),
        (Some("CheckAndWithdraw"), _) => svc.check_and_withdraw(epoch, id)?,
        (Some("Deposit"), _) => svc.deposit(epoch, id)?.0,
        _ => return Ok(error(400, "action must be Start, CheckAndWithdraw or Deposit")),
    };
    Ok(json(200, json!({"state": state})))
}

fn parse_args() -> (u16, PathBuf, bool, Option<String>) {
    let usage = "usage: transfer --port N --data DIR [--test-hooks] [--gate-url URL]";
    let (mut port, mut data, mut hooks, mut gate_url) = (None, None, false, None);
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--port" => port = args.next().and_then(|v| v.parse().ok()),
            "--data" => data = args.next().map(PathBuf::from),
            "--test-hooks" => hooks = true,
            "--gate-url" => gate_url = args.next(),
            _ => panic!("{usage}"),
        }
    }
    let (Some(port), Some(data)) = (port, data) else { panic!("{usage}") };
    (port, data, hooks, gate_url.filter(|_| hooks)) // the gates only exist with --test-hooks
}
