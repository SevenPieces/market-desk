/**
 * Market Desk — the practice loop (design FR-21 to FR-25, FR-39 and 9.10).
 *
 * Pure functions over plain claim records. The module reads no clock, writes no
 * file and holds no mutable state: every time is passed in by the caller as an
 * ISO 8601 instant in the one declared zone, Asia/Shanghai (+08:00). A claim is
 * a frozen record: a state change returns a new record and the original remains.
 *
 * A claim record is `{ id, kind: 'claim', state, createdAt, proposition,
 * settlingSource, resolutionTime, confidence, reasoning, falsifier, direction,
 * subject, scored, calibrationEligible, amendments, evidence }`. A reasoning
 * entry is an unscored `{ kind: 'reasoning_entry', state: 'recorded', view,
 * reasoning, ... }` and is never counted in calibration. No claim field carries
 * personal financial data: the practice record holds claims about public events
 * only (NG-2, P-3).
 */
import { randomUUID } from 'node:crypto';
import { CLAIM_LIMITS as FIXED_CLAIM_LIMITS, TAPE_INSTRUMENTS } from './parameters.mjs';
import { normalizeClaimState } from './records.mjs';
import { safeText, toMillis } from './time.mjs';

/** Read a claim id safely, mapping throwing getters to a bounded placeholder. */
function safeReadId(claim) {
  try {
    return claim?.id;
  } catch {
    return '[unprintable]';
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The claim states of 9.10, in record order, in their canonical spelling. */
export const CLAIM_STATES = deepFreeze([
  'draft',
  'active',
  'superseded',
  'open outcome',
  'settled',
  'voided',
  'disputed',
]);

/** The six FR-21 acceptance fields, in order. */
export const CLAIM_FIELDS = deepFreeze([
  'proposition',
  'settlingSource',
  'resolutionTime',
  'confidence',
  'reasoning',
  'falsifier',
]);

/** The fixed claim limits of 9.8: at most 95 per cent and two accepted a week. */
export const CLAIM_LIMITS = FIXED_CLAIM_LIMITS;

/** The claim invitation of FR-39: one or two claims a week, chosen by the reader. */
export const CLAIM_INVITATION = deepFreeze({
  minimum: 1,
  maximum: 2,
  chosenBy: 'reader',
  pressForMore: false,
});

/** A claim is voided thirty days past resolution (9.8, FR-22). */
export const VOID_AFTER_DAYS = 30;

/** A dispute is voided thirty days after it is raised (9.8, FR-22). */
export const DISPUTE_TIMEOUT_DAYS = 30;

/** The three FR-24 rehearsal triggers. */
export const REHEARSAL_TRIGGERS = deepFreeze([
  'high_impact_release',
  'policy_surprise',
  'large_move',
]);

/** The eight 9.8 equity indices, in tape order; only these carry a large move. */
export const REHEARSAL_EQUITY_INDICES = deepFreeze(TAPE_INSTRUMENTS.slice(0, 8));

/** The statuses a source reading may carry at settlement. */
const READING_STATUSES = deepFreeze([
  'published',
  'not_published',
  'unavailable',
  'unreadable',
  'ambiguous',
  'conflicting',
]);

/** The claim states that never pair as a contradiction (FR-21). */
const NON_PAIRING_STATES = deepFreeze(['draft', 'superseded', 'voided', 'disputed']);

/** The reading statuses that keep a claim active until the thirty-day void. */
const UNREAD_REASONS = deepFreeze({
  not_published: 'source_not_published',
  unavailable: 'source_unavailable',
  unreadable: 'source_unreadable',
});

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/** A revision figure is a scalar: a non-empty string or a finite number (FR-22). */
function isRevisionFigure(value) {
  return hasText(value) || (typeof value === 'number' && Number.isFinite(value));
}

/** The refusal reason for a non-scalar revised figure, or null when it is fine. */
function revisionProblem(reading) {
  const revisedFrom = reading?.revisedFrom;
  if (revisedFrom === undefined || revisedFrom === null) return null;
  return isRevisionFigure(revisedFrom) ? null : 'revision_not_scalar';
}

function isPresentSource(source) {
  return source !== null && typeof source === 'object' && hasText(source.name);
}

function missingFields(input) {
  const missing = [];
  if (!hasText(input.proposition)) missing.push('proposition');
  if (!isPresentSource(input.settlingSource)) missing.push('settlingSource');
  if (!hasText(input.resolutionTime)) missing.push('resolutionTime');
  if (!Number.isFinite(input.confidence) || input.confidence < 0) missing.push('confidence');
  if (!hasText(input.reasoning)) missing.push('reasoning');
  if (!hasText(input.falsifier)) missing.push('falsifier');
  return missing;
}

function cloneClaim(claim, overrides = {}) {
  try {
    return Object.freeze({ ...claim, ...overrides });
  } catch {
    throw new TypeError('claim content could not be read: invalid or unprintable value');
  }
}

function frozenSource(source) {
  return Object.freeze({
    name: source.name,
    url: source.url ?? null,
    consultable: source.consultable !== false,
  });
}

function frozenReading(reading) {
  if (reading === null || typeof reading !== 'object') return Object.freeze({ status: 'not_published' });
  try {
    return Object.freeze({ ...reading });
  } catch {
    throw new TypeError('reading content could not be read: invalid or unprintable value');
  }
}

function voidRecord(claim, reason, now) {
  return cloneClaim(claim, {
    state: 'voided',
    voidReason: reason,
    voidedAt: now,
    scored: false,
    calibrationEligible: false,
    resolved: true,
  });
}

const OUTCOME_PROBLEM = 'source_outcome_missing_or_invalid';

/** A reading that cannot settle: the claim becomes an open outcome, not a miss. */
function openOutcomeRefusal(claim, now, reason) {
  // A refused settlement is unresolved: no stale outcome, settlement or
  // settled time may survive from a previous settlement (C-11).
  return cloneClaim(claim, {
    state: 'open outcome',
    openOutcomeReason: reason,
    openedAt: claim.openedAt ?? now,
    outcome: null,
    settlement: null,
    settledAt: null,
    scored: false,
    calibrationEligible: false,
    resolved: false,
  });
}

function settlementOf(claim, reading, now, version) {
  // A publication must state a boolean outcome; every settlement path routes
  // through here, so a missing/non-boolean outcome can never be scored as a
  // miss (NFR-2, FR-22).
  if (typeof reading.outcome !== 'boolean') return null;
  return Object.freeze({
    source: claim.settlingSource?.name ?? null,
    value: reading.value ?? null,
    outcome: reading.outcome === true,
    settledAt: now,
    version,
    evidence: reading.evidence ?? null,
    scored: true,
  });
}

/**
 * Return a settled record, retaining the reading's evidence and recording a
 * revision as an amendment (FR-22).
 */
function appliedSettlement(claim, reading, now, version) {
  const settlement = settlementOf(claim, reading, now, version);
  if (settlement === null) return Object.freeze({ refused: OUTCOME_PROBLEM });
  const evidence =
    reading.evidence === undefined || reading.evidence === null
      ? [...claim.evidence]
      : [...claim.evidence, reading.evidence];
  const amendment = isRevisionFigure(reading.revisedFrom)
    ? [
        Object.freeze({
          kind: 'amendment',
          versionUsed: reading.value ?? null,
          previousVersion: reading.revisedFrom,
          recordedAt: now,
          scored: false,
        }),
      ]
    : [];
  const next = cloneClaim(claim, {
    state: 'settled',
    outcome: reading.outcome === true,
    settledAt: now,
    settlement,
    evidence: Object.freeze(evidence),
    amendments: Object.freeze([...claim.amendments, ...amendment]),
    scored: true,
    calibrationEligible: true,
    resolved: true,
  });
  return { claim: next, settlement, evidence, amendments: next.amendments };
}

function result(claim, status, reason, extra = {}) {
  let settlement = null;
  let evidence = Object.freeze([]);
  let amendments = Object.freeze([]);
  try {
    settlement = claim?.settlement ?? null;
    evidence = claim?.evidence ?? Object.freeze([]);
    amendments = claim?.amendments ?? Object.freeze([]);
  } catch {
    throw new TypeError('claim result fields could not be read: invalid or unprintable value');
  }
  return Object.freeze({
    claim,
    status,
    reason: reason ?? null,
    settlement,
    evidence,
    amendments,
    reopened: false,
    ...extra,
  });
}

/**
 * Assess a claim against FR-21. A complete claim is an active, scored record; an
 * incomplete one is a draft; an announced outcome, an above-95-per-cent stated
 * probability, a non-consultable source or a third claim in the week is refused.
 */
export function assessClaim({
  proposition,
  settlingSource,
  resolutionTime,
  confidence,
  reasoning,
  falsifier,
  outcomeAnnounced = false,
  acceptedThisWeek = 0,
  direction = null,
  subject = null,
  id = null,
  now,
} = {}) {
  const input = {
    proposition,
    settlingSource,
    resolutionTime,
    confidence,
    reasoning,
    falsifier,
  };

  const missing = missingFields(input);
  if (missing.length > 0) {
    return Object.freeze({
      accepted: false,
      status: 'draft',
      reason: 'incomplete',
      missing: Object.freeze(missing),
      claim: null,
      scored: false,
      calibrationEligible: false,
    });
  }

  let refusal = null;
  if (outcomeAnnounced === true) refusal = 'outcome_already_announced';
  else if (confidence > CLAIM_LIMITS.maxStatedProbability) refusal = 'probability_above_95_per_cent';
  else if (settlingSource.consultable === false) refusal = 'source_not_consultable';
  else if (acceptedThisWeek >= CLAIM_LIMITS.maxAcceptedPerWeek) refusal = 'weekly_claim_limit';

  if (refusal !== null) {
    return Object.freeze({
      accepted: false,
      status: 'refused',
      reason: refusal,
      missing: Object.freeze([]),
      claim: null,
      scored: false,
      calibrationEligible: false,
    });
  }

  const claim = Object.freeze({
    id: hasText(id) ? id : `claim-${randomUUID()}`,
    kind: 'claim',
    state: 'active',
    createdAt: now,
    proposition,
    settlingSource: frozenSource(settlingSource),
    resolutionTime,
    confidence,
    reasoning,
    falsifier,
    direction,
    subject,
    scored: true,
    calibrationEligible: true,
    amendments: Object.freeze([]),
    evidence: Object.freeze([]),
  });

  return Object.freeze({
    accepted: true,
    status: 'active',
    reason: null,
    missing: Object.freeze([]),
    claim,
    scored: true,
    calibrationEligible: true,
  });
}

/**
 * An offered unscored view and its reasoning, clearly distinguished from a
 * scored forecast and never counted in calibration (FR-21).
 */
export function reasoningEntry({ view, reasoning, now } = {}) {
  return Object.freeze({
    id: null,
    kind: 'reasoning_entry',
    state: 'recorded',
    view,
    reasoning,
    createdAt: now,
    scored: false,
    calibrationEligible: false,
    claim: false,
  });
}

/** The records that are scored; a reasoning entry and a superseded claim are not. */
export function scoredRecords(records) {
  if (!Array.isArray(records)) throw new TypeError('scoredRecords requires an array');
  return Object.freeze(records.filter((record) => record !== null && record.scored === true));
}

/**
 * Supersede a claim before resolution: the original remains, the replacement
 * becomes active, and only the latest version is scored (FR-21).
 */
export function supersedeClaim({ original, replacement, now } = {}) {
  if (toMillis(now, 'supersession') >= toMillis(original.resolutionTime, 'resolution')) {
    return Object.freeze({
      superseded: false,
      reason: 'claim_already_resolved',
      original,
      replacement,
    });
  }
  const supersededOriginal = cloneClaim(original, {
    state: 'superseded',
    scored: false,
    calibrationEligible: false,
    supersededAt: now,
  });
  const activeReplacement = cloneClaim(replacement, {
    state: 'active',
    scored: true,
    calibrationEligible: true,
    supersedes: original.id,
  });
  return Object.freeze({
    superseded: true,
    reason: null,
    original: supersededOriginal,
    replacement: activeReplacement,
  });
}

/**
 * Contradictory claims coexist, are scored separately and surface at the next
 * weekly or quarterly review (FR-21).
 */
export function contradictions({ claims = [] } = {}) {
  const groups = new Map();
  for (const claim of claims) {
    if (claim === null || NON_PAIRING_STATES.includes(claim.state)) continue;
    if (!hasText(claim.subject)) continue;
    if (claim.direction !== 'up' && claim.direction !== 'down') continue;
    if (!groups.has(claim.subject)) groups.set(claim.subject, { up: [], down: [] });
    groups.get(claim.subject)[claim.direction].push(claim.id);
  }
  const pairs = [];
  for (const [subject, directions] of groups) {
    if (directions.up.length > 0 && directions.down.length > 0) {
      pairs.push(
        Object.freeze({
          subject,
          claimIds: Object.freeze([...directions.up, ...directions.down]),
        }),
      );
    }
  }
  return Object.freeze({
    pairs: Object.freeze(pairs),
    surfaceAt: 'next_weekly_or_quarterly_review',
  });
}

/** Active claims whose resolution time is at or before `now`, in input order. */
export function dueClaims({ claims = [], now } = {}) {
  const nowMillis = toMillis(now, 'run');
  return Object.freeze(
    claims.filter(
      (claim) =>
        claim.state === 'active' &&
        toMillis(claim.resolutionTime, 'resolution') <= nowMillis,
    ),
  );
}

/**
 * Settle every due claim at the start of a run (FR-22). A due claim with no
 * reading is read as `{ status: 'not_published' }`. The same run-start pass
 * applies both thirty-day timeouts: an unresolved open outcome past its
 * openedAt deadline and an unresolved dispute past its disputedAt deadline are
 * voided with the stated reason kept, and the batch path agrees with a direct
 * settleClaim / resolveDispute call.
 */
export function settleDueClaims({ claims = [], now, readings = {} } = {}) {
  const nextClaims = [];
  const results = [];
  const settled = [];
  const voided = [];
  const openOutcomes = [];
  const stillActive = [];

  for (const claim of claims) {
    const state = normalizeClaimState(claim.state);

    // An open outcome carries its own thirty-day void, applied at run start.
    if (state === 'open outcome') {
      const outcome = settleClaim({ claim, now });
      nextClaims.push(outcome.claim);
      if (outcome.status === 'voided') {
        results.push(Object.freeze({ id: claim.id, ...outcome }));
        voided.push(claim.id);
      } else {
        openOutcomes.push(claim.id);
      }
      continue;
    }

    // A dispute carries its own thirty-day void, applied at run start.
    if (state === 'disputed') {
      const outcome = resolveDispute({ claim, now });
      if (outcome.status === 'voided') {
        results.push(
          Object.freeze({
            id: claim.id,
            status: 'voided',
            reason: outcome.reason,
            claim: outcome.claim,
            settlement: outcome.claim.settlement ?? null,
            evidence: outcome.claim.evidence ?? Object.freeze([]),
            amendments: outcome.claim.amendments ?? Object.freeze([]),
            reopened: false,
          }),
        );
        nextClaims.push(outcome.claim);
        voided.push(claim.id);
      } else {
        nextClaims.push(claim);
      }
      continue;
    }

    if (state !== 'active') {
      nextClaims.push(claim);
      continue;
    }
    if (toMillis(claim.resolutionTime, 'resolution') > toMillis(now, 'run')) {
      nextClaims.push(claim);
      stillActive.push(claim.id);
      continue;
    }
    const reading = readings[claim.id] ?? { status: 'not_published' };
    const outcome = settleClaim({ claim, now, reading });
    results.push(Object.freeze({ id: claim.id, ...outcome }));
    nextClaims.push(outcome.claim);
    if (outcome.status === 'settled') settled.push(claim.id);
    else if (outcome.status === 'voided') voided.push(claim.id);
    else if (outcome.status === 'open_outcome') openOutcomes.push(claim.id);
    else stillActive.push(claim.id);
  }

  return Object.freeze({
    claims: Object.freeze(nextClaims),
    results: Object.freeze(results),
    settled: Object.freeze(settled),
    voided: Object.freeze(voided),
    openOutcomes: Object.freeze(openOutcomes),
    stillActive: Object.freeze(stillActive),
  });
}

/**
 * Settle one claim against its named source (FR-22). A claim read before its
 * resolution time stays active. An unreadable, unavailable or unpublished
 * source keeps it active until thirty days past resolution, then voids it.
 * Ambiguity or conflicting sources open an open outcome that is never silently
 * resolved; thirty days after it opened it is voided with its reason kept. A
 * publication after the void does not reopen the claim.
 */
export function settleClaim({ claim, now, reading } = {}) {
  if (claim === null || claim === undefined || typeof claim !== 'object') {
    throw new TypeError('settleClaim: invalid claim');
  }
  const read = frozenReading(reading);
  let rawState;
  try {
    rawState = claim.state;
  } catch {
    throw new TypeError('claim state could not be read: [unprintable]');
  }
  const state = normalizeClaimState(rawState);

  if (state === 'voided') {
    return result(claim, 'voided', 'post_void_publication_does_not_reopen');
  }

  if (state === 'open outcome') {
    const deadline = toMillis(claim.openedAt, 'open outcome') + VOID_AFTER_DAYS * DAY_MS;
    if (toMillis(now, 'run') >= deadline) {
      const next = voidRecord(claim, 'open_outcome_unresolved', now);
      return result(next, 'voided', 'open_outcome_unresolved');
    }
    const next = cloneClaim(claim, {
      state: 'open outcome',
      openOutcomeReason: read.reason ?? claim.openOutcomeReason,
      resolved: false,
    });
    return result(next, 'open_outcome', read.reason ?? claim.openOutcomeReason);
  }

  if (state !== 'active') {
    return result(claim, 'unchanged', `claim_${safeText(state)}`);
  }

  if (toMillis(claim.resolutionTime, 'resolution') > toMillis(now, 'run')) {
    return result(claim, 'not_due', 'claim_not_due');
  }

  if (read.status === 'published') {
    const problem = revisionProblem(read);
    if (problem !== null) return result(claim, 'refused', problem);
    const version = isRevisionFigure(read.revisedFrom) ? 2 : 1;
    const applied = appliedSettlement(claim, read, now, version);
    if (applied.refused !== undefined) {
      return result(openOutcomeRefusal(claim, now, applied.refused), 'open_outcome', applied.refused);
    }
    return result(applied.claim, 'settled', null, {
      settlement: applied.settlement,
      evidence: applied.evidence,
      amendments: applied.amendments,
    });
  }

  if (read.status === 'ambiguous' || read.status === 'conflicting') {
    const next = cloneClaim(claim, {
      state: 'open outcome',
      openOutcomeReason: read.reason ?? 'source_ambiguous',
      openedAt: now,
      scored: false,
      calibrationEligible: false,
      resolved: false,
    });
    return result(next, 'open_outcome', next.openOutcomeReason);
  }

  if (READING_STATUSES.includes(read.status) && UNREAD_REASONS[read.status] !== undefined) {
    const voidReason = UNREAD_REASONS[read.status];
    const deadline = toMillis(claim.resolutionTime, 'resolution') + VOID_AFTER_DAYS * DAY_MS;
    if (toMillis(now, 'run') >= deadline) {
      const next = voidRecord(claim, voidReason, now);
      return result(next, 'voided', voidReason);
    }
    return result(claim, 'still_active', read.status);
  }

  return result(claim, 'still_active', 'reading_not_settled');
}

/**
 * An open outcome is resolved only by explicit confirmation (FR-22). Without
 * confirmation the claim is unchanged and nothing is resolved silently.
 */
export function resolveOpenOutcome({ claim, reading, confirmed = false, now } = {}) {
  if (confirmed !== true) {
    return Object.freeze({
      resolved: false,
      claim,
      reason: 'confirmation_required',
    });
  }
  const read = frozenReading(reading);
  if (read.status !== 'published') {
    return Object.freeze({
      resolved: false,
      claim,
      reason: 'reading_not_published',
    });
  }
  const version = (claim.settlement?.version ?? 0) + 1;
  const problem = revisionProblem(read);
  if (problem !== null) {
    return Object.freeze({ resolved: false, claim, reason: problem });
  }
  const applied = appliedSettlement(claim, read, now, version);
  if (applied.refused !== undefined) {
    return Object.freeze({
      resolved: false,
      claim: openOutcomeRefusal(claim, now, applied.refused),
      reason: applied.refused,
    });
  }
  return Object.freeze({
    resolved: true,
    claim: applied.claim,
    reason: null,
  });
}

/**
 * Record a dispute with its own kept record, mark the claim disputed and
 * exclude it from calibration until resolved (FR-22, A.6).
 */
export function disputeClaim({ claim, evidence, now } = {}) {
  if (claim === null || claim === undefined || typeof claim !== 'object') {
    throw new TypeError('disputeClaim: invalid claim');
  }
  let claimId;
  try {
    claimId = claim.id;
  } catch {
    throw new TypeError('disputeClaim: invalid claim id [unprintable]');
  }
  const record = Object.freeze({
    id: `dispute-${safeText(claimId)}-${randomUUID()}`,
    kind: 'dispute',
    state: 'recorded',
    claimId,
    evidence,
    createdAt: now,
    scored: false,
  });
  const disputed = cloneClaim(claim, {
    state: 'disputed',
    disputeRecordId: record.id,
    disputedAt: now,
    scored: false,
    calibrationEligible: false,
  });
  return Object.freeze({ disputed: true, claim: disputed, record });
}

/**
 * The claim is re-settled only if the named source confirms the reader's
 * figure; otherwise it is voided thirty days after the dispute was raised
 * (FR-22, A.6).
 */
export function resolveDispute({ claim, sourceConfirms, reading = null, now } = {}) {
  if (claim.state !== 'disputed') {
    return Object.freeze({
      resolved: false,
      claim,
      status: claim.state,
      reason: 'claim_not_disputed',
    });
  }

  const read = frozenReading(reading);
  if (sourceConfirms === true && read.status === 'published') {
    const problem = revisionProblem(read);
    if (problem !== null) {
      return Object.freeze({
        resolved: false,
        claim,
        status: claim.state,
        reason: problem,
      });
    }
    const version = (claim.settlement?.version ?? 1) + 1;
    const applied = appliedSettlement(claim, read, now, version);
    if (applied.refused !== undefined) {
      return Object.freeze({
        resolved: false,
        claim: openOutcomeRefusal(claim, now, applied.refused),
        status: 'open_outcome',
        reason: applied.refused,
      });
    }
    return Object.freeze({
      resolved: true,
      claim: applied.claim,
      status: 'settled',
      reason: null,
    });
  }

  const deadline = toMillis(claim.disputedAt, 'dispute') + DISPUTE_TIMEOUT_DAYS * DAY_MS;
  if (toMillis(now, 'run') >= deadline) {
    const next = voidRecord(claim, 'dispute_not_confirmed', now);
    return Object.freeze({
      resolved: true,
      claim: next,
      status: 'voided',
      reason: 'dispute_not_confirmed',
    });
  }

  return Object.freeze({
    resolved: false,
    claim,
    status: 'disputed',
    reason: 'dispute_pending',
  });
}

/**
 * A post-settlement revision re-settles against the revised figure and keeps
 * the original settlement as an amendment record (FR-22). Without a reported
 * revision the source is not re-read.
 */
export function reSettleClaim({ claim, reading, revisionReported = false, now } = {}) {
  if (revisionReported !== true) {
    return Object.freeze({
      resettled: false,
      claim,
      settlement: claim.settlement ?? null,
      amendments: claim.amendments ?? Object.freeze([]),
      originalKept: true,
      reason: 'no_reported_revision',
    });
  }

  const read = frozenReading(reading);
  if (read.status !== 'published') {
    return Object.freeze({
      resettled: false,
      claim,
      settlement: claim.settlement ?? null,
      amendments: claim.amendments ?? Object.freeze([]),
      originalKept: true,
      reason: 'reading_not_published',
    });
  }

  const problem = revisionProblem(read);
  if (problem !== null) {
    return Object.freeze({
      resettled: false,
      claim,
      settlement: claim.settlement ?? null,
      amendments: claim.amendments ?? Object.freeze([]),
      originalKept: true,
      reason: problem,
    });
  }

  const previous = claim.settlement ?? Object.freeze({});
  const version = (previous.version ?? 1) + 1;
  const settlement = settlementOf(claim, read, now, version);
  if (settlement === null) {
    return Object.freeze({
      resettled: false,
      claim: openOutcomeRefusal(claim, now, OUTCOME_PROBLEM),
      settlement: claim.settlement ?? null,
      amendments: claim.amendments ?? Object.freeze([]),
      originalKept: true,
      reason: OUTCOME_PROBLEM,
    });
  }
  const originalSettlement = Object.freeze({ ...previous, scored: false });
  const amendment = Object.freeze({
    kind: 'amendment',
    kept: true,
    originalSettlement,
    versionUsed: read.value ?? null,
    previousVersion: read.revisedFrom ?? previous.value ?? null,
    recordedAt: now,
    scored: false,
  });
  const evidence =
    read.evidence === undefined || read.evidence === null
      ? [...(claim.evidence ?? [])]
      : [...(claim.evidence ?? []), read.evidence];
  const next = cloneClaim(claim, {
    state: 'settled',
    outcome: read.outcome === true,
    settledAt: now,
    settlement,
    evidence: Object.freeze(evidence),
    amendments: Object.freeze([...(claim.amendments ?? []), amendment]),
    scored: true,
    calibrationEligible: true,
    resolved: true,
  });
  return Object.freeze({
    resettled: true,
    claim: next,
    settlement,
    amendments: next.amendments,
    originalKept: true,
    reason: null,
  });
}

/**
 * A settled claim's source is read again only when a revision is reported by
 * the source or the reader; an active claim is read at run start (FR-22).
 */
export function shouldReReadSource({ claim, revisionReported = false, reportedBy = null } = {}) {
  if (claim.state === 'active') {
    return Object.freeze({ reread: true, reason: 'due_at_run_start' });
  }
  if (claim.state === 'settled') {
    const reported =
      revisionReported === true &&
      (reportedBy === null || reportedBy === 'source' || reportedBy === 'reader');
    return reported
      ? Object.freeze({ reread: true, reason: 'revision_reported' })
      : Object.freeze({ reread: false, reason: 'no_reported_revision' });
  }
  return Object.freeze({ reread: false, reason: 'claim_not_settled_or_active' });
}

/** The claim invitation of FR-39: one or two claims a week, chosen by the reader. */
export function claimInvitation({ acceptedThisWeek = 0 } = {}) {
  let accepted;
  try {
    accepted = Number(acceptedThisWeek);
  } catch {
    throw new TypeError('acceptedThisWeek must be a finite number');
  }
  return Object.freeze({
    minimum: CLAIM_INVITATION.minimum,
    maximum: CLAIM_INVITATION.maximum,
    acceptedThisWeek: accepted,
    remaining: Math.max(0, CLAIM_INVITATION.maximum - accepted),
    chosenBy: CLAIM_INVITATION.chosenBy,
    pressForMore: false,
  });
}

function standardDeviation(values) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * A rehearsal is offered on a high-impact scheduled release, a policy surprise
 * or a close-to-close move of at least two standard deviations over the
 * preceding sixty daily changes in one of the eight equity indices (FR-24).
 */
export function rehearsalTrigger({ releases = [], surprises = [], moves = [] } = {}) {
  const triggers = [];

  for (const release of releases) {
    if (release !== null && release.highImpact === true) {
      triggers.push(
        Object.freeze({ kind: 'high_impact_release', name: release.name ?? null }),
      );
    }
  }

  for (const surprise of surprises) {
    if (surprise !== null && surprise.kind === 'policy_surprise') {
      triggers.push(Object.freeze({ kind: 'policy_surprise' }));
    }
  }

  for (const move of moves) {
    if (move === null || !REHEARSAL_EQUITY_INDICES.includes(move.instrument)) continue;
    if (!Array.isArray(move.dailyChanges) || move.dailyChanges.length < 60) continue;
    const window = move.dailyChanges.slice(-60);
    const threshold = 2 * standardDeviation(window);
    if (Math.abs(move.change) >= threshold) {
      triggers.push(
        Object.freeze({ kind: 'large_move', instrument: move.instrument }),
      );
    }
  }

  return Object.freeze({
    triggered: triggers.length > 0,
    triggers: Object.freeze(triggers),
    reason:
      triggers.length > 0
        ? 'rehearsal_triggered'
        : 'no_high_impact_release_no_policy_surprise_no_large_move',
  });
}

/**
 * The rehearsal presents the situation, the information available at the time
 * and a forced choice; it is offered only when all three are present and is
 * not proceeded with until the reader accepts (FR-24).
 */
export function rehearsalOffer({ trigger, situation, informationAvailable, forcedChoice } = {}) {
  const missing = [];
  if (!hasText(situation)) missing.push('situation');
  if (!hasText(informationAvailable)) missing.push('informationAvailable');
  if (!hasText(forcedChoice)) missing.push('forcedChoice');
  return Object.freeze({
    offered: missing.length === 0,
    trigger: trigger ?? null,
    situation,
    informationAvailable,
    forcedChoice,
    requiresAcceptance: true,
    missing: Object.freeze(missing),
  });
}

/**
 * A declined rehearsal is recorded as a rehearsal, becomes no claim, and is
 * recorded as a 9.10 gap record in state open alongside it. An accepted answer
 * becomes a claim only when it satisfies FR-21 and the two-claim week has room;
 * otherwise it is recorded as an answered rehearsal (FR-24).
 */
export function rehearsalOutcome({
  rehearsal,
  accepted,
  answer = null,
  acceptedThisWeek = 0,
  now,
} = {}) {
  if (accepted !== true) {
    const record = Object.freeze({
      id: null,
      kind: 'rehearsal',
      state: 'declined',
      trigger: rehearsal?.trigger ?? null,
      situation: rehearsal?.situation ?? null,
      informationAvailable: rehearsal?.informationAvailable ?? null,
      forcedChoice: rehearsal?.forcedChoice ?? null,
      createdAt: now,
      claim: false,
      scored: false,
    });
    const gapRecord = Object.freeze({
      id: null,
      kind: 'gap_record',
      state: 'open',
      gap: 'declined_rehearsal',
      trigger: rehearsal?.trigger ?? null,
      situation: rehearsal?.situation ?? null,
      informationAvailable: rehearsal?.informationAvailable ?? null,
      forcedChoice: rehearsal?.forcedChoice ?? null,
      createdAt: now,
      claim: false,
      scored: false,
    });
    return Object.freeze({
      state: 'declined',
      becameClaim: false,
      claim: null,
      record,
      gapRecord,
      records: Object.freeze([record, gapRecord]),
      reason: 'declined',
    });
  }

  const assessment = assessClaim({
    ...(answer ?? {}),
    acceptedThisWeek: answer?.acceptedThisWeek ?? acceptedThisWeek,
    now: answer?.now ?? now,
  });
  const record = Object.freeze({
    id: assessment.claim === null ? null : `rehearsal-${safeText(safeReadId(assessment.claim))}`,
    kind: 'rehearsal',
    state: 'answered',
    trigger: rehearsal?.trigger ?? null,
    situation: rehearsal?.situation ?? null,
    informationAvailable: rehearsal?.informationAvailable ?? null,
    forcedChoice: rehearsal?.forcedChoice ?? null,
    claimId: assessment.claim?.id ?? null,
    createdAt: now,
    claim: assessment.accepted,
    scored: false,
  });

  return Object.freeze({
    state: 'answered',
    becameClaim: assessment.accepted,
    claim: assessment.claim,
    record,
    reason: assessment.accepted ? null : assessment.reason,
  });
}
