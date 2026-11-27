------------------------- MODULE AgentTransferTrace -------------------------
(* Checks one recorded run of an implementation against WireTransferFixed.  *)
(* TraceData.tla, written by tools/trace2tla.py, holds the state observed   *)
(* after reset and, for each committed event, the action and the state      *)
(* observed right after it. Each step must be the named spec action, and it *)
(* must lead exactly to the observed state. If an event can't be matched,   *)
(* no step is possible, so TLC reports a deadlock at that event. After the  *)
(* last event, the trace may only stutter. A wrong starting state violates  *)
(* the invariant InitMatches.                                               *)
EXTENDS WireTransferFixed, TraceData, Naturals, Sequences

VARIABLE i   \* the next event to match

Observed == [balance |-> balance, amount |-> amount, ok |-> ok, pc |-> pc]

Matches(s) == /\ balance' = s.balance
              /\ amount' = s.amount
              /\ ok' = s.ok
              /\ pc' = s.pc

Step(e) == \/ e.action = "Start" /\ Start(e.id)
           \/ e.action = "CheckAndWithdraw" /\ CheckAndWithdraw(e.id)
           \/ e.action = "Deposit" /\ Deposit(e.id)

TraceInit == Init /\ i = 1

InitMatches == i = 1 => Observed = InitObserved

TraceNext == \/ /\ i <= Len(Trace)
                /\ Step(Trace[i])
                /\ Matches(Trace[i].state)
                /\ i' = i + 1
             \/ /\ i > Len(Trace)
                /\ UNCHANGED <<balance, amount, ok, pc, i>>
=============================================================================
