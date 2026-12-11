# Market Desk — Practice Loop

This document is the human-readable practice-loop contract of the Market Desk. It states the behaviour of design FR-21 to FR-25 and FR-39 over claims about public events, and the single machine-readable copy of the rules is `scripts/lib/practice.mjs` with the calibration rules in `scripts/lib/calibration.mjs`. It also states the public-evidence and private-record rules of P-4 and P-3. Every rule below is normative and is checked against the design; a rule changed here without a design revision is a defect.

## Claim fields

Every claim states six fields before it is accepted: the proposition, the settling source, the resolution time, the confidence, the reader's reasoning and a falsifier (FR-21).

The proposition is the stated outcome, and the falsifier is the observation that would refute it.

The settling source is a named public source that can be consulted without breaking its access terms (FR-21).

The resolution time is the moment by which that source is expected to publish the outcome (A.3).

The confidence is the stated probability of the proposition, stored canonically as a probability from 0 to 0.95 inclusive and rendered as a whole percent in artifacts (0.7 renders as 70 per cent) (FR-21, 9.8, S-2).

The reasoning is the reader's own written account at claim time, and it is recorded before the outcome is known (FR-21).

A claim concerns a public event that a stated source can settle: a data release, a policy decision, a market level or a company result (FR-21).

Each claim carries an optional direction and an optional subject, so that contradictory claims on one public event can be paired.

## Acceptance and refusal

An already announced outcome is refused (FR-21).

A stated probability above 95 per cent is refused, a confidence of exactly 95 per cent is accepted, and a confidence of zero is accepted as a stated probability (FR-21, 9.8).

An incomplete claim is a draft and is not scored (FR-21).

A draft is not counted in calibration.

A settling source that cannot be consulted without breaking its access terms is refused (FR-21).

At most two claims are accepted per week (FR-21, 9.10).

Where no scored claim is intended and the reader offers one, the system records an unscored reasoning entry (FR-21).

A reasoning entry records an unscored view and the reasoning behind it (FR-21).

A reasoning entry is never counted in calibration (FR-21), and it is clearly distinguished from a scored forecast.

Before resolution a claim may be superseded, and the original remains (FR-21).

Only the latest version is scored.

Contradictory claims coexist, are scored separately and are surfaced at the next weekly or quarterly review (FR-21).

## Settlement and revision

At the start of every run, due claims are settled automatically against the named source, with the evidence retained (FR-22).

The run-start settlement also applies both thirty-day timeouts: an open outcome past its opened-at deadline and a dispute past its disputed-at deadline are voided with the stated reason kept (FR-22).

The evidence retained is public source material only (P-4).

A claim read before its resolution time is not due and stays active.

A revised figure settles on the revised figure, and the revision and the version used are recorded as an amendment (FR-22).

A revision figure is a scalar: a non-scalar revised figure is refused as `revision_not_scalar` and does not settle the claim (FR-22).

A post-settlement revision re-settles the claim against the revised figure, with the original settlement kept as an amendment record (FR-22).

A settled claim's source is read again only when a revision is reported by the source or by the reader (FR-22).

## Void and dispute

An unavailable source voids the claim under the thirty-day rule, and a source that published but whose figure cannot be read is unreadable and is voided at thirty days past resolution (FR-22).

A source that has not published within thirty days voids the claim (FR-22).

A source that publishes after the void does not reopen the claim (FR-22).

A new claim may be recorded for the same public event.

The reader may dispute a settlement with evidence, and the claim is re-settled only if the named source confirms the reader's figure (FR-22, A.6).

Otherwise the claim is voided thirty days after the dispute is raised (FR-22).

The dispute is recorded with its own kept record, the claim is marked disputed and it is excluded from calibration until the dispute is resolved (FR-22, A.6).

## Open outcomes

Ambiguity or conflicting sources are recorded as an open outcome with a stated reason (FR-22).

An open outcome is excluded from calibration until it is resolved (FR-22).

It is never resolved silently (FR-22).

An open outcome not resolved within thirty days of the run in which it was opened is voided, and the reason is recorded (FR-22).

An open outcome is resolved only by explicit confirmation, and a confirmed publication settles it.

## Rehearsal

A rehearsal is offered when a scheduled release is high-impact, when a policy surprise occurs, or when any of the eight equity indices makes a close-to-close move of at least two standard deviations measured over the preceding sixty trading days (FR-24).

The eight equity indices are the first eight tape instruments, and a move in a yield, a currency or a commodity does not trigger a rehearsal.

The rehearsal presents the situation, the information available at the time and a forced choice (FR-24).

It proceeds only if the reader accepts (FR-24).

The answer becomes a claim only when it satisfies FR-21, and otherwise it is recorded as a rehearsal (FR-24).

A rehearsal answer counts toward the two-claims-a-week limit, so it cannot bypass it (FR-21, FR-24).

A declined rehearsal is recorded as a rehearsal and as a 9.10 gap record in state open (FR-24, 9.10).

## Post-mortems

At settlement the system drafts a short post-mortem for every claim settled in the period (FR-25).

The reader adds a lesson in their own words (FR-25).

An empty lesson is permitted and flagged (FR-25).

The system never writes the lesson (FR-25).

## Calibration and scoring

Calibration is reported per band - below 60, 60 to 80 and above 80 per cent - with the count and hit rate for each band and a proper scoring rule (FR-23, 9.8).

The Brier score is the primary proper score, and the logarithmic score is optional.

The band report appears quarterly and includes every band, including bands that hold few claims (FR-23).

Each claim's outcome is recorded at settlement and it enters the band report exactly once.

Unresolved, voided and disputed claims are excluded from calibration (FR-23, A.3).

The judgement audit records whether the reasoning named a channel and whether the falsifier was consistent with the proposition; when the claim record carries no explicit flags for them, they are derived from the recorded reasoning and falsifier (FR-14).

## Bias note

The bias note is reported only with at least ten resolved claims in the quarter (FR-14, A.3).

Below that minimum the report states that the sample is too small (FR-14, A.3).

Overconfidence means an above-80 band hit rate below 70 per cent (FR-14, A.3).

One-sidedness means every claim in the quarter shares a direction (FR-14, A.3).

## Claim invitation

The system invites on the order of one or two claims a week (FR-39).

The claims are chosen by the reader (FR-39).

The system does not press for more in order to accelerate calibration (FR-39).

## Public record

The practice record holds no personal financial data (P-3, NG-2).

No claim field carries holdings, balances, positions, cost basis, account references or net worth (P-3, NG-2).

Every claim field concerns a public event, so the practice record is not personal financial data (P-3, NG-2).

The system never publishes the practice record and does not upload it, and the record stays on the reader's device (P-3, C-13).

Claims may be shared by the reader.
