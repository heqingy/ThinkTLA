------------------------- MODULE CounterFixed -------------------------
(* The fix: read, add, and write happen in one atomic step.              *)
EXTENDS Integers, TLC

CONSTANT N

(* --algorithm CounterFixed
variables
    counter = 0,
    temp = [t \in 1..N |-> 0];

define
  Processes == 1..N
  CounterIsEventuallyAlwaysN == <>[](counter = N)
  CounterIsNWhenDone == (\A t \in Processes: pc[t] = "Done") => counter = N
  \* Type invariant: every variable holds a value of the expected kind.
  TypeOK == /\ counter \in 0..N
            /\ temp \in [Processes -> 0..N]
            /\ pc \in [Processes -> {"atomicAdd", "Done"}]
  \* Leads-to: every thread that starts eventually finishes.
  EveryThreadFinishes == \A t \in Processes: (pc[t] = "atomicAdd") ~> (pc[t] = "Done")
end define;

fair+ process t \in Processes
begin
  atomicAdd:
    temp[self] := counter + 1;
    counter := temp[self];
end process;
end algorithm; *)
=============================================================================
