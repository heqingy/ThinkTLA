------------------------------ MODULE StuckTransitionFixed ------------------------------
(* The same controller, with one change: the status and the work item are written   *)
(* in one step, so a crash can't land between them. Recovery reads the work item.    *)
EXTENDS Integers, TLC

CONSTANT MaxCrashes

(* --algorithm StuckTransitionFixed
variables
  status = "Stopped",
  work = "none",
  crashes = 0;

define
  Stable == {"Stopped", "Running"}
  \* Invariant: a restarted controller that sees "Starting" also sees the work item.
  CrashSafe == (pc["ctl"] = "Boot") => (status = "Starting" => work = "start")
  \* Temporal property: every status that is not stable is eventually followed by a stable one.
  Settles == [](status \notin Stable => <>(status \in Stable))
end define;

fair process controller = "ctl"
begin
Boot:
  if work = "start" then
    goto Finish;
  elsif status = "Stopped" then
    goto Begin;
  else
    goto Done;
  end if;
Begin:
  either
    await crashes < MaxCrashes;
    crashes := crashes + 1;
    goto Boot;
  or
    status := "Starting";
    work := "start";
  end either;
Finish:
  either
    await crashes < MaxCrashes;
    crashes := crashes + 1;
    goto Boot;
  or
    status := "Running";
    work := "none";
  end either;
end process;
end algorithm; *)
\* BEGIN TRANSLATION (chksum(pcal) = "616d1e76" /\ chksum(tla) = "a810c415")
VARIABLES pc, status, work, crashes

(* define statement *)
Stable == {"Stopped", "Running"}

CrashSafe == (pc["ctl"] = "Boot") => (status = "Starting" => work = "start")

Settles == [](status \notin Stable => <>(status \in Stable))


vars == << pc, status, work, crashes >>

ProcSet == {"ctl"}

Init == (* Global variables *)
        /\ status = "Stopped"
        /\ work = "none"
        /\ crashes = 0
        /\ pc = [self \in ProcSet |-> "Boot"]

Boot == /\ pc["ctl"] = "Boot"
        /\ IF work = "start"
              THEN /\ pc' = [pc EXCEPT !["ctl"] = "Finish"]
              ELSE /\ IF status = "Stopped"
                         THEN /\ pc' = [pc EXCEPT !["ctl"] = "Begin"]
                         ELSE /\ pc' = [pc EXCEPT !["ctl"] = "Done"]
        /\ UNCHANGED << status, work, crashes >>

Begin == /\ pc["ctl"] = "Begin"
         /\ \/ /\ crashes < MaxCrashes
               /\ crashes' = crashes + 1
               /\ pc' = [pc EXCEPT !["ctl"] = "Boot"]
               /\ UNCHANGED <<status, work>>
            \/ /\ status' = "Starting"
               /\ work' = "start"
               /\ pc' = [pc EXCEPT !["ctl"] = "Finish"]
               /\ UNCHANGED crashes

Finish == /\ pc["ctl"] = "Finish"
          /\ \/ /\ crashes < MaxCrashes
                /\ crashes' = crashes + 1
                /\ pc' = [pc EXCEPT !["ctl"] = "Boot"]
                /\ UNCHANGED <<status, work>>
             \/ /\ status' = "Running"
                /\ work' = "none"
                /\ pc' = [pc EXCEPT !["ctl"] = "Done"]
                /\ UNCHANGED crashes

controller == Boot \/ Begin \/ Finish

(* Allow infinite stuttering to prevent deadlock on termination. *)
Terminating == /\ \A self \in ProcSet: pc[self] = "Done"
               /\ UNCHANGED vars

Next == controller
           \/ Terminating

Spec == /\ Init /\ [][Next]_vars
        /\ WF_vars(controller)

Termination == <>(\A self \in ProcSet: pc[self] = "Done")

\* END TRANSLATION 
=============================================================================
