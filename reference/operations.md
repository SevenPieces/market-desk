# Market Desk — Operations

This document states the operating contract of the Market Desk. It records the run model, self-containment, the five cadences, and the opening, due, catch-up, serialization, durability and retention rules. It is the operating companion to `reference/records-schema.md`, which carries the run lock and the completion markers in the records directory.

## The run model

A run is one execution of one cadence.
The run model is a harness invocation.
The harness fetches public sources and reasons over them.
No separate runtime is required.
The system runs within the host agent harness and calls no engine of its own.

## Self-containment and the host harness

The system is self-contained apart from the host agent harness.
It requires no runtime dependency beyond the host agent harness.
The host agent harness is the environment rather than a dependency.
A run needs only the skill's own files, the records directory and network access to public sources.

## The five cadences

The system operates at five cadences, daily, weekly, monthly, quarterly and yearly.
The daily run is typically taken before the working day begins.
Each cadence answers a question the others cannot, and no cadence repeats another cadence's content under a different name.

## Opening a session

A cadence begins when the reader asks rather than on a fixed schedule.
On opening, the system states which cadences are due.
The opening computes the asked-for due cadences with `requestedCadences({ due, asked })`, which validates both cadence lists and returns only the asked-for due cadences in the fixed daily-to-yearly order.
Nothing is pushed and nothing runs unattended.
The session is the reader's; a cadence that the reader does not ask for waits and remains due.

## When a cadence is due

A cadence is due when it has not completed in its current calendar period: daily today, weekly in the current ISO week (Monday 00:00 to the next Monday 00:00), monthly in the current calendar month, quarterly in the current calendar quarter, and yearly in the current calendar year.
The current period is the calendar day, ISO week, calendar month, calendar quarter or calendar year containing the run date, and every period boundary is midnight in the declared zone Asia/Shanghai (+08:00).
A cadence with no completed run in that period is due, and a cadence that has completed a run in that period is not.
A completion marker in an earlier period leaves the cadence due, and a marker later than the run date is never due.
A first run, with no completion marker, covers from the start of the current calendar period to the run date, capped by the cadence's catch-up cap.

## Running several cadences in one session

A cadence runs only when the reader asks for it; any cadence the reader did not ask for remains due.
When the reader asks for several cadences they run daily, weekly, monthly, quarterly and yearly in one session.
The order is fixed, so a shorter cadence completes before the longer cadence that consumes its records.

## Daily reference context and ambiguous market data

The daily market summary states each open or closed row's level and reference context: the derived change from the prior close with the prior close's own source, publication time and as-of time, the derived normal-range ratio and moved flag (a dash ratio when the normal range is zero, when any nonzero change is moved), and the normal-range bar with one named public series supplying the quote, the prior close and the bar and the bar's source, publication time and as-of. Derived figures are labelled derived. An unavailable row shows dashes and no attribution in every cell (the renderer forces `—` and ignores any supplied source or driver; the builder refuses a value or conflict on an unavailable row; the gate rejects any non-dash value/source/context for an unavailable row). Each selected item must carry a source report; the renderer and gate refuse a missing source, a placeholder outlet and a dash-leading outlet (even glued to a URL); a Source/Corroboration segment trailer is treated as an http(s) URL only when it is one, otherwise the whole segment is validated as the outlet label (`- Source: Example — n/a` / `- Source: Example — not recorded` fail `daily-item-source`, `- Source: Example — desk note` passes); figure tables require a `Value` (or `Amount`) column — a figure-like table without one reports `bare-figure (missing-value-column)`, one without Source/Published/As-of reports `bare-figure (missing-attribution-columns)`, and a bare `Figure` table reports both; parenthetical first-column measure anchors (`Figure (note)`, `Series (note)`, `Instrument (note)`, `Dimension (note)`, `Metric (note)`) and the `Amount` alias are figure-table anchors, and a Figure-headed table missing Value still runs row checks so source/published/as-of/value failures are reported alongside `(missing-value-column)` (non-Figure-headed comparison tables (comparison columns matching `%? Changes?`/`Percent change`/`Percentage change`/`Pct change`/`Delta`/`Previous`/`Current`; two or more comparison columns, or `Series`/`Dimension` with one) and trend/regime tables (`Series`/`Dimension`/`Metric`/`Measure`/`Index`/`Reading` with `Direction`/`Regime`/`Regime label`/`Regime-label`/`Regime_label`/`Base rate`/`Base-rate`/`Base_rate`/`Shift`/`Shifted`) require no Value column: numeric comparison rows without attribution columns report `bare-figure (missing-attribution-columns)`, non-numeric narrative tables pass without attribution, and tables with Source/Published/As-of are attribution-checked per row; single-keyword non-Figure columns such as `Instrument | Current`/`Instrument | Direction`/`Figure | Direction` require a Value column (Metric/Reading/Index trend tables are value-optional); comparison cells are validated for every processed table with comparison columns (excluding the Figure column), including Figure-headed, single-comparison-column and trend-shape tables, and no-attribution tables with a Value/Amount column; each cell must be finite numeric (optional ONE trailing `%`) or dash/blank, or a Previous attributed cell (`<value> — <source>, published <time>, as of <time>`, value may carry ONE trailing `%`), otherwise `bare-figure (value)` (trend text columns stay text); a no-attribution table with comparison content reports `bare-figure (missing-attribution-columns)` plus `(value)` for invalid comparison cells; a row allows at most one comparison `unavailable` marker — every sibling comparison cell must be dash/blank (a second marker or any non-dash sibling comparison cell → `(value)`), non-dash value/unit/extra → `(unavailable)`, and attribution is validated normally for a non-Status marker row (valid attribution allowed; all-dash attribution allowed for the weekly unavailable row); in a Status `unavailable` row at most one comparison `unavailable` marker is permitted with every other value/unit/extra/attribution cell dash/blank (a second marker or non-dash sibling comparison cell → `(value)`; non-dash value/unit/extra → `(unavailable)`; non-dash attribution → `(source)`/`(published)`/`(as of)`; in a Status `unavailable` row at most one comparison `unavailable` marker is permitted with every other value/unit/extra/attribution cell dash/blank (a second marker or non-dash sibling comparison cell → `(value)`; non-dash value/unit/extra → `(unavailable)`; non-dash attribution → `(source)`/`(published)`/`(as of)`); parenthetical first-column narrative/derived tables (repeated parenthetical suffixes stripped on the first column; `Band (note)`, `Note (note)`, `Count (note)`, `Statistic (note)` with derived labels, and `Index` + `What moved` with parenthetical suffixes) are not figure tables; the daily tape keeps its rules; a Figure-headed table always requires one); one value numeric policy applies everywhere: value text is finite plain numeric (`NUMERIC_TEXT`: plain/signed, `.5`, `5.`, scientific; `Number.isFinite` required so `1e309`/`-1e309`/`1e999` are refused in figure Value, tape Value, prior close, bar range, context level, comparison cells and context position/above-below percent tails; NO commas, NO `%`), refused as `bare-figure (value)`/`daily-tape-value` in figure Value, tape Value, prior close, bar range, context level and comparison cells (comparison cells and an attributed Previous cell may carry ONE trailing `%`); comma/percent stripping is only used for numeric-cell detection (`Instrument | Reading` `1,000` still reports `missing-attribution-columns`); non-unavailable figure `Value` cells must be plain numeric or a dash (with source/published/as-of failures reported too when also bad); figure-table Published/As-of columns and their Publication/Timestamp aliases must be valid timestamps, and an unavailable figure row must show dashes/blanks in every cell except the first label column and the Status column (value, unit, comparison, trend/extra columns such as Direction/Base rate/Regime label/Shifted/Reading, and attribution; non-dash extra/value/unit → `bare-figure (unavailable)`, non-dash comparison → `(value)`, non-dash attribution → `(source)`/`(published)`/`(as of)`) (non-dash value/unit → `bare-figure (unavailable)`; non-dash source/published/as-of → the matching attribution rule; unavailable-only tables are still checked, all-dash rows pass); one shared source rule applies at build, render and gate time (trimmed non-empty, no placeholder word/punctuation/bracket/case variant such as `N/A`, `N.A.`, `(n/a)`, `N/A.`, `n/a`, `none`, `unknown`, `TBD`, `no source`, and no dash-leading text even glued); each selected item states its current level and range position (60-day low–high, or 52-week where available) or a policy rate's level and last-change date, with source and as-of; range and last-changed heads are checked for placeholder tokens including multi-word phrases (`not recorded`, `not available`, `no source`, with punctuation/extra spacing); the head `<label> <level>` is undelimited for both forms — the trailing token is the level (a non-tape label ending in a bare number like `Bank of England 2` is read as label + level; the 9.8 tape names are guarded); range contexts keep the numeric level, while a policy-rate last-changed context requires a digit in the level (renderer and gate), at least two head tokens, no placeholder token anywhere, no leading-dash label and no dash token adjacent to a digit (`4.50 — per cent` refused; interior dash punctuation in `Fed holds rates — signals cuts 4.50` allowed), and not a bare 9.8 tape instrument; the position text is `position <pct>%` inside the range, `above`/`below the <window> range (<pct>%)` outside it, and `at`/`above`/`below the range (flat <window>)` for a flat range. One shared source rule applies at build, render and gate time: a real source is trimmed non-empty text that does not start with a dash (`—`, `–`, `-`, even glued) and is not a placeholder word or punctuation/bracket/case variant (`N/A`, `N.A.`, `(n/a)`, `N/A.`, `n/a`, `none`, `null`, `nil`, `unknown`, `TBD`, `todo`, `placeholder`, `not available`, `no source`, ...); a placeholder token or multi-word phrase anywhere in a source (`Wire not recorded`, `Example not recorded`, `NA Corp not recorded`) is refused; the one NA-prefix carve-out allows a leading N/A variant as a named organisation only before a non-numeric, non-dash, non-placeholder token (`NA Corp`, `N.A. Corp`, `N/A Corp`, `NA École`, `NA & Co`, `NA Corp2`) and refuses standalone `NA`/`N.A.`/`N/A` or a numeric follower (`NA 2`, `NA - 2`, `NA — 2`, `NA—2`, `NA.2`, `NA;2`, `(N.A.) 2`, `NA 2 Corp`); spaced/underscored/hyphenated/dotted/slashed non-leading NA variants (`Example N A`, `Example n_a`, `Example n-a`) and contiguous NA+digit tokens (`NA2`, `N.A.2`, `N/A2`, `NA-2`) are refused, and spaced-initial forms (`N A`, `N A Corp`, `N A Bank`, `Example N A`, `N A École`, `N A 2026`) are placeholder variants refused as a documented trade-off (write `NA Corp`, `N.A. Corp` or `N/A Corp` instead); `N A Corp` is refused, and the allowed leading variants `NA Corp`, `N.A. Corp`, `N/A Corp`, `NA École`, `NA & Co`, `NA Corp2` stay valid; legitimate names (`Example Market Data`, `N/A Corp`, `Example Wire (research)`, `S&P 500 — desk note`) pass. Tape rows, weekly rows, contract `createItem` report outlets and `createFigure`/`normalizeReport` sources, selected items and figures enforce it at build/render time, and the gate enforces it in the Source cells, outlet labels and prior/bar/current/previous/context/prior-close/reading/conflict parsers; an unavailable tape row with no source stays allowed.
When two public readings for an instrument differ in a way that could change whether it crossed its normal range, both readings are shown side by side with their sources and as-of times in a Conflict line; a material conflict must be marked ambiguous, and selection uses `selectableTapeRows` so the ambiguous row is held out until the conflict is resolved; an item whose qualification depends on an ambiguous row is likewise held out per FR-30 with the gap stated. A non-material conflict must not be marked ambiguous (materiality is symmetric); when the other reading does not change qualification, it is recorded as a Corroboration line.

## Weekly reader-written account

The weekly builder requires the reader's non-empty what-would-change-my-mind statement; the account may address no instruments (explanations and domain mechanisms may be empty). A missing or declined account takes the blocked-cadence path.

## Weekly comparison provenance

The weekly moved test applies the 9.8 daily normal range to each covered day's close-to-close change, using the covered days' changes from the daily records or public data; the week-over-week change is shown for context and does not drive the moved test. The covered days' close-to-close changes carry their declared calendar dates (one real covered day per change, in order, no repeats, within the covered week). One named public series supplies each instrument's current quote, its previous-week value and its normal-range bar; the previous value carries its own source, publication time and as-of time, its series must equal the current row's series, and the bar's source, publication time and as-of time are recorded and shown with the figure (per-vintage attribution, FR-1). The comparison shows each row's `Covered-day changes` (dated signed changes, or `—` when none) and `Held out` yes/no; an unavailable tape row is accepted without source, bar, series or covered-day dates, shows exactly `unavailable` in Current and `—` in its other cells (supplied driver and conflict dropped); the gate requires that marker with every other cell `—` or blank (garbage fails), and treats a Current `—` row as an available row whose normal numeric/source/bar/covered-day checks fail; a row marked ambiguous is held out: it is excluded from the moved set and moved count and listed in the held-out array and the `Held out (ambiguous):` line. A current row's conflict must carry `priorClose` as the full daily prior-close object `{value, series, source, publicationTime, asOf}` (series equal to the row's series; all fields validated) and be marked ambiguous exactly when it changes qualification against that prior close and the daily normal range (range 0 → > 0), matching the daily tape's materiality; the week-over-week change is context only, and a bare `ambiguous: true` without a material conflict is refused. The comparison shows conflict and corroboration lines side by side with the prior close attribution, both readings, sources and as-of times, and the covered-day changes are shown in full.

## Blocked cadence: missing reader-written input

When the reader declines or skips a cadence's required reader-written text (the weekly reader account, the monthly model revision or the yearly letter to self), the run does not call the builder with empty text. It calls `blockCadence`, which requires a started run for that cadence that owns the live run lock for that same cadence (token or run id match and the lock's stored cadence equals the cadence; a fabricated, stale or cross-cadence replayed run is refused with a TypeError, writes no gap and leaves the lock untouched), a valid `now` timestamp and writes `createdAt` in the declared zone; records an open `gap_record` in the record log with `gap: missing_reader_input`, the `cadence` and the `missing` input name (reusing an existing open gap for the same cadence idempotently with `written: false`), renders no artifact, leaves the completion marker unchanged and releases the run; the cadence remains due until the reader supplies the text. When the cadence later completes, `finishRun` closes the open gap by appending a closed gap record, so a later decline opens a new gap. No record states that the reader wrote text that was not written, and no `model_revision`, `framework_version` or letter record is created.

## Catch-up

Catch-up is capped.
The caps are 72 hours for the daily, four weeks for the weekly, three months for the monthly, two quarters for the quarterly and two years for the yearly.
Beyond the cap the uncovered period is stated.
A run that reaches the cap completes, advances its completion marker to the covered end, and records the uncovered period as a stated gap.
The uncovered period is persisted with the completion markers and in the record log, so the stated gap survives the run and later runs: each cadence keeps its uncovered periods as a history list alongside the completion markers, a non-capped run preserves them, and a later capped run appends its own window to its cadence's history (an identical window is not duplicated) without clearing another cadence's or an earlier window.
The cap keeps the most recent part of the window and truncates its start.
A retry after a failed run starts from the point where that run stopped when it is later than the completion marker.

## Serialization

Record-modifying runs do not interleave.
A record-modifying run holds the run lock for its whole lifetime.
The lock records the owning run's token and run id; a run-held lock is released only with that token or that run's identity, and a bare owner label cannot release it. Only a lock taken without a run identity can be released by its owner label.
A concurrent run is refused or deferred.
The refused run writes no record and leaves the completion marker unmoved.
A lock left by a run whose owner process is no longer running is recovered as a failed run with a resume point, so a crashed run does not block the desk; a lock held by a live process is still refused.

## State integrity

Completion markers and the last-run state are read strictly: a corrupt or unreadable state file is reported as a state-corruption error naming the file, never silently reset to an empty state.
An invalid completion-marker value is reported the same way, naming the file and the offending value.
The cadence layer's own invalid-timestamp error stays a descriptive typed error.

## Durability: records and artifacts

Records survive replacement or update of the system.
Every run finds the same records rather than creating a second archive.
Records are the durable store and rendered artifacts are disposable outputs.
A rendered artifact is never an input to a later cadence, and deleting one leaves every record in place.

## Retention

Records and evidence are kept indefinitely by default.
Deletion requires explicit reader action.
Deleting a rendered artifact does not delete records.
No run, read or ordinary operation sweeps, prunes or expires a record.
