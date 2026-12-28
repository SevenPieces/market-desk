# Market Desk — Learning Loop

This document is the human-readable learning-loop contract of the Market Desk. It states the behaviour of design FR-16 to FR-20 and FR-35 over the ordered 9.9 spine, and the single machine-readable copy of the loop's rules is `scripts/lib/learning.mjs`. The loop is part of one sitting: the reader writes before the system explanation is shown, the two are compared, and the system writes the records. Every rule below is normative and is checked against the design; a rule changed here without a design revision is a defect.

## Explanation before reveal

The reader writes an explanation in English or Chinese before the system explanation of that item is shown (FR-16). The system explanation is revealed after the attempt, and the two are compared. An item not attempted is marked unread and its explanation stays withheld, and the weekly account records it as a gap. The system identifies missing or incorrect links. A missing link is recorded as an explanation gap, and the gap is recorded by quoting the reader's words.

## Partly read

An item the reader read but did not explain is recorded as read-unexplained (9.7). An abandoned explanation attempt is recorded the same way. In both cases the system explanation stays withheld, no explanation is compared, and no credit is earned; both cases count as gaps in the weekly account. An abandoned attempt's gap quotes the reader's partial words. An item not read at all remains unread and its gap is unattempted.

## Successful and complete

A successful explanation names the channel, at least one reacting actor, and stays consistent with observed prices (FR-16). No recorded price move in the item's period contradicts the stated direction. A successful explanation is also complete. An explanation is complete when it names the channel and at least one reacting actor, and the direction of each stated link is checked. A missing or incorrect direction is recorded but does not by itself make the explanation incomplete; the direction check is made only against that item's chain. Only successful explanations count toward demonstration. A complete but inconsistent explanation is recorded as contradicted and earns no credit. A correction by the reader is evidence of progress and does not demonstrate the concept.

When a prior artifact was affected by a contract roll, a reconstructed bar or an official-settlement revision of a published item's magnitude or headline, correct it in the next artifact under FR-27 (a Corrections section and a correction record), leave the earlier page unchanged, and review the linked explanation verdict, pending admission and credit for the corrected item; no credit is granted for an explanation of a corrected false move. The correction record names the affected item record and any linked explanation record for review. A pending admission or demonstrated credit based on the corrected item is reviewed before it counts, and the false move's explanation never demonstrates the concept.

## Re-teach and retries

An incomplete explanation triggers a simpler re-teach (FR-17). The retry is spaced at two days, one week and one month. After the last attempt the concept waits until it recurs naturally, and there is no later scheduled attempt. A retry after an incomplete explanation exists only for an admitted concept: an incomplete explanation of an unadmitted concept records the gap and queues no retry until the concept is admitted. A failed prior-knowledge test still schedules its retry per FR-20 (the pending next concept), independent of that admission guard.

## Admission and the weekly allowance

Admission requires every 9.9 prerequisite to be introduced and demonstrated (FR-18). The spine is the ordered set of 9.8, and it fixes the order and the prerequisites. An urgent event admits the concept immediately. A high-impact scheduled release is an urgent event. A policy surprise is also an urgent event. A large market move of at least two standard deviations is also an urgent event. The urgent admission waives the prerequisite rule for that concept, so further new admissions pause until the allowance resets. The skipped prerequisites are recorded as pending. The week's allowance is consumed. At most one genuinely new concept is admitted per week. Concepts admitted by diagnostic or prior-knowledge test do not consume the allowance. An already-introduced concept may be attached to any item at any time.

## Demonstration and the re-check

A concept is demonstrated after two successful explanations on separate days, through a prior-knowledge test, or through the first-run diagnostic (FR-19). An item whose channel concept is beyond the admitted spine may be selected and explained; the explanation review accepts the concepts list and the item's concept order and returns `pendingAdmission: true` (with the pending concept order and `pendingAdmissionAt` from the explicit `at` or `attempt.at`; a pending admission with neither a real explanation timestamp is refused) for a successful explanation of an unadmitted concept. The run records the item record with a `pendingAdmission` field `{ conceptOrder, at }` built by the `pendingAdmission({ conceptOrder, at })` helper (validates an integer spine concept order and a real explanation timestamp, returns a frozen field); that pending admission is not a concept state change, queues no retry and demonstrates only once the concept is admitted. Every demonstrated concept is re-checked once at the next quarterly review; a re-check applies only to an admitted concept. The retry, demonstration and re-check helpers require the concepts list explicitly. The quarterly re-check result records the demonstration route and whether that route gates the unlocking of the next concept. A failed re-check reopens the concept on every route and schedules a retry. Demonstrated dependants are not revoked; a reopened concept no longer counts as demonstrated, so a concept that depends on it cannot be admitted by the ordinary route until it is demonstrated again; an urgent event may still admit it under FR-18, with the prerequisite recorded pending.

## Diagnostic and prior knowledge

The diagnostic covers the first six mechanisms (FR-20). It stops when each tested concept has two correct answers or one wrong answer. The diagnostic is short and consists of written questions. A repeat diagnostic re-places the reader and admits no concepts. A repeat diagnostic changes only where the spine starts, and concepts already demonstrated remain demonstrated without reopening prior retries. A prior-knowledge claim may concern only the next concept in the spine. The claim is graded against that concept's statement in 9.9 and is tested once. A pass demonstrates the concept without further explanations, and a failed test schedules a retry and does not demonstrate the concept. A run after an absence of more than thirty days offers the same short written diagnostic before the spine resumes. The first-run diagnostic places the reader on the spine. The first daily artifact starts from that placement and uses only concepts that have been admitted. No concept is admitted or attached to an item before the diagnostic has re-placed the reader.

## Deferral

A deferral records a reason (FR-35). A deferred concept is deprioritised and is not counted as demonstrated. The concept is re-offered at the next monthly cadence with the original reason shown. A prerequisite of a pending concept cannot be deferred, and the prerequisite must be attempted first. When a dependent concept becomes pending, an existing deferral is suspended and the prerequisite is re-offered at the next run.

## Spine placement

Each decoded term is placed at its prerequisite-ordered spine position (FR-7). Every specialized term is decoded at its first use with a plain-language gloss, and the decoded concept is placed at its prerequisite-ordered spine position. Each item carries at most one primary spine concept. The twelve mechanisms of the 9.9 spine are listed here in order with their prerequisites:

1. Policy rates and money — no prerequisites.
2. Inflation — prerequisite 1.
3. Growth — prerequisites 1, 2.
4. Credit — prerequisites 1, 3.
5. Currency — prerequisites 1, 4.
6. Asset prices — prerequisites 1, 2, 3, 4, 5.
7. Fiscal policy — prerequisites 1, 3.
8. Trade and supply chains — prerequisites 2, 3, 5.
9. Earnings and valuation — prerequisite 6.
10. China credit and property — prerequisites 4, 7.
11. Liquidity and positioning — prerequisite 6.
12. Commodity supply shocks — prerequisites 2, 8.
