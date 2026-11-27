------------------------------ MODULE Deadlock ------------------------------
(* Two threads take two locks in opposite orders. TLC reports a deadlock:   *)
(* each thread holds one lock and waits for the other.                      *)
EXTENDS TLC

(* --algorithm Deadlock
variables lockA = 0, lockB = 0;

process one = 1
begin
  TakeA: await lockA = 0; lockA := 1;
  TakeB: await lockB = 0; lockB := 1;
  Release: lockA := 0; lockB := 0;
end process;

process two = 2
begin
  TakeB2: await lockB = 0; lockB := 2;
  TakeA2: await lockA = 0; lockA := 2;
  Release2: lockA := 0; lockB := 0;
end process;
end algorithm; *)
=============================================================================
