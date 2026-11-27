---------------------------- MODULE WireTransfer ----------------------------
(* Alice has 2 and Bob has 0. Two transfers each send Alice's money to Bob.   *)
(* Each transfer picks an amount, checks that Alice can pay it, then withdraws *)
(* from Alice and deposits into Bob. The check and the withdrawal are two      *)
(* separate steps, so both transfers can pass the check before either one      *)
(* withdraws.                                                                  *)
EXTENDS Integers, TLC

(* --algorithm WireTransfer
variables
    balance = [a \in {"alice", "bob"} |-> IF a = "alice" THEN 2 ELSE 0],
    amount = [t \in 1..2 |-> 0],
    ok = [t \in 1..2 |-> FALSE];

define
  Accounts == {"alice", "bob"}
  Total == 2
  NoOverdrafts == \A a \in Accounts: balance[a] >= 0
  MoneyConserved == balance["alice"] + balance["bob"] = Total
  EventuallyConserved == <>[](balance["alice"] + balance["bob"] = Total)
  \* Money withdrawn by a transfer that has not deposited yet.
  InFlight == (IF pc[1] = "Deposit" /\ ok[1] THEN amount[1] ELSE 0)
              + (IF pc[2] = "Deposit" /\ ok[2] THEN amount[2] ELSE 0)
  MoneyConservedWithInFlight == balance["alice"] + balance["bob"] + InFlight = Total
end define;

fair process transfer \in 1..2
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
end process;
end algorithm; *)
=============================================================================
