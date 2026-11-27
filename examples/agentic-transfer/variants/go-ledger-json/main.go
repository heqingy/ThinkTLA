// Wire-transfer service: HTTP transport and test hooks over the service layer.
// --lock file: LedgerStore holds one exclusive flock around each action (fixed).
// --lock process: LedgerStore locks only within this process (the fixture).
package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"net/http"
	"os"
)

func send(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, code int, msg string) {
	send(w, code, map[string]string{"error": msg})
}

// failAction: a refusal or a stale epoch is 409; anything else is a storage error.
func failAction(w http.ResponseWriter, err error) {
	var r Refused
	if errors.Is(err, Stale) || errors.As(err, &r) {
		fail(w, 409, err.Error())
	} else {
		fail(w, 500, err.Error())
	}
}

func okAmount(n int) bool { return n == 1 || n == 2 }

type eventJSON struct {
	Seq    int    `json:"seq"`
	Action string `json:"action"`
	ID     int    `json:"id"`
	State  State  `json:"state"`
}

// handler routes every request itself, so that every error is JSON.
func handler(s *Service, hooks bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if e := recover(); e != nil {
				fail(w, 500, fmt.Sprint(e))
			}
		}()
		switch route := r.Method + " " + r.URL.Path; {
		case route == "POST /transfers":
			var b struct{ ID, Amount int }
			if json.NewDecoder(r.Body).Decode(&b) != nil || !okAmount(b.ID) || !okAmount(b.Amount) {
				fail(w, 400, "id and amount must be 1 or 2")
				return
			}
			ep, err := s.Epoch()
			if err != nil {
				failAction(w, err)
			} else if _, err := s.Start(ep, b.ID, b.Amount); err != nil {
				failAction(w, err)
			} else if _, err := s.CheckAndWithdraw(ep, b.ID); err != nil {
				failAction(w, err)
			} else if _, row, err := s.Deposit(ep, b.ID); err != nil {
				failAction(w, err)
			} else {
				send(w, 200, map[string]any{"id": b.ID, "amount": row.Amount, "ok": row.Ok, "phase": row.Phase})
			}
		case route == "GET /balances":
			st, _, err := s.Snapshot()
			if err != nil {
				failAction(w, err)
				return
			}
			send(w, 200, st.Balance)
		case route == "GET /invariants":
			st, _, err := s.Snapshot()
			if err != nil {
				failAction(w, err)
				return
			}
			flight, pending := 0, []int{}
			for i := 0; i < 2; i++ {
				if st.Pc[i] == "Deposit" && st.Ok[i] {
					flight += st.Amount[i]
				}
				if st.Pc[i] == "CheckAndWithdraw" || st.Pc[i] == "Deposit" {
					pending = append(pending, i+1)
				}
			}
			a, b := st.Balance["alice"], st.Balance["bob"]
			send(w, 200, map[string]any{"no_overdrafts": a >= 0 && b >= 0, "conserved_with_in_flight": a+b+flight == 2,
				"alice": a, "bob": b, "in_flight": flight, "pending": pending})
		case hooks && route == "POST /_test/reset":
			st, ep, err := s.Reset()
			if err != nil {
				failAction(w, err)
				return
			}
			send(w, 200, map[string]any{"state": st, "epoch": ep})
		case hooks && route == "GET /_test/state":
			st, ep, err := s.Snapshot()
			if err != nil {
				failAction(w, err)
				return
			}
			send(w, 200, map[string]any{"state": st, "epoch": ep})
		case hooks && route == "GET /_test/events":
			evs, all := []eventJSON{}, []Event(nil)
			all, err := s.Events()
			if err != nil {
				failAction(w, err)
				return
			}
			for _, e := range all {
				evs = append(evs, eventJSON(e))
			}
			send(w, 200, map[string]any{"events": evs})
		case hooks && route == "POST /_test/step":
			var b struct {
				ID     int
				Action string
				Amount int
			}
			if json.NewDecoder(r.Body).Decode(&b) != nil || !okAmount(b.ID) {
				fail(w, 400, "id must be 1 or 2")
				return
			}
			var st State
			ep, err := s.Epoch()
			if err != nil {
				failAction(w, err)
				return
			}
			switch b.Action {
			case "Start":
				if !okAmount(b.Amount) {
					fail(w, 400, "amount must be 1 or 2")
					return
				}
				st, err = s.Start(ep, b.ID, b.Amount)
			case "CheckAndWithdraw":
				st, err = s.CheckAndWithdraw(ep, b.ID)
			case "Deposit":
				st, _, err = s.Deposit(ep, b.ID)
			default:
				fail(w, 400, "unknown action")
				return
			}
			if err != nil {
				failAction(w, err)
				return
			}
			send(w, 200, map[string]any{"state": st})
		default:
			fail(w, 404, "not found")
		}
	}
}

func main() {
	port := flag.Int("port", 0, "port")
	data := flag.String("data", "", "data directory")
	hooks := flag.Bool("test-hooks", false, "enable /_test endpoints")
	gateURL := flag.String("gate-url", "", "gate URL (needs --test-hooks)")
	lock := flag.String("lock", "file", "file (fixed) or process (fixture)")
	flag.Parse()
	if *lock != "file" && *lock != "process" {
		fmt.Fprintln(os.Stderr, "--lock must be file or process")
		os.Exit(2)
	}
	store, err := NewLedgerStore(*data, *lock == "file")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	svc := &Service{store: store}
	svc.gateInside = *lock == "process" // FIXTURE
	if *hooks {
		svc.gateURL = *gateURL
	}
	if err := http.ListenAndServe(fmt.Sprintf("127.0.0.1:%d", *port), handler(svc, *hooks)); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
