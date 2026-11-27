//! The wire transfer, in layers (architecture.md, "Structure"). main.rs is the transport on top.

pub mod core; // the core state machine: read it next to spec/WireTransferFixed.tla
pub mod memory; // MemoryStore, for the unit tests
pub mod service; // the service layer: the gates around Store::atomically
pub mod sqlite; // SqliteStore, on {data}/transfer.db
pub mod store; // the Store and Tx interfaces
