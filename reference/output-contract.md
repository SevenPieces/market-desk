# Market Desk — Output Contract

This document is the human-readable output contract for every artifact the desk renders. It states the five cadences and the question each answers (design 9.1), the required sections of the daily, weekly, monthly, quarterly and yearly artifacts (design FR-11 to FR-15 and 9.10's artifact content contract), the labels and attribution every artifact carries (FR-1, FR-8, FR-37, FR-40) and the explanation rule for competing mechanisms (FR-5). The single machine-readable copy of the section lists and labels is `scripts/lib/contract.mjs`; this document states the same content, and a value changed in one place without a design revision is a defect.

## Five cadences

The system operates at exactly five cadences, daily, weekly, monthly, quarterly and yearly, each answering a question the others cannot (FR-10). They are listed in the fixed daily-to-yearly order. A cadence runs only when the reader asks for it; when the reader asks for several cadences they run in daily, weekly, monthly, quarterly and yearly order in one session, and any cadence the reader did not ask for remains due.

| Cadence | Question |
|---|---|
| Daily | What changed, and through which mechanism? |
| Weekly | What was the story of the period? |
| Monthly | Is the regime shifting? |
| Quarterly | What did I believe, and was I right? |
| Yearly | What changed in how I think? |

The weekly comparison is week over week between successive weekly periods. The monthly comparison is month over month between successive calendar months. The daily artifact reports the current day; the quarterly artifact audits the reader's claims; the yearly artifact revises the framework.

No cadence repeats another cadence's section under a different name. A recurring measure may appear at more than one cadence only when its window differs and that difference is stated.

## Required sections

Every completed artifact carries exactly the required sections of its cadence, in the order below. A Corrections section is required whenever a correction is due. No required section may be omitted or renamed. No other section is mandatory. A cadence with nothing due renders nothing; no artifact pads its content to appear complete.

| Cadence | Required sections |
|---|---|
| Daily | Market summary; Selected items; Due retries and rehearsal prompts; Claims settled since the previous run; Claim invitation |
| Weekly | Claims resolved since the previous weekly; Deep treatment; Coming week's calendar; Explanation gaps; Week-over-week comparison; Reader's unaided account |
| Monthly | Regime check; Trend and expectation view; Month-over-month comparison; Learning progress; Claims due next month; Proxy table; Transmission map; Practice exposure; Model revision |
| Quarterly | Per-band calibration; Claims resolved in the quarter; Judgement audit; Spine progress; Subscription review; Bias note; Claim record; Expectation comparison |
| Yearly | Framework diff; Annual calibration review; Spine unchanged; Letter to self |

### Daily artifact

The daily artifact contains the market summary and up to five selected items, normally three to five, whose explanations are withheld until attempted. The cap governs the daily artifact only. The artifact states how many items cleared the bar. Any item beyond five is carried as a follow-up to the next daily run, where it joins the same significance ordering as newly qualifying items; the carry queue is capped at five per run. The artifact states the carry sentence in the shipped form: the carried count, the cap of five, and the deferred count — "nothing was deferred." when none overflowed, otherwise the number of qualifying items deferred to a later run. When a run reaches its catch-up cap, the market summary states the coverage gap: the uncovered period's start and end instants in Asia/Shanghai are named inside Market summary; a non-capped run states no gap. The renderer takes the capped window as `coverageGap: { start, end }` (canonical); `uncovered: { start, end }` and `coverageNote: { capped: true, uncovered: { start, end } }` are accepted aliases. Caller instants in any ISO-8601 form are converted to the declared +08:00 zone in the sentence, and the static gate accepts the stated +08:00 form and compares the two instants in order. The market summary states each open or closed row's reference context beside its level: the change (derived) from the prior close, the prior close with its own source, publication time and as-of, the normal-range ratio and moved flag (derived), and the normal-range bar with its named series, source, publication time and as-of; one named public series supplies the quote, the prior close and the bar. A zero normal range shows the ratio as a dash and treats any nonzero change as moved. Unavailable rows show dashes in the context cells. Derived figures are labelled derived. When two public readings for an instrument differ in a way that could change whether it crossed its normal range, both readings are shown side by side with their sources and as-of times in a Conflict line; the material conflict must be marked ambiguous and the row is held out from selection (selection uses `selectableTapeRows`) until the conflict is resolved. A conflict that does not change qualification must not be marked ambiguous; it is recorded in a Corroboration line stating it does not change qualification. Materiality is symmetric: material requires ambiguous, non-material requires not ambiguous. Each selected item states its reference context (derived): its current level and a stated range position (60-day low–high, or 52-week where available) with the range's source and as-of, or for a policy rate its level and the date of the last change with source and as-of; the position text is `position <pct>%` inside the range, `above the <window> range (<pct>%)` or `below the <window> range (<pct>%)` outside it, and for a flat range (low equal to high) `at the range (flat <window>)`, `above the range (flat <window>)` or `below the range (flat <window>)`. The daily artifact lists the retries and rehearsal prompts that are due, the claims settled since the previous run (with "- none settled" when there are none, while retries and rehearsals keep "- none due"), and the claim invitation of FR-39. The daily artifact is not trimmed to meet a reading-time target; a heavy day may run longer.

Markdown escaping follows a three-way split. Renderer-constant prose — header dates and time zone, the generated timestamp, correction-due date, fixed labels and status words — is written plainly, with only angle brackets and line breaks escaped so it cannot open raw HTML or break a line. Run-supplied labels on the trusted path — source and outlet names, figure and market-table source labels, instruments, series and regime labels, table timestamps — escape `[ ] ! < >`, line breaks and table pipes while parentheses stay readable, so `Yahoo Finance (COMEX copper HG=F)` renders plainly and a label cannot become a Markdown link or image. Untrusted source-controlled text — headlines, item fields, quotes, figure labels and URLs — keeps full Markdown escaping of `[ ] ( ) ! < >` and table pipes, so it cannot forge Markdown structure or links.

### Weekly artifact

The weekly artifact contains every claim resolved since the previous weekly with its lesson; one deep treatment drawn from the week's events, covering a mechanism's origin, its transmission, a historical parallel with its period and source, and what would refute it; the coming week's scheduled releases and scheduled decisions of named bodies from the 9.8 calendar, or a statement that the calendar could not be retrieved; the explanation gaps recorded during the week; a week-over-week comparison of the tape and its drivers, showing previous and current values (the previous value with its own source, publication time and as-of time, from the same named public series as the current quote), the week-over-week change for context, the `Covered-day changes` column of dated signed close-to-close changes (or `—` when none) and the `Held out` yes/no column, each instrument's named public series and its normal-range bar with the bar's source, publication time and as-of time, and the moved set computed by applying the 9.8 daily normal range to each covered day's close-to-close change (from the daily records or public data), with any ambiguous rows excluded from the moved set and moved count and listed in the held-out array and the `Held out (ambiguous):` line; a current row carrying a conflict must carry `priorClose` (the latest daily prior close from the same series) and mark it ambiguous exactly when the conflict changes qualification against that daily prior close and the daily normal range (range 0 → > 0; the week-over-week change is context only), with a bare `ambiguous: true` without a material conflict refused, and the comparison shows the side-by-side conflict/corroboration lines; the covered-day changes are shown in full (no truncation); and the reader's unaided written account of the week's main market moves, with its score, a mechanism named for at least one item in each clearing non-market domain, unread bar items listed separately, missing links recorded as gap records and the reader's statement of what observation would change their mind. The builder requires the reader's non-empty what-would-change-my-mind statement; the account may address no instruments (explanations and domain mechanisms may be empty). A missing or declined account takes the block path.

### Monthly artifact

The monthly artifact contains the regime check of policy stance, inflation, growth and credit against the previous month; the trend and expectation view of FR-9; a month-over-month comparison of the tape and its main drivers; learning progress including concepts demonstrated, retries still open and deferred concepts re-offered this month; claims due next month and what would settle them; the proxy table of FR-26; the mechanism-to-index transmission map of FR-26; the practice-exposure figure of FR-26; and the reader's model revision, stored as a record. The builder requires the reader's model revision text to be non-empty and `modelRevision.recordedAt` to be a valid timestamp, and refuses otherwise before creating any record.

### Quarterly artifact

The quarterly artifact contains per-band calibration; every claim resolved in the quarter with its lesson; the judgement audit; spine progress; the C-10 subscription review; the bias note, reported only with at least ten resolved claims and otherwise stating that the sample is too small; a note of how many claims were recorded and that they were self-selected; and the A.5 expectation comparison.

### Yearly artifact

The yearly artifact contains the framework diff against the previous year's framework; the annual calibration review comparing the main beliefs, the system expectations and the reader's claims recorded during the year with the outcomes; a statement that the spine is unchanged; and a letter to self setting the next year's focus. The yearly review records a new framework version stating what changed. The builder requires the letter's reader-written text and next-year focus to be non-empty and `recordedAt` to be a valid timestamp, and refuses otherwise before creating the record or any section.

### Corrections

A Corrections section is required whenever a correction is due. A correction is a new record that refers to the original and says what was wrong; the earlier rendered page is left unchanged. When no correction is due the section does not appear.

## Attribution and labels

Every item, every market figure and every other figure quoted in an artifact carries its source, its publication time and an as-of time, all in the one declared time zone Asia/Shanghai; each artifact states the declared time zone in its header.
## Rendering content versus labels

Labels, identifiers, sources and times are bounded in rendered cells and lines: instrument, series, source/outlet, driver, index/mechanism/dimension/regime names, version ids, claim ids, settling sources and other labels are bounded at 120 characters (with an ellipsis and long identical-character runs collapsed only over the cap), and timestamps at 40 characters; escaping is preserved and a valid short value is unchanged. Reader- and builder-written content is shown in full, escaped and never truncated: claim propositions and lessons, monthly proxy/transmission sentences (the builder's ~131-character sentences), model revision text, letter text, what changed, the next year's focus, expectation and statement texts, headlines and what-changed descriptions, deep treatment, unread bar items, gap quotes, explanations, what would change the reader's mind, and framework entry statements. Monthly `whatMoved` and transmission text is shown in full; a builder-generated transmission sentence stays full and any embedded proxy index name is bounded at 120 characters (with over-cap run collapse) when the sentence is composed, so a hostile 5000-character index name cannot inflate or echo through a sentence. Weekly `Covered-day changes` cells show every covered day and signed change in full (dates are declared days and changes numeric). Daily item labels and identifiers (domain, status, spine concept, follow-up reference, outlet labels, figure label/unit/source and timestamps, carry ids) are bounded at 120/40 while headline, what-changed, channel, reacting actors, affected and explanation content stay full; table headers are bounded at 120.
 Where one item quotes figures with different vintages or sources — including a weekly comparison's previous-week value, the current quote, the prior close and the normal-range bar — each figure carries its own source, publication time and as-of time (per-vintage attribution, FR-1). A figure without its three attribution fields is never rendered. Where a source gives no as-of time its publication time is used.

A market summary row is open, closed or unavailable; the renderer accepts only those three status words (case-insensitive, normalized to lowercase) and refuses any other value with a TypeError before rendering. A closed market is shown at its last close, with its as-of time and a closed mark. A figure that cannot be retrieved is marked unavailable and is never shown as a close. An article whose full text cannot be fetched is shown as its headline, outlet and link, marked inaccessible, and is excluded from explanation and from claims. Missing evidence is marked missing; no value is filled, estimated or substituted, and an item held out for missing evidence is shown with its stated gap.

Each selected item is marked as newly reported in the period or as a follow-up to an earlier item, so recurrence and continuity are visible. A re-report within seven days of the item's first appearance is the same item and may carry new facts; beyond seven days it is a new item.

Facts, informed expectations, system expectations and reader expectations are labelled with one of the four labels Fact, Informed expectation, System expectation and Reader expectation. No expectation is presented as fact. Every stated expectation names its holder, its basis, its as-of time and the time it was recorded before the event it concerns. Expectations other than the reader's claims are not scored and a non-claim expectation is marked `scored: no`.

An unconfirmed or developing report is included only when it is labelled Unconfirmed or Developing, carries its source link and is never phrased as settled fact. An unconfirmed item is not explained.

On a quiet day the artifact reports the tape and states that no item cleared the bar; the bar is not lowered, no item is carried forward and the artifact is not filled. Conflicting reports are shown side by side and neither is silently chosen or omitted.

Artifacts are decision support only and not advice. They state their uncertainty and contain no recommendation or imperative action language.

## Presentation

An artifact's HTML sibling is one self-contained HTML document with inline `<style>` only. It carries no external asset of any kind: no `<link>`, no `<script>`, no `@import`, no remote `url(...)`, no `<iframe>` and no remote `<img>`. It has a title and a paneled presentation: the header and each required section sit in a bordered panel over a dark background, using the shipped renderer's style tokens `--bg`, `--panel`, `--fg`, `--dim`, `--ok` and `--warn`.

Market-summary status cells use the `status-ok`, `status-warn` and `status-dim` classes for open, warn and dim states. Any `class="status..."` used must have all three status classes defined in the inline CSS, and no `status-*` class outside those three is emitted.

The HTML sibling is produced by the shipped renderer or must conform to this presentation contract. `scripts/check-artifact-html.mjs --check <file...>` checks it and `scripts/check-artifact.mjs --check <file...>` checks the Markdown source.

### Static-validator scope and limits

`check-artifact.mjs` and `check-artifact-html.mjs` are safety-net heuristics over a documented set of patterns: advice language, expectation labels, quiet-day phrasing, figure attribution, derived-table detection and the judgement audit's falsifier heuristic. They are not exhaustive natural-language classifiers; the normative rules (FR-8, FR-36, FR-14, FR-1) remain the run and agent's responsibility. A phrase outside the documented patterns is a known limitation of the check, not a licence to violate the rule. The gates validate artifacts produced under the current contract. Historical archived artifacts that predate a contract change are not retroactively re-gated and are not rewritten: delivered artifacts are read-only, so an archived artifact may show a form from an earlier contract revision without being edited or rejected as current output.

## Explanation rule

Each selected item states what changed, the channel through which it changed, and which actors respond. When two named sources give different mechanisms, every explanation supported by a named source and consistent with observed prices is presented in full; price consistency means that the direction of the move the explanation implies matches the sign of the measured move. One explanation is named leading and the others are named alternatives. The leading explanation is the one supported by the most recent named source, and when two sources are equally recent the primary source's version leads. An explanation that no named source supports, or whose implied direction contradicts the measured move, is not presented as an explanation.

The daily artifact's item explanation is withheld until the reader has written an attempt. The system's explanation is revealed after the attempt, and the comparison and verdict follow FR-16.
