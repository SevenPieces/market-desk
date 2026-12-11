/**
 * inc4 / T-17 (R-044, R-045, R-046) — durable behavioural contract for
 * `scripts/lib/practice.mjs`, the practice loop of design FR-21 to FR-25,
 * FR-39, 9.10 and A.6.
 *
 * The module is a set of pure functions over plain claim records. It reads no
 * clock, writes no file and holds no mutable state; every time is an ISO 8601
 * instant in the one declared time zone, Asia/Shanghai (+08:00). A claim is a
 * frozen record: a state change returns a new record and the original remains.
 * A missing module fails at import (RED) until T-17 implements it; these
 * assertions are not to be weakened.
 *
 * inc4 fix loop (F-inc4-a-1, F-C12-9) extension: the accepted claim's
 * `proposition` is an enumerable own data property (`Object.keys` includes it
 * and its descriptor is enumerable), and the settled, voided and disputed
 * records keep it enumerable across each transition. The non-enumerable
 * workaround that T-17b removed must not return; the descriptor assertion is
 * the failing-then-passing guard.
 *
 * CONTRACT (named exports, plain functions/objects, no classes)
 *
 *   CLAIM_FIELDS : frozen string[6] = ['proposition', 'settlingSource',
 *                  'resolutionTime', 'confidence', 'reasoning', 'falsifier'],
 *                  the FR-21 acceptance fields in order.
 *   CLAIM_STATES : frozen string[7] = ['draft', 'active', 'superseded',
 *                  'open outcome', 'settled', 'voided', 'disputed'] (9.10).
 *                  'open outcome' is the one canonical persisted spelling; the
 *                  legacy machine spelling 'open_outcome' is an accepted input
 *                  alias and normalises to it (H-7).
 *   CLAIM_LIMITS : frozen { maxStatedProbability: 0.95, maxAcceptedPerWeek: 2 }.
 *   CLAIM_INVITATION : frozen { minimum: 1, maximum: 2, chosenBy: 'reader',
 *                  pressForMore: false } (FR-39).
 *   VOID_AFTER_DAYS = 30, DISPUTE_TIMEOUT_DAYS = 30.
 *   REHEARSAL_TRIGGERS : frozen string[3] = ['high_impact_release',
 *                  'policy_surprise', 'large_move'] (FR-24).
 *   REHEARSAL_EQUITY_INDICES : frozen string[8], the eight 9.8 equity indices
 *                  in tape order: 'S&P 500', 'Nasdaq 100', 'STOXX 600',
 *                  'Nikkei 225', 'Hang Seng', 'CSI 300', 'Shanghai Composite',
 *                  'Shenzhen Component'. A large move may only trigger on one
 *                  of these eight, never on a yield, currency or commodity.
 *
 *   assessClaim({ proposition, settlingSource, resolutionTime, confidence,
 *                 reasoning, falsifier, outcomeAnnounced = false,
 *                 acceptedThisWeek = 0, direction = null, subject = null,
 *                 id, now }) -> {
 *     accepted, status: 'active' | 'draft' | 'refused', reason, missing:
 *     string[], claim: object | null, scored, calibrationEligible
 *   }
 *     A claim is accepted only when all six CLAIM_FIELDS are present and
 *     non-empty. `settlingSource` is { name, url, consultable } where
 *     `consultable` is whether the source can be consulted without breaking
 *     access terms (default true); a non-consultable source is refused with
 *     reason 'source_not_consultable'. `confidence` is the stated probability
 *     of the proposition, a number in [0, 0.95]; zero is a stated probability
 *     and 0.96 is refused (H-19). `direction` is optional
 *     'up' | 'down' and `subject` is an optional public-event key used to pair
 *     contradictory claims. An accepted claim is a record { id, kind: 'claim',
 *     state: 'active', createdAt: now, ...the six fields, direction, subject,
 *     scored: true, calibrationEligible: true, amendments: [], evidence: [] }.
 *     Refusals: outcomeAnnounced -> 'outcome_already_announced';
 *     confidence > 0.95 -> 'probability_above_95_per_cent' (confidence 0.95
 *     itself is accepted); acceptedThisWeek >= 2 -> 'weekly_claim_limit'.
 *     When no id is supplied a unique id is generated, so two accepted claims
 *     never collide (H-14).
 *     Refused claims return claim: null and are not records. An incomplete
 *     claim is a draft: status 'draft', reason 'incomplete', missing lists the
 *     absent field ids, scored false and calibrationEligible false.
 *
 *   reasoningEntry({ view, reasoning, now }) -> { id, kind: 'reasoning_entry',
 *     state: 'recorded', view, reasoning, createdAt, scored: false,
 *     calibrationEligible: false, claim: false }
 *     An unscored view and its reasoning, clearly distinguished from a scored
 *     forecast and never counted in calibration (FR-21).
 *
 *   scoredRecords(records) -> the records with scored === true.
 *
 *   supersedeClaim({ original, replacement, now }) -> {
 *     superseded, reason, original, replacement
 *   }
 *     Only before resolution: superseding a claim whose resolution time has
 *     passed is refused ('claim_already_resolved'). The returned original has
 *     state 'superseded' and scored false, and the replacement has
 *     state 'active', scored true and supersedes: original.id; the original
 *     record is kept, and only the latest version is scored.
 *
 *   contradictions({ claims }) -> {
 *     pairs: { subject, claimIds }[], surfaceAt: 'next_weekly_or_quarterly_review'
 *   }
 *     Two claims with the same subject and opposite direction coexist, are
 *     scored separately and are surfaced at the next weekly or quarterly
 *     review (FR-21). Superseded, draft, voided and disputed claims do not pair.
 *
 *   dueClaims({ claims, now }) -> claims in state 'active' whose resolution
 *     time is at or before now, in input order.
 *
 *   settleDueClaims({ claims, now, readings = {} }) -> {
 *     claims, results, settled: id[], voided: id[], openOutcomes: id[],
 *     stillActive: id[]
 *   }
 *     Settlement happens at the start of every run (FR-22, 9.2). `readings`
 *     maps a claim id to the reading of its named source; a due claim with no
 *     reading is read as { status: 'not_published' }, and a reading settles
 *     only the claim whose id keys it (H-14). At run start an open
 *     outcome past thirty days from `openedAt` and a disputed claim past thirty
 *     days from `disputedAt` are voided with their stated reasons kept and
 *     `scored: false` (H-5).
 *
 *   settleClaim({ claim, now, reading }) -> {
 *     claim, status: 'settled' | 'voided' | 'open_outcome' | 'still_active' |
 *     'not_due' | 'unchanged', reason, settlement, evidence, amendments,
 *     reopened
 *   }
 *     `reading.status` is one of 'published', 'not_published', 'unavailable',
 *     'unreadable', 'ambiguous', 'conflicting'. A published reading is
 *     { status: 'published', value, outcome: boolean, evidence, revisedFrom? }
 *     and settles the claim with the evidence retained on the claim and in the
 *     settlement. A settlement is { source, value, outcome, settledAt, version,
 *     evidence, scored }; `source` is the named settling source. A revisedFrom
 *     value (a string or a finite number) settles on the revised figure at
 *     version 2 and records exactly one amendment { kind: 'amendment',
 *     versionUsed, previousVersion, recordedAt }; a non-scalar revision is
 *     refused without settling (H-9). A claim read before its resolution time
 *     is 'not_due' and stays active.
 *     'not_published', 'unavailable' and 'unreadable' stay active until thirty
 *     days past the resolution time, then void with `voidReason`
 *     'source_not_published' | 'source_unavailable' | 'source_unreadable'
 *     (FR-22, 9.8 claim voiding). A voided claim is scored false and
 *     calibrationEligible false.
 *     'ambiguous' or 'conflicting' opens an open outcome: persisted state
 *     'open outcome' (the legacy machine spelling 'open_outcome' is accepted as
 *     an input alias and normalised to it), openOutcomeReason the reading's
 *     stated reason, openedAt now, scored false, calibrationEligible false,
 *     resolved false. It is
 *     never silently resolved. A call on an already-open outcome preserves
 *     openedAt; thirty days after openedAt the claim is voided with reason
 *     'open_outcome_unresolved' and its original reason kept.
 *     A reading on a voided claim does not reopen it: status 'voided',
 *     reopened false, reason 'post_void_publication_does_not_reopen'.
 *
 *   resolveOpenOutcome({ claim, reading, confirmed = false, now }) -> {
 *     resolved, claim, reason
 *   }
 *     An open outcome is resolved only by explicit confirmation: confirmed
 *     false returns resolved false and reason 'confirmation_required' without
 *     changing the claim. confirmed true with a published reading settles it.
 *
 *   disputeClaim({ claim, evidence, now }) -> { disputed, claim, record }
 *     Records a dispute with its own kept record of kind 'dispute' (the claim's
 *     disputeRecordId is that record's id), marks the claim 'disputed', scored
 *     false and excludes it from calibration until resolved (FR-22, A.6).
 *
 *   resolveDispute({ claim, sourceConfirms, reading = null, now }) -> {
 *     resolved, claim, status, reason
 *   }
 *     The claim is re-settled only if the named source confirms the reader's
 *     figure; otherwise it is voided after thirty days from the dispute
 *     ('dispute_not_confirmed'), and before that it stays disputed. `resolved`
 *     is true when the dispute ends either by re-settlement or by the
 *     thirty-day void.
 *
 *   reSettleClaim({ claim, reading, revisionReported = false, now }) -> {
 *     resettled, claim, settlement, amendments, originalKept, reason
 *   }
 *     A post-settlement revision re-settles against the revised figure and
 *     keeps the original settlement as an amendment record
 *     { kind: 'amendment', kept: true, originalSettlement, versionUsed,
 *     previousVersion, recordedAt, scored: false }. Without a reported revision
 *     the source is not re-read: resettled false, reason
 *     'no_reported_revision'.
 *
 *   shouldReReadSource({ claim, revisionReported = false, reportedBy = null })
 *     -> { reread, reason }
 *     A settled claim's source is read again only when a revision is reported
 *     by the source or the reader; an active due claim is read at run start.
 *
 *   claimInvitation({ acceptedThisWeek = 0 }) -> {
 *     minimum: 1, maximum: 2, acceptedThisWeek, remaining, chosenBy: 'reader',
 *     pressForMore: false
 *   }
 *
 *   rehearsalTrigger({ releases = [], surprises = [], moves = [] }) -> {
 *     triggered, triggers, reason
 *   }
 *     A trigger is a high-impact scheduled release ({ name, highImpact: true }),
 *     a policy surprise ({ kind: 'policy_surprise' }) or a close-to-close move
 *     of at least two standard deviations of the preceding sixty daily changes
 *     ({ instrument, change, dailyChanges }) in any of the eight equity
 *     indices. `triggers` entries are { kind: 'high_impact_release' | 'policy_
 *     surprise' | 'large_move', instrument? }, and a large-move trigger carries
 *     the triggering instrument. A move in another tape instrument does not
 *     trigger. Fewer than sixty daily changes cannot qualify.
 *
 *   rehearsalOffer({ trigger, situation, informationAvailable, forcedChoice })
 *     -> { offered, trigger, situation, informationAvailable, forcedChoice,
 *          requiresAcceptance: true, missing }
 *     The offer presents the situation, the information available at the time
 *     and a forced choice; it is not offered when any of the three is absent.
 *
 *   rehearsalOutcome({ rehearsal, accepted, answer = null, now,
 *                     acceptedThisWeek = 0 }) -> {
 *     state: 'declined' | 'answered', becameClaim, claim, record, gapRecord,
 *     reason
 *   }
 *     A declined rehearsal is recorded as a rehearsal and becomes no claim,
 *     and yields an open 9.10 `gap_record` referencing the rehearsal (H-12).
 *     An accepted answer becomes a claim only when it satisfies FR-21 and the
 *     week's two-claim limit (`acceptedThisWeek`); otherwise it is recorded as
 *     an answered rehearsal (H-25).
 *
 * No claim field is personal financial data: a claim carries no holdings,
 * balances, positions, cost basis, account references, net worth, currency,
 * money or portfolio value (NG-2, P-3; FR-26 measures practice exposure never
 * by money). The practice record holds claims about public events only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import * as PRACTICE from '../scripts/lib/practice.mjs';
import * as CALIBRATION from '../scripts/lib/calibration.mjs';

const RESOLUTION = '2026-12-05T09:00:00+08:00';
const RUN_START = '2026-12-10T08:00:00+08:00';
const DAY_29 = '2027-01-03T09:00:00+08:00';
const DAY_30 = '2027-01-04T09:00:00+08:00';
const NOW = '2026-12-01T09:00:00+08:00';
const DAY_MS = 24 * 60 * 60 * 1000;

const SOURCE = Object.freeze({
  name: 'US Bureau of Labor Statistics',
  url: 'https://www.bls.gov/cpi',
  consultable: true,
});

const EVIDENCE = Object.freeze({
  source: 'US Bureau of Labor Statistics',
  url: 'https://www.bls.gov/cpi',
  publishedAt: '2026-12-05T08:30:00+08:00',
  value: '3.1 per cent',
});

function claimInput(overrides = {}) {
  return {
    id: 'claim-1',
    proposition: 'US CPI year-over-year prints at or above 3.0 per cent for November 2026.',
    settlingSource: { ...SOURCE },
    resolutionTime: RESOLUTION,
    confidence: 0.7,
    reasoning: 'Shelter disinflation is slowing while energy base effects turn positive.',
    falsifier: 'A print below 3.0 per cent would show disinflation is faster than I expect.',
    direction: 'up',
    subject: 'US CPI November 2026',
    now: NOW,
    ...overrides,
  };
}

function acceptedClaim(overrides = {}) {
  const result = PRACTICE.assessClaim(claimInput(overrides));
  assert.equal(result.accepted, true, `fixture claim must be accepted: ${result.reason}`);
  assert.equal(result.status, 'active');
  return result.claim;
}

function published(overrides = {}) {
  return {
    status: 'published',
    value: '3.1 per cent',
    outcome: true,
    evidence: { ...EVIDENCE },
    ...overrides,
  };
}

function addDays(iso, days) {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString();
}

test('CLAIM_FIELDS names the six FR-21 acceptance fields in order', () => {
  assert.deepEqual(PRACTICE.CLAIM_FIELDS, [
    'proposition',
    'settlingSource',
    'resolutionTime',
    'confidence',
    'reasoning',
    'falsifier',
  ]);
  assert.deepEqual(PRACTICE.CLAIM_STATES, [
    'draft',
    'active',
    'superseded',
    'open outcome',
    'settled',
    'voided',
    'disputed',
  ]);
  assert.equal(PRACTICE.CLAIM_LIMITS.maxStatedProbability, 0.95);
  assert.equal(PRACTICE.CLAIM_LIMITS.maxAcceptedPerWeek, 2);
  assert.equal(PRACTICE.CLAIM_INVITATION.minimum, 1);
  assert.equal(PRACTICE.CLAIM_INVITATION.maximum, 2);
  assert.equal(PRACTICE.CLAIM_INVITATION.chosenBy, 'reader');
  assert.equal(PRACTICE.CLAIM_INVITATION.pressForMore, false);
  assert.equal(PRACTICE.VOID_AFTER_DAYS, 30);
  assert.equal(PRACTICE.DISPUTE_TIMEOUT_DAYS, 30);
});

test('a complete claim is accepted with all six fields and is scored', () => {
  const result = PRACTICE.assessClaim(claimInput());

  assert.equal(result.accepted, true);
  assert.equal(result.status, 'active');
  assert.equal(result.scored, true);
  assert.equal(result.calibrationEligible, true);
  assert.equal(result.claim.kind, 'claim');
  assert.equal(result.claim.state, 'active');
  assert.equal(result.claim.id, 'claim-1');
  assert.equal(result.claim.proposition, claimInput().proposition);
  assert.deepEqual(result.claim.settlingSource, SOURCE);
  assert.equal(result.claim.resolutionTime, RESOLUTION);
  assert.equal(result.claim.confidence, 0.7);
  assert.equal(result.claim.reasoning, claimInput().reasoning);
  assert.equal(result.claim.falsifier, claimInput().falsifier);
  assert.equal(result.claim.direction, 'up');
  assert.equal(result.claim.subject, 'US CPI November 2026');
  assert.deepEqual(result.claim.evidence, []);
  assert.deepEqual(result.claim.amendments, []);
  for (const field of PRACTICE.CLAIM_FIELDS) {
    assert.ok(result.claim[field] !== undefined, `the claim carries ${field}`);
  }
});

// inc4 fix loop (F-inc4-a-1): `proposition` must be an enumerable own data
// property, not only readable by direct access. The guard checks the descriptor
// and the enumeration path (`Object.keys`, JSON round-trip) on the accepted
// claim and through each state transition the module can return.
function assertEnumerableProposition(record, expected, label) {
  assert.ok(record, `${label} returns a claim record`);
  assert.equal(
    Object.prototype.hasOwnProperty.call(record, 'proposition'),
    true,
    `${label} carries proposition as an own property`,
  );
  assert.equal(
    Object.keys(record).includes('proposition'),
    true,
    `${label} carries proposition in Object.keys (enumerable)`,
  );

  const descriptor = Object.getOwnPropertyDescriptor(record, 'proposition');
  assert.ok(descriptor, `${label} carries a proposition property descriptor`);
  assert.equal(descriptor.enumerable, true, `${label}'s proposition descriptor is enumerable`);
  assert.ok(!('get' in descriptor), `${label}'s proposition is a data property, not an accessor`);
  assert.ok(!('set' in descriptor), `${label}'s proposition is a data property, not an accessor`);
  assert.equal(descriptor.value, expected, `${label}'s proposition value is unchanged`);

  assert.equal(Object.isFrozen(record), true, `${label} follows the module's frozen-record convention`);
  assert.equal(descriptor.writable, false, `${label}'s frozen proposition is not writable`);
  assert.equal(descriptor.configurable, false, `${label}'s frozen proposition is not configurable`);

  assert.equal(
    JSON.parse(JSON.stringify(record)).proposition,
    expected,
    `${label}'s proposition survives a JSON round-trip`,
  );
}

test('an accepted claim exposes proposition as an enumerable own data property through every state transition', () => {
  const expected = claimInput().proposition;

  const active = acceptedClaim();
  assert.equal(active.state, 'active');
  assertEnumerableProposition(active, expected, 'the accepted claim');

  const settled = PRACTICE.settleClaim({ claim: active, now: RUN_START, reading: published() });
  assert.equal(settled.status, 'settled');
  assert.equal(settled.claim.state, 'settled');
  assertEnumerableProposition(settled.claim, expected, 'the settled claim');

  const voided = PRACTICE.settleClaim({
    claim: acceptedClaim(),
    now: DAY_30,
    reading: { status: 'not_published' },
  });
  assert.equal(voided.status, 'voided');
  assert.equal(voided.claim.state, 'voided');
  assertEnumerableProposition(voided.claim, expected, 'the voided claim');

  const disputed = PRACTICE.disputeClaim({
    claim: settled.claim,
    evidence: { source: 'US Bureau of Labor Statistics', url: 'https://www.bls.gov/cpi' },
    now: '2026-12-10T10:00:00+08:00',
  });
  assert.equal(disputed.claim.state, 'disputed');
  assertEnumerableProposition(disputed.claim, expected, 'the disputed claim');
});

test('a claim missing any one acceptance field stays a draft and is not scored', () => {
  for (const field of PRACTICE.CLAIM_FIELDS) {
    const input = claimInput({ id: `claim-missing-${field}`, [field]: null });
    const result = PRACTICE.assessClaim(input);

    assert.equal(result.accepted, false, `${field} must not be optional`);
    assert.equal(result.status, 'draft', `${field} missing is a draft`);
    assert.equal(result.reason, 'incomplete');
    assert.equal(result.scored, false);
    assert.equal(result.calibrationEligible, false);
    assert.equal(result.claim, null);
    assert.ok(result.missing.includes(field), `missing names ${field}`);
  }
});

test('an empty acceptance field is incomplete as well', () => {
  const result = PRACTICE.assessClaim(claimInput({ reasoning: '   ' }));
  assert.equal(result.status, 'draft');
  assert.ok(result.missing.includes('reasoning'));
});

test('an already-announced outcome is refused', () => {
  const result = PRACTICE.assessClaim(claimInput({ outcomeAnnounced: true }));

  assert.equal(result.accepted, false);
  assert.equal(result.status, 'refused');
  assert.equal(result.reason, 'outcome_already_announced');
  assert.equal(result.claim, null);
  assert.equal(result.scored, false);
});

test('a stated probability above 95 per cent is refused, and 95 per cent is accepted', () => {
  const above = PRACTICE.assessClaim(claimInput({ confidence: 0.96 }));
  assert.equal(above.accepted, false);
  assert.equal(above.reason, 'probability_above_95_per_cent');
  assert.equal(above.claim, null);

  const atLimit = PRACTICE.assessClaim(claimInput({ confidence: 0.95 }));
  assert.equal(atLimit.accepted, true);
  assert.equal(atLimit.claim.confidence, 0.95);
});

test('a settling source that cannot be consulted is refused', () => {
  const result = PRACTICE.assessClaim(
    claimInput({ settlingSource: { ...SOURCE, consultable: false } }),
  );

  assert.equal(result.accepted, false);
  assert.equal(result.reason, 'source_not_consultable');
  assert.equal(result.claim, null);
});

test('only the latest superseded claim is scored and the original remains', () => {
  const original = acceptedClaim({ id: 'claim-original', confidence: 0.6 });
  const replacement = acceptedClaim({ id: 'claim-replacement', confidence: 0.8 });
  const result = PRACTICE.supersedeClaim({ original, replacement, now: NOW });

  assert.equal(result.superseded, true);
  assert.equal(result.original.id, 'claim-original');
  assert.equal(result.original.state, 'superseded');
  assert.equal(result.original.scored, false);
  assert.equal(result.original.calibrationEligible, false);
  assert.equal(result.replacement.id, 'claim-replacement');
  assert.equal(result.replacement.state, 'active');
  assert.equal(result.replacement.scored, true);
  assert.equal(result.replacement.supersedes, 'claim-original');
  assert.deepEqual(PRACTICE.scoredRecords([result.original, result.replacement]), [
    result.replacement,
  ]);
});

test('supersession after the resolution time is refused', () => {
  const original = acceptedClaim({ id: 'claim-late' });
  const replacement = acceptedClaim({ id: 'claim-late-replacement' });
  const result = PRACTICE.supersedeClaim({
    original,
    replacement,
    now: '2026-12-06T09:00:00+08:00',
  });

  assert.equal(result.superseded, false);
  assert.equal(result.reason, 'claim_already_resolved');
  assert.equal(result.original.state, 'active');
  assert.equal(result.replacement.state, 'active');
});

test('contradictory claims coexist, are scored separately and surface at the next review', () => {
  const up = acceptedClaim({ id: 'claim-up', direction: 'up' });
  const down = acceptedClaim({ id: 'claim-down', direction: 'down' });
  const result = PRACTICE.contradictions({ claims: [up, down] });

  assert.equal(result.pairs.length, 1);
  assert.equal(result.pairs[0].subject, 'US CPI November 2026');
  assert.deepEqual(result.pairs[0].claimIds, ['claim-up', 'claim-down']);
  assert.equal(result.surfaceAt, 'next_weekly_or_quarterly_review');
  assert.equal(PRACTICE.scoredRecords([up, down]).length, 2);
});

test('an unscored reasoning entry is visibly separate from a scored forecast', () => {
  const entry = PRACTICE.reasoningEntry({
    view: 'The Fed cuts in March 2027.',
    reasoning: 'Inflation is falling and growth is slowing.',
    now: NOW,
  });

  assert.equal(entry.kind, 'reasoning_entry');
  assert.equal(entry.state, 'recorded');
  assert.equal(entry.scored, false);
  assert.equal(entry.calibrationEligible, false);
  assert.equal(entry.claim, false);
  assert.equal(entry.view, 'The Fed cuts in March 2027.');
  assert.equal(entry.reasoning, 'Inflation is falling and growth is slowing.');
  assert.equal(PRACTICE.scoredRecords([entry]).length, 0);
});

test('settlement happens at run start and only for due claims', () => {
  const due = acceptedClaim({ id: 'claim-due' });
  const notDue = acceptedClaim({
    id: 'claim-not-due',
    resolutionTime: '2026-12-20T09:00:00+08:00',
  });

  const dueIds = PRACTICE.dueClaims({ claims: [due, notDue], now: RUN_START }).map(
    (claim) => claim.id,
  );
  assert.deepEqual(dueIds, ['claim-due']);

  const run = PRACTICE.settleDueClaims({
    claims: [due, notDue],
    now: RUN_START,
    readings: { 'claim-due': published() },
  });

  assert.deepEqual(run.settled, ['claim-due']);
  assert.equal(run.claims.find((claim) => claim.id === 'claim-due').state, 'settled');
  assert.equal(run.claims.find((claim) => claim.id === 'claim-not-due').state, 'active');
  assert.equal(run.claims.find((claim) => claim.id === 'claim-not-due').scored, true);

  const early = PRACTICE.settleClaim({ claim: notDue, now: RUN_START, reading: published() });
  assert.equal(early.status, 'not_due');
  assert.equal(early.claim.state, 'active');
});

test('a published source settles the claim with its evidence retained', () => {
  const claim = acceptedClaim();
  const result = PRACTICE.settleClaim({
    claim,
    now: RUN_START,
    reading: published(),
  });

  assert.equal(result.status, 'settled');
  assert.equal(result.claim.state, 'settled');
  assert.equal(result.claim.outcome, true);
  assert.equal(result.claim.scored, true);
  assert.equal(result.claim.calibrationEligible, true);
  assert.equal(result.claim.settledAt, RUN_START);
  assert.equal(result.claim.settlement.value, '3.1 per cent');
  assert.equal(result.claim.settlement.outcome, true);
  assert.equal(result.claim.settlement.scored, true);
  assert.deepEqual(result.claim.evidence, [EVIDENCE]);
  assert.deepEqual(result.settlement.evidence, EVIDENCE);
  assert.equal(result.settlement.source, SOURCE.name);
  assert.equal(result.reopened, false);
});

test('a revised figure before settlement settles on the revised figure with an amendment', () => {
  const claim = acceptedClaim();
  const result = PRACTICE.settleClaim({
    claim,
    now: RUN_START,
    reading: published({
      value: '3.2 per cent',
      outcome: true,
      revisedFrom: '3.1 per cent',
    }),
  });

  assert.equal(result.status, 'settled');
  assert.equal(result.claim.settlement.value, '3.2 per cent');
  assert.equal(result.claim.amendments.length, 1);
  const amendment = result.claim.amendments[0];
  assert.equal(amendment.kind, 'amendment');
  assert.equal(amendment.versionUsed, '3.2 per cent');
  assert.equal(amendment.previousVersion, '3.1 per cent');
  assert.equal(amendment.recordedAt, RUN_START);
  assert.equal(amendment.scored, false);
});

test('a post-settlement revision re-settles and keeps the original as an amendment', () => {
  const claim = acceptedClaim();
  const first = PRACTICE.settleClaim({ claim, now: RUN_START, reading: published() });
  const second = PRACTICE.reSettleClaim({
    claim: first.claim,
    revisionReported: true,
    now: '2026-12-12T08:00:00+08:00',
    reading: published({
      value: '2.9 per cent',
      outcome: false,
      revisedFrom: '3.1 per cent',
    }),
  });

  assert.equal(second.resettled, true);
  assert.equal(second.originalKept, true);
  assert.equal(second.claim.state, 'settled');
  assert.equal(second.claim.settlement.value, '2.9 per cent');
  assert.equal(second.claim.outcome, false);
  assert.equal(second.claim.amendments.length, 1);
  assert.equal(second.claim.amendments[0].kind, 'amendment');
  assert.equal(second.claim.amendments[0].kept, true);
  assert.equal(second.claim.amendments[0].originalSettlement.value, '3.1 per cent');
  assert.equal(second.claim.amendments[0].originalSettlement.scored, false);
  assert.equal(second.claim.settlement.scored, true);
});

test('an unavailable source voids the claim at 30 days and excludes it', () => {
  const claim = acceptedClaim();

  const early = PRACTICE.settleClaim({
    claim,
    now: DAY_29,
    reading: { status: 'unavailable' },
  });
  assert.equal(early.status, 'still_active');
  assert.equal(early.claim.state, 'active');
  assert.equal(early.claim.scored, true);

  const voided = PRACTICE.settleClaim({
    claim,
    now: DAY_30,
    reading: { status: 'unavailable' },
  });
  assert.equal(voided.status, 'voided');
  assert.equal(voided.claim.state, 'voided');
  assert.equal(voided.claim.voidReason, 'source_unavailable');
  assert.equal(voided.claim.scored, false);
  assert.equal(voided.claim.calibrationEligible, false);
});

test('an unreadable source voids the claim at 30 days and excludes it', () => {
  const claim = acceptedClaim();
  const voided = PRACTICE.settleClaim({
    claim,
    now: DAY_30,
    reading: { status: 'unreadable' },
  });

  assert.equal(voided.status, 'voided');
  assert.equal(voided.claim.state, 'voided');
  assert.equal(voided.claim.voidReason, 'source_unreadable');
  assert.equal(voided.claim.scored, false);
});

test('a source that never publishes voids the claim at 30 days with the reason', () => {
  const claim = acceptedClaim();
  const still = PRACTICE.settleClaim({
    claim,
    now: DAY_29,
    reading: { status: 'not_published' },
  });
  assert.equal(still.status, 'still_active');

  const voided = PRACTICE.settleClaim({
    claim,
    now: DAY_30,
    reading: { status: 'not_published' },
  });
  assert.equal(voided.status, 'voided');
  assert.equal(voided.claim.voidReason, 'source_not_published');
  assert.equal(voided.claim.scored, false);
});

test('ambiguity becomes an open outcome with a stated reason, excluded and not silently resolved', () => {
  const claim = acceptedClaim();
  const reason = 'Two reported figures disagree and the source has not clarified.';
  const opened = PRACTICE.settleClaim({
    claim,
    now: RUN_START,
    reading: { status: 'ambiguous', reason },
  });

  assert.equal(opened.status, 'open_outcome');
  assert.equal(opened.claim.state, 'open outcome');
  assert.equal(opened.claim.openOutcomeReason, reason);
  assert.equal(opened.claim.openedAt, RUN_START);
  assert.equal(opened.claim.resolved, false);
  assert.equal(opened.claim.scored, false);
  assert.equal(opened.claim.calibrationEligible, false);

  const again = PRACTICE.settleClaim({
    claim: opened.claim,
    now: '2026-12-15T08:00:00+08:00',
    reading: { status: 'ambiguous', reason },
  });
  assert.equal(again.claim.state, 'open outcome');
  assert.equal(again.claim.openedAt, RUN_START);
  assert.equal(again.claim.resolved, false);
});

test('an open outcome is resolved only by explicit confirmation', () => {
  const claim = acceptedClaim();
  const opened = PRACTICE.settleClaim({
    claim,
    now: RUN_START,
    reading: { status: 'ambiguous', reason: 'The source has not clarified.' },
  });

  const unconfirmed = PRACTICE.resolveOpenOutcome({
    claim: opened.claim,
    reading: published(),
    confirmed: false,
    now: '2026-12-15T08:00:00+08:00',
  });
  assert.equal(unconfirmed.resolved, false);
  assert.equal(unconfirmed.reason, 'confirmation_required');
  assert.equal(unconfirmed.claim.state, 'open outcome');

  const confirmed = PRACTICE.resolveOpenOutcome({
    claim: opened.claim,
    reading: published(),
    confirmed: true,
    now: '2026-12-15T08:00:00+08:00',
  });
  assert.equal(confirmed.resolved, true);
  assert.equal(confirmed.claim.state, 'settled');
  assert.equal(confirmed.claim.settlement.value, '3.1 per cent');
});

test('conflicting sources become an open outcome with the stated conflict', () => {
  const claim = acceptedClaim();
  const result = PRACTICE.settleClaim({
    claim,
    now: RUN_START,
    reading: {
      status: 'conflicting',
      reason: 'The official release and the reporting source publish different figures.',
    },
  });

  assert.equal(result.status, 'open_outcome');
  assert.equal(result.claim.state, 'open outcome');
  assert.match(result.claim.openOutcomeReason, /different figures/i);
  assert.equal(result.claim.scored, false);
});

test('an unresolved open outcome voids 30 days after it opened, with the reason', () => {
  const claim = acceptedClaim();
  const openedAt = RUN_START;
  const opened = PRACTICE.settleClaim({
    claim,
    now: openedAt,
    reading: { status: 'ambiguous', reason: 'The source has not clarified.' },
  });
  const openedMillis = Date.parse(openedAt);

  const before = PRACTICE.settleClaim({
    claim: opened.claim,
    now: new Date(openedMillis + 29 * DAY_MS).toISOString(),
    reading: { status: 'ambiguous', reason: 'The source has not clarified.' },
  });
  assert.equal(before.claim.state, 'open outcome');

  const atBoundary = PRACTICE.settleClaim({
    claim: opened.claim,
    now: new Date(openedMillis + 30 * DAY_MS).toISOString(),
    reading: { status: 'ambiguous', reason: 'The source has not clarified.' },
  });
  assert.equal(atBoundary.status, 'voided');
  assert.equal(atBoundary.claim.state, 'voided');
  assert.equal(atBoundary.claim.voidReason, 'open_outcome_unresolved');
  assert.equal(atBoundary.claim.openOutcomeReason, 'The source has not clarified.');
  assert.equal(atBoundary.claim.scored, false);
});

test('a dispute is recorded, excluded, and re-settled only on source confirmation', () => {
  const settled = PRACTICE.settleClaim({
    claim: acceptedClaim(),
    now: RUN_START,
    reading: published(),
  }).claim;
  const disputed = PRACTICE.disputeClaim({
    claim: settled,
    evidence: {
      source: 'US Bureau of Labor Statistics',
      url: 'https://www.bls.gov/cpi',
      value: '3.0 per cent',
    },
    now: '2026-12-10T10:00:00+08:00',
  });

  assert.equal(disputed.disputed, true);
  assert.equal(disputed.claim.state, 'disputed');
  assert.equal(disputed.claim.scored, false);
  assert.equal(disputed.claim.calibrationEligible, false);
  assert.equal(disputed.record.kind, 'dispute');
  assert.equal(disputed.claim.disputeRecordId, disputed.record.id);

  const resolved = PRACTICE.resolveDispute({
    claim: disputed.claim,
    sourceConfirms: true,
    now: '2026-12-12T10:00:00+08:00',
    reading: published({ value: '3.2 per cent', outcome: true }),
  });
  assert.equal(resolved.resolved, true);
  assert.equal(resolved.claim.state, 'settled');
  assert.equal(resolved.claim.settlement.value, '3.2 per cent');
});

test('a dispute not confirmed by the source is voided at 30 days', () => {
  const settled = PRACTICE.settleClaim({
    claim: acceptedClaim(),
    now: RUN_START,
    reading: published(),
  }).claim;
  const disputed = PRACTICE.disputeClaim({
    claim: settled,
    evidence: { source: 'US Bureau of Labor Statistics', url: 'https://www.bls.gov/cpi' },
    now: '2026-12-10T10:00:00+08:00',
  });

  const early = PRACTICE.resolveDispute({
    claim: disputed.claim,
    sourceConfirms: false,
    now: addDays('2026-12-10T10:00:00+08:00', 29),
  });
  assert.equal(early.resolved, false);
  assert.equal(early.claim.state, 'disputed');

  const voided = PRACTICE.resolveDispute({
    claim: disputed.claim,
    sourceConfirms: false,
    now: addDays('2026-12-10T10:00:00+08:00', 30),
  });
  assert.equal(voided.resolved, true);
  assert.equal(voided.claim.state, 'voided');
  assert.equal(voided.claim.voidReason, 'dispute_not_confirmed');
  assert.equal(voided.claim.scored, false);
});

test('a publication after the void does not reopen the claim, and a new claim may be recorded', () => {
  const claim = acceptedClaim();
  const voided = PRACTICE.settleClaim({
    claim,
    now: DAY_30,
    reading: { status: 'not_published' },
  }).claim;

  const lateReading = PRACTICE.settleClaim({
    claim: voided,
    now: '2027-01-05T09:00:00+08:00',
    reading: published(),
  });
  assert.equal(lateReading.status, 'voided');
  assert.equal(lateReading.reopened, false);
  assert.equal(lateReading.reason, 'post_void_publication_does_not_reopen');
  assert.equal(lateReading.claim.state, 'voided');

  const fresh = PRACTICE.assessClaim(claimInput({ id: 'claim-new-after-void' }));
  assert.equal(fresh.accepted, true);
  assert.equal(fresh.claim.id, 'claim-new-after-void');
});

test("a settled claim's source is re-read only on a reported revision", () => {
  const settled = PRACTICE.settleClaim({
    claim: acceptedClaim(),
    now: RUN_START,
    reading: published(),
  }).claim;

  const quiet = PRACTICE.shouldReReadSource({ claim: settled, revisionReported: false });
  assert.equal(quiet.reread, false);
  assert.equal(quiet.reason, 'no_reported_revision');

  const sourceRevision = PRACTICE.shouldReReadSource({
    claim: settled,
    revisionReported: true,
    reportedBy: 'source',
  });
  assert.equal(sourceRevision.reread, true);

  const readerRevision = PRACTICE.shouldReReadSource({
    claim: settled,
    revisionReported: true,
    reportedBy: 'reader',
  });
  assert.equal(readerRevision.reread, true);

  const due = PRACTICE.shouldReReadSource({
    claim: acceptedClaim(),
    revisionReported: false,
  });
  assert.equal(due.reread, true);

  const refused = PRACTICE.reSettleClaim({
    claim: settled,
    revisionReported: false,
    now: '2026-12-12T08:00:00+08:00',
    reading: published({ value: '3.2 per cent' }),
  });
  assert.equal(refused.resettled, false);
  assert.equal(refused.reason, 'no_reported_revision');
  assert.equal(refused.claim.settlement.value, '3.1 per cent');
});

test('a rehearsal triggers on a high-impact release and on a policy surprise', () => {
  const release = PRACTICE.rehearsalTrigger({
    releases: [{ name: 'US CPI', highImpact: true }],
  });
  assert.equal(release.triggered, true);
  assert.ok(release.triggers.some((trigger) => trigger.kind === 'high_impact_release'));

  const quietRelease = PRACTICE.rehearsalTrigger({
    releases: [{ name: 'Existing home sales', highImpact: false }],
  });
  assert.equal(quietRelease.triggered, false);

  const surprise = PRACTICE.rehearsalTrigger({
    surprises: [{ kind: 'policy_surprise' }],
  });
  assert.equal(surprise.triggered, true);
  assert.ok(surprise.triggers.some((trigger) => trigger.kind === 'policy_surprise'));
});

test('a 2-standard-deviation move triggers a rehearsal in each of the eight equity indices', () => {
  assert.deepEqual(PRACTICE.REHEARSAL_EQUITY_INDICES, [
    'S&P 500',
    'Nasdaq 100',
    'STOXX 600',
    'Nikkei 225',
    'Hang Seng',
    'CSI 300',
    'Shanghai Composite',
    'Shenzhen Component',
  ]);
  const dailyChanges = Array.from({ length: 60 }, (_, index) => (index % 2 === 0 ? 0.5 : -0.5));

  for (const instrument of PRACTICE.REHEARSAL_EQUITY_INDICES) {
    const result = PRACTICE.rehearsalTrigger({
      moves: [{ instrument, change: 1.2, dailyChanges }],
    });
    assert.equal(result.triggered, true, `${instrument} must trigger at 2 standard deviations`);
    assert.ok(
      result.triggers.some(
        (trigger) => trigger.kind === 'large_move' && trigger.instrument === instrument,
      ),
    );
  }
});

test('a large move outside the eight equity indices does not trigger a rehearsal', () => {
  const dailyChanges = Array.from({ length: 60 }, (_, index) => (index % 2 === 0 ? 0.5 : -0.5));

  for (const instrument of ['Brent', 'gold', 'copper', 'US 10-year yield', 'USD/JPY']) {
    const result = PRACTICE.rehearsalTrigger({
      moves: [{ instrument, change: 1.2, dailyChanges }],
    });
    assert.equal(result.triggered, false, `${instrument} must not trigger`);
  }

  const under = PRACTICE.rehearsalTrigger({
    moves: [{ instrument: 'S&P 500', change: 0.8, dailyChanges }],
  });
  assert.equal(under.triggered, false);

  const tooShort = PRACTICE.rehearsalTrigger({
    moves: [{ instrument: 'S&P 500', change: 1.2, dailyChanges: dailyChanges.slice(0, 59) }],
  });
  assert.equal(tooShort.triggered, false);
});

test('a rehearsal presents the situation, the information at the time and a forced choice', () => {
  const offer = PRACTICE.rehearsalOffer({
    trigger: { kind: 'policy_surprise' },
    situation: 'The central bank raises rates unexpectedly at the December meeting.',
    informationAvailable: 'The decision, the statement and the prior consensus are known.',
    forcedChoice: 'Buy, hold or sell the long-duration position?',
  });

  assert.equal(offer.offered, true);
  assert.equal(offer.requiresAcceptance, true);
  assert.equal(offer.situation, 'The central bank raises rates unexpectedly at the December meeting.');
  assert.equal(offer.informationAvailable, 'The decision, the statement and the prior consensus are known.');
  assert.equal(offer.forcedChoice, 'Buy, hold or sell the long-duration position?');

  const incomplete = PRACTICE.rehearsalOffer({
    trigger: { kind: 'policy_surprise' },
    situation: 'The central bank raises rates unexpectedly.',
    informationAvailable: 'The decision is known.',
  });
  assert.equal(incomplete.offered, false);
  assert.ok(incomplete.missing.includes('forcedChoice'));
});

test('a declined rehearsal is recorded as a rehearsal and becomes no claim', () => {
  const offer = PRACTICE.rehearsalOffer({
    trigger: { kind: 'policy_surprise' },
    situation: 'The central bank raises rates unexpectedly.',
    informationAvailable: 'The decision is known.',
    forcedChoice: 'Hold or reduce duration?',
  });
  const outcome = PRACTICE.rehearsalOutcome({
    rehearsal: offer,
    accepted: false,
    now: RUN_START,
  });

  assert.equal(outcome.state, 'declined');
  assert.equal(outcome.becameClaim, false);
  assert.equal(outcome.claim, null);
  assert.equal(outcome.record.kind, 'rehearsal');
  assert.equal(outcome.record.state, 'declined');

  // 9.10 clarification: a declined rehearsal is recorded as a gap (H-12).
  const gap =
    outcome.gapRecord ??
    (Array.isArray(outcome.records) ? outcome.records.find((record) => record.kind === 'gap_record') : undefined);
  assert.ok(gap, 'a declined rehearsal yields an open gap_record');
  assert.equal(gap.kind, 'gap_record');
  assert.equal(gap.state, 'open');
  assert.match(JSON.stringify(gap), /rehearsal/i, 'the gap references the declined rehearsal');
});

test('an accepted rehearsal becomes a claim only when it satisfies FR-21', () => {
  const offer = PRACTICE.rehearsalOffer({
    trigger: { kind: 'policy_surprise' },
    situation: 'The central bank raises rates unexpectedly.',
    informationAvailable: 'The decision is known.',
    forcedChoice: 'Hold or reduce duration?',
  });

  const complete = PRACTICE.rehearsalOutcome({
    rehearsal: offer,
    accepted: true,
    now: RUN_START,
    answer: claimInput({ id: 'claim-rehearsed' }),
  });
  assert.equal(complete.becameClaim, true);
  assert.equal(complete.state, 'answered');
  assert.equal(complete.claim.state, 'active');

  const incomplete = PRACTICE.rehearsalOutcome({
    rehearsal: offer,
    accepted: true,
    now: RUN_START,
    answer: { proposition: 'The Fed holds in December.', confidence: 0.6 },
  });
  assert.equal(incomplete.becameClaim, false);
  assert.equal(incomplete.state, 'answered');
  assert.equal(incomplete.reason, 'incomplete');
  assert.equal(incomplete.claim, null);
  assert.equal(incomplete.record.kind, 'rehearsal');
});

test('the claim invitation is one or two claims a week, reader-chosen, with no press for more', () => {
  const invitation = PRACTICE.claimInvitation();

  assert.equal(invitation.minimum, 1);
  assert.equal(invitation.maximum, 2);
  assert.equal(invitation.chosenBy, 'reader');
  assert.equal(invitation.pressForMore, false);
  assert.equal(invitation.remaining, 2);

  const full = PRACTICE.claimInvitation({ acceptedThisWeek: 2 });
  assert.equal(full.remaining, 0);
  assert.equal(full.pressForMore, false);
});

test('a third claim in one week is refused under the weekly limit', () => {
  const result = PRACTICE.assessClaim(claimInput({ acceptedThisWeek: 2 }));

  assert.equal(result.accepted, false);
  assert.equal(result.status, 'refused');
  assert.equal(result.reason, 'weekly_claim_limit');
  assert.equal(result.claim, null);
});

test('a claim carries no personal financial data', () => {
  const claim = acceptedClaim();

  for (const key of Object.keys(claim)) {
    assert.doesNotMatch(
      key,
      /holding|balance|\bpositions?\b|cost.?basis|account|net.?worth|currency|money|portfolio/i,
      `the practice record must not carry ${key}`,
    );
  }
  assert.equal(claim.costBasis, undefined);
  assert.equal(claim.holdings, undefined);
  assert.equal(claim.netWorth, undefined);
  for (const field of PRACTICE.CLAIM_FIELDS) {
    assert.ok(claim[field] !== undefined, `the public-event field ${field} is present`);
  }
});


test('run-start settlement voids an open outcome at exactly thirty days, keeping the reason (H-5)', () => {
  const active = acceptedClaim({ id: 'claim-open-outcome' });
  const opened = PRACTICE.settleClaim({
    claim: active,
    now: RUN_START,
    reading: { status: 'ambiguous', reason: 'two figures' },
  });
  assert.equal(opened.claim.state, 'open outcome');
  assert.equal(opened.claim.openedAt, RUN_START);

  const before = PRACTICE.settleDueClaims({
    claims: [opened.claim],
    now: addDays(RUN_START, 29),
  });
  assert.equal(before.claims[0].state, 'open outcome', 'it stays open before thirty days');
  assert.deepEqual(before.voided, []);

  const atBoundary = PRACTICE.settleDueClaims({
    claims: [opened.claim],
    now: addDays(RUN_START, 30),
  });
  assert.deepEqual(atBoundary.voided, ['claim-open-outcome']);
  const voided = atBoundary.claims[0];
  assert.equal(voided.state, 'voided');
  assert.equal(voided.voidReason, 'open_outcome_unresolved');
  assert.equal(voided.voidedAt, addDays(RUN_START, 30));
  assert.equal(voided.openOutcomeReason, 'two figures', 'the stated reason is kept');
  assert.equal(voided.scored, false);
  assert.equal(voided.calibrationEligible, false);
});

test('run-start settlement voids an unresolved dispute at exactly thirty days (H-5)', () => {
  const settled = PRACTICE.settleClaim({
    claim: acceptedClaim({ id: 'claim-disputed' }),
    now: RUN_START,
    reading: published(),
  }).claim;
  const disputed = PRACTICE.disputeClaim({
    claim: settled,
    evidence: { ...EVIDENCE },
    now: RUN_START,
  });
  assert.equal(disputed.claim.state, 'disputed');
  assert.equal(disputed.claim.disputedAt, RUN_START);

  const before = PRACTICE.settleDueClaims({
    claims: [disputed.claim],
    now: addDays(RUN_START, 29),
  });
  assert.equal(before.claims[0].state, 'disputed', 'it stays disputed before thirty days');
  assert.deepEqual(before.voided, []);

  const atBoundary = PRACTICE.settleDueClaims({
    claims: [disputed.claim],
    now: addDays(RUN_START, 30),
  });
  assert.deepEqual(atBoundary.voided, ['claim-disputed']);
  assert.equal(atBoundary.claims[0].state, 'voided');
  assert.equal(atBoundary.claims[0].voidReason, 'dispute_not_confirmed');
  assert.equal(atBoundary.claims[0].scored, false);
  assert.equal(atBoundary.claims[0].calibrationEligible, false);
});

test('the open-outcome state has one canonical spelling and the legacy alias behaves identically (H-7)', () => {
  assert.ok(PRACTICE.CLAIM_STATES.includes('open outcome'), 'open outcome is the canonical claim state');
  assert.equal(
    PRACTICE.CLAIM_STATES.includes('open_outcome'),
    false,
    'the legacy machine spelling is not a second persisted state',
  );

  // One claim is opened into an open outcome by an ambiguous reading.
  const opened = PRACTICE.settleClaim({
    claim: acceptedClaim({ id: 'claim-canonical' }),
    now: RUN_START,
    reading: { status: 'ambiguous', reason: 'two figures' },
  }).claim;
  assert.equal(opened.state, 'open outcome');
  assert.equal(opened.openedAt, RUN_START);

  // The same record persisted under the legacy machine spelling.
  const legacy = Object.freeze({ ...opened, id: 'claim-legacy', state: 'open_outcome' });

  // Both transition back to the one canonical spelling before the deadline.
  const canonicalBefore = PRACTICE.settleClaim({
    claim: opened,
    now: addDays(RUN_START, 1),
    reading: { status: 'ambiguous', reason: 'two figures' },
  });
  const legacyBefore = PRACTICE.settleClaim({
    claim: legacy,
    now: addDays(RUN_START, 1),
    reading: { status: 'ambiguous', reason: 'two figures' },
  });
  assert.equal(canonicalBefore.claim.state, 'open outcome');
  assert.equal(legacyBefore.claim.state, 'open outcome', 'the alias transitions to the canonical state');
  assert.equal(legacyBefore.claim.openedAt, RUN_START, 'the alias keeps the opened instant');

  // Both void identically at thirty days, keeping the same reason.
  const canonicalLater = PRACTICE.settleClaim({
    claim: opened,
    now: addDays(RUN_START, 30),
    reading: { status: 'ambiguous' },
  });
  const legacyLater = PRACTICE.settleClaim({
    claim: legacy,
    now: addDays(RUN_START, 30),
    reading: { status: 'ambiguous' },
  });
  assert.equal(canonicalLater.status, 'voided');
  assert.equal(legacyLater.status, 'voided');
  assert.equal(legacyLater.claim.state, 'voided');
  assert.equal(legacyLater.claim.voidReason, canonicalLater.claim.voidReason);

  // Calibration buckets both the canonical state and a persisted legacy
  // 'open_outcome' as an open outcome.
  const report = CALIBRATION.calibrationReport({ claims: [opened, legacy] });
  assert.equal(report.excluded.openOutcomes, 2, 'both spellings bucket as openOutcomes');
});

test('a numeric revisedFrom settles at version 2 with exactly one amendment, as a string does (H-9)', () => {
  for (const revisedFrom of [2.9, '2.9']) {
    const result = PRACTICE.settleClaim({
      claim: acceptedClaim({ id: `claim-revised-${String(revisedFrom)}` }),
      now: RUN_START,
      reading: published({ value: '3.1 per cent', revisedFrom }),
    });
    assert.equal(result.status, 'settled');
    assert.equal(result.claim.settlement.version, 2, `version 2 for ${String(revisedFrom)}`);
    assert.equal(result.claim.amendments.length, 1, `one claim amendment for ${String(revisedFrom)}`);
    assert.equal(result.amendments.length, 1, `one result amendment for ${String(revisedFrom)}`);
    assert.equal(String(result.claim.amendments[0].previousVersion), '2.9');
    assert.equal(result.claim.amendments[0].kind, 'amendment');
  }
});

test('a non-scalar revisedFrom is refused without settling or recording an amendment (H-9)', () => {
  let outcome = null;
  let error = null;
  try {
    outcome = PRACTICE.settleClaim({
      claim: acceptedClaim({ id: 'claim-bad-revision' }),
      now: RUN_START,
      reading: published({ revisedFrom: { amount: 2.9 } }),
    });
  } catch (caught) {
    error = caught;
  }

  if (error !== null) {
    assert.ok(error instanceof TypeError, 'a non-scalar revision is a TypeError');
    assert.match(String(error.message), /revis|invalid|scalar/i);
    return;
  }
  assert.notEqual(outcome.status, 'settled', 'a non-scalar revision does not settle');
  assert.equal(outcome.claim.state, 'active');
  assert.equal((outcome.claim.amendments ?? []).length, 0, 'no claim amendment is recorded');
  assert.equal((outcome.amendments ?? []).length, 0, 'no result amendment is recorded');
});

test('a stated confidence of zero is accepted; 0.95 is accepted and 0.96 is refused (H-19)', () => {
  const zero = PRACTICE.assessClaim(claimInput({ confidence: 0 }));
  assert.equal(zero.accepted, true, 'zero is a stated probability');
  assert.equal(zero.status, 'active');
  assert.equal(zero.claim.state, 'active');
  assert.equal(zero.claim.confidence, 0);

  const atLimit = PRACTICE.assessClaim(claimInput({ confidence: 0.95 }));
  assert.equal(atLimit.accepted, true);

  const above = PRACTICE.assessClaim(claimInput({ confidence: 0.96 }));
  assert.equal(above.accepted, false);
  assert.equal(above.reason, 'probability_above_95_per_cent');
});

test('a rehearsal answer cannot bypass the two-claims-a-week limit (H-25)', () => {
  const offer = PRACTICE.rehearsalOffer({
    trigger: { kind: 'policy_surprise' },
    situation: 'The central bank raises rates unexpectedly.',
    informationAvailable: 'The decision is known.',
    forcedChoice: 'Hold or reduce duration?',
  });

  const atLimit = PRACTICE.rehearsalOutcome({
    rehearsal: offer,
    accepted: true,
    acceptedThisWeek: 2,
    now: RUN_START,
    answer: claimInput({ id: 'claim-rehearsal-third' }),
  });
  assert.equal(atLimit.becameClaim, false, 'the third claim in the week is not accepted');
  assert.equal(atLimit.claim, null);
  assert.equal(atLimit.reason, 'weekly_claim_limit');
  assert.equal(atLimit.state, 'answered');
  assert.equal(atLimit.record.claim, false);

  const second = PRACTICE.rehearsalOutcome({
    rehearsal: offer,
    accepted: true,
    acceptedThisWeek: 1,
    now: RUN_START,
    answer: claimInput({ id: 'claim-rehearsal-second' }),
  });
  assert.equal(second.becameClaim, true, 'the second claim in the week is accepted');
  assert.equal(second.claim.state, 'active');
});

test('a non-scalar revision is refused on every settlement path (NEW-26)', () => {
  for (const revisedFrom of [{ figure: '3.1' }, [3.1], false]) {
    const label = JSON.stringify(revisedFrom);

    const settled = PRACTICE.settleClaim({
      claim: acceptedClaim({ id: 'claim-re' }),
      now: RUN_START,
      reading: published(),
    }).claim;

    const re = PRACTICE.reSettleClaim({
      claim: settled,
      revisionReported: true,
      now: addDays(RUN_START, 2),
      reading: published({ value: '3.2 per cent', revisedFrom }),
    });
    assert.equal(re.resettled, false, `reSettleClaim refuses ${label}`);
    assert.equal(re.reason, 'revision_not_scalar');
    assert.equal((re.amendments ?? []).length, 0, `reSettleClaim writes no amendment for ${label}`);
    assert.equal(re.claim.state, 'settled', 'the settled claim is unchanged');

    const opened = PRACTICE.settleClaim({
      claim: acceptedClaim({ id: 'claim-open' }),
      now: RUN_START,
      reading: { status: 'ambiguous', reason: 'two figures' },
    }).claim;
    const resolvedOpen = PRACTICE.resolveOpenOutcome({
      claim: opened,
      confirmed: true,
      now: addDays(RUN_START, 2),
      reading: published({ revisedFrom }),
    });
    assert.equal(resolvedOpen.resolved, false, `resolveOpenOutcome refuses ${label}`);
    assert.equal(resolvedOpen.reason, 'revision_not_scalar');
    assert.equal(resolvedOpen.claim.state, 'open outcome', 'the open outcome is unchanged');
    assert.equal(resolvedOpen.claim.amendments.length, 0, `resolveOpenOutcome writes no amendment for ${label}`);

    const disputed = PRACTICE.disputeClaim({
      claim: settled,
      evidence: { ...EVIDENCE },
      now: addDays(RUN_START, 1),
    }).claim;
    const resolvedDispute = PRACTICE.resolveDispute({
      claim: disputed,
      sourceConfirms: true,
      now: addDays(RUN_START, 2),
      reading: published({ revisedFrom }),
    });
    assert.equal(resolvedDispute.resolved, false, `resolveDispute refuses ${label}`);
    assert.equal(resolvedDispute.reason, 'revision_not_scalar');
    assert.equal(resolvedDispute.claim.state, 'disputed', 'the disputed claim is unchanged');
    assert.equal(resolvedDispute.claim.amendments.length, 0, `resolveDispute writes no amendment for ${label}`);
  }
});

test('numeric and string revisions still settle on every settlement path with one amendment (NEW-26)', () => {
  for (const revisedFrom of [3.1, '3.1']) {
    const label = String(revisedFrom);

    const settled = PRACTICE.settleClaim({
      claim: acceptedClaim({ id: `claim-re-${label}` }),
      now: RUN_START,
      reading: published(),
    }).claim;
    const re = PRACTICE.reSettleClaim({
      claim: settled,
      revisionReported: true,
      now: addDays(RUN_START, 2),
      reading: published({ value: '3.2 per cent', revisedFrom }),
    });
    assert.equal(re.resettled, true, `reSettleClaim settles the ${label} revision`);
    assert.equal(re.amendments.length, 1, `reSettleClaim records one amendment for ${label}`);
    assert.equal(String(re.amendments[0].previousVersion), '3.1');

    const opened = PRACTICE.settleClaim({
      claim: acceptedClaim({ id: `claim-open-${label}` }),
      now: RUN_START,
      reading: { status: 'ambiguous', reason: 'two figures' },
    }).claim;
    const resolvedOpen = PRACTICE.resolveOpenOutcome({
      claim: opened,
      confirmed: true,
      now: addDays(RUN_START, 2),
      reading: published({ revisedFrom }),
    });
    assert.equal(resolvedOpen.resolved, true, `resolveOpenOutcome settles the ${label} revision`);
    assert.equal(resolvedOpen.claim.state, 'settled');
    assert.equal(resolvedOpen.claim.amendments.length, 1, `resolveOpenOutcome records one amendment for ${label}`);

    const disputed = PRACTICE.disputeClaim({
      claim: settled,
      evidence: { ...EVIDENCE },
      now: addDays(RUN_START, 1),
    }).claim;
    const resolvedDispute = PRACTICE.resolveDispute({
      claim: disputed,
      sourceConfirms: true,
      now: addDays(RUN_START, 2),
      reading: published({ revisedFrom }),
    });
    assert.equal(resolvedDispute.resolved, true, `resolveDispute settles the ${label} revision`);
    assert.equal(resolvedDispute.claim.state, 'settled');
    assert.equal(resolvedDispute.claim.amendments.length, 1, `resolveDispute records one amendment for ${label}`);
  }
});


test('two accepted claims without an explicit id get distinct generated ids (H-14)', () => {
  const first = PRACTICE.assessClaim(claimInput({ id: undefined })).claim;
  const second = PRACTICE.assessClaim(claimInput({ id: undefined })).claim;

  assert.ok(first.id, 'the first claim carries an id');
  assert.ok(second.id, 'the second claim carries an id');
  assert.equal(typeof first.id, 'string');
  assert.notEqual(first.id, second.id, 'claims created without an id do not collide');
});

test('a reading keyed to one claim settles only that claim (H-14)', () => {
  const first = PRACTICE.assessClaim(
    claimInput({ id: undefined, proposition: 'US CPI prints at or above 3.0 per cent.' }),
  ).claim;
  const second = PRACTICE.assessClaim(
    claimInput({ id: undefined, proposition: 'Payrolls print below 150,000.' }),
  ).claim;
  assert.notEqual(first.id, second.id);

  const batch = PRACTICE.settleDueClaims({
    claims: [first, second],
    now: RUN_START,
    readings: { [first.id]: published() },
  });

  assert.deepEqual(batch.settled, [first.id], 'only the keyed claim settles');
  assert.equal(
    batch.claims.find((claim) => claim.id === first.id).state,
    'settled',
  );
  assert.equal(
    batch.claims.find((claim) => claim.id === second.id).state,
    'active',
    'the unkeyed claim is not settled by the other reading',
  );
  assert.equal(
    batch.claims.find((claim) => claim.id === second.id).settlement,
    undefined,
  );
});


test('a published reading without a boolean outcome does not settle (A-16)', () => {
  const claim = acceptedClaim({ id: 'claim-outcome-shape' });

  const stringOutcome = PRACTICE.settleClaim({
    claim,
    now: RUN_START,
    reading: { status: 'published', outcome: 'yes', value: '3.1 per cent' },
  });
  assert.notEqual(stringOutcome.status, 'settled', 'a string outcome does not settle');
  assert.notEqual(stringOutcome.claim.state, 'settled');

  const missingOutcome = PRACTICE.settleClaim({
    claim,
    now: RUN_START,
    reading: { status: 'published', value: '3.1 per cent' },
  });
  assert.notEqual(missingOutcome.status, 'settled', 'a missing outcome does not settle');
  assert.notEqual(missingOutcome.claim.state, 'settled');

  const report = CALIBRATION.calibrationReport({
    claims: [stringOutcome.claim, missingOutcome.claim],
  });
  assert.equal(report.totalResolved, 0, 'no malformed outcome enters calibration');

  const booleanOutcome = PRACTICE.settleClaim({
    claim,
    now: RUN_START,
    reading: { status: 'published', outcome: true, value: '3.1 per cent' },
  });
  assert.equal(booleanOutcome.status, 'settled');
  assert.equal(booleanOutcome.claim.outcome, true);
  assert.equal(booleanOutcome.claim.state, 'settled');
});

test('disputing the same claim twice does not reuse the record id (A-20)', () => {
  const settled = PRACTICE.settleClaim({
    claim: acceptedClaim({ id: 'claim-dispute-twice' }),
    now: RUN_START,
    reading: published(),
  }).claim;

  const first = PRACTICE.disputeClaim({ claim: settled, evidence: { ...EVIDENCE }, now: RUN_START });
  const second = PRACTICE.disputeClaim({
    claim: first.claim,
    evidence: { ...EVIDENCE },
    now: addDays(RUN_START, 1),
  });

  if (second.disputed === false) return; // refusing a second dispute is also acceptable
  assert.ok(second.record, 'the second dispute is recorded');
  assert.notEqual(second.record.id, first.record.id, 'the two dispute records keep distinct ids');
  assert.equal(new Set([first.record.id, second.record.id]).size, 2);
});


test('a non-boolean outcome does not settle through reSettleClaim, resolveOpenOutcome or resolveDispute (B-1)', () => {
  const settled = PRACTICE.settleClaim({
    claim: acceptedClaim({ id: 'claim-path-shape' }),
    now: RUN_START,
    reading: published(),
  }).claim;
  const opened = PRACTICE.settleClaim({
    claim: acceptedClaim({ id: 'claim-open-path' }),
    now: RUN_START,
    reading: { status: 'ambiguous', reason: 'two figures' },
  }).claim;
  const disputed = PRACTICE.disputeClaim({ claim: settled, evidence: { ...EVIDENCE }, now: RUN_START }).claim;

  for (const reading of [
    { status: 'published', outcome: 'yes', value: '3.1 per cent' },
    { status: 'published', value: '3.1 per cent' },
  ]) {
    const re = PRACTICE.reSettleClaim({
      claim: settled,
      revisionReported: true,
      now: addDays(RUN_START, 1),
      reading,
    });
    assert.notEqual(re.resettled, true, 'reSettleClaim does not resettle a malformed outcome');
    assert.notEqual(re.claim.state, 'settled');

    const resolvedOpen = PRACTICE.resolveOpenOutcome({
      claim: opened,
      confirmed: true,
      now: addDays(RUN_START, 1),
      reading,
    });
    assert.notEqual(resolvedOpen.resolved, true, 'resolveOpenOutcome does not settle a malformed outcome');
    assert.notEqual(resolvedOpen.claim.state, 'settled');

    const resolvedDispute = PRACTICE.resolveDispute({
      claim: disputed,
      sourceConfirms: true,
      now: addDays(RUN_START, 1),
      reading,
    });
    assert.notEqual(resolvedDispute.resolved, true, 'resolveDispute does not settle a malformed outcome');
    assert.notEqual(resolvedDispute.claim.state, 'settled');

    const report = CALIBRATION.calibrationReport({
      claims: [re.claim, resolvedOpen.claim, resolvedDispute.claim],
    });
    assert.equal(report.totalResolved, 0, 'no malformed outcome enters calibration');
  }

  // A boolean outcome still settles on all four paths.
  const booleanReading = published();
  assert.equal(
    PRACTICE.reSettleClaim({ claim: settled, revisionReported: true, now: addDays(RUN_START, 1), reading: booleanReading }).resettled,
    true,
  );
  assert.equal(
    PRACTICE.resolveOpenOutcome({ claim: opened, confirmed: true, now: addDays(RUN_START, 1), reading: booleanReading }).resolved,
    true,
  );
  assert.equal(
    PRACTICE.resolveDispute({ claim: disputed, sourceConfirms: true, now: addDays(RUN_START, 1), reading: booleanReading }).resolved,
    true,
  );
  const settledAgain = PRACTICE.settleClaim({
    claim: acceptedClaim({ id: 'claim-boolean-path' }),
    now: RUN_START,
    reading: booleanReading,
  });
  assert.equal(settledAgain.status, 'settled');
});


test('a refused open outcome carries no stale outcome, settledAt or settlement (C-11)', () => {
  const settled = PRACTICE.settleClaim({
    claim: acceptedClaim({ id: 'claim-c11' }),
    now: RUN_START,
    reading: published(),
  }).claim;
  assert.equal(settled.state, 'settled');
  assert.equal(settled.outcome, true);

  const refused = PRACTICE.resolveOpenOutcome({
    claim: settled,
    confirmed: true,
    now: addDays(RUN_START, 1),
    reading: { status: 'published', outcome: 'yes', value: '3.1 per cent' },
  });
  assert.equal(refused.resolved, false);
  assert.equal(refused.claim.state, 'open outcome');
  for (const field of ['outcome', 'settledAt', 'settlement']) {
    assert.ok(
      refused.claim[field] === undefined || refused.claim[field] === null,
      `${field} is cleared on the refusal record`,
    );
  }
  assert.equal(refused.claim.scored, false);
});
