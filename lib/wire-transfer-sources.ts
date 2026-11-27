// Code shown on the wire-transfer page. The PlusCal is extracted from
// public/specs/WireTransfer.tla and WireTransferFixed.tla; the TLC output is from
// tla2tools.jar (rolling build tagged v1.8.0) on those files, with file positions trimmed.

/** The variables, as the spec declares them (process variables are indexed by transfer). */
export const WIRE_VARIABLES = String.raw`variables
    balance = [a \in {"alice", "bob"} |-> IF a = "alice" THEN 2 ELSE 0],
    amount = [t \in 1..2 |-> 0],
    ok = [t \in 1..2 |-> FALSE];`

/** The define block: invariants, the temporal property, and InFlight. */
export const WIRE_DEFINE = String.raw`define
  Accounts == {"alice", "bob"}
  Total == 2
  NoOverdrafts == \A a \in Accounts: balance[a] >= 0
  MoneyConserved == balance["alice"] + balance["bob"] = Total
  EventuallyConserved == <>[](balance["alice"] + balance["bob"] = Total)
  \* Money withdrawn by a transfer that has not deposited yet.
  InFlight == (IF pc[1] = "Deposit" /\ ok[1] THEN amount[1] ELSE 0)
              + (IF pc[2] = "Deposit" /\ ok[2] THEN amount[2] ELSE 0)
  MoneyConservedWithInFlight == balance["alice"] + balance["bob"] + InFlight = Total
end define;`

/** The transfer, with the check and the withdrawal as two steps. */
export const WIRE_SPLIT = String.raw`fair process transfer \in 1..2
begin
  Start:
    with a \in 1..2 do
      amount[self] := a;
    end with;
  Check:
    ok[self] := balance["alice"] >= amount[self];
  Withdraw:
    if ok[self] then
      balance["alice"] := balance["alice"] - amount[self];
    end if;
  Deposit:
    if ok[self] then
      balance["bob"] := balance["bob"] + amount[self];
    end if;
end process;`

/** The same transfer, with the check and the withdrawal in one step. */
export const WIRE_ATOMIC = String.raw`fair process transfer \in 1..2
begin
  Start:
    with a \in 1..2 do
      amount[self] := a;
    end with;
  CheckAndWithdraw:
    ok[self] := balance["alice"] >= amount[self];
    if ok[self] then
      balance["alice"] := balance["alice"] - amount[self];
    end if;
  Deposit:
    if ok[self] then
      balance["bob"] := balance["bob"] + amount[self];
    end if;
end process;`

export const WIRE_RUN = `# the TLA+ tools (one jar, as on the counter pages)
curl -LO https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar

# translate the PlusCal, then check each config
java -cp tla2tools.jar pcal.trans -nocfg WireTransfer.tla
java -jar tla2tools.jar -workers 1 -config WireTransfer.cfg WireTransfer.tla
java -jar tla2tools.jar -workers 1 -config WireTransferMoney.cfg WireTransfer.tla
java -jar tla2tools.jar -workers 1 -config WireTransferEventually.cfg WireTransfer.tla
java -jar tla2tools.jar -workers 1 -config WireTransferInFlight.cfg WireTransfer.tla

# the one-step spec, with the same four configs
java -cp tla2tools.jar pcal.trans -nocfg WireTransferFixed.tla
java -jar tla2tools.jar -workers 1 -config WireTransfer.cfg WireTransferFixed.tla
java -jar tla2tools.jar -workers 1 -config WireTransferMoney.cfg WireTransferFixed.tla
java -jar tla2tools.jar -workers 1 -config WireTransferEventually.cfg WireTransferFixed.tla
java -jar tla2tools.jar -workers 1 -config WireTransferInFlight.cfg WireTransferFixed.tla`

/** WireTransfer.cfg on WireTransfer.tla. */
export const WIRE_OUT_OVERDRAFT = String.raw`Error: Invariant NoOverdrafts is violated.
Error: The behavior up to this point is:
State 1: <Initial predicate>
/\ balance = [alice |-> 2, bob |-> 0]
/\ ok = <<FALSE, FALSE>>
/\ amount = <<0, 0>>
/\ pc = <<"Start", "Start">>
State 2: <Start(1)>
/\ balance = [alice |-> 2, bob |-> 0]
/\ ok = <<FALSE, FALSE>>
/\ amount = <<1, 0>>
/\ pc = <<"Check", "Start">>
State 3: <Check(1)>
/\ balance = [alice |-> 2, bob |-> 0]
/\ ok = <<TRUE, FALSE>>
/\ amount = <<1, 0>>
/\ pc = <<"Withdraw", "Start">>
State 4: <Start(2)>
/\ balance = [alice |-> 2, bob |-> 0]
/\ ok = <<TRUE, FALSE>>
/\ amount = <<1, 2>>
/\ pc = <<"Withdraw", "Check">>
State 5: <Check(2)>
/\ balance = [alice |-> 2, bob |-> 0]
/\ ok = <<TRUE, TRUE>>
/\ amount = <<1, 2>>
/\ pc = <<"Withdraw", "Withdraw">>
State 6: <Withdraw(1)>
/\ balance = [alice |-> 1, bob |-> 0]
/\ ok = <<TRUE, TRUE>>
/\ amount = <<1, 2>>
/\ pc = <<"Deposit", "Withdraw">>
State 7: <Withdraw(2)>
/\ balance = [alice |-> -1, bob |-> 0]
/\ ok = <<TRUE, TRUE>>
/\ amount = <<1, 2>>
/\ pc = <<"Deposit", "Deposit">>
107 states generated, 70 distinct states found, 22 states left on queue.
The depth of the complete state graph search is 7.`

/** WireTransferMoney.cfg on WireTransfer.tla. */
export const WIRE_OUT_MONEY = String.raw`Error: Invariant MoneyConserved is violated.
Error: The behavior up to this point is:
State 1: <Initial predicate>
/\ balance = [alice |-> 2, bob |-> 0]
/\ ok = <<FALSE, FALSE>>
/\ amount = <<0, 0>>
/\ pc = <<"Start", "Start">>
State 2: <Start(1)>
/\ balance = [alice |-> 2, bob |-> 0]
/\ ok = <<FALSE, FALSE>>
/\ amount = <<1, 0>>
/\ pc = <<"Check", "Start">>
State 3: <Check(1)>
/\ balance = [alice |-> 2, bob |-> 0]
/\ ok = <<TRUE, FALSE>>
/\ amount = <<1, 0>>
/\ pc = <<"Withdraw", "Start">>
State 4: <Withdraw(1)>
/\ balance = [alice |-> 1, bob |-> 0]
/\ ok = <<TRUE, FALSE>>
/\ amount = <<1, 0>>
/\ pc = <<"Deposit", "Start">>
18 states generated, 14 distinct states found, 7 states left on queue.
The depth of the complete state graph search is 4.`

/** WireTransferEventually.cfg on WireTransfer.tla. */
export const WIRE_OUT_EVENTUALLY = String.raw`Checking temporal properties for the complete state space with 117 total distinct states
Model checking completed. No error has been found.
197 states generated, 117 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 9.`

/** WireTransferInFlight.cfg on WireTransfer.tla. */
export const WIRE_OUT_INFLIGHT = String.raw`Model checking completed. No error has been found.
197 states generated, 117 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 9.`

/** WireTransfer.cfg on WireTransferFixed.tla. */
export const WIRE_OUT_FIXED = String.raw`Model checking completed. No error has been found.
104 states generated, 61 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 7.`

/** WireTransferInFlight.cfg on WireTransferFixed.tla. */
export const WIRE_OUT_FIXED_INFLIGHT = String.raw`Model checking completed. No error has been found.
104 states generated, 61 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 7.`
