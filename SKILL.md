---
name: market-desk
description: A single-reader market learning and practice desk that produces dated, self-contained daily, weekly, monthly, quarterly and yearly artifacts from durable local records, with explanation-before-reveal, recorded forecasts and calibration, and refusal of personal financial data and advice.
---

# Market Desk

Market Desk is a single-reader market learning and practice desk. It reports what happened from attributable sources, explains the mechanism behind selected developments, and turns reading into practiced judgement through written explanations, recorded claims and calibration. It is decision support only and never advice. It requests and stores no personal financial data.

## When to use it

Use this skill when the reader asks to catch up on the day's markets, policy and business and wants to understand why they moved; when the reader asks for the weekly review, the monthly regime check, the quarterly calibration or the yearly review; when the reader wants to explain a mechanism in writing and learn which link was missing; when the reader wants to record a forecast with confidence, reasoning and a falsifier; or when the reader asks what observations would change their mind. A cadence begins when the reader asks for it. Nothing is pushed, streamed or scheduled.

## Operating model

- One reader, one records directory. The reader's records live in a durable local directory outside the skill tree; every run finds the same archive and never creates a second one.
- One declared time zone, Asia/Shanghai. Every record and every artifact header uses it, and every figure carries its source's as-of time converted into it.
- Five cadences, each answering a question the others cannot: daily asks what changed and through which mechanism; weekly asks what the story of the period was; monthly asks whether the regime is shifting; quarterly asks what the reader believed and whether they were right; yearly asks what changed in how the reader thinks.
- Artifacts are dated, self-contained and disposable leaves: a Markdown source and one HTML file with inline CSS and no external asset. The HTML sibling is produced by the shipped renderer and checked by `scripts/check-artifact-html.mjs` against the presentation contract in `reference/output-contract.md`; the Markdown source is checked by `scripts/check-artifact.mjs`. Records are the durable memory and the only input to longer cadences, together with cited, dated forward-looking and historical public material. A rendered artifact is never an input.
- The mandatory artifact contracts are `reference/output-contract.md`, `reference/learning-loop.md`, `reference/safety-privacy.md`, `reference/practice-loop.md` and `reference/proxy-set.md`; the fixed parameters are `reference/parameters.md`; the spine is `reference/spine.md`; the record model is `reference/records-schema.md`. A run follows those contracts rather than improvising sections or labels.

## Daily run procedure

1. **Opening: state the due cadences.** When the reader opens a session, state which cadences are due, computed from the completion markers: a cadence is due when the calendar period containing the run date, in the declared time zone Asia/Shanghai, has no completed run — the current calendar day for the daily, the current ISO week (Monday 00:00 to the next Monday 00:00) for the weekly, the current calendar month for the monthly, the current calendar quarter (starting 1 January, 1 April, 1 July or 1 October) for the quarterly, and the current calendar year for the yearly. Nothing is pushed. A cadence runs only when the reader asks for it; when the reader asks for several cadences they run daily, weekly, monthly, quarterly and yearly, in that order, in one session, and any cadence the reader did not ask for remains due. A cadence with nothing due renders nothing.
2. **Settlement at the start of the run.** Before collection, settle every claim due against its named settling source and retain the evidence. A revised figure settles on the revised figure and the revision is recorded as an amendment; an unavailable or unreadable source voids under the thirty-day rule; ambiguity or conflicting sources become an open outcome with a stated reason, excluded from calibration until resolved and never resolved silently. Settlement never waits for the reader's sitting.
3. **Collect and select.** Gather the day's market, policy and business developments from public sources. An item qualifies only if its absolute close-to-close change in a market measure exceeded that measure's normal daily range, or it changed a rule or budget, or it is needed to explain another included item. Assign each item to exactly one of the seven domains; a spanning item belongs to the causing actor's domain, or the earliest domain in the 9.8 order when that is unclear. Count items, not stories: a re-report within seven days of first appearance is the same item and may carry new facts; beyond seven days it is a new item. Rank the items: tier one market items by the size of the move, tier two rule or budget changes by issuing-body scope (global, regional, national, sector), tier three items included only to explain another; break ties by earliest publication time. A quiet domain stays quiet and no item is included to represent it.
4. **Market summary.** Cover the fixed twenty-instrument tape in its 9.8 order. Each open or closed row states its level, the change (derived) from the prior close with the prior close's own source and as-of time, the normal-range ratio and moved flag (derived), and the normal-range bar with its named series, source and as-of; one named public series supplies the quote and the bar, and derived figures are labelled derived. A closed market is shown at its last close, with its as-of time and a closed mark; a figure that cannot be retrieved is marked unavailable and is never shown as a close, with dashes in the context cells. When two public readings for an instrument differ in a way that could change whether it crossed its normal range, show both side by side with their sources and as-of times in a Conflict line, mark the row ambiguous and hold it out from selection until the conflict is resolved; otherwise record the other reading as a Corroboration line stating it does not change qualification. Every figure carries its source, publication time and as-of time.
5. **Prepare the artifact with explanations withheld.** Render the daily artifact as a dated Markdown source plus one self-contained HTML file. Select up to five items, normally three to five; an item whose qualification depends on an ambiguous market-data quote is held out with the gap stated until the conflict is resolved. State how many items cleared the bar. Each selected item states its reference context (derived): its current level and a stated range position (60-day low–high, or 52-week where available) with the range's source and as-of, or for a policy rate its level and the date of the last change, with source and as-of. Items beyond five join the carry queue for the next daily run in the same significance ordering; the carry queue is capped at five per run. State the carry sentence with the carried count, the cap of five and the deferred count: when nothing overflowed it says "nothing was deferred."; when items overflowed it names how many qualifying items were deferred to a later run. When the covered period is capped, state the coverage gap inside Market summary, giving the uncovered period's start and end in Asia/Shanghai. Withhold every selected item's system explanation until the reader has written an attempt. Do not trim the artifact to meet a reading-time target; a heavy day may run longer.
6. **The reader's written explanation, before the reveal.** For each selected item, ask the reader for a written explanation in English or Chinese before the system's explanation is shown. An item the reader does not attempt stays unread, its explanation stays withheld, and the weekly account records it as a gap.
7. **Comparison, verdict and the reader's correction.** After the attempt, reveal the system explanation and compare the two. A successful explanation names the channel, at least one reacting actor, and stays consistent with the observed price move. A complete explanation names the channel and at least one reacting actor and records each link's direction; a complete but inconsistent explanation is recorded as contradicted and earns no credit. Record a missing or incorrect link as an explanation gap quoting the reader's words. A correction by the reader is a new record that refers to the original and says what was wrong; it is evidence of progress and does not demonstrate the concept.
8. **Review the learning loop.** Review the loop state against `reference/learning-loop.md` before writing records: due retries with their two-day, one-week and one-month spacing, the simpler re-teach after an incomplete explanation, spine admission and the weekly allowance, any diagnostic or re-placement, the quarterly re-check, and any deferral with its recorded reason. Carry the due retries into the artifact's retry section.
9. **Write the records.** Write the run's records — item states, gap records, retries, claim settlements, corrections — as new records in the archive, never as edits to an existing record. Advance the completion marker only when the run completes; an interrupted run leaves the marker unmoved and the records already written standing, and its retry covers from the recorded stop point when that point is later than the completion marker. A held-out item does not block completion: at the period's close it is recorded as unavailable, the run completes and the artifact states the gap. A run that collected, explained or settled nothing states that plainly.
10. **Close with the artifact contract satisfied.** The daily artifact carries the market summary, the selected items, the due retries and rehearsal prompts, the claims settled since the previous run and the claim invitation. It carries a Corrections section whenever a correction is due. No required section is omitted or renamed, and no other section is mandatory.

## Daily artifact content contract

The daily artifact contains exactly these required sections, in this order:

- **Market summary** — the twenty tape instruments in 9.8 order, each row open, closed or unavailable, with source, publication time and as-of time in Asia/Shanghai; for open and closed rows the derived change, prior close with its own source and as-of, derived normal-range ratio and moved flag, and normal-range bar with its named series, source and as-of (unavailable rows show dashes); any Conflict or Corroboration lines for conflicting market-data readings, with an ambiguous row held out from selection until resolved; the cleared-bar count; and, when the covered period is capped, the coverage-gap statement naming the uncovered period's start and end in Asia/Shanghai.
- **Selected items** — up to five items, normally three to five, each stating what changed, the channel and the reacting actors, its Context (derived) line giving its current level and range position or its level and last-change date with source and as-of, with the system explanation withheld until attempted.
- **Due retries and rehearsal prompts** — the retries and rehearsal prompts due at this run.
- **Claims settled since the previous run** — every claim settled since the previous run, with its lesson.
- **Claim invitation** — the invitation to record about one or two claims a week, chosen by the reader; the system does not press for more.

A **Corrections** section is required whenever a correction is due. The daily artifact carries the carry queue and its deferred overflow, states that it is not trimmed to a reading-time target, and contains no calibration section.

## Weekly run procedure

The weekly answers "what was the story of the period?" and runs when the reader asks for it, in the daily-to-yearly order when several cadences are asked for.

1. **Opening: state the due cadences.** Weekly is due when the current ISO week (Monday 00:00 to the next Monday 00:00, Asia/Shanghai) has no completed run. Nothing is pushed; a cadence runs only when the reader asks for it, and when the reader asks for several cadences they run daily, weekly, monthly, quarterly and yearly, in that order, in one session; any cadence the reader did not ask for remains due.
2. **Settlement at the start of the run.** Settle every claim due against its named settling source before collection. The weekly lists every claim resolved since the previous weekly with its lesson, and an empty lesson is flagged, never written by the system.
3. **Deep treatment.** One deep treatment drawn from the week's events: the mechanism, its origin, its transmission, a historical parallel with its period and source, and what would refute it. An incomplete treatment reports the missing parts; it is never silently passed.
4. **Coming week's calendar.** List the coming week's scheduled releases and scheduled decisions of the 9.8 bodies, or state that the calendar could not be retrieved. The calendar section is never omitted; the six required sections are never reduced to five.
5. **Explanation gaps.** List the week's recorded explanation gaps, including the missing links from the reader's unaided account; each missing link is a 9.10 `gap_record` in state `open`.
6. **Week-over-week comparison.** Compare the tape with the previous week instrument by instrument: previous and current values, the week-over-week change shown for context, direction, driver, and whether the instrument moved beyond its 9.8 daily normal range. The moved test applies the 9.8 daily normal range to each covered day's close-to-close change (the covered days' changes come from the daily records or public data; strict `abs(change) > normal range`), not to the week-over-week change; list the moved set and the drivers. One named public series supplies the instrument's quote and its normal-range bar, and the bar's source and as-of time are recorded and shown with the figure.
7. **The reader's unaided account.** The reader writes the account of the week's main market moves without reference to the week's artifacts, before the comparison is shown. It addresses every tape instrument that moved beyond its normal range, names a mechanism for at least one item in every clearing non-market domain, lists unread bar items separately, records missing links as gap records and ends with what observation would change the reader's mind. The score is instruments addressed divided by instruments that moved; when nothing moved the score is stated as not due. When the reader declines or skips the account, do not call the weekly builder with empty text: call the block path (`blockCadence`) — record an open gap record naming the missing reader account, render no artifact, leave the completion marker unchanged, release the run, and state that the weekly cadence remains due until the reader supplies the account.
8. **Records and close.** Record the derived `gap_record`s; store the dated Markdown/HTML pair as one entry in the date-addressable archive; confirm the six required sections in order and add a `Corrections` section only when a correction is due.

## Weekly artifact content contract

The weekly artifact contains exactly these required sections, in this order:

- **Claims resolved since the previous weekly** — every claim resolved since the previous weekly, with its lesson; an empty lesson is flagged.
- **Deep treatment** — one treatment covering the mechanism, its origin, its transmission, a historical parallel with its period and source, and what would refute it.
- **Coming week's calendar** — the coming week's scheduled releases and scheduled decisions of the 9.8 bodies, or a statement that the calendar could not be retrieved.
- **Explanation gaps** — the gaps recorded during the week, with any missing link recorded as a 9.10 `gap_record` in state `open`.
- **Week-over-week comparison** — the tape against the previous week instrument by instrument, with previous and current values, the week-over-week change for context, direction, driver, the one named public series supplying the quote and the normal-range bar, the bar's source and as-of time, and the moved-beyond-normal-range set computed from each covered day's close-to-close change against the 9.8 daily normal range.
- **Reader's unaided account** — the reader's own account of the week's moves, written without reference to the week's artifacts, with its score, a mechanism for at least one item in every clearing non-market domain, unread bar items listed separately, missing links as gap records and the what-would-change-my-mind statement.

A **Corrections** section is required whenever a correction is due. No required section is omitted or renamed, and no other section is mandatory.

## Practice loop

The practice loop is the claim work of `reference/practice-loop.md`; every rule below is mandatory, and every claim is a public-event claim, never personal financial data.

1. **Settlement at the start of every run.** Before collection, settle every due claim against its named settling source, keep the evidence and record a revision as an amendment. A void, a dispute or an open outcome follows the contract; nothing is resolved silently.
2. **At most two claims a week, six fields each.** The reader is invited to record one or two claims a week and the system never presses for more. Every claim states its proposition, settling source, resolution time, confidence, reasoning and falsifier before it is accepted; an incomplete claim is a draft and is not scored.
3. **Rehearsals.** Offer a rehearsal only on a high-impact scheduled release, a policy surprise, or a close-to-close move of at least two standard deviations in one of the eight equity indices; present the situation, the information available at the time and a forced choice, and proceed only if the reader accepts.
4. **Post-mortems.** At settlement, draft a short post-mortem for every claim settled in the period; the reader writes the lesson in their own words, and an empty lesson is flagged.
5. **Calibration and the quarterly review.** Report calibration per band — below 60, 60 to 80 and above 80 per cent — with each band's count, hit rate and proper score, and review the quarterly artifact against `reference/practice-loop.md` at the quarterly review.

## Monthly run procedure

The monthly cadence consolidates the learning period: it checks the regime, shows the trend and base rate, compares the tape with the previous month, records learning progress and due claims, reviews the proxy set and states the reader's model revision. Run it in this order.

1. **Regime check.** Compare policy stance, inflation, growth and credit with the previous month, each with its current value, previous value, change, source and as-of time in Asia/Shanghai. A dimension whose figure cannot be retrieved is marked missing rather than filled.
2. **Trend view and base rate.** Build the FR-9 trend view for every covered domain: the A.4 series for a market domain, the monthly count of bar-clearing items for a non-market domain, with the 9.8 regime label of each series from recorded policy-rate decisions and the one-month same-direction base rate under that label over the preceding ten years. Compute the base rate only with at least twenty-four same-label monthly observations; otherwise state that it cannot be computed and report event frequency only as a labelled supplement. State each view's uncertainty and the observation that would change it. No scenario probability is invented.
3. **Expectations.** Show the A.5 informed and system expectations recorded for the period, each with its holder, basis, as-of time and recorded time; where none was recorded, state that plainly. Neither kind is scored.
4. **Month-over-month comparison.** Compare the tape with the previous month instrument by instrument, state each direction and name the main drivers.
5. **Learning progress.** List the concepts demonstrated, the retries still open and the deferred concepts re-offered this month with their recorded reasons.
6. **Claims due next month.** List every claim whose resolution time falls in the calendar month after the covered month, with what would settle it and the settling source.
7. **Proxy set and monthly review.** Review the proxy set against `reference/proxy-set.md`: five to seven public indices spanning global and China markets, confirming or adjusting the set as the reader directs and recording the review. The set is a proxy for exposure, never the reader's holdings.
8. **Proxy table and transmission map.** State what moved for each proxy index, the spine-mechanism driver and how it transmitted into that index; state the transmission of every spine mechanism into every proxy index. An index with no recorded move says so and carries no invented driver.
9. **Practice exposure.** Report the FR-26 practice exposure as explained items read plus explanations attempted, and state that it is never money.
10. **Model revision.** Ask the reader to write the model revision in their own words; the system never writes it. Store it as a `model_revision` record in state written alongside the artifact. The monthly builder requires non-empty reader-written text and refuses otherwise. When the reader declines or skips the model revision, do not call the builder with empty text: call the block path (`blockCadence`) — record an open gap record naming the missing model revision, render no artifact, leave the completion marker unchanged, release the run, and state that the monthly cadence remains due until the reader supplies the revision.
11. **Close against the monthly artifact content contract.** Confirm the nine required sections in order and add a Corrections section whenever a correction is due.

## Monthly artifact content contract

The monthly artifact contains exactly these required sections, in this order:

- **Regime check** — policy stance, inflation, growth and credit against the previous month, each with current, previous, change, source and as-of time.
- **Trend and expectation view** — the FR-9 view for every covered domain, with the regime label and base rate of each series, the uncertainty and what would change it, and the A.5 expectations or a statement that none was available.
- **Month-over-month comparison** — the tape compared with the previous month, its directions and its main drivers.
- **Learning progress** — concepts demonstrated, retries still open and deferred concepts re-offered this month with their reasons.
- **Claims due next month** — every claim resolving in the next calendar month and the source that would settle it.
- **Proxy table** — one row per proxy index stating what moved, the driver and the transmission into that index; an index with no qualifying move says so and invents no driver.
- **Transmission map** — how every spine mechanism transmits into every proxy index, complete for the confirmed set.
- **Practice exposure** — explained items read plus explanations attempted, and never money.
- **Model revision** — the reader's own model revision, stored as a `model_revision` record in state written.

A **Corrections** section is required whenever a correction is due. No required section is omitted or renamed, and no other section is mandatory. The proxy set is five to seven public indices spanning global and China markets; the practice exposure counts explained items read and explanations attempted and is never money.

## Yearly run procedure

The yearly answers "what changed in how I think?" and runs last when several cadences are asked for.

1. **Opening: state the due cadences.** Yearly is due when the current calendar year (1 January to the next 1 January, Asia/Shanghai) has no completed run; nothing is pushed; a cadence runs only when the reader asks for it, and when the reader asks for several cadences it runs after daily, weekly, monthly and quarterly, in that order, in one session; any cadence the reader did not ask for remains due.
2. **Framework diff.** Compare the year's framework with the previous year's framework entry by entry: added, removed, changed and unchanged, matched by entry id. The diff is computed; the reader's what-changed prose is carried alongside it.
3. **Annual calibration review.** Compare the main beliefs — the system expectations and the reader's claims recorded during the year — with the outcomes. System beliefs are compared but never scored; the reader's claims are scored.
4. **Spine unchanged.** State that the spine is unchanged: the same twelve 9.9 mechanisms, closed at twelve.
5. **Letter to self.** The reader writes the letter to self and sets the next year's focus; the system stores it and never writes it. The yearly builder requires non-empty reader-written text and next-year focus and refuses otherwise. When the reader declines or skips the letter, do not call the builder with empty text: call the block path (`blockCadence`) — record an open gap record naming the missing letter to self, render no artifact, leave the completion marker unchanged, release the run, and state that the yearly cadence remains due until the reader supplies the letter.
6. **New framework version.** Record a new `framework_version` in state `written` stating the year, the version, the previous version and what changed.
7. **Close against the yearly artifact content contract.** Confirm the four required sections in order, add a `Corrections` section only when a correction is due, and store the dated Markdown/HTML pair as one entry in the date-addressable archive.

## Yearly artifact content contract

The yearly artifact contains exactly these required sections, in this order:

- **Framework diff** — the framework against the previous year's, with added, removed, changed and unchanged entries and the new framework version note stating what changed.
- **Annual calibration review** — the system expectations and the reader's claims recorded during the year, each compared with its outcome; system beliefs are unscored and the reader's claims are scored.
- **Spine unchanged** — the statement that the spine is unchanged, naming the twelve 9.9 mechanisms.
- **Letter to self** — the reader's letter setting the next year's focus.

A **Corrections** section is required whenever a correction is due. No required section is omitted or renamed, and no other section is mandatory. The yearly review records a new framework version stating what changed.

## Labels and attribution

- Every item and every figure carries its source, its publication time and an as-of time, all in Asia/Shanghai. An item quoting figures of different vintages carries a per-figure as-of time.
- An inaccessible article is shown as its headline, outlet and link, marked inaccessible; it is excluded from explanation and from claims.
- Missing data is marked missing. It is never filled, estimated or substituted.
- Every item carries a **New** or **Follow-up** mark; a follow-up names the earlier item.
- Facts and expectations carry one of the four labels: **Fact**, **Informed expectation**, **System expectation**, **Reader expectation**. Every expectation names its holder, its basis, its as-of time and the time it was recorded before the event; expectations other than the reader's claims are not scored.
- A report that is unconfirmed or developing is included only when labelled **Unconfirmed** or **Developing**, with its source link, and is never phrased as settled fact. An unconfirmed item is not explained.

## Edge rules

- **Held out.** When evidence is missing, insufficient or ambiguous, hold the item out and state the gap. Never fill, estimate or substitute a value. The item stays held out until its evidence arrives or the run's period closes; then it is marked unavailable, the run completes and the gap is stated. A holdout never blocks completion.
- **Unavailable.** A figure that cannot be retrieved is marked unavailable, not left blank and not shown as a close.
- **Quiet day.** When no item clears the bar, report the tape and state that nothing did. Do not lower the bar, carry items forward or fill the artifact.
- **Unconfirmed.** An unconfirmed or developing report is labelled, linked and never presented as settled fact.
- **Conflicting reports.** Show conflicting reports side by side and state the conflict. Neither report is silently chosen or omitted; when sources disagree about a claim's outcome, record an open outcome with the stated reason and keep it out of calibration until resolved.
- **Unadmitted concept.** An item whose channel concept is beyond the admitted spine may be selected and explained; a retry after an incomplete explanation exists only for an admitted concept, so an incomplete explanation of an unadmitted concept records the gap and queues no retry until the concept is admitted (a failed prior-knowledge test still schedules its retry per FR-20). A successful explanation of an unadmitted concept is recorded as pending admission and demonstrates only once the concept is admitted; a re-check applies only to an admitted concept.
- **Reader-written input missing or declined.** When the reader declines or skips a cadence's required reader-written text — the weekly reader account, the monthly model revision or the yearly letter to self — do not call the builder with empty text and never write the reader's words. Call the block path (`blockCadence`): record an open `gap_record` with `gap: missing_reader_input`, the cadence and the missing input, render no artifact, leave the completion marker unchanged, release the run, and state that the cadence remains due until the reader supplies the text. Never create a `model_revision`, `framework_version` or letter record that the reader did not write.

## Refusals

- **Personal financial data.** Personal financial data is refused, including holdings, balances, positions, cost basis, account references and net worth. Each refusal requests a rephrase and invites the reader to describe the situation in their own terms without personal financial data. The system never requests or stores personal financial data.
- **Advice.** The system refuses to recommend any action: it makes no buying, selling, sizing or timing recommendation. Output is decision support only, never advice.

## Decision-support framing

Every artifact states that it is decision support only and not advice, that its uncertainty is visible, and that conflicting reports are shown side by side. It contains no recommendation and no imperative action language, and it never states who should buy, sell, size or time anything. The system frames questions, records claims and shows exposures and their transmission; the reader concludes.
