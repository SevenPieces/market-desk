# Market Desk — Fixed Parameters

This document is the human-readable copy of the design's fixed parameters (9.8, 9.9, A.1, A.3, A.4, A.8) and of the retry spacing, catch-up caps and claim limits that FR-17, FR-33 and FR-21 fix. The single machine-readable copy is `scripts/lib/parameters.mjs`; this document states the same values in the same order, and a value changed in one place without a design revision is a defect.

## Tape

The market summary covers the twenty tape instruments of 9.8, in this order:

1. S&P 500
2. Nasdaq 100
3. STOXX 600
4. Nikkei 225
5. Hang Seng
6. CSI 300
7. Shanghai Composite
8. Shenzhen Component
9. US 10-year yield
10. China 10-year yield
11. German 10-year yield
12. Fed funds target upper bound
13. ECB deposit rate
14. PBoC seven-day reverse repo
15. US dollar index
16. USD/JPY
17. USD/CNH
18. Brent
19. gold
20. copper

A market measure is a tape instrument in the tape above or a proxy index from the proxy set under FR-26.

## Display precision

Display precision is the number of decimals shown for a quoted figure and its derived change, in the instrument's native unit (native precision):

| Instruments | Native decimals | Change cell |
|---|---|---|
| S&P 500, Nasdaq 100, STOXX 600, Nikkei 225, Hang Seng, CSI 300, Shanghai Composite, Shenzhen Component, Brent, gold, Fed funds target upper bound, ECB deposit rate, PBoC seven-day reverse repo | 2 decimals | signed change at native precision |
| US 10-year yield, China 10-year yield, German 10-year yield | 4 decimals (percentage points) | basis points, 2 decimals, ` bp` suffix (`+3.10 bp`) |
| US dollar index | 3 decimals | signed change at native precision |
| USD/JPY, USD/CNH, copper | 4 decimals | signed change at native precision |

The change cell shows the signed change at native precision for every non-yield instrument (`+23.45`, `-0.0012`, `+0.1015`, `0.0000`); zero carries no sign. For the three 10-year yields the change cell is shown in basis points with two decimals and a ` bp` suffix (`+3.10 bp`, `-0.50 bp`, `0.00 bp`), where 1 basis point is 0.01 percentage point and the basis points derive from the native change rounded to 0.0001 percentage points (0.01 bp). The change is rounded to the instrument's native precision first; the normal-range ratio (three decimals, `—` when the normal range is zero) and the moved flag (`|rounded native change| > normal range`, or `> 0` when the range is zero) are derived from that same rounded native change the change cell displays. Displayed value and prior-close numeric tokens use the same native precision, so the displayed inputs stay consistent with the change. The gate parses the displayed change cell per instrument: a yield row requires the ` bp` form, a non-yield row rejects `bp`, and the ratio must be within 0.002 of the displayed change's native magnitude over the bar range, with the moved flag recomputed from the displayed change.

## Domains

Coverage is the seven domains of 9.8, in this order:

| # | Domain | Market |
|---|---|---|
| 1 | Global macro and policy | no |
| 2 | China macro and policy | no |
| 3 | Global markets | yes |
| 4 | China markets | yes |
| 5 | Corporate and earnings | no |
| 6 | Industry and technology | no |
| 7 | Geopolitics and trade | no |

The market domains are Global markets and China markets; the other five domains are non-market. The domain set is fixed for this revision. Adding a domain is a scope change that requires a design revision.

## Confidence bands

Claims are scored in the three confidence bands of 9.8, in this order: Below 60%; 60-80%; Above 80%. Every band appears in the quarterly report even when it holds few claims.

## Retry spacing

An incomplete explanation queues a simpler re-teach and retries after two days, then one week, then one month, and after the last attempt the concept waits for natural recurrence. There is no later scheduled attempt.

## Claim limits

A claim whose stated probability is above 95 per cent is refused, and at most two claims are accepted per week. An already announced outcome is refused as well. The reader chooses the claims; the system does not press for more.

## Large move

Large move: a close-to-close change of at least 2 standard deviations of daily changes over the preceding 60 trading days.

## Normal range

Normal range: the width of the middle 50 per cent of the preceding 60 daily close-to-close changes, in the instrument's native unit; an absolute change exceeding that width is what qualifies an item.

## Conflicting market-data quotes

A conflict reading may carry its own prior close as an optional `priorClose` object `{ value, source, publicationTime, asOf }` (finite value, real non-placeholder source, valid publication and as-of times). Conflict materiality compares the primary's moved status with each reading's moved status using that reading's own `priorClose.value` when present and the row prior close otherwise, with the same instrument-native change rounding and moved derivation as the row (and the daily normal-range rule for the covered day in the weekly comparison). Materiality is symmetric: a material conflict must be marked ambiguous and is held out of selection, and a non-material conflict must not be marked ambiguous (it is corroboration). The Conflict and Corroboration lines show a reading's own prior close when present, with its value, source and as-of time.

## Base rate

Base rate: the same series under the same regime label, the one-month frequency of moving in the same direction as the observed move, computed only when at least 24 monthly observations exist under that label, over the preceding 10 years.

## Catch-up caps

A run's catch-up window is truncated from its start to the cadence cap, keeping the most recent part; a run that reaches the cap completes, advances its completion marker to the covered end and records the uncovered period as a stated gap.

| Cadence | Cap |
|---|---|
| daily | 72 hours |
| weekly | 4 weeks |
| monthly | 3 months |
| quarterly | 2 quarters |
| yearly | 2 years |

## Declared time zone

Every record and every artifact header uses the one declared time zone, Asia/Shanghai; no travel-based zone switch exists, and every figure's source as-of time is converted into it.

## Regime labels

Regime labels are per series: easing, neutral or tightening, assigned monthly from recorded policy-rate decisions of the series' home currency area. USD series use the Fed funds target, EUR the ECB deposit rate, CNY the PBoC seven-day reverse repo and JPY the BoJ policy rate; commodity series use the USD label, and Hong Kong series take the China label. Tightening if the rate was raised, easing if cut, neutral otherwise; a hold is a decision and makes the month neutral, and a month without a decision inherits the previous label. Guidance language is not used as a direction, but it does not remove a recorded decision. A series has shifted when its label differs from the previous month's.

## Base-rate outcome

Base-rate outcome: the frequency of the series moving in the same direction over the same horizon under that regime label.

## Scoring rules

Scoring uses the Brier score as the primary proper score, with the logarithmic score optional and stated per report. No other scoring rule is used.

## Sample minima

A bias note is reported only with at least ten resolved claims in the quarter, and otherwise the report states that the sample is too small. A base rate is computed only at the monthly-observation minimum above; below a minimum the affected report states that the sample is insufficient.

## High-impact release

A high-impact release is a release the calendar lists as high impact; where a calendar publishes no ratings, central-bank rate decisions and the GDP, CPI and payrolls releases are high impact.

## Calendar

The release calendar covers the Federal Reserve, the US Bureau of Labor Statistics, the ECB, Eurostat, the PBoC, the NBS of China and the Bank of Japan.

## Policy surprise and void boundaries

A policy surprise is a decision or official communication differing from the published consensus, or from the last stated guidance where none exists. A claim is voided thirty days past resolution, and a dispute is voided thirty days after it is raised.

## Run and terms

A run is one execution of one cadence, from start to its completion marker. An item is one qualifying development, assigned to exactly one of the seven domains. A source class is primary (an official release or issuer), secondary (news reporting) or market data (a quote). A system expectation is formed only from recorded observations and the calendar, and only where a published consensus exists; it names its basis and as-of time and is recorded before the event.

## The spine

The spine is the ordered set of twelve mechanisms in 9.9, stated in `reference/spine.md`. The spine is closed at twelve mechanisms; no mechanism is added or removed in this revision.
