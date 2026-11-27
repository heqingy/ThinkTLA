------------------------------ MODULE SplitBrainFix1 ------------------------------
(* Two controller replicas run the same restart task. A replica that pauses   *)
(* (a long GC pause) keeps its place in the task. The other replica takes     *)
(* over, creates the new group, and marks the task done. When the first       *)
(* replica wakes up, it still runs its remove step.                           *)
(* Fix 1: the restart task carries the IDs of the workers to remove (taskIds). *)
(* The remove step only removes those. Workers created later are not in the    *)
(* list, so a stale replica cannot remove them.                                *)
EXTENDS Integers, FiniteSets, TLC

(* --algorithm SplitBrain
variables
  workers = {[id |-> 0, driver |-> TRUE], [id |-> 1, driver |-> FALSE]},
  nextId = 2,
  requested = FALSE,
  done = FALSE,
  taskIds = {};

define
  Controllers == 1..2
  Drivers == {w \in workers: w.driver}
  \* Which workers a controller's remove step takes out (original: all of them).
  WouldRemove(w) == w.id \in taskIds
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
    workers := workers \cup {[id |-> nextId, driver |-> TRUE], [id |-> nextId + 1, driver |-> FALSE]};
    nextId := nextId + 2;
    done := TRUE;
  Exit:
    skip;
end process;

fair process handler = 0
begin
  Request:
    requested := TRUE;
    taskIds := {w.id: w \in workers};
end process;

end algorithm; *)
=============================================================================
