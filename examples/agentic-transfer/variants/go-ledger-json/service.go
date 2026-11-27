// The service layer: for each request, the epoch, then per action the gates around Atomically.
package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"time"
)

type Service struct {
	store      Store
	gateURL    string
	gateInside bool // FIXTURE: the --lock process fixture holds withdraw-decision between read and write
}

// gate tells the test tool we reached a gate and waits for its answer (no-op without --gate-url).
func (s *Service) gate(name, action string, id int) {
	if s.gateURL == "" {
		return
	}
	body, _ := json.Marshal(map[string]any{"gate": name, "action": action, "id": id})
	c := http.Client{Timeout: 10 * time.Second}
	if resp, err := c.Post(s.gateURL+"/arrive", "application/json", bytes.NewReader(body)); err == nil {
		resp.Body.Close()
	}
}

func (s *Service) Epoch() (ep int, err error) {
	err = s.store.Read(func(tx Tx) error { ep = tx.Epoch(); return nil })
	return
}

func (s *Service) Start(ep, id, amount int) (st State, err error) {
	err = s.store.Atomically(func(tx Tx) (e error) { st, e = start(tx, ep, id, amount); return })
	if err == nil {
		s.gate("after-commit", "Start", id)
	}
	return
}

func (s *Service) CheckAndWithdraw(ep, id int) (st State, err error) {
	if !s.gateInside {
		s.gate("withdraw-decision", "CheckAndWithdraw", id) // just before the critical section
	}
	err = s.store.Atomically(func(tx Tx) (e error) {
		st, e = checkAndWithdraw(tx, ep, id)
		if e == nil && s.gateInside { // FIXTURE: the read is done, the write is not committed yet
			s.gate("withdraw-decision", "CheckAndWithdraw", id) // FIXTURE
		}
		return
	})
	if err == nil {
		s.gate("after-commit", "CheckAndWithdraw", id)
	}
	return
}

func (s *Service) Deposit(ep, id int) (st State, row Row, err error) {
	err = s.store.Atomically(func(tx Tx) (e error) { st, row, e = deposit(tx, ep, id); return })
	if err == nil {
		s.gate("after-commit", "Deposit", id)
	}
	return
}

func (s *Service) Reset() (st State, epoch int, err error) {
	err = s.store.Atomically(func(tx Tx) error { st, epoch = reset(tx); return nil })
	if err == nil {
		s.gate("after-commit", "Reset", 0)
	}
	return
}

// Snapshot is the projection and epoch on one consistent read.
func (s *Service) Snapshot() (st State, epoch int, err error) {
	err = s.store.Read(func(tx Tx) error { st, epoch = project(tx), tx.Epoch(); return nil })
	return
}

func (s *Service) Events() (ev []Event, err error) {
	err = s.store.Read(func(tx Tx) error { ev = tx.Events(); return nil })
	return
}
