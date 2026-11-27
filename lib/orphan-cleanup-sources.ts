// The text of public/specs/OrphanCleanup.tla, copied so the page shows what TLC runs.

export const COLLECTOR = String.raw`fair process Collector \in Replicas \X {"collector"}
variables sC = "Absent", sM = "Absent", sEp = 1, cand = FALSE, rC = "Absent", rM = "Absent";
begin
Snap:
  while TRUE do
      await owner = self[1];
      sC := ctrDB; sEp := epoch; scanning[self[1]] := TRUE; snapAge[self[1]] := 0;
    ReadM:
      sM := IF Fix = "filter" /\ owner /= self[1] THEN "Absent" ELSE machDB;
    Decide:
      cand := (sM = "Running") /\ (sC /= "Running") /\ (age >= Grace);
    ReCtr:
      if cand /\ DoubleCheck /\ ~Atomic then
        rC := IF owner = self[1] THEN ctrDB ELSE "Absent";
      end if;
    ReMach:
      if cand /\ DoubleCheck then
        if Atomic then
          rC := IF owner = self[1] THEN ctrDB ELSE "Absent";
        end if;
        rM := IF Fix = "filter" /\ owner /= self[1] THEN "Absent" ELSE machDB;
        cand := (rM = "Running") /\ (rC /= "Running");
      end if;
    Kill:
      if cand /\ ~(Fix = "epoch" /\ epoch /= sEp) then
        assert ctrDB = "Terminated";
        machUp := FALSE; ctrUp := FALSE;
      end if;
      scanning[self[1]] := FALSE; snapAge[self[1]] := 0;
      sC := "Absent"; sM := "Absent"; sEp := 1; cand := FALSE; rC := "Absent"; rM := "Absent";
  end while;
end process;`

export const DEFINE_PROPS = String.raw`  CtrEventuallyTerminated == (created /\ ~ctrUp) ~> (ctrDB = "Terminated")
  MachEventuallyTerminated == (created /\ ~machUp) ~> (machDB = "Terminated")
  OrphanEventuallyKilled == (created /\ ctrDB = "Terminated") ~> (machDB = "Terminated")
  ZombieEventuallyKilled == (created /\ machDB = "Terminated") ~> (ctrDB = "Terminated")`

/** The model-checking commands, run from the folder that holds tla2tools.jar and the spec. */
export const RUN_COMMANDS = `java -cp tla2tools.jar pcal.trans -nocfg OrphanCleanup.tla
java -jar tla2tools.jar -workers 1 -config OrphanCleanupRace.cfg OrphanCleanup.tla`

export const RACE_CFG = String.raw`\* OrphanCleanupRace: DoubleCheck=TRUE, Fix=none, Grace=0 ticks, MaxAge=0 ticks, Atomic=FALSE
CONSTANTS
  DoubleCheck = TRUE
  Fix = "none"
  Grace = 0
  MaxAge = 0
  Atomic = FALSE
SPECIFICATION Spec
PROPERTIES
  CtrEventuallyTerminated
  MachEventuallyTerminated
  OrphanEventuallyKilled
  ZombieEventuallyKilled`

export const GRACE_CFG = String.raw`\* OrphanCleanupGrace: DoubleCheck=FALSE, Fix=none, Grace=2 ticks, MaxAge=2 ticks, Atomic=FALSE
CONSTANTS
  DoubleCheck = FALSE
  Fix = "none"
  Grace = 2
  MaxAge = 2
  Atomic = FALSE
SPECIFICATION Spec
PROPERTIES
  CtrEventuallyTerminated
  MachEventuallyTerminated
  OrphanEventuallyKilled
  ZombieEventuallyKilled`

export const FILTER_CFG = String.raw`\* OrphanCleanupFilter: DoubleCheck=TRUE, Fix=filter, Grace=0 ticks, MaxAge=0 ticks, Atomic=FALSE
CONSTANTS
  DoubleCheck = TRUE
  Fix = "filter"
  Grace = 0
  MaxAge = 0
  Atomic = FALSE
SPECIFICATION Spec
PROPERTIES
  CtrEventuallyTerminated
  MachEventuallyTerminated
  OrphanEventuallyKilled
  ZombieEventuallyKilled`

/** TLC 1.8.0's output for the ownership race (the state listing is trimmed to the summary lines). */
export const RACE_OUTPUT = String.raw`Error: The first argument of Assert evaluated to FALSE; the second argument was:
"Failure of assertion at line 120, column 9."
Error: The behavior up to this point is:
State 1: <Initial predicate>
State 2: <Snap(<<1, "collector">>) line 221, col 15 to line 229, col 57 of module OrphanCleanup>
State 3: <EnvStep line 180, col 12 to line 200, col 79 of module OrphanCleanup>
State 4: <EnvStep line 180, col 12 to line 200, col 79 of module OrphanCleanup>
State 5: <ReadM(<<1, "collector">>) line 231, col 16 to line 236, col 40 of module OrphanCleanup>
State 6: <Decide(<<1, "collector">>) line 238, col 17 to line 243, col 41 of module OrphanCleanup>
State 7: <ReCtr(<<1, "collector">>) line 245, col 16 to line 253, col 42 of module OrphanCleanup>
State 8: <ReMach(<<1, "collector">>) line 255, col 17 to line 267, col 80 of module OrphanCleanup>
Error: The error occurred when TLC was evaluating the nested
2556 states generated, 1222 distinct states found, 524 states left on queue.
The depth of the complete state graph search is 9.`

/** TLC 1.8.0's output for the machine filter fix: a counterexample with two ownership moves. */
export const FILTER_OUTPUT = String.raw`Error: The first argument of Assert evaluated to FALSE; the second argument was:
"Failure of assertion at line 120, column 9."
Error: The behavior up to this point is:
State 1: <Initial predicate>
State 2: <Snap(<<1, "collector">>) line 221, col 15 to line 229, col 57 of module OrphanCleanup>
State 3: <EnvStep line 180, col 12 to line 200, col 79 of module OrphanCleanup>
State 4: <ReadM(<<1, "collector">>) line 231, col 16 to line 236, col 40 of module OrphanCleanup>
State 5: <EnvStep line 180, col 12 to line 200, col 79 of module OrphanCleanup>
State 6: <Decide(<<1, "collector">>) line 238, col 17 to line 243, col 41 of module OrphanCleanup>
State 7: <ReCtr(<<1, "collector">>) line 245, col 16 to line 253, col 42 of module OrphanCleanup>
State 8: <EnvStep line 180, col 12 to line 200, col 79 of module OrphanCleanup>
State 9: <ReMach(<<1, "collector">>) line 255, col 17 to line 267, col 80 of module OrphanCleanup>
Error: The error occurred when TLC was evaluating the nested
5361 states generated, 2401 distinct states found, 941 states left on queue.
The depth of the complete state graph search is 10.`

/** The re-read labels and the kill, the part of the collector the bug lives in. */
export const CONFIRM_KILL = String.raw`    ReCtr:
      if cand /\ DoubleCheck /\ ~Atomic then
        rC := IF owner = self[1] THEN ctrDB ELSE "Absent";
      end if;
    ReMach:
      if cand /\ DoubleCheck then
        if Atomic then
          rC := IF owner = self[1] THEN ctrDB ELSE "Absent";
        end if;
        rM := IF Fix = "filter" /\ owner /= self[1] THEN "Absent" ELSE machDB;
        cand := (rM = "Running") /\ (rC /= "Running");
      end if;
    Kill:
      if cand /\ ~(Fix = "epoch" /\ epoch /= sEp) then
        assert ctrDB = "Terminated";
        machUp := FALSE; ctrUp := FALSE;
      end if;`

/** The kill step of the collector, verbatim from the spec, with the epoch check. */
export const KILL_STEP = String.raw`    Kill:
      if cand /\ ~(Fix = "epoch" /\ epoch /= sEp) then
        assert ctrDB = "Terminated";
        machUp := FALSE; ctrUp := FALSE;
      end if;`

/** The same step without the epoch check: what the spec runs when Fix is not "epoch". */
export const KILL_STEP_UNFENCED = KILL_STEP.replace(' /\\ ~(Fix = "epoch" /\\ epoch /= sEp)', '')
