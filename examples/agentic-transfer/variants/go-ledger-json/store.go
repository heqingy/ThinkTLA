// The interfaces between the core and storage, and the in-memory store used by unit tests.
package main

import "sync"

// Row is a started transfer. Phase is "started", "checked" or "done".
type Row struct {
	Amount int
	Ok     bool
	Phase  string
}

// Event is one committed action.
type Event struct {
	Seq    int
	Action string
	ID     int
	State  State
}

// Tx is everything the core may do to storage.
type Tx interface {
	Epoch() int
	SetEpoch(n int)
	Balance(account string) int
	SetBalance(account string, value int)
	Transfer(id int) (Row, bool)
	PutTransfer(id int, row Row)
	Clear() // remove every transfer and event
	AppendEvent(action string, id int, state State)
	Events() []Event
}

// Store runs fn as one atomic step (Atomically) or on one snapshot (Read). If fn returns an
// error, none of its writes are kept. Atomically is serialized against every other Atomically
// on the same storage.
type Store interface {
	Atomically(fn func(Tx) error) error
	Read(fn func(Tx) error) error
}

// data is MemoryStore's whole state; memTx works on a copy of it.
type data struct {
	epoch     int
	balance   map[string]int
	transfers map[int]Row
	events    []Event
	seq       int
}

func (d data) clone() data {
	c := d
	c.balance, c.transfers = map[string]int{}, map[int]Row{}
	for k, v := range d.balance {
		c.balance[k] = v
	}
	for k, v := range d.transfers {
		c.transfers[k] = v
	}
	c.events = cloneEvents(d.events)
	return c
}

// clone copies the Balance map, so no two holders of a State share it.
func (s State) clone() State {
	b := map[string]int{}
	for k, v := range s.Balance {
		b[k] = v
	}
	s.Balance = b
	return s
}

func cloneEvents(evs []Event) []Event {
	out := make([]Event, len(evs))
	for i, e := range evs {
		out[i], out[i].State = e, e.State.clone()
	}
	return out
}

type memTx struct {
	d        *data
	readOnly bool
}

func (t *memTx) w() *data {
	if t.readOnly {
		panic("Store.Read: read-only transaction")
	}
	return t.d
}
func (t *memTx) Epoch() int                  { return t.d.epoch }
func (t *memTx) SetEpoch(n int)              { t.w().epoch = n }
func (t *memTx) Balance(a string) int        { return t.d.balance[a] }
func (t *memTx) SetBalance(a string, v int)  { t.w().balance[a] = v }
func (t *memTx) Transfer(id int) (Row, bool) { r, ok := t.d.transfers[id]; return r, ok }
func (t *memTx) PutTransfer(id int, r Row)   { t.w().transfers[id] = r }
func (t *memTx) Events() []Event             { return cloneEvents(t.d.events) }
func (t *memTx) Clear()                      { d := t.w(); d.transfers, d.events = map[int]Row{}, nil }
func (t *memTx) AppendEvent(a string, id int, s State) {
	d := t.w()
	d.seq++
	d.events = append(d.events, Event{d.seq, a, id, s.clone()})
}

// MemoryStore keeps its state in memory behind a mutex. It can't be shared across processes.
type MemoryStore struct {
	mu sync.Mutex
	d  data
}

func NewMemoryStore() *MemoryStore {
	return &MemoryStore{d: data{epoch: 1, balance: map[string]int{"alice": 2, "bob": 0}, transfers: map[int]Row{}}}
}

func (m *MemoryStore) Atomically(fn func(Tx) error) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	work := m.d.clone()
	if err := fn(&memTx{d: &work}); err != nil {
		return err // work is dropped: a refusal changes nothing
	}
	m.d = work
	return nil
}

func (m *MemoryStore) Read(fn func(Tx) error) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	work := m.d.clone()
	return fn(&memTx{d: &work, readOnly: true})
}
