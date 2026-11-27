import { ATOMIC, pluscalSource, SPLIT } from './counter.ts'

/** Language-neutral pseudo code. PSEUDO_LINE maps each step to its line. */
export const PSEUDO = `counter = 0         // shared

function increment():
    temp = counter  // read
    temp = temp + 1 // add
    counter = temp  // write

// at the same time:
thread 1: increment()
thread 2: increment()`

export const PSEUDO_LINE: Record<string, number> = { read: 4, add: 5, write: 6 }

/** The counter spec, with read, add, and write as separate steps. */
export const COUNTER = pluscalSource(SPLIT).code

export const COUNTER_FIXED = pluscalSource(ATOMIC).code

/** A first attempt at the fix, which the PlusCal translator rejects. */
export const SLIDE_FIX = String.raw`  atomicAdd:
    temp[self] := counter;
    temp[self] := temp[self] + 1;
    counter := temp[self];`

/** A compare-and-set increment needs a retry loop: a failed CAS means another thread wrote first. */
export const CAS_LOOP = `function increment():
    loop:
        old = counter                            // read
        if compare_and_set(counter, old, old + 1):
            return                               // our write won
        // another thread wrote first: read again and retry

`.trimEnd()

/** What the PlusCal translator generates for COUNTER (tla2tools 1.8.0, comments trimmed). */
export const TRANSLATION = String.raw`VARIABLES pc, counter, temp

vars == << pc, counter, temp >>

Init == /\ counter = 0
        /\ temp = [t \in 1..N |-> 0]
        /\ pc = [self \in ProcSet |-> "read"]

read(self) == /\ pc[self] = "read"
              /\ temp' = [temp EXCEPT ![self] = counter]
              /\ pc' = [pc EXCEPT ![self] = "add"]
              /\ UNCHANGED counter

add(self) == /\ pc[self] = "add"
             /\ temp' = [temp EXCEPT ![self] = temp[self] + 1]
             /\ pc' = [pc EXCEPT ![self] = "write"]
             /\ UNCHANGED counter

write(self) == /\ pc[self] = "write"
               /\ counter' = temp[self]
               /\ pc' = [pc EXCEPT ![self] = "Done"]
               /\ temp' = temp

t(self) == read(self) \/ add(self) \/ write(self)

Terminating == /\ \A self \in ProcSet: pc[self] = "Done"
               /\ UNCHANGED vars

Next == (\E self \in Processes: t(self))
           \/ Terminating

Spec == /\ Init /\ [][Next]_vars
        /\ \A self \in Processes : SF_vars(t(self))`

export const INVARIANT = String.raw`AllDone == \A self \in Processes: pc[self] = "Done"
CounterIsNWhenDone == AllDone => counter = N`

export const MODEL_CFG = `CONSTANT N = 2
SPECIFICATION Spec
PROPERTY CounterIsEventuallyAlwaysN`

/** Commands to check the downloadable specs with the real TLA+ tools. */
export const RUN_TLC = `# the TLA+ tools (one jar)
curl -LO https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar

# translate the PlusCal, then model check it
java -cp tla2tools.jar pcal.trans -nocfg Counter.tla
java -jar tla2tools.jar -config Counter.cfg Counter.tla

# the same spec, checked against the invariant
java -jar tla2tools.jar -config CounterInvariant.cfg Counter.tla`

/** What TLC 1.8.0 prints for Counter.tla with Counter.cfg (state contents trimmed). */
export const TLC_OUTPUT = `Error: Temporal property CounterIsEventuallyAlwaysN was violated.
Error: The following behavior constitutes a counter-example:
State 1: <Initial predicate>
State 2: <read(1) ...>
State 3: <add(1) ...>
State 4: <read(2) ...>
State 5: <add(2) ...>
State 6: <write(2) ...>
State 7: <write(1) ...>
State 8: Stuttering
32 states generated, 22 distinct states found, 0 states left on queue.`

/** C++'s most vexing parse: reads like a variable, declares a function. */
export const MOST_VEXING_PARSE = `struct Timer {};
struct TimeKeeper {
  explicit TimeKeeper(Timer t);
  int get_time();
};

// A TimeKeeper built from a Timer? No: a function named time_keeper
// that takes a pointer to a function returning Timer, and returns a TimeKeeper.
TimeKeeper time_keeper(Timer());`

/** A type invariant for the counter: every variable holds a value of the expected kind. */
export const TYPE_OK = String.raw`TypeOK == /\ counter \in 0..N
          /\ temp \in [Processes -> 0..N]
          /\ pc \in [Processes -> {"read", "add", "write", "Done"}]`

/** Leads-to: every thread that starts eventually finishes. */
export const EVERY_THREAD_FINISHES = String.raw`EveryThreadFinishes ==
  \A t \in Processes: (pc[t] = "read") ~> (pc[t] = "Done")`

/** Two threads taking two locks in opposite orders. */
export const DEADLOCK_SPEC = String.raw`variables lockA = 0, lockB = 0;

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
end process;`

/** What TLC 1.8.0 prints for Deadlock.tla (state contents trimmed to the locks). */
export const DEADLOCK_TLC = `Error: Deadlock reached.
State 1: <Initial predicate>   lockA = 0, lockB = 0
State 2: <TakeA>               lockA = 1, lockB = 0
State 3: <TakeB2>              lockA = 1, lockB = 2
8 states generated, 7 distinct states found, 2 states left on queue.`

/** The counter's safety property: not every thread is done, or the counter is N. */
export const COUNTER_IS_N_WHEN_DONE = String.raw`CounterIsNWhenDone ==
  (\A t \in Processes: pc[t] = "Done") => counter = N`

/** A step that repairs the counter after both threads finish (eventual consistency). */
export const REPAIR_STEP = String.raw`fair process repair = 0
begin
  FixUp:
    await \A p \in Processes: pc[p] = "Done";
    counter := N;
end process;`
