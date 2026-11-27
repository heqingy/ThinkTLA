Review of the blue-eyed islanders challenge, 2026-11-24.

No blockers found. The possible-world update algorithm is correct for the modeled variant, and the browser implementation agrees with TLC. Five should-fix findings remain, chiefly in the explanation and the scope of the claims.

1. **Should fix — state the puzzle variant and its common-knowledge assumptions.** `content/advanced/blue-eyed-islanders.mdx:25`, `content/advanced/blue-eyed-islanders.mdx:30`, `content/advanced/blue-eyed-islanders.mdx:31`, `content/advanced/blue-eyed-islanders.mdx:122`; `public/specs/BlueEyes.tla:25`.

   Evidence: [Tao's linked version](https://terrytao.wordpress.com/2008/02/05/the-blue-eyed-islanders-puzzle/) makes discovering one's own eye color trigger the consequence; this page changes that to discovering **blue** eyes. That is a reasonable adaptation, but it matters to the answer that brown-eyed people never leave. Also, `KnowsBrown` means knowing `p` is **not blue**. It establishes brown eyes only if blue and brown are the only possible colors and that domain is common knowledge. The puzzle statement does not say this. “Everyone knows that everyone is” a perfect logician states only a finite level of knowledge, whereas the counterfactual reasoning assumes the rules and rationality at all levels.

   Suggested fix: introduce this as an adaptation of Tao's puzzle and explicitly state the two-color domain, the blue-only departure rule, common knowledge of the rules/rationality, and a trusted public announcement with publicly observed departures on synchronized nights. Alternatively, call brown “non-blue” throughout and change the color-learning answer accordingly. Make clear that the reader's supplied blue count is not given to the islanders.

2. **Should fix — distinguish the public world set from each islander's private possibilities.** `content/advanced/blue-eyed-islanders.mdx:49`, `content/advanced/blue-eyed-islanders.mdx:69`, `content/advanced/blue-eyed-islanders.mdx:115`; `public/specs/BlueEyes.tla:14`; `components/IslandersWorlds.tsx:72`.

   Evidence: the first hint describes worlds consistent with “everything everyone has seen,” and the tour calls `W` worlds “everyone still considers possible.” Taken literally, intersecting everyone's observations already determines the actual coloring for two or more islanders. In the actual implemented example `People = {1,2,3}`, `blue = {1,3}`, no visitor, the empty world belongs to `W`, although **every individual** rules it out by seeing a blue-eyed person. Fresh evaluation confirms `Looks(p, blue, {})` is false for all three people. The code correctly retains it for reasoning about other people's possibilities.

   Suggested fix: define `W` as the worlds compatible with the public announcement/departure history. Define person `p`'s private alternatives separately as `{v \in W : Looks(p, blue, v)}`. Explain common knowledge through all finite chains of indistinguishability edges. The nightly public update makes the observed history common knowledge; it does not make every private fact common knowledge. Use the same distinction in the explorer's label and “worlds still possible” count.

3. **Should fix — the paradox answer denies higher-order knowledge that already exists.** `content/advanced/blue-eyed-islanders.mdx:113`, `content/advanced/blue-eyed-islanders.mdx:171`.

   Evidence: “Everyone knew ... but not that everyone knew it” is false when there are at least three blue-eyed islanders. With three, everyone sees at least two blue eyes and can infer that every other islander sees at least one. In the pre-announcement model, writing `E φ` for “everyone knows φ” and `φ` for “someone is blue,” `E^(k-1) φ` holds with `k` blue-eyed people, but `E^k φ` fails. I evaluated these levels for `k = 2..5`; for three the results are `true, true, false`. With 100 blue-eyed islanders, many levels already hold.

   Suggested fix: say that the announcement supplies **all** levels of mutual knowledge, including the missing deeper ones. It adds no new first-order information about eye colors when `k >= 2`, but it does add higher-order knowledge. With `k = 1` it also adds first-order knowledge. Replace “That is what common knowledge is” in the takeaway with the definition (“everyone knows, everyone knows that everyone knows, and so on”); a public announcement is a way to establish it.

4. **Should fix — `Answer` specifies departure timing conditional on nights advancing, not eventual departure.** `public/specs/BlueEyes.tla:50`, `public/specs/BlueEyes.tla:55`; `content/advanced/blue-eyed-islanders.mdx:94`, `content/advanced/blue-eyed-islanders.mdx:99`.

   Evidence: `Init /\ [][Next]_vars` permits infinite stuttering in the initial state. `day = 0`, `left = {}` forever satisfies the current spec and every invariant in `BlueEyes.cfg`, even when a lone blue-eyed person already knows their color. In a scratch copy I added `EventuallyBlueLeft == <> (left = blue)` and checked it as a temporal property: TLC found an initial-state-then-stuttering counterexample. Adding `WF_vars(Night)` made that property pass with the existing invariants and the same 35 reachable states.

   Suggested fix: either add weak fairness for `Night` and check eventual departure, or explicitly frame this as a safety model: `Answer` says what must hold after a given number of nights, while passage of nights is an external assumption. Link the existing fairness chapter. `Done` correctly avoids terminal deadlock, but does not force the system to reach the terminal day.

5. **Should fix — qualify what the finite TLC checks establish.** `content/advanced/blue-eyed-islanders.mdx:41`, `content/advanced/blue-eyed-islanders.mdx:118`, `content/advanced/blue-eyed-islanders.mdx:136`.

   Evidence: “that is where a mistake in the model shows up” suggests that exhaustive small instances necessarily expose a modeling mistake. They do not prove the 100-islander claim, establish a general cutoff, or prove that the assumptions faithfully represent the story. Also, “every possible eye coloring” excludes the empty actual world in **both** modes (`Init` requires `blue # {}`). Finally, the larger counts in “the same checks” apply to the two passing configs; the silent `Answer` check instead stops at 16 generated/16 distinct for four people and 32/32 for five.

   Suggested fix: say “TLC exhaustively checks every nonempty actual coloring for these finite instances; this can expose errors, but the result for 100 requires the separate induction.” Scope the infeasibility claim to this explicit powerset model. Label the larger counts as the successful full explorations. The short general argument can be made precise: after `d < k` nights without departures, the announced model retains exactly the worlds with more than `d` blue-eyed people; that makes the actual blue-eyed people know their color before night `k`.

6. **Nit — repair the two-person explanation.** `content/advanced/blue-eyed-islanders.mdx:38`.

   Evidence: the rendered answer reads “each one waits: if each sees one blue-eyed islander and thinks: if my eyes are brown...”. The first “if” leaves the sentence malformed at the key induction step.

   Suggested fix: “With two, each sees one blue-eyed islander and thinks: ‘If my eyes are brown, that person will leave on night 1.’”

7. **Nit — four-person world cards overlap.** `components/IslandersWorlds.tsx:56`, `components/IslandersWorlds.tsx:61`.

   Evidence: the six worlds with two blue-eyed people have center spacing `640 / 7 ≈ 91.43`, but each card is 104 SVG units wide. Headless Chrome confirmed five overlapping adjacent pairs, about 14 screen pixels each at a 1360-pixel viewport. This obscures card outlines and makes the boundary between click targets unclear.

   Suggested fix: choose card width and dot spacing from the widest row, or enlarge the SVG layout so adjacent cards have a positive gap. The page itself did not overflow horizontally at a 390-pixel viewport.

8. **Nit — the empty-world tooltip contradicts “No visitor.”** `components/IslandersWorlds.tsx:151`.

   Evidence: in silent mode, hovering the empty world still says “The visitor says at least one does, so this can't be the actual world.” No visitor has spoken. Disallowing an empty actual world does match `Init`, but that is a restriction on the scenarios being checked, not information the silent islanders receive.

   Suggested fix: explain that this exercise chooses a nonempty actual coloring while retaining the empty world as a hypothetical possibility when there is no announcement.

9. **Nit — the embedded-source comment overstates test coverage.** `lib/islanders-sources.ts:2`; `lib/islanders.test.ts:78`.

   Evidence: the comment says tests check byte-for-byte equality of “the spec and configs,” but the only source-equality assertion checks `BLUE_EYES`, not `BLUE_EYES_CFG`. All three embedded configs currently match their files; I compared them independently.

   Suggested fix: add equality assertions for the three configs or narrow the comment. The broader browser tests compare counts and selected properties; those are useful checks but are not, by themselves, a comparison of the entire epistemic state with TLC.

Validation and model assessment:

- Copied the spec/configs to `/tmp/islanders-review-napepinh`, changed only `People` in scratch configs for four and five people, and ran all nine combinations using `java -jar /tmp/tla-tools/tla2tools.jar -workers 1 -config X.cfg -dump X.states BlueEyes.tla`. TLC version: `2026.11.19.180144`, revision `bc1b506`. Logs and state dumps remain in that scratch directory.
- Fresh results below reproduce the page's three-person table and embedded substantive output, including the silent counterexample `blue = {1}`, `day = 1`, `left = {}`. Timestamps and random fingerprint parameters naturally differ.

| People | `BlueEyes.cfg` | `BlueEyesSilent.cfg` | `BlueEyesSilentNobody.cfg` |
| --- | --- | --- | --- |
| 3 | Pass: 42 generated, 35 distinct, depth 5 | `Answer` fails: 8 generated, 8 distinct, 6 queued, depth 2 | Pass: 42 generated, 35 distinct, depth 5 |
| 4 | Pass: 105 generated, 90 distinct, depth 6 | `Answer` fails: 16 generated, 16 distinct, 14 queued, depth 2 | Pass: 105 generated, 90 distinct, depth 6 |
| 5 | Pass: 248 generated, 217 distinct, depth 7 | `Answer` fails: 32 generated, 32 distinct, 30 queued, depth 2 | Pass: 248 generated, 217 distinct, depth 7 |

- `Looks` is the correct equivalence relation: all eyes except `p`'s agree. `KnowsBlue` and `KnowsBrown` quantify over that person's accessible worlds. The actual world remains in `W` initially and after every update, so knowledge is factive and cannot become vacuously true at the actual world.
- Removing `{}` implements the truthful public announcement. The nightly filter correctly evaluates **counterfactual** leavers with the old `W` and keeps exactly worlds producing the observed set. Using the same `left` in every retained world is legitimate: those worlds share the public departure history. Restricting the common epistemic model preserves that history as common knowledge.
- The endpoint is sound for this algorithm: after night `k`, the announced model has `W = {blue}` and `left = blue`, and further nights change neither. Without the announcement, `W = Worlds` and `left = {}` remain fixed. Thus `LastDay = |People| + 1` includes all departures and an extra observation night; it is a global bound, not a stop immediately after each individual scenario's departures. This stability argument is separate from the progress issue in finding 4.
- `Answer` is the correct safety invariant for the modeled schedule; `NoBrownLeaves` follows from factivity. `EveryoneKnowsSomeoneBlue` correctly has the `k >= 2` guard and does **not** assert common knowledge; its silent configuration verifies the pre-announcement fact. `NobodyLeaves` is correct in silent mode. `BrownLearns` correctly places knowledge of being non-blue at morning `k` in announced runs, subject to the color-domain qualification in finding 1; when everyone is blue its quantification is vacuous, as intended.
- All nine `lib/islanders.test.ts` tests passed using the installed Node 22.23.4. I additionally compared every full `(blue, W, day, left)` tuple in the six successful TLC dumps with the browser exploration: all **684** matched. The browser terminal-state treatment corresponds to `Done` for these reachable-state checks. The embedded TLA source and all configs match the downloadable files.
- Inspected the live page in headless Chrome. The default three-person scenario shows blue-eyed people learning after night 1, departing on night 2, and the brown-eyed person learning after night 2. The four-person default departs on night 3. Silent mode keeps everyone uncertain through the final displayed night. Night controls, reset on scenario changes, collapsed hints, and answer reveals worked; the initial page produced no JavaScript errors.

The challenge is well pitched for an advanced chapter: the five prompts isolate the key modeling choices, the hints and initial puzzle answer are hidden by default, and the seven-stop code tour keeps the short spec approachable. The page's length is reasonable; no substantial expansion is needed. Correcting the first hint and the common-knowledge answer is especially important because these are the conceptual tools readers are being asked to construct. No project file other than this report was edited.

## Round 2

All nine prior findings are resolved; this assessment supersedes their original statuses. No blocker or should-fix remains.

| Finding | Status | Verification against current files |
| --- | --- | --- |
| 1. Assumptions and variant | Resolved | `content/advanced/blue-eyed-islanders.mdx:25` now identifies the adaptation and states the two-color domain, blue-only rule, public departures, trusted visitor, common knowledge of the rules/rationality, and unknown blue count. |
| 2. Public versus private worlds | Resolved | The hint at `content/advanced/blue-eyed-islanders.mdx:54`, tour at `:74` and `:80`, spec comment at `public/specs/BlueEyes.tla:17`, and explorer at `components/IslandersWorlds.tsx:77` and `:118` distinguish public-history worlds from private alternatives. |
| 3. Knowledge hierarchy | Resolved | `content/advanced/blue-eyed-islanders.mdx:127` gives the correct `k - 1` threshold and the announcement's effect. The browser test at `lib/islanders.test.ts:106` passes; rerunning the scratch `Levels.tla` with 3, 4 and 5 people also confirms the threshold for every nonempty coloring. |
| 4. Progress | Resolved | `public/specs/BlueEyes.tla:56` adds weak fairness; `BlueEyes.cfg:5` checks `EventuallyBlueLeft`. Fresh TLC runs pass with fairness and reproduce the initial-state/stuttering counterexample without it. The tour distinguishes the invariant from liveness. |
| 5. Finite-check scope | Resolved | `content/advanced/blue-eyed-islanders.mdx:157` separates complete and early-stopping counts; `:162` qualifies finite/nonempty coverage and adds the general induction argument. The induction's world-set characterization passes the browser test at `lib/islanders.test.ts:110`. |
| 6. Two-person sentence | Resolved | The explanation at `content/advanced/blue-eyed-islanders.mdx:43` is grammatical and correct. |
| 7. Overlapping cards | Resolved | `components/IslandersWorlds.tsx:53` derives the layout from card width and gap. Chrome found zero overlapping pairs at viewport widths 1360 and 390, with positive gaps and no page overflow. |
| 8. Silent-mode tooltip | Resolved | `components/IslandersWorlds.tsx:156` branches on the announcement. The live silent tooltip correctly distinguishes a hypothetical empty world from the exercise's nonempty actual scenarios. |
| 9. Source/config equality tests | Resolved | `lib/islanders.test.ts:79` compares the spec and all three embedded configs with their files; all comparisons pass. |

Fresh validation used TLC `2026.11.19.180144` in `/tmp/islanders-review-r2-tk3qejfv`: all nine updated spec/config combinations reproduce the earlier table (passing generated/distinct/depth counts `42/35/5`, `105/90/6`, `248/217/7`; silent `Answer` failures at `8/8`, `16/16`, `32/32`, depth 2). The separate no-fairness run fails `EventuallyBlueLeft` as advertised. All **13 browser-model tests pass**, and all **684 distinct reachable state tuples** match fresh TLC dumps. The knowledge-level scratch checks evaluate assertions over all worlds; their zero generated states are expected. The live page produced no JavaScript errors.

New observations, both **nits**:

10. `content/advanced/blue-eyed-islanders.mdx:100`: “Private facts ... stay private” is too absolute. After the blue-eyed group leaves, `W = {blue}`, so the coloring becomes common knowledge. Prefer “Private observations are not pooled directly; public events can nevertheless reveal formerly private facts.” The corrected public/private definitions themselves are sound.
11. `content/advanced/blue-eyed-islanders.mdx:217`: the “50 lines” count is stale; `Spec` now ends at `public/specs/BlueEyes.tla:56`. Update or omit the exact count.

converged
