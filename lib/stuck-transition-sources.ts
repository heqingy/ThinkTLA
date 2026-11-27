// Code shown on the stuck-transition page. The full specs are in public/specs/StuckTransition*.tla.

/** The controller process of the spec as first written: status and work item in two steps. */
export const SPLIT_PROCESS = `fair process controller = "ctl"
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
  end either;
SetWork:
  either
    await crashes < MaxCrashes;
    crashes := crashes + 1;
    goto Boot;
  or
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
end process;`

export const SPLIT_INVARIANT = `CrashSafe == (pc["ctl"] = "Boot") =>
                (status = "Starting" => work = "start")
Settles == [](status \\notin Stable => <>(status \\in Stable))`

export const RUN_SPLIT = `CONSTANT MaxCrashes = 1
SPECIFICATION Spec
PROPERTY Settles`

export const RUN_INVARIANT = `CONSTANT MaxCrashes = 1
SPECIFICATION Spec
INVARIANT CrashSafe`

export const RUN_FIXED = `CONSTANT MaxCrashes = 1
SPECIFICATION Spec
PROPERTY Settles
INVARIANT CrashSafe`

export const TLC_COMMANDS = `java -cp tla2tools.jar pcal.trans -nocfg StuckTransition.tla
java -jar tla2tools.jar -config StuckTransition.cfg StuckTransition.tla
java -jar tla2tools.jar -config StuckTransitionInvariant.cfg StuckTransition.tla
java -cp tla2tools.jar pcal.trans -nocfg StuckTransitionFixed.tla
java -jar tla2tools.jar -config StuckTransitionFixed.cfg StuckTransitionFixed.tla`

/** TLC 1.8.0 on StuckTransition.cfg (the two writes, one crash). States abridged: values left out. */
export const TLC_SPLIT_OUTPUT = `Error: Temporal property Settles was violated.

Error: The following behavior constitutes a counter-example:

State 1: <Initial predicate>
State 2: <Boot line 82, col 9 to line 88, col 48 of module StuckTransition>
State 3: <Begin line 90, col 10 to line 98, col 24 of module StuckTransition>
State 4: <SetWork line 100, col 12 to line 108, col 30 of module StuckTransition>
State 5: <Boot line 82, col 9 to line 88, col 48 of module StuckTransition>
State 6: Stuttering

17 states generated, 13 distinct states found, 0 states left on queue.`

/** TLC 1.8.0 on StuckTransitionInvariant.cfg (the two writes, one crash). */
export const TLC_INVARIANT_OUTPUT = `Error: Invariant CrashSafe is violated.
Error: The behavior up to this point is:

State 1: <Initial predicate>
State 2: <Boot line 82, col 9 to line 88, col 48 of module StuckTransition>
State 3: <Begin line 90, col 10 to line 98, col 24 of module StuckTransition>
State 4: <SetWork line 100, col 12 to line 108, col 30 of module StuckTransition>

6 states generated, 6 distinct states found, 1 states left on queue.`

/** TLC 1.8.0 on StuckTransitionFixed.cfg (one write, one crash): both checks pass. */
export const TLC_FIXED_OUTPUT = `Model checking completed. No error has been found.

12 states generated, 9 distinct states found, 0 states left on queue.`

/** The controller process of the fixed spec (public/specs/StuckTransitionFixed.tla), for the diff on the page. */
export const FIXED_PROCESS = String.raw`fair process controller = "ctl"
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
end process;`
