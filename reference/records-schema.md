# Market Desk — Records Schema

This document is the human record contract derived from design 9.10 and FR-27, with NFR-3, NFR-11, NFR-12, NFR-13 and C-1. The machine-readable copy of the eight 9.10 record types, their states and their terminal conditions is `scripts/lib/records.mjs`. Records are the durable memory of the desk and the only input to longer cadences, apart from forward-looking public data and public historical material, both cited and dated as read.

## Records directory

There is one records directory for one reader. It lives outside the skill tree, by default at `~/.market-desk` or at the path in `MARKET_DESK_RECORDS_DIR`, so replacing or updating the skill files finds the same records and creates no second archive. Within it, `records/` holds the append-only record log, `archive/` holds the dated rendered artifacts by cadence and date, and the completion markers and the run lock are stored as files at the records root.

The desk is single-reader: there is no multi-user surface, no account, role, sharing or publication concept, and nothing is uploaded or shared. One records directory belongs to one reader.

Records and evidence are kept indefinitely by default. There is no automatic deletion path: no run, read or ordinary operation sweeps, prunes or expires a record, and deleting a rendered artifact never deletes records. Deletion of a record is possible only by explicit reader action, and no other path exists.

## The eight record types

Every record is one of the eight 9.10 types below, or one of the FR-27 kinds that are not among them (an observation, an event, an expectation, a correction). A record is written once and its content never changes.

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

Pending admission is not a concept state change: a successful explanation of an unadmitted concept returns `pendingAdmission: true` with the pending concept order and `pendingAdmissionAt`, which must be the real explanation time — the explicit `at` parameter or `attempt.at` — and a pending admission with neither real timestamp is refused with a TypeError (no period-end fallback); the run records the item record with a `pendingAdmission` field `{ conceptOrder, at }` built and validated by the learning `pendingAdmission({ conceptOrder, at })` helper (integer spine order 1–12, real timestamp `at`, frozen field); it leaves the concept state as it was and queues no retry until the concept is admitted.
Terminal states and external conditions: an Item is terminal at the state explained; when its period closes, a held-out item is recorded as unavailable and the period's close ends it externally. A Claim is terminal at settled or voided; a dispute that resolves returns it to that path. A Retry is terminal at closed. A Concept is terminal at demonstrated. A Rehearsal is terminal at answered or declined. A Model revision is terminal at written, stored at the monthly run. A Framework version is terminal at written, stored at the yearly run. A Gap record is terminal at closed and closes by explanation or correction; the `missing_reader_input` gap record is opened when a cadence's required reader-written input is missing or declined (`gap: missing_reader_input`, the `cadence`, and the `missing` input — reader account, model revision or letter to self), records no reader words, leaves the completion marker unchanged and renders no artifact. `blockCadence` requires a started run for that cadence that owns the live run lock for that same cadence (the supplied run's token or run id must match the held lock and the lock's stored cadence must equal the cadence; a fabricated, stale or cross-cadence replayed run throws a TypeError, writes no gap and leaves the lock untouched) and a valid `now` timestamp, writes `createdAt` in the declared zone, and is idempotent: an existing open `missing_reader_input` gap for the same cadence is returned (`written: false`) without a duplicate. When the cadence later completes, `finishRun` appends a closed gap record (`state: closed`, `closes` the open gap id, `closedBy: explanation`, `cadence`, `missing`, `closedAt` in the declared zone), so a later decline opens a new gap. A `blockCadence` call's optional `reason` must be null or a string of at most 120 characters. A `model_revision` record requires valid `modelRevision.asOf` and `modelRevision.recordedAt` timestamps (its content carries both `asOf` and `recordedAt` as valid timestamps) and a `framework_version` record requires a valid `recordedAt` timestamp; both builders refuse otherwise so the record's `createdAt` is always an instant.

A written explanation, claim or earlier observation shall not be edited, patched, overwritten or replaced. A correction is a new record that links the original and states what was wrong with it; it carries the identifier of the original, the original's kind, what was wrong and the correction text. The original stays as it was and both are kept. An item found wrong after publication is corrected in the next artifact, and the earlier page is left unchanged. When a prior artifact was affected by a contract roll, a reconstructed bar or an official-settlement revision of a published item's magnitude or headline, correct it in the next artifact under FR-27 (a Corrections section and a correction record), leave the earlier page unchanged, and review the linked explanation verdict, pending admission and credit for the corrected item; no credit is granted for an explanation of a corrected false move. The correction record names the affected item record and any linked explanation record for review. A revised observation is recorded as a new observation that refers to the earlier one; earlier linked records are not edited for it.

## Completion marker

Each cadence has one completion marker. A run's period runs from the previous completion marker — or from the start of the current calendar period on a first run, or from the point where an interrupted run of that cadence stopped when that point is later than the marker — to the run's end, capped by the cadence's catch-up cap. The completion marker advances to the covered end only when a run completes: an interrupted or aborted run leaves the completion marker unmoved and earlier records intact. A cadence with nothing to do renders nothing and does not advance its marker. A cap-reaching run completes, advances the marker to the covered end and records the uncovered period as a stated gap in the record log and alongside the completion markers, so the gap survives the run. Uncovered periods are kept per cadence as a history list on the completion markers; a non-capped run of a cadence leaves its prior uncovered periods in place, and a later capped run appends its own window to its cadence's history (an identical window already present is not duplicated). Another cadence's gaps are never cleared, and only a later capped run of the same cadence extends its own history.

## Lock and serialization

A record-modifying run holds one lock file for the whole run. A second record-modifying run while one is active is refused or deferred, never interleaved: the lock is held for the whole run, and the refused run writes no record. A concurrent run that cannot take the lock returns a refusal reason instead of proceeding, so no two runs interleave their writes.

The lock records the owning run's per-run token and run id. The lock is released when the run completes or aborts, and a run-held lock is released only by that run's token or run identity: a bare owner label, another run's token, or no proof of ownership leaves the lock in place. Only a lock taken without a run identity can be released by its owner label. While a live lock file exists, `finishRun` and `failRun` require the run's token to match the lock token; a token-less run is refused even when its run id matches the lock's run id (`blockCadence` continues to accept the lock's token or run id). A lock whose recorded owner process is no longer running belongs to a crashed run: it is recovered as a failed run with its resume point instead of blocking the desk, and a lock held by a live process is still refused. A lock left by a run that already advanced its completion marker is cleaned up without recording a failure, because the run had completed. Aborting releases the lock and leaves the completion marker unmoved and earlier records intact.

## State integrity

A corrupt or unreadable completion-markers or last-run-state file is reported as a state-corruption error naming the file; it is never silently reset to an empty state, and an invalid marker value is reported the same way rather than failing later with an untyped error. A corrupt record-log line is reported with the path of `records/records.jsonl`, so the failure is diagnosable from the output alone.

## Expectation records

An expectation record makes every recorded expectation reconstructable together with the evidence that settled it and its later records. It carries, at minimum, these fields:

- holder — informed observers, the system or the reader;
- basis — why the expectation is held, stated in words;
- as-of time — the time the expectation concerns or was formed for;
- recorded time — the time it was recorded, which precedes the event it concerns; the field may be `recorded` or `recordedAt` (at least one non-null valid timestamp is required; any present non-null `recorded`/`recordedAt` value must be valid, while a null or undefined value counts as absent);
- settling source — the named public source that can settle it;
- expected content — what the expectation states, named `expected` or `expectation` (when both are present, `expected` wins);
- evidence — the retained public source material that settles it, kept with the record;
- amendments — a revision settles on the revised figure and the original settlement is kept as an amendment record;
- corrections — any correction is a new record that links the original expectation and states what was wrong.

Only the reader's claims are scored; informed and system expectations are never counted in calibration. The expectation record is an FR-27 kind that is not one of the eight 9.10 types, and it follows the same no-edit rule: an amendment or a correction is a new record, and the earlier record is not edited.
