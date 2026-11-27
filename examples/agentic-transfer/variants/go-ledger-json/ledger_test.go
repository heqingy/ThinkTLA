package main

import (
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"testing"
)

func newLedger(t *testing.T, shared bool) *LedgerStore {
	l, err := NewLedgerStore(t.TempDir(), shared)
	if err != nil {
		t.Fatal(err)
	}
	return l
}

func ledgerText(t *testing.T, l *LedgerStore) string {
	b, err := os.ReadFile(l.path())
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func started(t *testing.T) (*LedgerStore, string) {
	l := newLedger(t, true)
	if _, err := run(l, step{Action: "Start", ID: 1, Amount: 2}); err != nil {
		t.Fatal(err)
	}
	return l, ledgerText(t, l)
}

// CR2: write sets that one ledger line can't represent are rejected, and nothing is written.
func TestLedgerRejectsUnrepresentableWrites(t *testing.T) {
	for name, fn := range map[string]func(tx Tx) error{
		"ok on a started row": func(tx Tx) error {
			tx.PutTransfer(1, Row{Amount: 1, Ok: true, Phase: "started"})
			tx.AppendEvent("Start", 1, project(tx))
			return nil
		},
		"reset, then Start": func(tx Tx) error {
			_, ep := reset(tx)
			_, err := start(tx, ep, 1, 1)
			return err
		},
		"reset, then an appended Start event": func(tx Tx) error {
			reset(tx)
			tx.AppendEvent("Start", 1, project(tx))
			return nil
		},
		"Start with its event appended twice": func(tx Tx) error {
			ep := tx.Epoch()
			start(tx, ep, 1, 1)
			tx.AppendEvent("Start", 1, project(tx))
			return nil
		},
		"an event whose state says Alice 123": func(tx Tx) error {
			tx.PutTransfer(1, Row{Amount: 1, Phase: "started"})
			st := project(tx)
			st.Balance["alice"] = 123
			tx.AppendEvent("Start", 1, st)
			return nil
		},
		"two transfers": func(tx Tx) error {
			tx.PutTransfer(1, Row{Amount: 1, Phase: "started"})
			tx.PutTransfer(2, Row{Amount: 1, Phase: "started"})
			tx.AppendEvent("Start", 1, project(tx))
			return nil
		},
		"a balance with no transfer": func(tx Tx) error { tx.SetBalance("bob", 5); return nil },
	} {
		t.Run(name, func(t *testing.T) {
			l := newLedger(t, true)
			before := ledgerText(t, l)
			if err := l.Atomically(fn); err == nil {
				t.Error("accepted")
			}
			if ledgerText(t, l) != before {
				t.Error("the ledger changed")
			}
		})
	}
}

// CR3: a ledger that exists but can't be read is an error, not an empty ledger.
func TestLedgerUnreadableIsAnError(t *testing.T) {
	l, _ := started(t)
	aside := l.path() + ".aside"
	os.Rename(l.path(), aside)
	os.Mkdir(l.path(), 0o755) // reading it now fails with EISDIR
	read := func() error { return l.Read(func(Tx) error { return nil }) }
	if read() == nil {
		t.Error("Read succeeded on an unreadable ledger")
	}
	if l.Atomically(func(Tx) error { return nil }) == nil {
		t.Error("Atomically succeeded on an unreadable ledger")
	}
	os.Remove(l.path())
	os.Rename(aside, l.path())
	if err := read(); err != nil {
		t.Errorf("after the fault is removed: %v", err)
	}
}

// CR4: a failed lock acquisition releases the process mutex.
func TestLedgerLockFailureReleasesMutex(t *testing.T) {
	l, _ := started(t)
	lock := filepath.Join(l.dir, "ledger.lock")
	os.Remove(lock)
	os.Mkdir(lock, 0o755) // opening it for writing fails
	if l.Read(func(Tx) error { return nil }) == nil {
		t.Error("Read succeeded without the lock file")
	}
	os.Remove(lock)
	if err := l.Read(func(Tx) error { return nil }); err != nil {
		t.Errorf("the store stayed locked: %v", err)
	}
}

// limitFileSize makes writes past n bytes fail with EFBIG, until the returned restore is called.
func limitFileSize(t *testing.T, n uint64) (restore func()) {
	var old syscall.Rlimit
	syscall.Getrlimit(syscall.RLIMIT_FSIZE, &old)
	signal.Ignore(syscall.SIGXFSZ)
	if err := syscall.Setrlimit(syscall.RLIMIT_FSIZE, &syscall.Rlimit{Cur: n, Max: old.Max}); err != nil {
		t.Skip("can't set RLIMIT_FSIZE:", err)
	}
	return func() { syscall.Setrlimit(syscall.RLIMIT_FSIZE, &old); signal.Reset(syscall.SIGXFSZ) }
}

// CR5: a write that fails, even after part of it, leaves the ledger as it was.
func TestLedgerFailedWritesLeaveTheLedgerAlone(t *testing.T) {
	t.Run("short append", func(t *testing.T) {
		l, before := started(t)
		defer limitFileSize(t, uint64(len(before)+5))() // room for part of the next line
		if _, err := run(l, step{Action: "CheckAndWithdraw", ID: 1}); err == nil {
			t.Error("the append succeeded")
		}
		if got := ledgerText(t, l); got != before {
			t.Errorf("a partial line was left: %q", got)
		}
	})
	t.Run("reset", func(t *testing.T) {
		l, before := started(t)
		defer limitFileSize(t, 0)()
		if err := l.Atomically(func(tx Tx) error { reset(tx); return nil }); err == nil {
			t.Error("the reset succeeded")
		}
		if got := ledgerText(t, l); got != before {
			t.Errorf("the ledger changed: %q", got)
		}
		if matches, _ := filepath.Glob(l.path() + ".tmp"); len(matches) > 0 {
			t.Error("a temporary file was left")
		}
	})
}
