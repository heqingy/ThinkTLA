// Code and TLC output shown on the lossy-network page. The PlusCal is cut from
// public/specs/LossyNetwork*.tla (lossy-network.test.ts checks each excerpt is in its
// file). The TLC output is from tla2tools.jar (build 2026.11.19.180144) on those files,
// trimmed to the part after the search starts, without timestamps. TLC picks a random
// seed each run, so a liveness counterexample from your own run can differ from the
// one here; the counts don't.

import type { Design, FairnessId } from './lossy-network.ts'

/** The variables and the define block (the same in every design except for `seen`). */
export const NET_DEFINE = String.raw`variables
    counter = 0,
    \* A history variable: how many times the server has applied each request.
    \* Only the properties read it.
    applied = [c \in 1..N |-> 0],
    msgs = {};   \* the network: every message in flight

define
  Clients == 1..N
  \* Each client has a retry timer: timer c + 10 belongs to client c.
  Timers == {c + 10 : c \in Clients}
  Req(c) == [type |-> "req", id |-> c]
  Reply(c) == [type |-> "reply", id |-> c]
  \* The clients that have asked for an increment.
  Asked == {c \in Clients : pc[c] /= "Send"}
  \* Per request: the server applies each request at most once.
  AppliedAtMostOnce == \A c \in Clients : applied[c] <= 1
  \* In total: the counter never exceeds the number of clients that have
  \* asked. Weaker than AppliedAtMostOnce: it misses a request applied twice
  \* while another client's request hasn't been applied yet.
  NoExtraIncrements == counter <= Cardinality(Asked)
  \* Only for LossyNetworkBound.cfg: TLC explores no state past this bound.
  Bound == counter <= 3
  EveryClientGetsAReply == \A c \in Clients : <>(pc[c] = "Done")
end define;`

/** The client and its retry timer. */
export const NET_CLIENT = String.raw`fair+ process client \in Clients
begin
  Send:
    msgs := msgs \cup {Req(self)};
  Wait:
    await Reply(self) \in msgs;
    msgs := msgs \ {Reply(self)};
end process;

\* The client's retry timer. There is no clock, so the timeout can fire at
\* any moment the client is still waiting, even while the reply is on its way.
fair process timer \in Timers
begin
  Tick:
    while pc[self - 10] /= "Done" do
      await pc[self - 10] = "Wait";
      msgs := msgs \cup {Req(self - 10)};
    end while;
end process;`

/** The naive server: it adds 1 for every request it receives. */
export const NET_SERVER_NAIVE = String.raw`fair+ process server = 0
begin
  Serve:
    while TRUE do
      with m \in {m \in msgs : m.type = "req"} do
        msgs := (msgs \ {m}) \cup {Reply(m.id)};
        counter := counter + 1;
        applied[m.id] := applied[m.id] + 1;
      end with;
    end while;
end process;`

/** The network process: it loses messages. */
export const NET_NETWORK = String.raw`\* The network can lose any message at any time. It has no fairness:
\* nothing forces it to lose a message, and nothing stops it.
process network = 99
begin
  Lose:
    while TRUE do
      with m \in msgs do
        msgs := msgs \ {m};
      end with;
    end while;
end process;`

/** Each design's whole algorithm, for the diffs. */
export const NET_ALGORITHM: Record<Design, string> = {
  naive: String.raw`(* --algorithm LossyNetwork
variables
    counter = 0,
    \* A history variable: how many times the server has applied each request.
    \* Only the properties read it.
    applied = [c \in 1..N |-> 0],
    msgs = {};   \* the network: every message in flight

define
  Clients == 1..N
  \* Each client has a retry timer: timer c + 10 belongs to client c.
  Timers == {c + 10 : c \in Clients}
  Req(c) == [type |-> "req", id |-> c]
  Reply(c) == [type |-> "reply", id |-> c]
  \* The clients that have asked for an increment.
  Asked == {c \in Clients : pc[c] /= "Send"}
  \* Per request: the server applies each request at most once.
  AppliedAtMostOnce == \A c \in Clients : applied[c] <= 1
  \* In total: the counter never exceeds the number of clients that have
  \* asked. Weaker than AppliedAtMostOnce: it misses a request applied twice
  \* while another client's request hasn't been applied yet.
  NoExtraIncrements == counter <= Cardinality(Asked)
  \* Only for LossyNetworkBound.cfg: TLC explores no state past this bound.
  Bound == counter <= 3
  EveryClientGetsAReply == \A c \in Clients : <>(pc[c] = "Done")
end define;

fair+ process client \in Clients
begin
  Send:
    msgs := msgs \cup {Req(self)};
  Wait:
    await Reply(self) \in msgs;
    msgs := msgs \ {Reply(self)};
end process;

\* The client's retry timer. There is no clock, so the timeout can fire at
\* any moment the client is still waiting, even while the reply is on its way.
fair process timer \in Timers
begin
  Tick:
    while pc[self - 10] /= "Done" do
      await pc[self - 10] = "Wait";
      msgs := msgs \cup {Req(self - 10)};
    end while;
end process;

fair+ process server = 0
begin
  Serve:
    while TRUE do
      with m \in {m \in msgs : m.type = "req"} do
        msgs := (msgs \ {m}) \cup {Reply(m.id)};
        counter := counter + 1;
        applied[m.id] := applied[m.id] + 1;
      end with;
    end while;
end process;

\* The network can lose any message at any time. It has no fairness:
\* nothing forces it to lose a message, and nothing stops it.
process network = 99
begin
  Lose:
    while TRUE do
      with m \in msgs do
        msgs := msgs \ {m};
      end with;
    end while;
end process;

end algorithm; *)`,
  key: String.raw`(* --algorithm LossyNetwork
variables
    counter = 0,
    \* A history variable: how many times the server has applied each request.
    \* Only the properties read it.
    applied = [c \in 1..N |-> 0],
    msgs = {},   \* the network: every message in flight
    seen = {};   \* the request ids the server has applied

define
  Clients == 1..N
  \* Each client has a retry timer: timer c + 10 belongs to client c.
  Timers == {c + 10 : c \in Clients}
  Req(c) == [type |-> "req", id |-> c]
  Reply(c) == [type |-> "reply", id |-> c]
  \* The clients that have asked for an increment.
  Asked == {c \in Clients : pc[c] /= "Send"}
  \* Per request: the server applies each request at most once.
  AppliedAtMostOnce == \A c \in Clients : applied[c] <= 1
  \* In total: the counter never exceeds the number of clients that have
  \* asked. Weaker than AppliedAtMostOnce: it misses a request applied twice
  \* while another client's request hasn't been applied yet.
  NoExtraIncrements == counter <= Cardinality(Asked)
  \* Only for LossyNetworkBound.cfg: TLC explores no state past this bound.
  Bound == counter <= 3
  EveryClientGetsAReply == \A c \in Clients : <>(pc[c] = "Done")
end define;

fair+ process client \in Clients
begin
  Send:
    msgs := msgs \cup {Req(self)};
  Wait:
    await Reply(self) \in msgs;
    msgs := msgs \ {Reply(self)};
end process;

\* The client's retry timer. There is no clock, so the timeout can fire at
\* any moment the client is still waiting, even while the reply is on its way.
fair process timer \in Timers
begin
  Tick:
    while pc[self - 10] /= "Done" do
      await pc[self - 10] = "Wait";
      msgs := msgs \cup {Req(self - 10)};
    end while;
end process;

fair+ process server = 0
begin
  Serve:
    while TRUE do
      with m \in {m \in msgs : m.type = "req"} do
        msgs := (msgs \ {m}) \cup {Reply(m.id)};
        if m.id \notin seen then
          counter := counter + 1;
          applied[m.id] := applied[m.id] + 1;
          seen := seen \cup {m.id};
        end if;
      end with;
    end while;
end process;

\* The network can lose any message at any time. It has no fairness:
\* nothing forces it to lose a message, and nothing stops it.
process network = 99
begin
  Lose:
    while TRUE do
      with m \in msgs do
        msgs := msgs \ {m};
      end with;
    end while;
end process;

end algorithm; *)`,
  expiry: String.raw`(* --algorithm LossyNetwork
variables
    counter = 0,
    \* A history variable: how many times the server has applied each request.
    \* Only the properties read it.
    applied = [c \in 1..N |-> 0],
    msgs = {},   \* the network: every message in flight
    seen = {};   \* the request ids the server has applied

define
  Clients == 1..N
  \* Each client has a retry timer: timer c + 10 belongs to client c.
  Timers == {c + 10 : c \in Clients}
  Req(c) == [type |-> "req", id |-> c]
  Reply(c) == [type |-> "reply", id |-> c]
  \* The clients that have asked for an increment.
  Asked == {c \in Clients : pc[c] /= "Send"}
  \* Per request: the server applies each request at most once.
  AppliedAtMostOnce == \A c \in Clients : applied[c] <= 1
  \* In total: the counter never exceeds the number of clients that have
  \* asked. Weaker than AppliedAtMostOnce: it misses a request applied twice
  \* while another client's request hasn't been applied yet.
  NoExtraIncrements == counter <= Cardinality(Asked)
  \* Only for LossyNetworkBound.cfg: TLC explores no state past this bound.
  Bound == counter <= 3
  EveryClientGetsAReply == \A c \in Clients : <>(pc[c] = "Done")
end define;

fair+ process client \in Clients
begin
  Send:
    msgs := msgs \cup {Req(self)};
  Wait:
    await Reply(self) \in msgs;
    msgs := msgs \ {Reply(self)};
end process;

\* The client's retry timer. There is no clock, so the timeout can fire at
\* any moment the client is still waiting, even while the reply is on its way.
fair process timer \in Timers
begin
  Tick:
    while pc[self - 10] /= "Done" do
      await pc[self - 10] = "Wait";
      msgs := msgs \cup {Req(self - 10)};
    end while;
end process;

fair+ process server = 0
begin
  Serve:
    while TRUE do
      either
        with m \in {m \in msgs : m.type = "req"} do
          msgs := (msgs \ {m}) \cup {Reply(m.id)};
          if m.id \notin seen then
            counter := counter + 1;
            applied[m.id] := applied[m.id] + 1;
            seen := seen \cup {m.id};
          end if;
        end with;
      or
        \* An entry expires.
        with id \in seen do
          seen := seen \ {id};
        end with;
      end either;
    end while;
end process;

\* The network can lose any message at any time. It has no fairness:
\* nothing forces it to lose a message, and nothing stops it.
process network = 99
begin
  Lose:
    while TRUE do
      with m \in msgs do
        msgs := msgs \ {m};
      end with;
    end while;
end process;

end algorithm; *)`,
  safe: String.raw`(* --algorithm LossyNetwork
variables
    counter = 0,
    \* A history variable: how many times the server has applied each request.
    \* Only the properties read it.
    applied = [c \in 1..N |-> 0],
    msgs = {},   \* the network: every message in flight
    seen = {};   \* the request ids the server has applied

define
  Clients == 1..N
  \* Each client has a retry timer: timer c + 10 belongs to client c.
  Timers == {c + 10 : c \in Clients}
  Req(c) == [type |-> "req", id |-> c]
  Reply(c) == [type |-> "reply", id |-> c]
  \* The clients that have asked for an increment.
  Asked == {c \in Clients : pc[c] /= "Send"}
  \* Per request: the server applies each request at most once.
  AppliedAtMostOnce == \A c \in Clients : applied[c] <= 1
  \* In total: the counter never exceeds the number of clients that have
  \* asked. Weaker than AppliedAtMostOnce: it misses a request applied twice
  \* while another client's request hasn't been applied yet.
  NoExtraIncrements == counter <= Cardinality(Asked)
  \* Only for LossyNetworkBound.cfg: TLC explores no state past this bound.
  Bound == counter <= 3
  EveryClientGetsAReply == \A c \in Clients : <>(pc[c] = "Done")
end define;

fair+ process client \in Clients
begin
  Send:
    msgs := msgs \cup {Req(self)};
  Wait:
    await Reply(self) \in msgs;
    msgs := msgs \ {Reply(self)};
end process;

\* The client's retry timer. There is no clock, so the timeout can fire at
\* any moment the client is still waiting, even while the reply is on its way.
fair process timer \in Timers
begin
  Tick:
    while pc[self - 10] /= "Done" do
      await pc[self - 10] = "Wait";
      msgs := msgs \cup {Req(self - 10)};
    end while;
end process;

fair+ process server = 0
begin
  Serve:
    while TRUE do
      either
        with m \in {m \in msgs : m.type = "req"} do
          msgs := (msgs \ {m}) \cup {Reply(m.id)};
          if m.id \notin seen then
            counter := counter + 1;
            applied[m.id] := applied[m.id] + 1;
            seen := seen \cup {m.id};
          end if;
        end with;
      or
        \* An entry expires, but only when no copy of the request can arrive later.
        with id \in {i \in seen : pc[i] = "Done" /\ Req(i) \notin msgs} do
          seen := seen \ {id};
        end with;
      end either;
    end while;
end process;

\* The network can lose any message at any time. It has no fairness:
\* nothing forces it to lose a message, and nothing stops it.
process network = 99
begin
  Lose:
    while TRUE do
      with m \in msgs do
        msgs := msgs \ {m};
      end with;
    end while;
end process;

end algorithm; *)`,
}

/** The idempotency-key algorithm with plain `fair` on the client and the server: what the fairness diff starts from. */
export const NET_ALGORITHM_KEY_WEAK = String.raw`(* --algorithm LossyNetwork
variables
    counter = 0,
    \* A history variable: how many times the server has applied each request.
    \* Only the properties read it.
    applied = [c \in 1..N |-> 0],
    msgs = {},   \* the network: every message in flight
    seen = {};   \* the request ids the server has applied

define
  Clients == 1..N
  \* Each client has a retry timer: timer c + 10 belongs to client c.
  Timers == {c + 10 : c \in Clients}
  Req(c) == [type |-> "req", id |-> c]
  Reply(c) == [type |-> "reply", id |-> c]
  \* The clients that have asked for an increment.
  Asked == {c \in Clients : pc[c] /= "Send"}
  \* Per request: the server applies each request at most once.
  AppliedAtMostOnce == \A c \in Clients : applied[c] <= 1
  \* In total: the counter never exceeds the number of clients that have
  \* asked. Weaker than AppliedAtMostOnce: it misses a request applied twice
  \* while another client's request hasn't been applied yet.
  NoExtraIncrements == counter <= Cardinality(Asked)
  \* Only for LossyNetworkBound.cfg: TLC explores no state past this bound.
  Bound == counter <= 3
  EveryClientGetsAReply == \A c \in Clients : <>(pc[c] = "Done")
end define;

fair process client \in Clients
begin
  Send:
    msgs := msgs \cup {Req(self)};
  Wait:
    await Reply(self) \in msgs;
    msgs := msgs \ {Reply(self)};
end process;

\* The client's retry timer. There is no clock, so the timeout can fire at
\* any moment the client is still waiting, even while the reply is on its way.
fair process timer \in Timers
begin
  Tick:
    while pc[self - 10] /= "Done" do
      await pc[self - 10] = "Wait";
      msgs := msgs \cup {Req(self - 10)};
    end while;
end process;

fair process server = 0
begin
  Serve:
    while TRUE do
      with m \in {m \in msgs : m.type = "req"} do
        msgs := (msgs \ {m}) \cup {Reply(m.id)};
        if m.id \notin seen then
          counter := counter + 1;
          applied[m.id] := applied[m.id] + 1;
          seen := seen \cup {m.id};
        end if;
      end with;
    end while;
end process;

\* The network can lose any message at any time. It has no fairness:
\* nothing forces it to lose a message, and nothing stops it.
process network = 99
begin
  Lose:
    while TRUE do
      with m \in msgs do
        msgs := msgs \ {m};
      end with;
    end while;
end process;

end algorithm; *)`

/** LossyNetworkBound.cfg: explore the naive spec up to counter = 3, with no invariant. */
export const NET_BOUND_CFG = String.raw`\* Explore the naive spec only up to counter = 3. A state constraint limits
\* the search; it proves nothing about the unbounded spec. There is no
\* invariant here, so TLC explores the whole bounded graph.
CONSTANT N = 2
SPECIFICATION Spec
CONSTRAINT Bound
CHECK_DEADLOCK FALSE`

/** The never-removed set, the idiom of Lamport's Paxos spec. Illustration only: not this chapter's spec. */
export const NET_SET_IDIOM = String.raw`Send(m)    == msgs' = msgs \cup {m}
Receive(m) == m \in msgs /\ ...   \* m stays in msgs: it can arrive again, in any order`

/**
 * How each fairness variant in the lab differs from the specs: the lines to change
 * in the .tla file before translating again. The specs ship with 'spec'.
 */
export const NET_FAIRNESS_EDITS: Record<FairnessId, { from: string; to: string }[]> = {
  spec: [],
  weak: [
    { from: 'fair+ process client', to: 'fair process client' },
    { from: 'fair+ process server', to: 'fair process server' },
  ],
  server: [{ from: 'fair+ process client', to: 'fair process client' }],
  client: [{ from: 'fair+ process server', to: 'fair process server' }],
  notimer: [{ from: 'fair process timer', to: 'process timer' }],
}

/** Which run each picker combination shows. */
export type RunId =
  | `${Design}-inv`
  | `${Design}-once`
  | 'naive-bound'
  | `${'key' | 'safe'}-live-${FairnessId}`

/** TLC's output for every run on the page. */
export const NET_TLC: Record<RunId, string> = {
  'expiry-inv': String.raw`Error: Invariant NoExtraIncrements is violated.
Error: The behavior up to this point is:
State 1: <Initial predicate>
/\ msgs = {}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Send" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 2: <Send(1) line 128, col 15 to line 131, col 55 of module LossyNetworkExpiry>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 3: <Serve line 152, col 10 to line 164, col 44 of module LossyNetworkExpiry>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1}
/\ counter = 1
/\ applied = <<1, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 4: <Serve line 152, col 10 to line 164, col 44 of module LossyNetworkExpiry>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {}
/\ counter = 1
/\ applied = <<1, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 5: <Tick(11) line 141, col 15 to line 148, col 55 of module LossyNetworkExpiry>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "reply", id |-> 1]}
/\ seen = {}
/\ counter = 1
/\ applied = <<1, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 6: <Serve line 152, col 10 to line 164, col 44 of module LossyNetworkExpiry>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1}
/\ counter = 2
/\ applied = <<2, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
98 states generated, 52 distinct states found, 27 states left on queue.
The depth of the complete state graph search is 6.`,
  'expiry-once': String.raw`Error: Invariant AppliedAtMostOnce is violated.
Error: The behavior up to this point is:
State 1: <Initial predicate>
/\ msgs = {}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Send" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 2: <Send(1) line 128, col 15 to line 131, col 55 of module LossyNetworkExpiry>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 3: <Serve line 152, col 10 to line 164, col 44 of module LossyNetworkExpiry>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1}
/\ counter = 1
/\ applied = <<1, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 4: <Serve line 152, col 10 to line 164, col 44 of module LossyNetworkExpiry>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {}
/\ counter = 1
/\ applied = <<1, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 5: <Tick(11) line 141, col 15 to line 148, col 55 of module LossyNetworkExpiry>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "reply", id |-> 1]}
/\ seen = {}
/\ counter = 1
/\ applied = <<1, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 6: <Serve line 152, col 10 to line 164, col 44 of module LossyNetworkExpiry>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1}
/\ counter = 2
/\ applied = <<2, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
98 states generated, 52 distinct states found, 27 states left on queue.
The depth of the complete state graph search is 6.`,
  'key-inv': String.raw`Model checking completed. No error has been found.
677 states generated, 169 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 13.`,
  'key-live-client': String.raw`Checking 2 branches of temporal properties for the complete state space with 338 total distinct states
Error: Temporal property EveryClientGetsAReply was violated.
Error: The following behavior constitutes a counter-example:
State 1: <Initial predicate>
/\ msgs = {}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Send" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 2: <Send(1) line 121, col 15 to line 124, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 3: <Send(2) line 121, col 15 to line 124, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "req", id |-> 2]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 4: <Lose line 158, col 9 to line 162, col 49 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 5: <Tick(12) line 134, col 15 to line 141, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "req", id |-> 2]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 6: <Lose line 158, col 9 to line 162, col 49 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 2]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 7: <Lose line 158, col 9 to line 162, col 49 of module LossyNetworkKey>
/\ msgs = {}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 8: <Tick(11) line 134, col 15 to line 141, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
Back to state 3: <Tick(12) line 134, col 15 to line 141, col 55 of module LossyNetworkKey>
677 states generated, 169 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 13.`,
  'key-live-notimer': String.raw`Checking 2 branches of temporal properties for the complete state space with 338 total distinct states
Error: Temporal property EveryClientGetsAReply was violated.
Error: The following behavior constitutes a counter-example:
State 1: <Initial predicate>
/\ msgs = {}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Send" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 2: <Send(1) line 121, col 15 to line 124, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 3: <Lose line 158, col 9 to line 162, col 49 of module LossyNetworkKey>
/\ msgs = {}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 4: <Send(2) line 121, col 15 to line 124, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 2]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 5: <Lose line 158, col 9 to line 162, col 49 of module LossyNetworkKey>
/\ msgs = {}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 6: Stuttering
677 states generated, 169 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 13.`,
  'key-live-server': String.raw`Checking 2 branches of temporal properties for the complete state space with 338 total distinct states
Error: Temporal property EveryClientGetsAReply was violated.
Error: The following behavior constitutes a counter-example:
State 1: <Initial predicate>
/\ msgs = {}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Send" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 2: <Send(2) line 121, col 15 to line 124, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 2]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Send" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 3: <Send(1) line 121, col 15 to line 124, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "req", id |-> 2]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 4: <Serve line 145, col 10 to line 154, col 44 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 2], [type |-> "reply", id |-> 1]}
/\ seen = {1}
/\ counter = 1
/\ applied = <<1, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 5: <Serve line 145, col 10 to line 154, col 44 of module LossyNetworkKey>
/\ msgs = {[type |-> "reply", id |-> 1], [type |-> "reply", id |-> 2]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 6: <Wait(2) line 126, col 15 to line 130, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 7: <Tick(12) line 134, col 15 to line 141, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 8: <Tick(11) line 134, col 15 to line 141, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "reply", id |-> 1]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 9: <Serve line 145, col 10 to line 154, col 44 of module LossyNetworkKey>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 10: <Tick(11) line 134, col 15 to line 141, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "reply", id |-> 1]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 11: <Lose line 158, col 9 to line 162, col 49 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
Back to state 7: <Serve line 145, col 10 to line 154, col 44 of module LossyNetworkKey>
677 states generated, 169 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 13.`,
  'key-live-spec': String.raw`Checking 2 branches of temporal properties for the complete state space with 338 total distinct states
Model checking completed. No error has been found.
677 states generated, 169 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 13.`,
  'key-live-weak': String.raw`Checking 2 branches of temporal properties for the complete state space with 338 total distinct states
Error: Temporal property EveryClientGetsAReply was violated.
Error: The following behavior constitutes a counter-example:
State 1: <Initial predicate>
/\ msgs = {}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Send" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 2: <Send(2) line 121, col 15 to line 124, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 2]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Send" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 3: <Send(1) line 121, col 15 to line 124, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "req", id |-> 2]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 4: <Serve line 145, col 10 to line 154, col 44 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "reply", id |-> 2]}
/\ seen = {2}
/\ counter = 1
/\ applied = <<0, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 5: <Serve line 145, col 10 to line 154, col 44 of module LossyNetworkKey>
/\ msgs = {[type |-> "reply", id |-> 1], [type |-> "reply", id |-> 2]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 6: <Wait(2) line 126, col 15 to line 130, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 7: <Tick(12) line 134, col 15 to line 141, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 8: <Lose line 158, col 9 to line 162, col 49 of module LossyNetworkKey>
/\ msgs = {}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 9: <Tick(11) line 134, col 15 to line 141, col 55 of module LossyNetworkKey>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
Back to state 7: <Serve line 145, col 10 to line 154, col 44 of module LossyNetworkKey>
677 states generated, 169 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 13.`,
  'key-once': String.raw`Model checking completed. No error has been found.
677 states generated, 169 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 13.`,
  'naive-bound': String.raw`Model checking completed. No error has been found.
1655 states generated, 401 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 13.`,
  'naive-inv': String.raw`Error: Invariant NoExtraIncrements is violated.
Error: The behavior up to this point is:
State 1: <Initial predicate>
/\ msgs = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Send" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 2: <Send(1) line 117, col 15 to line 120, col 49 of module LossyNetwork>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 3: <Serve line 141, col 10 to line 146, col 44 of module LossyNetwork>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ counter = 1
/\ applied = <<1, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 4: <Tick(11) line 130, col 15 to line 137, col 49 of module LossyNetwork>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "reply", id |-> 1]}
/\ counter = 1
/\ applied = <<1, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 5: <Serve line 141, col 10 to line 146, col 44 of module LossyNetwork>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ counter = 2
/\ applied = <<2, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
40 states generated, 26 distinct states found, 13 states left on queue.
The depth of the complete state graph search is 5.`,
  'naive-once': String.raw`Error: Invariant AppliedAtMostOnce is violated.
Error: The behavior up to this point is:
State 1: <Initial predicate>
/\ msgs = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Send" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 2: <Send(1) line 117, col 15 to line 120, col 49 of module LossyNetwork>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 3: <Serve line 141, col 10 to line 146, col 44 of module LossyNetwork>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ counter = 1
/\ applied = <<1, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 4: <Tick(11) line 130, col 15 to line 137, col 49 of module LossyNetwork>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "reply", id |-> 1]}
/\ counter = 1
/\ applied = <<1, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 5: <Serve line 141, col 10 to line 146, col 44 of module LossyNetwork>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ counter = 2
/\ applied = <<2, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
40 states generated, 26 distinct states found, 13 states left on queue.
The depth of the complete state graph search is 5.`,
  'safe-inv': String.raw`Model checking completed. No error has been found.
1157 states generated, 289 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 15.`,
  'safe-live-client': String.raw`Checking 2 branches of temporal properties for the complete state space with 578 total distinct states
Error: Temporal property EveryClientGetsAReply was violated.
Error: The following behavior constitutes a counter-example:
State 1: <Initial predicate>
/\ msgs = {}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Send" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 2: <Send(1) line 130, col 15 to line 133, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 3: <Send(2) line 130, col 15 to line 133, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "req", id |-> 2]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 4: <Lose line 170, col 9 to line 174, col 49 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 2]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 5: <Tick(11) line 143, col 15 to line 150, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "req", id |-> 2]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 6: <Lose line 170, col 9 to line 174, col 49 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 7: <Lose line 170, col 9 to line 174, col 49 of module LossyNetworkSafeExpiry>
/\ msgs = {}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 8: <Tick(11) line 143, col 15 to line 150, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
Back to state 3: <Tick(12) line 143, col 15 to line 150, col 55 of module LossyNetworkSafeExpiry>
1157 states generated, 289 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 15.`,
  'safe-live-notimer': String.raw`Checking 2 branches of temporal properties for the complete state space with 578 total distinct states
Error: Temporal property EveryClientGetsAReply was violated.
Error: The following behavior constitutes a counter-example:
State 1: <Initial predicate>
/\ msgs = {}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Send" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 2: <Send(2) line 130, col 15 to line 133, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 2]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Send" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 3: <Send(1) line 130, col 15 to line 133, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "req", id |-> 2]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 4: <Lose line 170, col 9 to line 174, col 49 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 5: <Lose line 170, col 9 to line 174, col 49 of module LossyNetworkSafeExpiry>
/\ msgs = {}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 6: Stuttering
1157 states generated, 289 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 15.`,
  'safe-live-server': String.raw`Checking 2 branches of temporal properties for the complete state space with 578 total distinct states
Error: Temporal property EveryClientGetsAReply was violated.
Error: The following behavior constitutes a counter-example:
State 1: <Initial predicate>
/\ msgs = {}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Send" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 2: <Send(1) line 130, col 15 to line 133, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 3: <Serve line 154, col 10 to line 166, col 44 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1}
/\ counter = 1
/\ applied = <<1, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 4: <Lose line 170, col 9 to line 174, col 49 of module LossyNetworkSafeExpiry>
/\ msgs = {}
/\ seen = {1}
/\ counter = 1
/\ applied = <<1, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 5: <Send(2) line 130, col 15 to line 133, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 2]}
/\ seen = {1}
/\ counter = 1
/\ applied = <<1, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 6: <Serve line 154, col 10 to line 166, col 44 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "reply", id |-> 2]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 7: <Tick(11) line 143, col 15 to line 150, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "reply", id |-> 2]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 8: <Wait(2) line 135, col 15 to line 139, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 9: <Serve line 154, col 10 to line 166, col 44 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {1}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 10: <Tick(12) line 143, col 15 to line 150, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {1}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 11: <Lose line 170, col 9 to line 174, col 49 of module LossyNetworkSafeExpiry>
/\ msgs = {}
/\ seen = {1}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 12: <Tick(11) line 143, col 15 to line 150, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {1}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 13: <Serve line 154, col 10 to line 166, col 44 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 14: <Lose line 170, col 9 to line 174, col 49 of module LossyNetworkSafeExpiry>
/\ msgs = {}
/\ seen = {1}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
Back to state 10: <Tick(11) line 143, col 15 to line 150, col 55 of module LossyNetworkSafeExpiry>
1157 states generated, 289 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 15.`,
  'safe-live-spec': String.raw`Checking 2 branches of temporal properties for the complete state space with 578 total distinct states
Model checking completed. No error has been found.
1157 states generated, 289 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 15.`,
  'safe-live-weak': String.raw`Checking 2 branches of temporal properties for the complete state space with 578 total distinct states
Error: Temporal property EveryClientGetsAReply was violated.
Error: The following behavior constitutes a counter-example:
State 1: <Initial predicate>
/\ msgs = {}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Send" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 2: <Send(1) line 130, col 15 to line 133, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Send" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 3: <Send(2) line 130, col 15 to line 133, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "req", id |-> 2]}
/\ seen = {}
/\ counter = 0
/\ applied = <<0, 0>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 4: <Serve line 154, col 10 to line 166, col 44 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "reply", id |-> 2]}
/\ seen = {2}
/\ counter = 1
/\ applied = <<0, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 5: <Serve line 154, col 10 to line 166, col 44 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "reply", id |-> 1], [type |-> "reply", id |-> 2]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Wait" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 6: <Wait(2) line 135, col 15 to line 139, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Tick" @@
  99 :> "Lose" )
State 7: <Tick(12) line 143, col 15 to line 150, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1, 2}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 8: <Serve line 154, col 10 to line 166, col 44 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 9: <Tick(11) line 143, col 15 to line 150, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "reply", id |-> 1]}
/\ seen = {1}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 10: <Serve line 154, col 10 to line 166, col 44 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 11: <Tick(11) line 143, col 15 to line 150, col 55 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1], [type |-> "reply", id |-> 1]}
/\ seen = {1}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 12: <Lose line 170, col 9 to line 174, col 49 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "req", id |-> 1]}
/\ seen = {1}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
State 13: <Serve line 154, col 10 to line 166, col 44 of module LossyNetworkSafeExpiry>
/\ msgs = {[type |-> "reply", id |-> 1]}
/\ seen = {1}
/\ counter = 2
/\ applied = <<1, 1>>
/\ pc = ( 0 :> "Serve" @@
  1 :> "Wait" @@
  2 :> "Done" @@
  11 :> "Tick" @@
  12 :> "Done" @@
  99 :> "Lose" )
Back to state 9: <Tick(11) line 143, col 15 to line 150, col 55 of module LossyNetworkSafeExpiry>
1157 states generated, 289 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 15.`,
  'safe-once': String.raw`Model checking completed. No error has been found.
1157 states generated, 289 distinct states found, 0 states left on queue.
The depth of the complete state graph search is 15.`,
}

/** The commands for the zip's README and the page. */
export const NET_RUN = `# the TLA+ tools (one jar, as on the counter pages)
curl -LO https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar

# translate the PlusCal in each spec
java -cp tla2tools.jar pcal.trans -nocfg LossyNetwork.tla
java -cp tla2tools.jar pcal.trans -nocfg LossyNetworkKey.tla
java -cp tla2tools.jar pcal.trans -nocfg LossyNetworkExpiry.tla
java -cp tla2tools.jar pcal.trans -nocfg LossyNetworkSafeExpiry.tla

# each request applied at most once, on each design
java -jar tla2tools.jar -workers 1 -config LossyNetworkOnce.cfg LossyNetwork.tla
java -jar tla2tools.jar -workers 1 -config LossyNetworkOnce.cfg LossyNetworkKey.tla
java -jar tla2tools.jar -workers 1 -config LossyNetworkOnce.cfg LossyNetworkExpiry.tla
java -jar tla2tools.jar -workers 1 -config LossyNetworkOnce.cfg LossyNetworkSafeExpiry.tla

# the weaker bound on the total count, on each design
java -jar tla2tools.jar -workers 1 -config LossyNetwork.cfg LossyNetwork.tla
java -jar tla2tools.jar -workers 1 -config LossyNetwork.cfg LossyNetworkKey.tla
java -jar tla2tools.jar -workers 1 -config LossyNetwork.cfg LossyNetworkExpiry.tla
java -jar tla2tools.jar -workers 1 -config LossyNetwork.cfg LossyNetworkSafeExpiry.tla

# every client gets a reply, on the two designs with a finite state space
java -jar tla2tools.jar -workers 1 -config LossyNetworkLive.cfg LossyNetworkKey.tla
java -jar tla2tools.jar -workers 1 -config LossyNetworkLive.cfg LossyNetworkSafeExpiry.tla

# the naive spec, explored only up to counter = 3
java -jar tla2tools.jar -workers 1 -config LossyNetworkBound.cfg LossyNetwork.tla`
