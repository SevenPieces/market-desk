# 1. Market Desk — Design Document

## 2. Summary

Market Desk is a personal information and learning system for finance, economics, markets and business, built for a single individual reader. Its daily output reports what moved and why, asks the reader to explain each mechanism in writing, and records the reader's forecasts about public events. Longer cadences consolidate the period, test the reader's mental model and score how well the reader's expectations have been calibrated. It is decision support, never advice, and it neither requests nor retains personal financial data.

## 3. Problem/context

A reader who follows financial and economic news can accumulate information without forming a working understanding of causes. Most briefings optimize for coverage: they report what happened and move on. They rarely test whether the reader can explain a move unaided, seldom state the transmission mechanism between an event and its consequences, and keep no record of earlier expectations that could later be compared with outcomes. Without that record, learning is unfalsifiable.

The system closes that gap for one reader: an authentic record of events, an explanation of mechanisms, a record of the reader's own expectations, and periodic scoring of those expectations. Its purpose is transferable understanding that informs the reader's own decisions about their business and finances; it is not advice about those decisions and does not depend on knowing anything about them.

## 4. Goals

G-1. Report what happened from attributable sources, with publication time and an as-of time for every number.

G-2. Explain the causal mechanism behind each selected item, decoding specialized terms at first use.

G-3. State who is affected and through which channel, without recommending any action.

G-4. Build a trend and expectation view that distinguishes what informed observers expect from what is known, and that can be wrong on the record.

G-5. Convert accumulated exposure into practiced judgment over a year: demonstrated understanding, recorded forecasts, scored calibration and a periodically revised framework.

G-6. The design succeeds when the reader can account for a week's main market moves unaided and can state what observation would change their mind.

## 5. Non-goals

NG-1. The system does not provide investment, legal, tax or accounting advice, and does not recommend buying, selling, sizing or timing.

NG-2. In this revision the system does not collect, request or retain personal financial data, including holdings, balances, positions, cost basis, account references or net worth.

NG-3. The system is not a trading or execution platform and places no orders.

NG-4. The system is not a real-time terminal; it streams no prices and sends no alerts.

NG-5. The system is single-reader, not a multi-user publication, and does not replace primary sources.

NG-6. The system does not replace the reader's reasoning; it frames questions, records claims and shows exposures and their transmission, and the reader concludes.

NG-7. The system is not a source of confidence and must not leave the reader more certain than the evidence and their own explanations justify.

## 6. Intended users and use cases

**Intended user.** A single individual, the Reader, building systematic knowledge of finance and economics, who wants that knowledge to inform but never replace their judgement, and who reads English and Chinese.

| ID | Use case |
|---|---|
| UC-1 | Catch up on the day's markets, policy and business, and understand why they moved. |
| UC-2 | Explain a mechanism in writing and learn which link was missing. |
| UC-3 | Record a forecast about a public event, with confidence, reasoning and falsifier, and have it scored when it resolves. |
| UC-4 | Review a week, identify patterns and personal misunderstandings, and account for the week's moves unaided. |
| UC-5 | Check monthly whether the regime has shifted, and quarterly whether claims were well calibrated. |
| UC-6 | Rehearse a decision in a simulated situation without committing money or disclosing positions. |
| UC-7 | Study how a mechanism transmits into a public index or basket that stands in for exposure. |
| UC-8 | Revisit an earlier artifact and compare its period with a later one. |
| UC-9 | Review the year, compare the framework with the previous year's, and set the next year's learning focus. |

## 7. Functional requirements

**Sources and selection**

FR-1. Every item, every market figure and every other figure quoted anywhere in an artifact shall carry its source, publication time and an as-of time, all in the one declared time zone; where one item quotes figures with different vintages or sources, each figure carries its own as-of time; the system shall not reconstruct links, invent figures or paraphrase inaccessible content. An article whose full text cannot be fetched shall be shown as its headline, outlet and link, marked inaccessible; a headline-only item is listed but excluded from explanation and from claims, and an item whose required evidence cannot be retrieved at all is held out under FR-30. Each artifact states the declared time zone in its header.

FR-2. An item qualifies only if its absolute close-to-close change in a market measure exceeded that measure's normal daily range, or it changed a rule or budget, or it is needed to explain another included item; each item is assigned to exactly one of the seven domains. The quote and the normal-range bar for an instrument come from one named public series. Event frequency counts items, not stories: a follow-up carrying new facts is the same item within the seven-day window and a new item beyond it. A development reported again within seven days of its first appearance is the same item and may carry new facts; beyond seven days it is a new item. An item spanning domains belongs to the domain of the actor that caused it; where that is unclear, to the earliest domain in 9.8's order. Ordering and significance: an item's size of move is its absolute close-to-close change divided by that measure's normal range, so moves are comparable across the tape. Tier one ranks market items by that ratio; tier two ranks rule or budget changes by issuing-body scope, ordered global, regional, national, sector; tier three holds items included only to explain another; ties within tier one are broken by earliest publication time; within tier two by issuing-body scope, then earliest publication time; within tier three by earliest publication time. A quiet domain is left quiet; nothing is included to represent a domain. Daily selection shall prioritize items by market or policy significance, ordering by the size of the move where significance is otherwise equal.

FR-3. When several sources report one development, the system shall present one item, cite the primary source and keep the others as corroboration.

FR-4. The market summary shall cover the fixed instrument set in 9.8. A closed market is shown at its last close, with its as-of time, marked closed; a figure that cannot be retrieved is marked unavailable. Each tape row states the level, the change from the prior close with the prior close's own source and as-of time, and whether the change exceeded the normal range (the ratio and a moved flag).

**Explanation**

FR-5. Each item shall state what changed, the channel, and which actors respond; when two named sources give different mechanisms, every explanation supported by a named source and consistent with observed prices - meaning that the direction of the move the explanation implies matches the sign of the measured move - shall be presented in full, with one named as leading and the others named as alternatives; the leading explanation is the one supported by the most recent named source, and when sources are equally recent the primary source's version leads.

FR-6. Each item shall state who is affected and through which channel, and shall not recommend an action.

FR-7. Specialized terms shall be decoded at first use; the concept a decoded term names is placed in the ordered spine at its dependency-ordered position, and each item carries at most one primary spine concept.

FR-8. Facts, informed expectations, the system's expectations and the reader's expectations shall be distinguished, and no expectation is presented as fact. Every stated expectation shall name its holder - informed observers, the system or the reader - its basis, its as-of time and the time it was recorded, before the event it concerns. Expectations other than the reader's claims are not scored.

**Trend**

FR-9. The monthly artifact shall present a trend and expectation view for every covered domain. For a market domain the series are the instruments listed for that domain in A.4; for a non-market domain it is the monthly count of items that cleared the bar in that domain. Where at least twenty-four monthly observations exist for the same regime label, the view shows the base rate for that series under that label over the preceding ten years; otherwise it states that the base rate cannot be computed and may report event frequency only as a labelled supplement. In every case it states its uncertainty and what observation would change it, and invented scenario probabilities are not permitted. The view also states the system's and informed expectations for the period, with basis and as-of time, where such expectations were recorded under A.5, and otherwise states that none were available.

**Cadences**

FR-10. The system shall operate at five cadences, daily, weekly, monthly, quarterly and yearly, each answering a question the others cannot. The weekly comparison is week over week and the monthly month over month. No cadence shall repeat another cadence's section under a different name; a recurring measure may appear at more than one cadence only when its window differs and that difference is stated.

FR-11. The daily artifact shall contain the market summary and up to five selected items (the cap governs the daily artifact only; the weekly account covers every bar item of the week, whether or not it appeared in a daily) whose explanations are withheld until attempted, normally three to five, sized for a short sitting; the artifact states how many cleared the bar, and any beyond five are carried as follow-ups to the next daily run, where they join the same significance ordering as newly qualifying items; the carry queue is capped at five per run, and overflow is deferred with a note in the artifact. It also lists any retries and rehearsal prompts due, any claims settled since the previous run, and the claim invitation under FR-39. The market summary states the reference context of FR-4, and each selected item states its current level and a stated range position with source and as-of time; derived figures are labelled derived. The daily artifact shall not be trimmed to meet a reading-time target; a heavy day may run longer.

FR-12. The weekly artifact shall contain: every claim resolved since the previous weekly with its lesson; one deep treatment, drawn from the week's events, covering a mechanism's origin, transmission, a historical parallel with its period and source, and what would refute it; the coming week's scheduled releases and scheduled decisions of named bodies, from the calendar in 9.8, or a statement that the calendar could not be retrieved; the explanation gaps recorded during the week; a week-over-week comparison of the tape and its drivers; and the reader's unaided written account of the week's main market moves - every tape instrument whose absolute close-to-close change on any covered day exceeded its normal daily range (9.8) - and why they happened. The account is written by the reader without reference to the week's artifacts. The account is required; a run without it does not complete (9.7). It addresses every tape instrument whose absolute close-to-close change on any covered day exceeded its normal daily range (9.8), and its score is the number of those instruments addressed divided by the number that moved; it also names the mechanism for at least one item in each non-market domain that cleared the bar, and unread bar items are listed separately. Any missing link is recorded as an explanation gap record, and the account is followed by the reader's statement of what observation would change their mind. The weekly moved test applies the daily normal range of 9.8 to each covered day's close-to-close change; the week-over-week change is shown for context and does not replace the moved test.

FR-13. The monthly artifact shall contain a regime check of policy stance, inflation, growth and credit against the previous month; the trend view of FR-9; a month-over-month comparison of the tape and its main drivers; learning progress including concepts demonstrated, retries still open and deferred concepts re-offered this month; claims due next month and what would settle them; the proxy table of FR-26; the mechanism-to-index transmission map required by FR-26; the practice-exposure figure of FR-26; the reader's model revision, which the reader writes and the system stores as a record. The model revision is required; a run without it does not complete (9.7).

FR-14. The quarterly artifact shall contain per-band calibration; every claim resolved in the quarter with its lesson; a judgement audit classifying each claim by whether its recorded reasoning was adequate - adequate when it states a falsifier consistent with the proposition and names a channel - and whether the outcome paid; spine progress showing which concepts are demonstrated, which are re-checked this quarter and which retries remain open; the subscription review required by C-10; a bias note, reported only when at least ten claims were resolved in the quarter and otherwise stating that the sample is too small, where overconfidence means an above-80-per-cent band hit rate below 70 per cent and one-sidedness means every claim in the quarter shares a direction; a note of how many claims were recorded and that they were self-selected; and the expectation comparison required by A.5.

FR-15. The yearly artifact shall contain a framework diff against the previous year's framework; an annual calibration review comparing the main beliefs - the system expectations and the reader's claims recorded during the year - with the outcomes; a statement that the spine is unchanged; and a letter to self setting the next year's focus. The yearly review records a new framework version stating what changed. The letter is required; a run without it does not complete (9.7).

**Learning**

FR-16. Each selected item shall ask the reader for a written explanation in English or Chinese before the system's explanation of that item is shown; the system's explanation is revealed after the attempt, and the two are compared. It counts as successful when it names the channel, at least one reacting actor, and remains consistent with observed prices - no recorded price move in the item's period contradicts the stated direction. It counts as complete when it names the channel and at least one reacting actor; the direction of each stated link is checked, and a missing or incorrect direction is recorded, but does not by itself make the explanation incomplete; the check is made only against that item's chain. The two verdicts relate as follows: a successful explanation is also complete, and only successful explanations count toward demonstration; a complete but inconsistent explanation is recorded as contradicted and earns no credit. A missing link is recorded as an explanation gap record. A correction by the reader is evidence of progress and does not demonstrate the concept. An item not attempted is marked unread, its explanation stays withheld, and the weekly account records it as a gap. The system shall identify missing or incorrect links, and a gap is recorded by quoting the reader's words.

FR-17. An incomplete explanation triggers a simpler re-teach and a retry spaced at two days, one week and one month; after the last attempt the concept waits until it recurs naturally. A retry after an incomplete explanation exists only for an admitted concept; an incomplete explanation of an unadmitted concept records the gap and queues no retry until the concept is admitted. The one exception is a failed prior-knowledge test, which schedules its retry under FR-20 for the pending next concept even though that concept is not yet admitted.

FR-18. The spine is the ordered set in 9.8. A concept is admitted only after its prerequisites are introduced and demonstrated, except that when an urgent event - a high-impact scheduled release, a policy surprise or a large market move as FR-24 defines them - requires a concept not yet admitted, that concept shall be admitted immediately, waiving the prerequisite rule for that concept, with the skipped prerequisite recorded as pending and the week's allowance consumed, so that further new admissions pause until the allowance resets; an already-introduced concept may be attached to any item at any time. At most one genuinely new concept is admitted per week; concepts admitted by diagnostic or prior-knowledge test do not consume the allowance.

FR-19. A concept is demonstrated after two successful explanations on separate days, or through a prior-knowledge test, or through the first-run diagnostic. Every demonstrated concept is re-checked once at the next quarterly review; the quarterly re-check result records the demonstration route and whether that route gates the unlocking of the next concept. A failed re-check reopens the concept on every route and schedules a retry without revoking demonstrated dependants; because a reopened concept no longer counts as demonstrated, a concept that depends on it cannot be admitted by the ordinary route until it is demonstrated again; an urgent event may still admit it under FR-18, with the prerequisite recorded pending. An item whose channel concept is beyond the admitted spine position may be selected and explained; a successful explanation of an unadmitted concept is recorded as pending admission and demonstrates the concept only once it is admitted.

FR-20. The first run, and any run after an absence of more than thirty days, shall offer an adaptive diagnostic covering the first six mechanisms; it stops when each tested concept has two correct answers or one wrong answer. A repeat diagnostic re-places the reader and admits no concepts; re-placement changes only where the spine starts, and concepts already demonstrated remain demonstrated without reopening prior retries. A prior-knowledge claim may concern only the next concept in the spine and is graded against that concept's statement in 9.9; it is tested once; a pass demonstrates the concept without further explanations, and a failed test schedules a retry and does not demonstrate it. A failed prior-knowledge test schedules the same two-day, one-week and one-month retry as FR-17 for the pending next concept even though that concept is not yet admitted. The first-run diagnostic is short, consists of written questions, places the reader on the spine, and the first daily artifact starts from that placement and uses only concepts that have been admitted. A run after an absence of more than thirty days offers the same short written diagnostic before the spine resumes, and no concept is admitted or attached to an item in that run before the diagnostic has re-placed the reader.

**Practice**

FR-21. A claim is accepted when it states the proposition, a settling source that can be consulted without breaking access terms, the resolution time, the confidence, the reader's reasoning written at claim time, and a falsifier. The confidence is a probability from 0 to 0.95 inclusive; it is stored as that probability and rendered in artifacts as a whole per cent. A claim whose outcome is already announced, or whose stated probability exceeds ninety-five per cent, is refused. A claim concerns a public event that a stated source can settle - a data release, a policy decision, a market level or a company result. Incomplete claims are drafts and are not scored. Where no scored claim is intended, the system shall, when the reader offers one, record an unscored reasoning entry - a view and the reasoning behind it - clearly distinguished from a scored forecast and never counted in calibration. Before resolution a claim may be superseded; the original remains and only the latest version is scored. Contradictory claims may coexist, are scored separately and are surfaced at the next weekly or quarterly review.

FR-22. Due claims are settled automatically at the start of every run against the named source, with the evidence retained. A revised figure settles on the revised figure, and the revision and the version used are recorded as an amendment; a post-settlement revision re-settles the claim against the revised figure, with the original kept as an amendment record. An unavailable source voids the claim under the thirty-day rule, and so is a source that published but whose figure cannot be read; ambiguity or conflicting sources are recorded as an open outcome with a stated reason, excluded from calibration until resolved and never resolved silently; a source that has not published within thirty days voids the claim, which is recorded as void and excluded from calibration. The reader may dispute with evidence; the claim is re-settled if the source confirms, otherwise voided after thirty days. A dispute is recorded with its own kept record, marks the claim disputed and excludes it from calibration until it is resolved. A source that publishes after the void does not reopen the claim; a new claim may be recorded. An open outcome not resolved within thirty days of the run in which it was opened is voided, and the reason is recorded. A settled claim's source is read again only when a revision is reported by the source or by the reader.

FR-23. Calibration is reported per band - below 60, 60 to 80, and above 80 per cent - with the count and hit rate for each band and a proper scoring rule. Each claim's outcome is recorded at settlement; the band report appears quarterly and includes every band, including bands that hold few claims.

FR-24. A rehearsal is offered when a scheduled release is high-impact under the rule in 9.8, when a policy surprise occurs, or when any of the eight equity indices in 9.8 makes a close-to-close move of at least two standard deviations, measured over that index's daily changes in the preceding sixty trading days. It presents the situation, the information available at the time, and a forced choice, and proceeds only if the reader accepts; the answer becomes a claim if it satisfies FR-21 and is otherwise recorded as a rehearsal.

FR-25. At settlement the system drafts a short post-mortem for every claim settled in the period and the reader adds a lesson in their own words; an empty lesson is permitted and flagged, and the system never writes it.

FR-26. The system proposes five to seven public indices as a proxy for exposure at the first run; the reader confirms or adjusts; the set is reviewed monthly. Exposure means the markets this set covers; practice exposure is measured by explained items read and explanations attempted, never by money. The proposed set shall span both global and China markets, and the system shall explain how each spine mechanism transmits into each index. A monthly table states what moved, the driver, and how it transmitted into each index.

**Records and outputs**

FR-27. Records comprise events, observations, policy decisions, expectations, unscored entries, explained items and their gaps, claims, retries, concepts, rehearsals, model revisions, framework versions and proxy baskets. Longer cadences derive their content from these records, from forward-looking public data and from public historical material, all cited and dated as read, and not from re-collected data or from previously rendered artifacts. A written explanation or claim shall not be edited; a correction is a new record referring to the original, shown inline with a link to the original and a note of what was wrong; an item found wrong after publication is corrected in the next artifact and the earlier page is left unchanged; a revised observation is recorded as a new observation, and earlier linked records are not edited.

FR-28. Each completed cadence writes a dated, self-contained artifact, except a cadence with nothing due, and no cadence pads its content to appear complete; each cadence has its own archive reachable by date, opening on the most recent daily.

FR-29. News sections use their source language, analysis and reviews are written in English, and claims and lessons are the reader's own words in either language.

FR-30. When evidence is missing, insufficient or ambiguous, the item is held out and the gap stated; the system shall not fill, estimate or substitute for the missing evidence. The system never presents an empty result as complete; an item stays held out until its evidence arrives or the run's period closes; if the evidence has not arrived by then the item is marked unavailable, the run completes, and the gap is stated; a run interrupted before completion does not advance the marker either, and records already written stand. A run that collected, explained or settled nothing shall state that plainly.

FR-31. On a day when no item clears the bar, the artifact reports the tape and states that nothing did; it does not lower the bar, carry items forward or fill the artifact.

FR-32. Coverage is the seven domains in 9.8, fixed for this revision; adding a domain is a scope change that requires a design revision.

FR-33. Catch-up covers the time since the last completion - on a first run, from the start of the cadence's current calendar unit - capped at 72 hours for the daily, four weeks for the weekly, three months for the monthly, two quarters for the quarterly and two years for the yearly; beyond the cap the uncovered period is stated, and a run that reaches the cap completes, advances its completion marker to the covered end, and records the uncovered period as a stated gap.

FR-34. A cadence begins when the reader asks for it rather than on a fixed schedule; the daily run is typically taken before the working day begins. A cadence is due when its current calendar unit has no completed run: for the daily the calendar day, for the weekly the ISO week (Monday 00:00 to the next Monday 00:00), for the monthly the calendar month, for the quarterly the calendar quarter (starting 1 January, 1 April, 1 July or 1 October), and for the yearly the calendar year; the current unit is the one containing the run date, and every unit boundary is midnight in the declared time zone. On opening, the system states which cadences are due; nothing is pushed. A cadence runs only when the reader asks for it; when the reader asks for several cadences they run daily, weekly, monthly, quarterly, yearly, in one session, and any cadence the reader did not ask for remains due.

FR-35. The reader may defer any concept except one that a pending concept depends on, recording a reason; a deferred concept is deprioritised, is not counted as demonstrated, and is re-offered at the next monthly cadence with the original reason shown. A concept that a pending concept depends on cannot be deferred: the prerequisite must be attempted first. If a dependent concept becomes pending after a deferral, the deferral is suspended and the prerequisite is re-offered at the next run. The reader may claim prior knowledge only as FR-20 allows.

FR-36. The system shall refuse personal financial data in structured form and in free text and request a rephrase, and shall refuse to recommend any action.

FR-37. Each item shall be marked as newly reported in the period or as a follow-up to an earlier item, so that recurrence and continuity are visible.

FR-38. Artifacts shall be structured comparably across periods: a cadence presents the same measures in the same order in successive runs.

FR-39. The system shall invite on the order of one or two claims a week, chosen by the reader, and shall not press for more in order to accelerate calibration.

FR-40. An unconfirmed or developing report shall be included only when labelled as unconfirmed or developing, with its source link, and shall never be phrased as settled fact.

FR-41. The spine is closed at twelve mechanisms; no mechanism is added or removed in this revision.

## 8. Non-functional requirements

NFR-1. Usability: a normal daily session, including the explanation, should take about ten minutes, as a target rather than a limit.

NFR-2. Reliability: the system fails closed; missing or ambiguous evidence yields a visible gap and an open item, and never a confident but unsupported statement.

NFR-3. Auditability: every recorded expectation is reconstructable together with the evidence that settled it and its correction records.

NFR-4. Privacy: in this revision the system does not need, request or store personal financial data, and refuses it when offered.

NFR-5. Safety: output is decision support only; uncertainty is stated, conflicting reports are shown side by side, and no language constitutes a recommendation.

NFR-6. Portability: the system is self-contained and requires no other system's components at run time, except the host agent harness, which is the environment rather than a dependency.

NFR-7. Localization: source-language news, English analysis, consistent arrangement across runs.

NFR-8. Accessibility: artifacts shall remain readable as structured text without requiring interactive behaviour, so that content stays usable when scripts are unavailable.

NFR-9. Maintainability: behaviour is defined by explicit, inspectable rules, so one rule can change without silently changing another.

NFR-10. Offline readability: every artifact is readable in full without network access or a running local service.

NFR-11. Durability: records survive replacement or update of the system, and every run finds the same records rather than creating a second archive.

NFR-12. Serialization: record-modifying runs do not interleave; a concurrent run is refused or deferred.

NFR-13. Retention: records and evidence are kept indefinitely by default; deletion requires explicit reader action.

NFR-14. Run duration: a run completes without reader involvement, within a few minutes for the daily.

NFR-15. Input handling: the scripts are local single-user tools. Caller-supplied values are treated as untrusted for coercion and diagnostics: exception-safe helpers replace unprintable or oversized values with bounded placeholders ([unprintable], [value of N chars]), and the scripts' own error messages and diagnostic labels are bounded; an operating-system error propagated from a filesystem call, or a returned lock diagnostic, can still carry the full path it was given; the test suite exercises hostile coercion and throwing getters on the documented APIs. Artifact content (headlines, explanations, deep-treatment and reader-written text) is carried as written and is not length-capped. Arbitrary hostile code - proxies, patched built-ins, or a throwing getter on a path that reads a caller object directly - is outside the threat model; such a getter can propagate its own error. Records and artifacts are plain JSON/text and are never executed.

## 9. Conceptual design and behavior

### 9.1 Five cadences

| Cadence | Question | Teaches |
|---|---|---|
| Daily | What changed, and through which mechanism? | Vocabulary and event-to-cause reasoning |
| Weekly | What was the story of the period? | Narrative, pattern and payoff |
| Monthly | Is the regime shifting? | Revision of the reader's model |
| Quarterly | What did I believe, and was I right? | Judgement audit |
| Yearly | What changed in how I think? | Compounding understanding |

### 9.2 A day

The artifact is prepared first: items are collected and selected, their explanations are held back, and the due retries and rehearsal prompts are listed. The reader then reads the item and writes an explanation before the system's explanation is shown; the comparison, the verdict, any claim and the reader's corrections happen in the same sitting and in conversation, and the system writes the records. Settlement happens at the start of the run. A sitting that stops part-way marks explained items as read and leaves the rest unread.

### 9.3 Learning loop

Concepts follow the spine order and enter when an item needs them, after their prerequisites are demonstrated. Every selected item requires the reader's written explanation before the system's explanation is shown; a missing link is recorded; an incomplete answer is re-taught and retried on the spaced schedule. A correction by the reader counts as progress but not as demonstration. Demonstration is two successes on separate days, or a prior-knowledge pass, or a diagnostic pass, and each demonstrated concept is re-checked at the next quarterly review.

### 9.4 Practice loop

Claims are the centre of practice: proposition, consultable source, resolution time, confidence, reasoning and falsifier. Settlement is automatic and audited against retained evidence; revisions, ambiguity, voiding and disputes follow FR-22. Post-mortems are drafted at settlement and the reader writes the lesson. Rehearsals end in a claim or in a record without one. The proxy set stands in for exposure and is reported monthly.

### 9.5 Records and outputs

A run's period runs from the previous completion marker, or from the point where an interrupted run stopped, to the run's end; a first run, having no previous completion marker, begins at the start of the cadence's current calendar unit. A catch-up cap truncates the window from its start, keeping the most recent part. The completion marker advances only when a run completes. Records are the durable memory and the only input to longer cadences, except forward-looking public data and public historical material, both cited and dated as read. Rendered artifacts are outputs. A correction never overwrites a record.

### 9.6 Triggers and boundaries

Each cadence has a completion marker and the catch-up windows of FR-33. Cadences begin when the reader asks, and the system reports due cadences on opening; only the cadence or cadences the reader asks for run.

### 9.7 Edge behavior

- Missing evidence: item held out, gap stated.
- Ambiguous settlement: claim open, excluded from calibration.
- Incomplete explanation: re-teach and retry.
- Unread items: remain unread; the weekly account records the gap.
- Partly read: an item read but not explained is recorded as read-unexplained; an abandoned explanation attempt is recorded the same way, and both count as gaps.
- Conflicting sources: both shown.
- Market-data conflict: a named primary series (9.8) supplies an instrument's value; when two public readings for an instrument differ in a way that could change whether it crossed its normal range, both readings are shown side by side with their sources and as-of times, and the row or item is marked ambiguous and held out from selection until the conflict is resolved; otherwise the other reading is recorded as corroboration.
- Personal data offered: refused with a request to rephrase.
- Nothing due for a cadence: nothing rendered. A held-out item is recorded as unavailable when its period closes.
- Future completion marker: a completion marker later than the run date leaves the cadence not due.
- Interrupted run: completion marker does not advance.
- Reader-written input missing or declined: a cadence whose required reader-written text is not provided does not complete; its completion marker does not advance, no artifact is rendered, no record states that the reader wrote text that was not written, and an open gap record records the missing input; the cadence remains due until the reader supplies the text.

### 9.8 Fixed parameters

| Parameter | Value |
|---|---|
| Tape | S&P 500, Nasdaq 100, STOXX 600, Nikkei 225, Hang Seng, CSI 300, Shanghai Composite, Shenzhen Component; 10-year yields for the United States, China and Germany; Fed funds target upper bound, ECB deposit rate, PBoC seven-day reverse repo; US dollar index, USD/JPY, USD/CNH; Brent, gold, copper |
| Domains | Global macro and policy; China macro and policy; global markets; China markets; corporate and earnings; industry and technology; geopolitics and trade |
| Spine | Policy rates and money; inflation; growth; credit; currency; asset prices; fiscal policy; trade and supply chains; earnings and valuation; China credit and property; liquidity and positioning; commodity supply shocks |
| Confidence bands | Below 60%; 60-80%; above 80% |
| Retry spacing | Two days, one week, one month |
| Large move | 2 standard deviations of daily changes over 60 trading days |
| Normal range | Width of the middle 50 per cent of the preceding 60 daily close-to-close changes, in the instrument's native unit |
| Normal-range series | The quote and the normal-range bar for an instrument come from one named public series; the series, and the bar's source and as-of time, are recorded with the selection and shown with the figure. For commodity tape instruments (Brent, gold, copper) the named series identifies the specific contract or is a documented roll-adjusted continuous series with documented roll dates, and the quote, prior close, bar and normal range are like-for-like on the same contract. |
| Prior close | The previous trading day's close from the same named series as the quote; shown with its own source and as-of time. For commodity tape instruments the previous close is from the same contract; a contract roll between bars is not a close-to-close change and never marks a row moved or qualifies an item or rehearsal. |
| Normal-range ratio | The change from the prior close divided by the normal range; shown with the moved flag. |
| Range position | An instrument's position within its stated range (60-day low to high; 52-week where available) with the range's source and as-of; a range context states a numeric level within a 60-day or 52-week range; a policy rate states the level and the date of the last change (a real YYYY-MM-DD date), and the stated policy-rate level must contain a digit (for example 4.50 per cent): the renderer refuses a digit-less level such as two per cent, and the gate requires a digit somewhere in the context head. The renderer and the gate enforce the policy-rate head rules (at least a label and a level, no placeholder token, no leading dash, no dash token adjacent to a digit, no em or en dash glued to a digit, no dash-containing token directly adjacent to the digit-bearing level token - US 10-year yield 4.50 stays allowed, while 10-year 4.50 and Fed-funds 4.50 are refused - not a bare 9.8 tape instrument). |
| Conflicting market-data quotes | A named primary series (Normal-range series) supplies an instrument's value; when two public readings for an instrument differ in a way that could change whether it crossed its normal range, both readings are shown side by side with their sources and as-of times, and the row or item is marked ambiguous and held out from selection until the conflict is resolved; otherwise the other reading is recorded as corroboration. |
| Comparable base rate | The same series under the same regime label, preceding 10 years |
| Regime labels | Per series: easing, neutral or tightening, assigned monthly from recorded policy-rate decisions of the series' home currency area; Hong Kong series take the China label; a series has shifted when its label differs from the previous month's; the observed move is the latest complete month's change - USD series use the Fed funds target, EUR the ECB deposit rate, CNY the PBoC seven-day reverse repo, JPY the BoJ policy rate; commodity series use the USD label. Tightening if the rate was raised, easing if cut, neutral otherwise; a month without a decision inherits the previous label. Guidance language is not used. |
| Market measure | A tape instrument in 9.8 or a proxy index in FR-26 |
| Market domains | Global markets and China markets; all other domains are non-market |
| Base-rate outcome | The frequency of the series moving in the same direction over the same horizon under that regime label |
| Scoring rules | Brier score or logarithmic score, stated per report |
| Policy path | The dated sequence of policy-rate decisions recorded as observations |
| High-impact release | A release the calendar lists as high impact; where a calendar publishes no ratings, central-bank rate decisions and the GDP, CPI and payrolls releases |
| Run | One execution of one cadence |
| System expectation | A stated expectation formed by the system from recorded observations, with basis and as-of time |
| Impact rating | The rating published by the calendar in D-4; where none is published the release carries none |
| Claim voiding | 30 days past resolution |
| Dispute timeout | 30 days after raised |
| Diagnostic repeat | After 30 days' absence |
| Catch-up caps | Daily 72 hours; weekly 4 weeks; monthly 3 months; quarterly 2 quarters; yearly 2 years |
| Calendar units | In the declared time zone: the day is 00:00 to the next 00:00; the week is the ISO week, Monday 00:00 to the next Monday 00:00; the month is the 1st to the next 1st; the quarter starts 1 January, 1 April, 1 July or 1 October; the year is 1 January to the next 1 January; a cadence's current unit is the one containing the run date. |
| Policy surprise | A decision or official communication differing from the published consensus, or from the last stated guidance where none exists |
| Calendar | Federal Reserve, US Bureau of Labor Statistics, ECB, Eurostat, PBoC, NBS of China, Bank of Japan |

The spine is a closed list of twelve mechanisms; nothing adds to it, and Recent means latest publication time.

### 9.9 Spine statements and prerequisites

| Order | Mechanism | Statement | Prerequisites |
|---|---|---|---|
| 1 | Policy rates and money | The central-bank policy rate and liquidity set the risk-free rate and money conditions. | none |
| 2 | Inflation | The change in the price level, driven by demand, supply and expectations. | 1 |
| 3 | Growth | Output and activity, in real terms, relative to potential. | 1, 2 |
| 4 | Credit | Bank and bond financing conditions, spreads and default risk. | 1, 3 |
| 5 | Currency | The exchange rate as the relative price of two monies. | 1, 4 |
| 6 | Asset prices | Expected cash flows discounted at risk-adjusted rates. | 1, 2, 3, 4, 5 |
| 7 | Fiscal policy | Government spending, taxation and debt issuance. | 1, 3 |
| 8 | Trade and supply chains | Tariffs, export controls, logistics and sourcing shifts. | 2, 3, 5 |
| 9 | Earnings and valuation | Margins, earnings revisions and the equity risk premium. | 6 |
| 10 | China credit and property | Property, local-government finance and the credit impulse. | 4, 7 |
| 11 | Liquidity and positioning | Flows, leverage and crowding that amplify moves. | 6 |
| 12 | Commodity supply shocks | Inventories, supply disruptions and their price effects. | 2, 8 |


### 9.10 Record types, states and content contract

| Record | States | Terminal when |
|---|---|---|
| Item | unread, read-unexplained, explained, held out | explained, or the period closes |
| Claim | draft, active, superseded, open outcome, settled, voided, disputed | settled, voided, or dispute resolved |
| Retry | queued, attempted, closed | concept demonstrated or natural recurrence |
| Concept | admitted, demonstrated, deferred | demonstrated, or deferred and re-offered monthly |
| Rehearsal | offered, answered, declined | answered or declined |
| Model revision | written | stored at the monthly run |
| Framework version | written | stored at the yearly run |
| Gap record | open, closed by explanation or correction | closed |

Clarifications: the reader may decline a rehearsal, and a declined rehearsal is recorded as a gap; where a source gives no as-of time its publication time is used; at most two claims are accepted per week; the repeat diagnostic is offered before the spine resumes; a due cadence runs when the reader opens a session and asks for it, and nothing runs unattended; a claim is settled when a readable named source publishes the outcome within thirty days, and voided when no such source has published by then; a source that becomes unreadable before settlement keeps the claim active until the thirty-day void, and a source that has published but whose figure cannot be read is treated the same way; a source that has not published by the thirty-day mark voids the claim then, and a source that publishes after the void does not reopen the claim (a new claim may be recorded); if the source revises the figure after settlement, the claim is re-settled against the revised figure and the original settlement is kept as an amendment record; a run completes with the holdout recorded: the gap is recorded and the artifact states the holdout, and a holdout never blocks completion; a market is closed when it has no quote at run time and its schedule says it is closed, and otherwise a missing quote is a retrieval failure shown as unavailable. A market run completes when its record and artifact are rendered, and the explanation phase is tracked separately, so a missed sitting is a learning gap rather than an incomplete run. A market run that fails part-way resumes at its last completed stage, and a run that cannot resume is marked failed and retried at the next cadence. An urgent event uses the rehearsal triggers of FR-24. Issuing-body scope is ordered global, regional, national, sector. The market summary's instrument set is the twenty instruments of the 9.8 tape.

Artifact content contract: the required sections of each artifact are exactly those listed in FR-11, FR-12, FR-13, FR-14 and FR-15, plus a corrections section whenever a correction is due; no other section is mandatory, and no required section may be omitted or renamed. Scope of domains and instruments is fixed for this revision by FR-25 and 9.8.

## 10. Constraints

C-1. Single Reader; no multi-user behaviour.

C-2. Free public sources are the default; a paid source is added only when a named requirement cannot otherwise be met.

C-3. News sections follow their source language; global-in-English and China-in-Chinese describe the expected norm, not a rule that overrides the source; analysis is written in English.

C-4. Self-contained, apart from the host agent harness named in C-7.

C-5. Third-party components may be reused rather than reimplemented, subject to compatible licensing and attribution.

C-6. No personal financial data in this revision, and no advice.

C-7. The system runs within an agent harness that can fetch public sources and reason over them.

C-8. When requirements conflict, precedence is authenticity over completeness, understanding over coverage, the reader's reasoning over the system's confidence, and refusing personal data over convenience.

C-9. Where free sources cannot supply consensus expectations or deep China macro history, paid public-data sources are permitted, because analyses depending on them would otherwise be incomplete; a source the system cannot read is still listed as inaccessible for settlement purposes; institutional transcripts are used only where publicly available, and no paid transcript subscription is required. If a paid subscription lapses, the source is treated as unavailable and affected analyses state the gap; past settlements are not reopened.

C-10. Paid data is budgeted: each subscription closes a named requirement, spend is reviewed quarterly, and the working ceiling is in the low tens of US dollars per month.

C-11. A desktop browser is the primary reading environment; phone is secondary; artifacts remain usable offline.

C-12. One declared time zone is fixed for the records and is not changed by travel.

C-13. Artifacts and records remain local; the system never publishes, shares or uploads them.

## 11. Assumptions

A-1. The Reader has network access to public sources.

A-2. Public sources remain accessible and broadly predictable in schedule.

A-3. The Reader can commit about ten minutes a day and longer sessions at longer cadences.

A-4. The Reader reads English and Chinese.

A-5. Official statistics usually publish on schedule; delays and revisions are edge cases.

## 12. Conceptual dependencies

D-1. Public market data: the tape in 9.8, every index in the proxy set of FR-26, and the instrument series used for base rates under FR-9 - indices, rates, currencies and commodities.

D-2. Public news and official publications, including policy statements and statistical releases.

D-3. An agent harness that can retrieve public sources and reason over them.

D-4. Public release calendars of the bodies listed in 9.8, including scheduled releases; impact ratings are used where a calendar publishes them, and the rule in 9.8 applies where it does not.

D-5. Consensus expectations where a named calendar or public source publishes them; the calendars named in D-4 supply the scheduled releases, their impact ratings and, where they publish them, consensus expectations for the coming release.

## 13. Applicable public regulations, standards, and similar normative references

None identified for the system as designed. It produces informational analysis for a single individual, provides no regulated financial advice, executes no transactions and processes no personal financial data.

This finding is conditional: if the scope later extends to publishing for others, personalized recommendations, or holding personal financial data, the applicable rules must be identified before such a change.

## 14. Privacy and safety considerations for a public repository

P-1. The design contains no personal data, credentials, internal addresses or organization-specific details; examples are generic.

P-2. Personal financial data is excluded, and refusal is a requirement rather than a matter of discipline.

P-3. Claims concern public events, so the practice record contains no personal financial data and may be shared by the reader; the system never publishes it (C-13).

P-4. Evidence retained for settlement is public source material.

P-5. If a later revision admits optional holdings, the refusal path becomes consent-based access, and the privacy, audit and advice boundaries must be redesigned first.

S-1. Outputs are decision support and should be read as such.

S-2. Uncertainty is visible: expectations are labelled and confidence is stated.

S-3. No figure appears without a source and an as-of time; missing data is marked missing.

S-4. Conflicting reports are shown side by side rather than resolved silently.

## 15. Open questions

1. Should a later revision optionally accept holdings so that practice is grounded in real positions, and what privacy, advice and calibration changes would that require?

## 16. Glossary

- **Adaptive diagnostic.** A short written test that stops when each tested concept has two correct answers or one wrong answer (FR-20).
- **Admitted.** A concept that has entered the spine and may be attached to items.
- **Artifact.** A rendered, dated output for one cadence; disposable, and never an input to any cadence.
- **As-of time.** The timestamp at which a quoted figure was valid, distinct from its publication time.
- **Base rate.** The observed frequency of a comparable outcome in earlier, similar conditions.
- **Brier score.** The mean squared difference between stated probabilities and outcomes; lower is better.
- **Cadence.** One of the five periodic runs.
- **Calendar source.** The public release calendar named in D-4 and listed in 9.8, which supplies scheduled releases and their impact ratings.
- **Calendar unit.** For a cadence, the calendar day, ISO week (Monday 00:00 to the next Monday 00:00), calendar month, calendar quarter (starting 1 January, 1 April, 1 July or 1 October) or calendar year, in the declared time zone, containing the run date.
- **Calibration.** The correspondence between stated confidence and observed hit rate.
- **Channel.** The transmission path through which a change reaches prices, costs or activity.
- **Claim.** A recorded forecast about a public event, with source, resolution time, confidence, reasoning and falsifier.
- **Completion marker.** The record of the last completed run of a cadence, from which the next run's window starts.
- **Concept spine.** The ordered mechanisms of 9.8, with prerequisites.
- **Confidence band.** A range of stated probabilities within which forecasts are grouped for calibration reporting, as listed in 9.8.
- **Correction record.** A new record referring to an original rather than editing it.
- **Deferred.** A concept set aside with a reason, re-offered monthly.
- **Demonstrated.** A concept passed twice on separate days, or by prior-knowledge test, or by diagnostic.
- **Driver.** A mechanism in the spine whose change moves the proxy set.
- **Due.** A cadence is due when its current calendar unit has no completed run, as FR-34 defines.
- **Evidence snapshot.** Retained public source material used to settle a claim.
- **Expected decision.** A scheduled decision by a named body, drawn from the calendar in D-4.
- **Explain-back.** The reader's short written explanation of a mechanism, compared by the system with the stated mechanism.
- **Explanation gap.** A concept or link the reader's explanation failed to name, recorded for the weekly review.
- **Exposure.** The markets covered by the proxy set, never the reader's holdings.
- **Falsifier.** A stated observation that would show a claim to be wrong.
- **Framework.** The reader's working set of mechanisms and connections, compared yearly.
- **Hit rate.** The share of resolved claims in a band that proved correct.
- **Impact rating.** The rating published by the calendar in D-4; a release with no published rating carries none.
- **Informed expectation.** An expectation held by an identified public forecaster, with basis and as-of time.
- **Item.** A reported development with its explanation and provenance.
- **Reacting actor.** An actor named in a source as responding to the event the item reports.
- **Judgement audit.** The quarterly classification of each claim by whether its recorded reasoning was adequate and whether its outcome paid.
- **Log score.** The negative logarithm of the probability assigned to the outcome; lower is better.
- **Market measure.** A tape instrument in 9.8 or a proxy index in FR-26.
- **Mechanism.** The causal chain from an event through a channel to its effects.
- **Model.** The reader's written account of how the covered mechanisms relate.
- **Observation.** A dated market or statistical value from a named source.
- **Pending.** A concept is pending when it is next in the spine and not yet admitted.
- **Pending admission.** A successful explanation recorded for a concept that is not yet admitted; it demonstrates the concept once admitted and is not counted before then.
- **Unconfirmed report.** A reported development carried by one source and not yet corroborated by a second source or the primary source; it is labelled unconfirmed and is not explained.
- **Policy surprise.** A decision or communication materially different from what informed observers expected beforehand.
- **Post-mortem.** A review drafted at settlement to which the reader adds a lesson.
- **Public source.** A source that is publicly accessible without breaking access terms, or one the reader is licensed to consult and states that they consulted.
- **Proper scoring rule.** A rule under which stating one's true probability maximizes expected score.
- **Proxy basket.** A named public index or basket used to study transmission, not to represent holdings.
- **Reference context.** A market figure's prior close and change, normal-range ratio and moved flag, or range position, shown with the source and as-of of each input.
- **Regime label.** Easing, neutral or tightening, assigned monthly by the rule in 9.8.
- **Regime.** Policy stance, inflation, growth and credit conditions tested monthly for change.
- **Rehearsal.** A simulated decision prompted by a qualifying event.
- **Retry.** A queued revisit of a concept whose explanation was incomplete (FR-17), whose prior-knowledge test failed (FR-20), or whose quarterly re-check failed (FR-19).
- **Review.** The next weekly or quarterly artifact that contains a review section.
- **Run.** One execution of one cadence.
- **Run's period.** For a cadence, the window from the last completion marker (or, on a first run, from the start of the cadence's current calendar unit, or from the point where an interrupted run stopped) to the run's own end, capped by FR-33.
- **Settlement.** Resolving a due claim against its named source.
- **Significance bar.** A market move beyond its normal range, a rule or budget change, or a dependency of another item.
- **System expectation.** A stated expectation formed by the system from recorded observations, with basis and as-of time.
- **Tape.** The market summary of the instruments in 9.8.
- **Transmission.** The process by which a change in one variable reaches another through the channel.
- **Concept.** A named mechanism in the spine with its statement and prerequisites; the unit of learning.
- **Amendment record.** The record of a settlement changed by a source revision.
- **Practice exposure.** Explained items read plus explanations attempted in the period, never measured by money; the distinct tape instruments among the explained items are reported alongside as a component, not as a replacement.

## Appendix A. Parameters and thresholds (normative)

This appendix carries the operational parameters and data-source decisions this design needs. It is part of the design and is normative; it stands on its own and refers to no outside document.

### A.1 Terms and actors

- A run is one execution of one cadence, from start to its completion marker.
- An item is one qualifying development, assigned to exactly one of the seven domains.
- A source class is primary (an official release or issuer), secondary (news reporting) or market data (a quote).
- A system expectation is formed only from recorded observations and the calendar, and only where a published consensus exists (A.5); it names its basis and as-of time and is recorded before the event.

### A.2 Data source per need

| Need | Source class | Availability |
|---|---|---|
| Tape | market data, public endpoints | delayed or near-real-time; no exchange licence |
| Base rate and trend series | recorded observations built from the public market data of D-1; historical backfill from the same public series | internal records, recorded from D-1 |
| Proxy indices | public index providers | as tape |
| Release calendar | the bodies named in 9.8 | published schedules; impact ratings only where a calendar publishes them, otherwise the rule in 9.8 applies |
| Consensus expectations | public providers, or paid providers where C-9 permits | optional; none recorded where no consensus is published |
| Macro series (inflation, growth, credit) | official releases of the bodies in 9.8, plus paid providers where C-9 permits | free headline series; paid for depth |
| Transcripts | public providers, where published | optional; no paid subscription |
| Flows and positioning | secondary reporting, where published | optional; no dedicated feed |
| News and official publications | public reporting and the issuers' own publications | free; fetch-dependent |
| Market schedule | public exchange calendars | free |

### A.3 Thresholds and sampling

- Large move: at least two standard deviations of close-to-close daily changes over the preceding sixty trading sessions.
- Normal range: the width of the middle 50 per cent of the preceding sixty daily close-to-close changes, in the instrument's native unit; the qualification test is an absolute change exceeding that width. The quote and the bar come from the same named series.
- Base rate: one-month horizon, same direction as the observed move, computed only with at least twenty-four monthly observations under the same regime label.
- Regime labels: per series, from recorded policy-rate decisions of its home currency area (USD: Fed funds; EUR: ECB deposit; CNY: PBoC reverse repo; JPY: BoJ policy rate; commodities: USD). Tightening if the rate was raised, easing if cut, neutral otherwise; a month without a decision inherits the prior label; guidance language is not used.
- Resolution time: the moment by which a claim's settling source is expected to publish, named when the claim is accepted.
- Policy surprise is defined in 9.8: a decision or official communication differing from the published consensus, or from the last stated guidance where none exists.
- Publication time: the timestamp the source gives the item, or the fetch time where it gives none.
- Bias note: reported only with at least ten resolved claims in the quarter; otherwise the report states that the sample is too small.
- Sample minima: ten resolved claims for the bias note and twenty-four monthly observations for a base rate; below a minimum the affected report states that the sample is insufficient.
- Calibration: bands below 60, 60 to 80, above 80 per cent; counts and hit rates per band; Brier score as the primary proper score, log score optional; no other scoring rule is used.
- Retry spacing: two days, one week, one month, then natural recurrence.
- Void and dispute: thirty days past resolution, and thirty days after a dispute is raised.
- Catch-up caps: 72 hours daily, four weeks weekly, three months monthly, two quarters quarterly, two years yearly.
- Diagnostic: first six mechanisms; stops at two correct or one wrong per concept; repeated after an absence of more than thirty days.
- Held-out item: ends when the evidence arrives or the run's period closes.
- Selection is defined in FR-2.

### A.4 Series per domain

- Global markets: S&P 500, Nasdaq 100, STOXX 600, Nikkei 225, US 10-year yield, US dollar index, Brent, gold, copper, German 10-year yield, USD/JPY.
- China markets: CSI 300, Shanghai Composite, Shenzhen Component, Hang Seng, China 10-year yield, USD/CNH.
- Non-market domains - global macro and policy, China macro and policy, corporate and earnings, industry and technology, geopolitics and trade - use the monthly count of items that cleared the bar in that domain as their series.

### A.5 Expectations

- An informed expectation is recorded only where a named public forecaster states it; the record carries the holder, its basis, its as-of time and the time it was recorded.
- A system expectation is recorded only where a scheduled release has a published consensus; otherwise none is recorded.
- Expected decisions are scheduled decisions listed in the calendar; where a decision is not listed, no expectation is recorded for it.
- Neither informed nor system expectations are scored: only the reader's claims enter calibration. The quarterly review compares both kinds with outcomes to assess the model rather than the forecaster.
- Where no expectation exists, the artifact states that none was recorded.

### A.6 Dispute standard

- The reader supplies a public source; a claim is re-settled only if the named source confirms the reader's figure; otherwise it is voided after the thirty-day period of FR-22 and the dispute record is kept.

### A.7 Residual open question

- Optional holdings in a later revision, with the privacy and advice redesign that P-5 requires.

### A.8 Resolved defaults

- Coverage: the daily artifact carries at most five items; the weekly account covers every bar item of the week; the monthly and quarterly artifacts aggregate and never re-list daily items; no cadence repeats another's content.
- Nothing due means every cadence has a completed run in its current calendar unit. A cadence's current calendar unit is the calendar day, the ISO week (Monday 00:00 to the next Monday 00:00), the calendar month, the calendar quarter or the calendar year containing the run date, with every boundary at midnight in the declared time zone; a cadence with no completed run in that unit is due.
- Retention: records stay on the reader's device indefinitely; nothing is stored off-device; personal financial data is excluded; deleting a rendered artifact does not delete records.
- Cost: free sources are tried first; paid sources only where C-9 permits; the quarterly budget review decides renewals; a lapse is handled as in A.2.
- Calibration: bands and minima are those of A.3; disputed claims are excluded until resolved; samples below the minimum are reported as insufficient.
- Claims: at most two per week; supersession only before the outcome is publicly known; void and dispute rules follow FR-22 and A.6.
- Learning: retry spacing, diagnostic stops and deferral follow FR-18, FR-19 and FR-35.
- Return: no alerts, no streaming and no push; the reasons to return are the morning habit and the learning loop, and the weekly account supplies the progress the habit needs.
- Times: the declared time zone is Asia/Shanghai; records and artifact headers use it, and every figure also carries its source's as-of time converted into it.
- Domains: assignment follows FR-2 and the clarification in 9.10.

