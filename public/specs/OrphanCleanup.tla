---------------------------- MODULE OrphanCleanup ----------------------------
(* One group with one container on one machine, run by two control-plane     *)
(* replicas. The orphan collector takes snapshots, optionally re-checks them,  *)
(* then kills. Ownership can move twice: 1 to 2, and back to 1.                *)
EXTENDS Naturals, TLC

CONSTANTS
  DoubleCheck,  \* TRUE: re-read the records before killing
  Fix,          \* "none", "epoch" (check the fencing token), or "filter" (fence machines too)
  Grace,        \* a machine younger than Grace ticks is not killed (0: no grace period)
  MaxAge,       \* the staleness bound: a scan's snapshot is at most MaxAge ticks old
  Atomic        \* TRUE: the double check reads both records in one step (a consistent read)

Replicas == {1, 2}

(* --algorithm OrphanCleanup
variables
  owner = 1,                  \* replica that owns the group; a move bumps epoch
  epoch = 1,                  \* ownership epoch, the fencing token: one per move (at most 2)
  created = FALSE,            \* the container and its machine exist
  age = 0,                    \* ticks since the machine was created, saturates at Grace
  ctrDB = "Absent",           \* container record: Absent, Running, Terminated
  machDB = "Absent",          \* machine record: Absent, Running, Terminated
  ctrUp = FALSE,              \* physical state of the container
  machUp = FALSE,             \* physical state of the machine
  scanning = [p \in Replicas |-> FALSE],
  snapAge = [p \in Replicas |-> 0];   \* ticks since the scan took its snapshot

define
  CtrEventuallyTerminated == (created /\ ~ctrUp) ~> (ctrDB = "Terminated")
  MachEventuallyTerminated == (created /\ ~machUp) ~> (machDB = "Terminated")
  OrphanEventuallyKilled == (created /\ ctrDB = "Terminated") ~> (machDB = "Terminated")
  ZombieEventuallyKilled == (created /\ machDB = "Terminated") ~> (ctrDB = "Terminated")
end define;

\* Time passes, but a scan's snapshot may not get older than MaxAge. The clock is
\* strongly fair: a scan can hold it off again and again, and that must not
\* count as the clock being starved.
fair+ process Clock = <<0, "clock">>
begin
Tick:
  while TRUE do
    await \A p \in Replicas: ~(scanning[p] /\ snapAge[p] = MaxAge);
    await (\E p \in Replicas: scanning[p]) \/ (created /\ age < Grace);
    snapAge := [p \in Replicas |-> IF scanning[p] THEN snapAge[p] + 1 ELSE snapAge[p]];
    age := IF created /\ age < Grace THEN age + 1 ELSE age;
  end while;
end process;

\* The outside world: creation, ownership moves (at most two), and physical failures.
\* A machine failure takes its container down with it.
process Env = <<0, "env">>
begin
EnvStep:
  while TRUE do
    either
        await ~created;
        created := TRUE; ctrDB := "Running"; machDB := "Running";
        ctrUp := TRUE; machUp := TRUE;
    or
        await epoch < 3;
        owner := 3 - owner; epoch := epoch + 1;
    or
        await created /\ ctrUp;
        ctrUp := FALSE;
    or
        await created /\ machUp;
        machUp := FALSE; ctrUp := FALSE;
    end either;
  end while;
end process;

\* Health monitors and the zombie reaper. A replica writes only while it owns the group,
\* because the fencing filter rejects writes to groups it does not own.
fair process Health \in Replicas \X {"health"}
begin
Mon:
  while TRUE do
    either
        await owner = self[1] /\ ctrDB = "Running" /\ ~ctrUp;
        ctrDB := "Terminated";
    or
        await owner = self[1] /\ machDB = "Running" /\ ~machUp;
        machDB := "Terminated";
    or
        await owner = self[1] /\ ctrDB = "Running" /\ machDB = "Terminated";
        ctrDB := "Terminated"; ctrUp := FALSE;
    end either;
  end while;
end process;

\* The orphan collector. A replica only starts a scan while it owns the group. The
\* container read goes through the fence; the machine read does not (unless Fix = "filter").
\* Kill is the cloud call: it is not fenced, so it still happens after an ownership move.
fair process Collector \in Replicas \X {"collector"}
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
end process;

end algorithm; *)
\* BEGIN TRANSLATION (chksum(pcal) = "c3c332c3" /\ chksum(tla) = "fad3cca5")
VARIABLES pc, owner, epoch, created, age, ctrDB, machDB, ctrUp, machUp, 
          scanning, snapAge

(* define statement *)
CtrEventuallyTerminated == (created /\ ~ctrUp) ~> (ctrDB = "Terminated")
MachEventuallyTerminated == (created /\ ~machUp) ~> (machDB = "Terminated")
OrphanEventuallyKilled == (created /\ ctrDB = "Terminated") ~> (machDB = "Terminated")
ZombieEventuallyKilled == (created /\ machDB = "Terminated") ~> (ctrDB = "Terminated")

VARIABLES sC, sM, sEp, cand, rC, rM

vars == << pc, owner, epoch, created, age, ctrDB, machDB, ctrUp, machUp, 
           scanning, snapAge, sC, sM, sEp, cand, rC, rM >>

ProcSet == {<<0, "clock">>} \cup {<<0, "env">>} \cup (Replicas \X {"health"}) \cup (Replicas \X {"collector"})

Init == (* Global variables *)
        /\ owner = 1
        /\ epoch = 1
        /\ created = FALSE
        /\ age = 0
        /\ ctrDB = "Absent"
        /\ machDB = "Absent"
        /\ ctrUp = FALSE
        /\ machUp = FALSE
        /\ scanning = [p \in Replicas |-> FALSE]
        /\ snapAge = [p \in Replicas |-> 0]
        (* Process Collector *)
        /\ sC = [self \in Replicas \X {"collector"} |-> "Absent"]
        /\ sM = [self \in Replicas \X {"collector"} |-> "Absent"]
        /\ sEp = [self \in Replicas \X {"collector"} |-> 1]
        /\ cand = [self \in Replicas \X {"collector"} |-> FALSE]
        /\ rC = [self \in Replicas \X {"collector"} |-> "Absent"]
        /\ rM = [self \in Replicas \X {"collector"} |-> "Absent"]
        /\ pc = [self \in ProcSet |-> CASE self = <<0, "clock">> -> "Tick"
                                        [] self = <<0, "env">> -> "EnvStep"
                                        [] self \in Replicas \X {"health"} -> "Mon"
                                        [] self \in Replicas \X {"collector"} -> "Snap"]

Tick == /\ pc[<<0, "clock">>] = "Tick"
        /\ \A p \in Replicas: ~(scanning[p] /\ snapAge[p] = MaxAge)
        /\ (\E p \in Replicas: scanning[p]) \/ (created /\ age < Grace)
        /\ snapAge' = [p \in Replicas |-> IF scanning[p] THEN snapAge[p] + 1 ELSE snapAge[p]]
        /\ age' = (IF created /\ age < Grace THEN age + 1 ELSE age)
        /\ pc' = [pc EXCEPT ![<<0, "clock">>] = "Tick"]
        /\ UNCHANGED << owner, epoch, created, ctrDB, machDB, ctrUp, machUp, 
                        scanning, sC, sM, sEp, cand, rC, rM >>

Clock == Tick

EnvStep == /\ pc[<<0, "env">>] = "EnvStep"
           /\ \/ /\ ~created
                 /\ created' = TRUE
                 /\ ctrDB' = "Running"
                 /\ machDB' = "Running"
                 /\ ctrUp' = TRUE
                 /\ machUp' = TRUE
                 /\ UNCHANGED <<owner, epoch>>
              \/ /\ epoch < 3
                 /\ owner' = 3 - owner
                 /\ epoch' = epoch + 1
                 /\ UNCHANGED <<created, ctrDB, machDB, ctrUp, machUp>>
              \/ /\ created /\ ctrUp
                 /\ ctrUp' = FALSE
                 /\ UNCHANGED <<owner, epoch, created, ctrDB, machDB, machUp>>
              \/ /\ created /\ machUp
                 /\ machUp' = FALSE
                 /\ ctrUp' = FALSE
                 /\ UNCHANGED <<owner, epoch, created, ctrDB, machDB>>
           /\ pc' = [pc EXCEPT ![<<0, "env">>] = "EnvStep"]
           /\ UNCHANGED << age, scanning, snapAge, sC, sM, sEp, cand, rC, rM >>

Env == EnvStep

Mon(self) == /\ pc[self] = "Mon"
             /\ \/ /\ owner = self[1] /\ ctrDB = "Running" /\ ~ctrUp
                   /\ ctrDB' = "Terminated"
                   /\ UNCHANGED <<machDB, ctrUp>>
                \/ /\ owner = self[1] /\ machDB = "Running" /\ ~machUp
                   /\ machDB' = "Terminated"
                   /\ UNCHANGED <<ctrDB, ctrUp>>
                \/ /\ owner = self[1] /\ ctrDB = "Running" /\ machDB = "Terminated"
                   /\ ctrDB' = "Terminated"
                   /\ ctrUp' = FALSE
                   /\ UNCHANGED machDB
             /\ pc' = [pc EXCEPT ![self] = "Mon"]
             /\ UNCHANGED << owner, epoch, created, age, machUp, scanning, 
                             snapAge, sC, sM, sEp, cand, rC, rM >>

Health(self) == Mon(self)

Snap(self) == /\ pc[self] = "Snap"
              /\ owner = self[1]
              /\ sC' = [sC EXCEPT ![self] = ctrDB]
              /\ sEp' = [sEp EXCEPT ![self] = epoch]
              /\ scanning' = [scanning EXCEPT ![self[1]] = TRUE]
              /\ snapAge' = [snapAge EXCEPT ![self[1]] = 0]
              /\ pc' = [pc EXCEPT ![self] = "ReadM"]
              /\ UNCHANGED << owner, epoch, created, age, ctrDB, machDB, ctrUp, 
                              machUp, sM, cand, rC, rM >>

ReadM(self) == /\ pc[self] = "ReadM"
               /\ sM' = [sM EXCEPT ![self] = IF Fix = "filter" /\ owner /= self[1] THEN "Absent" ELSE machDB]
               /\ pc' = [pc EXCEPT ![self] = "Decide"]
               /\ UNCHANGED << owner, epoch, created, age, ctrDB, machDB, 
                               ctrUp, machUp, scanning, snapAge, sC, sEp, cand, 
                               rC, rM >>

Decide(self) == /\ pc[self] = "Decide"
                /\ cand' = [cand EXCEPT ![self] = (sM[self] = "Running") /\ (sC[self] /= "Running") /\ (age >= Grace)]
                /\ pc' = [pc EXCEPT ![self] = "ReCtr"]
                /\ UNCHANGED << owner, epoch, created, age, ctrDB, machDB, 
                                ctrUp, machUp, scanning, snapAge, sC, sM, sEp, 
                                rC, rM >>

ReCtr(self) == /\ pc[self] = "ReCtr"
               /\ IF cand[self] /\ DoubleCheck /\ ~Atomic
                     THEN /\ rC' = [rC EXCEPT ![self] = IF owner = self[1] THEN ctrDB ELSE "Absent"]
                     ELSE /\ TRUE
                          /\ rC' = rC
               /\ pc' = [pc EXCEPT ![self] = "ReMach"]
               /\ UNCHANGED << owner, epoch, created, age, ctrDB, machDB, 
                               ctrUp, machUp, scanning, snapAge, sC, sM, sEp, 
                               cand, rM >>

ReMach(self) == /\ pc[self] = "ReMach"
                /\ IF cand[self] /\ DoubleCheck
                      THEN /\ IF Atomic
                                 THEN /\ rC' = [rC EXCEPT ![self] = IF owner = self[1] THEN ctrDB ELSE "Absent"]
                                 ELSE /\ TRUE
                                      /\ rC' = rC
                           /\ rM' = [rM EXCEPT ![self] = IF Fix = "filter" /\ owner /= self[1] THEN "Absent" ELSE machDB]
                           /\ cand' = [cand EXCEPT ![self] = (rM'[self] = "Running") /\ (rC'[self] /= "Running")]
                      ELSE /\ TRUE
                           /\ UNCHANGED << cand, rC, rM >>
                /\ pc' = [pc EXCEPT ![self] = "Kill"]
                /\ UNCHANGED << owner, epoch, created, age, ctrDB, machDB, 
                                ctrUp, machUp, scanning, snapAge, sC, sM, sEp >>

Kill(self) == /\ pc[self] = "Kill"
              /\ IF cand[self] /\ ~(Fix = "epoch" /\ epoch /= sEp[self])
                    THEN /\ Assert(ctrDB = "Terminated", 
                                   "Failure of assertion at line 120, column 9.")
                         /\ machUp' = FALSE
                         /\ ctrUp' = FALSE
                    ELSE /\ TRUE
                         /\ UNCHANGED << ctrUp, machUp >>
              /\ scanning' = [scanning EXCEPT ![self[1]] = FALSE]
              /\ snapAge' = [snapAge EXCEPT ![self[1]] = 0]
              /\ sC' = [sC EXCEPT ![self] = "Absent"]
              /\ sM' = [sM EXCEPT ![self] = "Absent"]
              /\ sEp' = [sEp EXCEPT ![self] = 1]
              /\ cand' = [cand EXCEPT ![self] = FALSE]
              /\ rC' = [rC EXCEPT ![self] = "Absent"]
              /\ rM' = [rM EXCEPT ![self] = "Absent"]
              /\ pc' = [pc EXCEPT ![self] = "Snap"]
              /\ UNCHANGED << owner, epoch, created, age, ctrDB, machDB >>

Collector(self) == Snap(self) \/ ReadM(self) \/ Decide(self) \/ ReCtr(self)
                      \/ ReMach(self) \/ Kill(self)

Next == Clock \/ Env
           \/ (\E self \in Replicas \X {"health"}: Health(self))
           \/ (\E self \in Replicas \X {"collector"}: Collector(self))

Spec == /\ Init /\ [][Next]_vars
        /\ SF_vars(Clock)
        /\ \A self \in Replicas \X {"health"} : WF_vars(Health(self))
        /\ \A self \in Replicas \X {"collector"} : WF_vars(Collector(self))

\* END TRANSLATION 
=============================================================================
