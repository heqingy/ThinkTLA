------------------------------ MODULE Flags ------------------------------
(* The fairness example: Thread 1 keeps taking and releasing a lock;     *)
(* Thread 2 can only set its flag while the lock is free.                *)
(* With "fair" TLC finds a loop where Thread 2 starves. Change both      *)
(* "fair" to "fair+" and the property holds.                             *)
EXTENDS Integers, TLC

(* --algorithm Flags
variables
  has_run = [t \in 1..2 |-> FALSE],
  lock = 0;

define
  BothEventuallyRun == <>(\A t \in 1..2: has_run[t])
end define;

fair process busy = 1  \* Thread 1
begin
  take: await lock = 0;
        lock := 1;
        has_run[1] := TRUE;
  give: lock := 0;
        goto take;
end process;

fair process once = 2  \* Thread 2
begin
  set: await lock = 0;
       has_run[2] := TRUE;
end process;
end algorithm; *)
=============================================================================
