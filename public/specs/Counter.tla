---------------------------- MODULE Counter ----------------------------
(* The shared counter from the tutorial: two threads each read, add 1,   *)
(* and write back, as three separate atomic steps.                       *)
EXTENDS Integers, TLC

CONSTANT N

(* --algorithm Counter
variables
    counter = 0,
    temp = [t \in 1..N |-> 0];

define
  Processes == 1..N
  \* Temporal property: the counter eventually becomes N and stays N.
  CounterIsEventuallyAlwaysN == <>[](counter = N)
  \* Invariant: once every thread is done, the counter is N.
  CounterIsNWhenDone == (\A t \in Processes: pc[t] = "Done") => counter = N
  \* Type invariant: every variable holds a value of the expected kind.
  TypeOK == /\ counter \in 0..N
            /\ temp \in [Processes -> 0..N]
            /\ pc \in [Processes -> {"read", "add", "write", "Done"}]
  \* Leads-to: every thread that starts eventually finishes.
  EveryThreadFinishes == \A t \in Processes: (pc[t] = "read") ~> (pc[t] = "Done")
end define;

fair+ process t \in Processes
begin
  read:
    temp[self] := counter;
  add:
    temp[self] := temp[self] + 1;
  write:
    counter := temp[self];
end process;
end algorithm; *)
=============================================================================
