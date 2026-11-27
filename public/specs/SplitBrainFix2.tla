------------------------------ MODULE SplitBrainFix2 ------------------------------
(* Two controller replicas run the same restart task. A replica that pauses  *)
(* (a long GC pause) keeps its place in the task. The other replica takes    *)
(* over, creates the new group, and marks the task done. When the first      *)
(* replica wakes up, it still runs its remove step.                          *)
(* Fix 2: generation-bounded deletion. Each restart bumps the group          *)
(* generation and stores it on the task. New workers carry it. The remove    *)
(* step only removes workers from an older generation. This is not fencing:  *)
(* nothing rejects a stale create, and both replicas share one generation.   *)
EXTENDS Integers, FiniteSets, TLC

(* --algorithm SplitBrain
variables
  workers = {[id |-> 0, driver |-> TRUE, gen |-> 0], [id |-> 1, driver |-> FALSE, gen |-> 0]},
  nextId = 2,
  requested = FALSE,
  done = FALSE,
  generation = 0,
  taskGen = 0;

define
  Controllers == 1..2
  Drivers == {w \in workers: w.driver}
  \* Which workers a controller's remove step takes out (original: all of them).
  WouldRemove(w) == w.gen < taskGen
  \* The task carries the group's generation. Guards the Request step above.
  TaskGenMatches == taskGen = generation
  \* Once the restart is done, the group has a driver that no controller is about to remove.
  CoordinatorProtected ==
    done => \E w \in workers: w.driver /\ \A c \in Controllers: ~(pc[c] = "Remove" /\ WouldRemove(w))
  \* Once the restart is done, the group has a driver.
  NoOutage == done => \E w \in workers: w.driver
  \* Eventually, and from then on, the group has a driver.
  EventuallyCoordinator == <>[](\E w \in workers: w.driver)
  \* Eventually, and from then on, the group has exactly one driver.
  EventuallyOneCoordinator == <>[](Cardinality(Drivers) = 1)
end define;

fair process controller \in Controllers
begin
  Start:
    await requested;
    if done then goto Exit; end if;
  Remove:
    workers := {w \in workers: ~WouldRemove(w)};
  Create:
    workers := workers \cup {[id |-> nextId, driver |-> TRUE, gen |-> taskGen], [id |-> nextId + 1, driver |-> FALSE, gen |-> taskGen]};
    nextId := nextId + 2;
    done := TRUE;
  Exit:
    skip;
end process;

fair process handler = 0
begin
  Request:
    requested := TRUE;
    generation := generation + 1;
    taskGen := generation;
end process;

end algorithm; *)
=============================================================================
