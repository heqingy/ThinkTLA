package main

import (
	"errors"
	"testing"
)

// CR1: a committed event must not share mutable state with anything a caller holds.
func TestMemoryEventsAreIsolated(t *testing.T) {
	for name, poke := range map[string]func(s Store, returned State){
		"returned state": func(s Store, returned State) { returned.Balance["alice"] = 123 },
		"in Read": func(s Store, _ State) {
			s.Read(func(tx Tx) error { tx.Events()[0].State.Balance["alice"] = 456; return nil })
		},
		"in an aborted Atomically": func(s Store, _ State) {
			s.Atomically(func(tx Tx) error { tx.Events()[0].State.Balance["alice"] = 789; return errors.New("abort") })
		},
	} {
		t.Run(name, func(t *testing.T) {
			s := NewMemoryStore()
			returned, err := run(s, step{Action: "Start", ID: 1, Amount: 1})
			if err != nil {
				t.Fatal(err)
			}
			poke(s, returned)
			if _, evs := current(s); evs[0].State.Balance["alice"] != 2 {
				t.Errorf("committed event changed: %v", evs[0].State)
			}
		})
	}
}
