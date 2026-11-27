// Code shown on the "Two controllers, one restart" page. The full specs are in
// public/specs/SplitBrain*.tla; lib/split-brain-restart.test.ts checks that every
// line here appears verbatim in those files.

/** The original spec's algorithm (the variables, the properties, and the two processes). */
export const SPEC = String.raw`variables
  workers = {[id |-> 0, driver |-> TRUE], [id |-> 1, driver |-> FALSE]},
  nextId = 2,
  requested = FALSE,
  done = FALSE;

define
  Controllers == 1..2
  \* Which workers a controller's remove step takes out (original: all of them).
  WouldRemove(w) == TRUE
  CoordinatorProtected ==
    done => \E w \in workers: w.driver /\ \A c \in Controllers: ~(pc[c] = "Remove" /\ WouldRemove(w))
  NoOutage == done => \E w \in workers: w.driver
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
end process;`

/** What each design changes, as a diff against the original (- removed, + added). */
export const DIFF: Record<'original' | 'fix1' | 'fix2', string> = {
  original: String.raw`  \* Original: removes every worker.
  WouldRemove(w) == TRUE`,
  fix1: String.raw`  variables ..., done = FALSE,
+   taskIds = {};   \* IDs in the task

  define
-   WouldRemove(w) == TRUE
+   WouldRemove(w) == w.id \in taskIds

  Request:
    requested := TRUE;
+   taskIds := {w.id: w \in workers};`,
  fix2: String.raw`  variables ..., done = FALSE,
+   generation = 0,
+   taskGen = 0;
    \* initial workers: gen |-> 0

  define
-   WouldRemove(w) == TRUE
+   WouldRemove(w) == w.gen < taskGen

  Request:
    requested := TRUE;
+   generation := generation + 1;
+   taskGen := generation;

  Create:
    \* new workers: gen |-> taskGen`,
}

/** The one-line fact for each design, shown above its diff. */
export const DESIGN_NOTE: Record<'original' | 'fix1' | 'fix2', string> = {
  original: 'Original design. The remove step takes out whatever workers are in the group when it runs.',
  fix1: 'Fix 1: the task lists the workers that exist when it is requested. The remove step only takes those.',
  fix2: 'Fix 2: generation numbers. The task carries the new generation, and the remove step only takes older workers.',
}

/** The PlusCal algorithm of each spec file, verbatim, for the diffs on the page. */
export const ALGORITHM: Record<'original' | 'fix1' | 'fix2', string> = {
  original: String.raw`variables
  workers = {[id |-> 0, driver |-> TRUE], [id |-> 1, driver |-> FALSE]},
  nextId = 2,
  requested = FALSE,
  done = FALSE;

define
  Controllers == 1..2
  Drivers == {w \in workers: w.driver}
  \* Which workers a controller's remove step takes out (original: all of them).
  WouldRemove(w) == TRUE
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
end process;`,
  fix1: String.raw`variables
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
end process;`,
  fix2: String.raw`variables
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
end process;`,
}
