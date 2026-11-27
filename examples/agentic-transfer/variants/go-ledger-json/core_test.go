// Unit tests: every vector in spec/vectors.json through the core, on each store, in one process.
package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

type step struct {
	Action string `json:"action"`
	ID     int    `json:"id"`
	Amount int    `json:"amount"`
}

var vectors struct {
	Edges []struct {
		Name          string
		Path          []step
		Step          step
		Before, After State
	}
	Refusals []struct {
		Name  string
		Path  []step
		Step  step
		State State
	}
	FailurePaths []struct {
		Name  string
		Fixed struct {
			Steps  []step
			States []State
		}
	} `json:"failure_paths"`
}

func init() {
	path := os.Getenv("VECTORS")
	if path == "" {
		path = filepath.Join("..", "..", "spec", "vectors.json")
	}
	data, err := os.ReadFile(path)
	if err == nil {
		err = json.Unmarshal(data, &vectors)
	}
	if err != nil {
		panic(err)
	}
}

// run is one spec step: the epoch from Store.Read, then one core action in Store.Atomically.
func run(s Store, st step) (got State, err error) {
	var ep int
	s.Read(func(tx Tx) error { ep = tx.Epoch(); return nil })
	err = s.Atomically(func(tx Tx) (e error) {
		switch st.Action {
		case "Start":
			got, e = start(tx, ep, st.ID, st.Amount)
		case "CheckAndWithdraw":
			got, e = checkAndWithdraw(tx, ep, st.ID)
		case "Deposit":
			got, _, e = deposit(tx, ep, st.ID)
		}
		return
	})
	return
}

func current(s Store) (st State, evs []Event) {
	s.Read(func(tx Tx) error { st, evs = project(tx), tx.Events(); return nil })
	return
}

func play(s Store, path []step) {
	for _, st := range path {
		if _, err := run(s, st); err != nil {
			panic(err)
		}
	}
}

func TestVectors(t *testing.T) {
	stores := map[string]func() Store{
		"memory": func() Store { return NewMemoryStore() },
		"ledger": func() Store { return newLedger(t, true) },
	}
	for name, make := range stores {
		t.Run(name, func(t *testing.T) {
			counts := map[string][2]int{}
			tally := func(label string, total int, check func(i int) error) {
				passed := 0
				for i := 0; i < total; i++ {
					if err := check(i); err != nil {
						t.Errorf("%s %d: %v", label, i, err)
					} else {
						passed++
					}
				}
				counts[label] = [2]int{passed, total}
			}
			tally("edges", len(vectors.Edges), func(i int) error {
				v, s := vectors.Edges[i], make()
				play(s, v.Path)
				if st, _ := current(s); !reflect.DeepEqual(st, v.Before) {
					return errors.New(v.Name + ": before differs: " + toJSON(st))
				}
				got, err := run(s, v.Step)
				st, evs := current(s)
				if err != nil || !reflect.DeepEqual(got, v.After) || !reflect.DeepEqual(st, v.After) {
					return errors.New(v.Name + ": after differs: " + toJSON(got) + " " + toJSON(st))
				}
				if last := evs[len(evs)-1]; last.Action != v.Step.Action || last.ID != v.Step.ID || !reflect.DeepEqual(last.State, v.After) {
					return errors.New(v.Name + ": last event differs")
				}
				return nil
			})
			tally("refusals", len(vectors.Refusals), func(i int) error {
				v, s := vectors.Refusals[i], make()
				play(s, v.Path)
				_, evs0 := current(s)
				before := cloneEvents(evs0) // an independent deep copy, so a leak can't change it too
				_, err := run(s, v.Step)
				var r Refused
				if errors.Is(err, Stale) || !errors.As(err, &r) {
					return errors.New(v.Name + ": not refused: " + toJSON(err))
				}
				st, evs := current(s)
				if !reflect.DeepEqual(st, v.State) || !sameEvents(evs, before) {
					return errors.New(v.Name + ": the refusal changed something")
				}
				return nil
			})
			tally("failure_paths", len(vectors.FailurePaths), func(i int) error {
				v, s := vectors.FailurePaths[i], make()
				for j, st := range v.Fixed.Steps {
					if _, err := run(s, st); err != nil {
						return err
					}
					if got, _ := current(s); !reflect.DeepEqual(got, v.Fixed.States[j]) {
						return errors.New(v.Name + ": state differs after step " + toJSON(st))
					}
				}
				return nil
			})
			if dir := os.Getenv("UNIT_REPORT_DIR"); dir != "" {
				os.MkdirAll(dir, 0o755)
				os.WriteFile(filepath.Join(dir, name+".json"), []byte(toJSON(counts)+"\n"), 0o644)
			}
		})
	}
}

func toJSON(v any) string { b, _ := json.Marshal(v); return string(b) }

func sameEvents(a, b []Event) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if !reflect.DeepEqual(a[i], b[i]) {
			return false
		}
	}
	return true
}
