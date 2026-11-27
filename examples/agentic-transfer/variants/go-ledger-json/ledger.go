// LedgerStore: the append-only text ledger (architecture.md section 2), shared by two processes.
// A transaction collects its writes; on commit it appends the one line that records them.
package main

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"syscall"
)

type rec struct {
	op            string
	id, amount, n int
}

// folded is the fold of the ledger lines, starting from Alice 2, Bob 0.
type folded struct {
	epoch, alice, bob int
	t                 [3]Row // index 1..2; Phase "" = not started
}

func (f *folded) apply(r rec) {
	t := &f.t[r.id]
	switch r.op {
	case "epoch":
		f.epoch = r.n
	case "start":
		*t = Row{Amount: r.amount, Phase: "started"}
	case "debit":
		f.alice -= r.amount
		t.Ok, t.Phase = true, "checked"
	case "refuse":
		t.Phase = "checked"
	case "credit":
		f.bob += r.amount
		t.Phase = "done"
	case "skip":
		t.Phase = "done"
	}
}

func fold(recs []rec) (f folded) {
	f.alice = 2
	for _, r := range recs {
		f.apply(r)
	}
	return
}

var actionOf = map[string]string{"start": "Start", "debit": "CheckAndWithdraw", "refuse": "CheckAndWithdraw", "credit": "Deposit", "skip": "Deposit"}

type LedgerStore struct {
	dir    string
	shared bool // flock across processes; false is the --lock process fixture
	mu     sync.Mutex
}

// NewLedgerStore opens the ledger in dir. Only here is a missing ledger created.
func NewLedgerStore(dir string, shared bool) (*LedgerStore, error) {
	l := &LedgerStore{dir: dir, shared: shared}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	unlock, err := l.lock(syscall.LOCK_EX)
	if err != nil {
		return nil, err
	}
	defer unlock()
	if _, err := os.Stat(l.path()); errors.Is(err, fs.ErrNotExist) {
		return l, l.replace("op=epoch n=1")
	}
	_, err = l.load()
	return l, err
}

func (l *LedgerStore) path() string { return filepath.Join(l.dir, "ledger.txt") }

// lock takes this process's mutex and, when shared, an flock on ledger.lock; it returns the unlock.
// On error nothing is held.
func (l *LedgerStore) lock(how int) (func(), error) {
	l.mu.Lock()
	if !l.shared { // FIXTURE: no flock, so another process is not excluded
		return l.mu.Unlock, nil // FIXTURE
	}
	f, err := os.OpenFile(filepath.Join(l.dir, "ledger.lock"), os.O_CREATE|os.O_RDWR, 0o644)
	if err == nil {
		if err = syscall.Flock(int(f.Fd()), how); err != nil {
			f.Close()
		}
	}
	if err != nil {
		l.mu.Unlock()
		return nil, err
	}
	return func() { f.Close(); l.mu.Unlock() }, nil
}

// load reads every complete line. A ledger that can't be read, or is empty, is an error.
func (l *LedgerStore) load() (recs []rec, err error) {
	data, err := os.ReadFile(l.path())
	if err != nil {
		return nil, err
	}
	if i := bytes.LastIndexByte(data, '\n'); i >= 0 {
		data = data[:i]
	} else {
		return nil, errors.New("ledger is empty")
	}
	for _, line := range strings.Split(string(data), "\n") {
		r := rec{}
		for _, kv := range strings.Fields(line) {
			k, v, _ := strings.Cut(kv, "=")
			switch k {
			case "op":
				r.op = v
			case "id":
				r.id, _ = strconv.Atoi(v)
			case "amount":
				r.amount, _ = strconv.Atoi(v)
			case "n":
				r.n, _ = strconv.Atoi(v)
			}
		}
		recs = append(recs, r)
	}
	return recs, nil
}

// appendLine appends exactly one line with one write call. If the write fails or is short, it
// truncates the file back to its old length.
func (l *LedgerStore) appendLine(line string) error {
	f, err := os.OpenFile(l.path(), os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	defer f.Close()
	fi, err := f.Stat()
	if err != nil {
		return err
	}
	n, err := f.Write([]byte(line + "\n"))
	if err == nil && n < len(line)+1 {
		err = io.ErrShortWrite
	}
	if err != nil {
		if e := f.Truncate(fi.Size()); e != nil {
			err = errors.Join(err, e)
		}
	}
	return err
}

// replace writes the whole ledger, one line, to a new file and renames it over the old one.
func (l *LedgerStore) replace(line string) error {
	tmp := l.path() + ".tmp"
	if err := os.WriteFile(tmp, []byte(line+"\n"), 0o644); err != nil {
		os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, l.path())
}

// begin loads the ledger into a transaction; call it under the lock.
func (l *LedgerStore) begin(readOnly bool) (*ledgerTx, error) {
	recs, err := l.load()
	if err != nil {
		return nil, err
	}
	t := &ledgerTx{l: l, recs: recs, puts: map[int]Row{}, readOnly: readOnly}
	t.base = fold(recs)
	t.cur = t.base
	return t, nil
}

func (l *LedgerStore) Atomically(fn func(Tx) error) error {
	unlock, err := l.lock(syscall.LOCK_EX)
	if err != nil {
		return err
	}
	defer unlock()
	t, err := l.begin(false)
	if err != nil {
		return err
	}
	if err := fn(t); err != nil {
		return err
	}
	return t.commit()
}

func (l *LedgerStore) Read(fn func(Tx) error) error {
	unlock, err := l.lock(syscall.LOCK_SH)
	if err != nil {
		return err
	}
	defer unlock()
	t, err := l.begin(true)
	if err != nil {
		return err
	}
	return fn(t)
}

type ledgerTx struct {
	l         *LedgerStore
	recs      []rec
	base, cur folded // before the transaction, and with its writes so far
	puts      map[int]Row
	cleared   bool
	pending   []Event // events appended so far, with Seq unset
	readOnly  bool
}

func (t *ledgerTx) w() *ledgerTx {
	if t.readOnly {
		panic("Store.Read: read-only transaction")
	}
	return t
}
func (t *ledgerTx) Epoch() int                  { return t.cur.epoch }
func (t *ledgerTx) SetEpoch(n int)              { t.w().cur.epoch = n }
func (t *ledgerTx) Transfer(id int) (Row, bool) { r := t.cur.t[id]; return r, r.Phase != "" }
func (t *ledgerTx) PutTransfer(id int, r Row)   { t.w().cur.t[id], t.puts[id] = r, r }
func (t *ledgerTx) Clear() {
	t.w().cur.t, t.cleared, t.pending = [3]Row{}, true, nil
}
func (t *ledgerTx) AppendEvent(a string, id int, s State) {
	t.w().pending = append(t.pending, Event{Action: a, ID: id, State: s.clone()})
}
func (t *ledgerTx) Balance(a string) int {
	if a == "alice" {
		return t.cur.alice
	}
	return t.cur.bob
}
func (t *ledgerTx) SetBalance(a string, v int) {
	if a == "alice" {
		t.w().cur.alice = v
	} else {
		t.w().cur.bob = v
	}
}

// Events: each action line, with the state folded up to and including it.
func (t *ledgerTx) Events() (out []Event) {
	for i, r := range t.recs {
		if r.op != "epoch" {
			p := &ledgerTx{cur: fold(t.recs[:i+1])}
			out = append(out, Event{i + 1, actionOf[r.op], r.id, project(p)})
		}
	}
	return
}

// commit turns the collected writes into the one line that records them. It folds that line onto
// the old state and requires the result to equal the requested state; otherwise it rejects them.
func (t *ledgerTx) commit() error {
	notOne := errors.New("ledger: these writes are not one ledger line")
	if t.cleared { // reset: the next epoch, Alice 2, Bob 0, no transfers
		if t.cur != (folded{epoch: t.base.epoch + 1, alice: 2}) || len(t.pending) != 0 {
			return notOne
		}
		return t.l.replace(fmt.Sprintf("op=epoch n=%d", t.cur.epoch))
	}
	if t.cur == t.base && len(t.puts) == 0 && len(t.pending) == 0 {
		return nil
	}
	if len(t.puts) != 1 {
		return notOne
	}
	for id, row := range t.puts {
		op := map[string]string{"started": "start", "checked": "refuse", "done": "skip"}[row.Phase]
		if row.Ok && row.Phase != "started" {
			op = map[string]string{"checked": "debit", "done": "credit"}[row.Phase]
		}
		want := t.base
		want.apply(rec{op: op, id: id, amount: row.Amount})
		ev := Event{Action: actionOf[op], ID: id, State: project(&ledgerTx{cur: want})}
		if want != t.cur || prior[row.Phase] != t.base.t[id].Phase || len(t.pending) != 1 || !reflect.DeepEqual(t.pending[0], ev) {
			return notOne
		}
		return t.l.appendLine(fmt.Sprintf("op=%s id=%d amount=%d", op, id, row.Amount))
	}
	return nil
}

// prior is the phase a transfer must be in before it can enter the given phase.
var prior = map[string]string{"started": "", "checked": "started", "done": "checked"}
