# Template: contract

From context.md and design.md, write the contract for <the change>, in two files. Don't write any
code yet.

1. **The behavior spec, in TLA+,** shaped like the example's `spec/WireTransferFixed.tla`: a few
   variables for the state; one action for each step the system takes atomically; the properties
   that must always hold, and any that must eventually hold, with the fairness they assume; and a
   model small enough for TLC, with its bounds. Run TLC until it passes. Then show that a property
   fails on the design without the fix, and give me that counterexample.
2. **The implementation spec,** shaped like the example's `architecture.md`: the API, the storage,
   the code that runs each spec action as one atomic step, how the code's state maps onto the
   spec's variables, and the test hooks a checker needs to force the risky overlaps.

Then answer these. I check each answer before I approve the contract:

- **Left out:** what the real system has that the model doesn't (crashes, retries, timeouts, other
  clients), and why each is safe to leave out.
- **One step:** for each action, the code that will run it atomically. An action the code can't
  run in one step must become two actions, checked again.
- **Properties:** each one as a plain sentence, and which one fails on the design without the fix.
- **Bounds:** what the bounds miss, and why the case that matters is still inside them.
- **Fairness:** for each "eventually" property, the steps that must keep getting a turn, and
  whether the real system guarantees that.
- **The counterexample:** each step in plain words, and what in the system takes that step.

Once I approve, don't change the contract. If you find a problem in it later, stop and report it.
