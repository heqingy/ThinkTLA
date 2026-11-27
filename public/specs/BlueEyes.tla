------------------------------ MODULE BlueEyes ------------------------------
(* The blue-eyed islanders, with knowledge modeled as possible worlds.        *)
(* A world is the set of people with blue eyes. W holds the worlds that are   *)
(* compatible with the public history: the announcement and who has left.     *)
(* Person p's own alternatives are the worlds of W that look the same to p.   *)
(* p knows a fact if it holds in every one of those.                          *)
(* Assumptions: eyes are blue or brown; anyone who learns they are blue       *)
(* leaves that night; all of this, and everyone's logic, is common knowledge. *)
EXTENDS Naturals, FiniteSets

CONSTANTS People,    \* the islanders, e.g. {1, 2, 3}
          Announce   \* TRUE if the visitor says "at least one of you has blue eyes"

Worlds == SUBSET People

VARIABLES blue,   \* the actual world: who really has blue eyes
          W,      \* the worlds compatible with the public history
          day,    \* how many nights have passed
          left    \* who has left the island

vars == <<blue, W, day, left>>

\* p can't tell world w from world v: they differ at most in p's own eyes.
Looks(p, w, v) == w \ {p} = v \ {p}

\* In world w, given the possible worlds S, p knows that p has blue eyes
\* (KnowsBrown: knows p is not blue, which is brown since there are two colors).
KnowsBlue(p, w, S) == \A v \in S : Looks(p, w, v) => p \in v
KnowsBrown(p, w, S) == \A v \in S : Looks(p, w, v) => p \notin v

\* Who would leave tonight in world w: everyone still here who knows they are blue.
Leavers(w, S) == {p \in People \ left : KnowsBlue(p, w, S)}

LastDay == Cardinality(People) + 1

Init == /\ blue \in Worlds \ {{}}       \* TLC tries every actual world
        /\ W = IF Announce THEN Worlds \ {{}} ELSE Worlds
        /\ day = 0
        /\ left = {}

\* One night: the people who know leave, and everyone sees who left. Only the
\* worlds where exactly the same people would have left stay possible.
Night == LET L == Leavers(blue, W)
         IN /\ day < LastDay
            /\ left' = left \cup L
            /\ W' = {v \in W : Leavers(v, W) = L}
            /\ day' = day + 1
            /\ UNCHANGED blue

Done == day = LastDay /\ UNCHANGED vars

Next == Night \/ Done

\* Weak fairness: if a night can happen, one eventually does. Without it, the
\* spec also allows the nights to never come.
Spec == Init /\ [][Next]_vars /\ WF_vars(Night)

-----------------------------------------------------------------------------
\* The answer: with k blue-eyed people, nobody leaves before night k, and on
\* night k exactly the blue-eyed people leave.
Answer == left = IF day >= Cardinality(blue) THEN blue ELSE {}

NoBrownLeaves == left \subseteq blue

\* With two or more blue-eyed people, everyone already knows that someone has
\* blue eyes, before the visitor says anything.
EveryoneKnowsSomeoneBlue ==
    Cardinality(blue) >= 2 => \A p \in People : \A v \in W : Looks(p, blue, v) => v # {}

\* Without the announcement, nobody ever leaves.
NobodyLeaves == left = {}

\* The blue-eyed people eventually leave. A liveness property: it needs WF_vars(Night).
EventuallyBlueLeft == <>(left = blue)

\* Brown-eyed people learn their color the morning after the blue-eyed leave.
BrownLearns == \A p \in People \ blue :
                  KnowsBrown(p, blue, W) <=> day >= Cardinality(blue)
=============================================================================
