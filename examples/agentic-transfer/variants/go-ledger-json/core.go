// The core state machine: one function per action of spec/WireTransferFixed.tla.
// Each takes a transaction tx and checks the epoch, then the spec's enabling condition, then makes
// the spec's assignments in the spec's order. No I/O: storage is reached only through tx.
package main

import "errors"

// Refused: the spec's enabling condition is false, so nothing changes.
type Refused string

func (r Refused) Error() string { return string(r) }

// Stale: a reset happened after the request read the epoch, so nothing changes.
var Stale = errors.New("stale")

// State is the projection (architecture.md section 3), with the spec's variable names.
type State struct {
	Balance map[string]int `json:"balance"`
	Amount  [2]int         `json:"amount"`
	Ok      [2]bool        `json:"ok"`
	Pc      [2]string      `json:"pc"`
}

var pcOf = map[string]string{"started": "CheckAndWithdraw", "checked": "Deposit", "done": "Done"}

func project(tx Tx) State {
	s := State{Balance: map[string]int{"alice": tx.Balance("alice"), "bob": tx.Balance("bob")}}
	for i := 0; i < 2; i++ {
		r, found := tx.Transfer(i + 1)
		s.Amount[i], s.Ok[i], s.Pc[i] = r.Amount, r.Ok, "Start"
		if found {
			s.Pc[i] = pcOf[r.Phase]
		}
	}
	return s
}

// guard: the epoch, then pc[self] = label.
func guard(tx Tx, epoch, self int, label string) error {
	if tx.Epoch() != epoch {
		return Stale
	}
	if project(tx).Pc[self-1] != label {
		return Refused("transfer can't run " + label + " now")
	}
	return nil
}

// done: state := project(tx); append the event; return state.
func done(tx Tx, action string, self int) State {
	state := project(tx)
	tx.AppendEvent(action, self, state)
	return state
}

func start(tx Tx, epoch, self, a int) (State, error) {
	// Start: with a \in 1..2 do amount[self] := a; end with;
	if err := guard(tx, epoch, self, "Start"); err != nil {
		return State{}, err
	}
	tx.PutTransfer(self, Row{Amount: a, Ok: false, Phase: "started"}) // amount[self] := a  (pc := "CheckAndWithdraw")
	return done(tx, "Start", self), nil
}

func checkAndWithdraw(tx Tx, epoch, self int) (State, error) {
	// CheckAndWithdraw: ok[self] := balance["alice"] >= amount[self]; if ok[self] then balance["alice"] := ...; end if;
	if err := guard(tx, epoch, self, "CheckAndWithdraw"); err != nil {
		return State{}, err
	}
	t, _ := tx.Transfer(self)
	ok := tx.Balance("alice") >= t.Amount // ok[self] := balance["alice"] >= amount[self]
	if ok {                               // if ok[self] then
		tx.SetBalance("alice", tx.Balance("alice")-t.Amount) // balance["alice"] := balance["alice"] - amount[self]
	}
	tx.PutTransfer(self, Row{Amount: t.Amount, Ok: ok, Phase: "checked"}) // (pc := "Deposit")
	return done(tx, "CheckAndWithdraw", self), nil
}

func deposit(tx Tx, epoch, self int) (State, Row, error) {
	// Deposit: if ok[self] then balance["bob"] := balance["bob"] + amount[self]; end if;
	if err := guard(tx, epoch, self, "Deposit"); err != nil {
		return State{}, Row{}, err
	}
	t, _ := tx.Transfer(self)
	if t.Ok { // if ok[self] then
		tx.SetBalance("bob", tx.Balance("bob")+t.Amount) // balance["bob"] := balance["bob"] + amount[self]
	}
	row := Row{Amount: t.Amount, Ok: t.Ok, Phase: "done"}
	tx.PutTransfer(self, row) // (pc := "Done")
	return done(tx, "Deposit", self), row, nil
}

// reset is the test reset: Init, in the next epoch.
func reset(tx Tx) (State, int) {
	tx.SetEpoch(tx.Epoch() + 1)
	tx.Clear()                // amount = [t \in 1..2 |-> 0], ok = [t \in 1..2 |-> FALSE], pc = "Start"
	tx.SetBalance("alice", 2) // balance = [a \in {"alice","bob"} |-> IF a = "alice" THEN 2 ELSE 0]
	tx.SetBalance("bob", 0)
	return project(tx), tx.Epoch()
}
