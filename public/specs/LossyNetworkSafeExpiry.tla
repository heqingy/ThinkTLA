---------------------------- MODULE LossyNetworkSafeExpiry ----------------------------
(* The idempotency key, with safe expiry. An entry expires only after its   *)
(* client has the reply and no copy of the request is left in the network.  *)
(* The server can't see either of those. In this model, where a message can *)
(* be delayed without bound and a client retries until it gets a reply, no  *)
(* fixed expiry time makes them true on its own.                            *)
EXTENDS Integers, FiniteSets, TLC

CONSTANT N   \* the number of clients

(* --algorithm LossyNetwork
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

end algorithm; *)
=============================================================================
