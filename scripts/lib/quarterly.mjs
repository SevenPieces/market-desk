/**
 * Market Desk — the quarterly artifact content (design FR-14, A.5, C-10).
 *
 * Pure functions over plain records. The module reads no clock, writes no file
 * and holds no mutable state. The quarterly artifact content is a plain object
 * `{ cadence: 'quarterly', quarter: { start, end }, sections }` whose `sections`
 * keys are exactly the quarterly required sections of `scripts/lib/contract.mjs`
 * in order: per-band calibration; claims resolved in the quarter; the judgement
 * audit; spine progress; the C-10 subscription review; the bias note; the claim
 * record; and the A.5 expectation comparison.
 */
import {
  bandFor,
  biasNote,
  calibrationReport,
  claimCountNote,
} from './calibration.mjs';

function toMillis(value, label) {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new TypeError(`invalid ${label} timestamp: ${String(value)}`);
  return ms;
}

/**
 * The judgement audit of FR-14: adequate when the recorded reasoning names a
 * channel and states a falsifier consistent with the proposition, and whether
 * the outcome paid.
 */
export function judgementAudit({ claims = [] } = {}) {
  return Object.freeze(
    claims.map((claim) => {
      const channelNamed =
        claim.channel !== undefined &&
        claim.channel !== null &&
        String(claim.channel).trim().length > 0;
      const falsifierConsistent = claim.falsifierConsistent === true;
      return Object.freeze({
        claimId: claim.id,
        proposition: claim.proposition ?? null,
        channelNamed,
        falsifierConsistent,
        adequate: channelNamed && falsifierConsistent,
        paid: claim.outcome === true,
      });
    }),
  );
}

/**
 * Spine progress of FR-14: which concepts are demonstrated, which were
 * re-checked this quarter and which retries remain open.
 */
export function spineProgress({ concepts = [], recheckedThisQuarter = [], retries = [] } = {}) {
  const demonstrated = concepts
    .filter((concept) => concept.state === 'demonstrated')
    .map((concept) => concept.order)
    .sort((a, b) => a - b);
  const rechecked = [...recheckedThisQuarter].sort((a, b) => a - b);
  const openRetries = retries
    .filter((retry) => retry.state !== 'closed')
    .map((retry) => retry.conceptOrder)
    .sort((a, b) => a - b);
  return Object.freeze({
    demonstrated: Object.freeze(demonstrated),
    rechecked: Object.freeze(rechecked),
    openRetries: Object.freeze(openRetries),
  });
}

/**
 * The C-10 subscription review: each subscription closes a named requirement,
 * spend is reviewed quarterly against the working ceiling in the low tens of US
 * dollars per month, and a subscription with no named requirement is not kept.
 */
export function subscriptionReview({ subscriptions = [] } = {}) {
  const entries = subscriptions.map((subscription) => {
    const requirement =
      typeof subscription.requirement === 'string' ? subscription.requirement.trim() : '';
    return Object.freeze({
      name: subscription.name ?? null,
      requirement,
      monthlyUsd: subscription.monthlyUsd ?? 0,
      keep: requirement.length > 0,
    });
  });
  const totalMonthlyUsd = entries.reduce((sum, entry) => sum + entry.monthlyUsd, 0);
  const missingRequirement = entries
    .filter((entry) => !entry.keep)
    .map((entry) => entry.name);
  return Object.freeze({
    reviewed: true,
    entries: Object.freeze(entries),
    totalMonthlyUsd,
    missingRequirement: Object.freeze(missingRequirement),
    ceilingStatement:
      'Spend is reviewed quarterly against the working ceiling in the low tens of US dollars per month (C-10).',
  });
}

/**
 * The A.5 expectation comparison: informed and system expectations are compared
 * with their outcomes to assess the model rather than the forecaster, and
 * neither kind is scored.
 */
export function expectationComparison({ expectations = [] } = {}) {
  const entries = expectations.map((expectation) =>
    Object.freeze({
      holder: expectation.holder,
      basis: expectation.basis ?? '',
      asOf: expectation.asOf ?? '',
      recordedAt: expectation.recordedAt ?? null,
      expected: expectation.expected ?? null,
      outcome: expectation.outcome ?? null,
      matched: expectation.outcome === expectation.expected,
      scored: false,
    }),
  );
  return Object.freeze({
    recorded: entries.length,
    entries: Object.freeze(entries),
    statement:
      entries.length === 0
        ? 'None was recorded for the quarter, so there is no expectation to compare.'
        : `The comparison assesses the model rather than the forecaster across ${entries.length} recorded expectations (A.5).`,
  });
}

/** The claims resolved in the quarter, with the lesson and its flag (FR-14, FR-25). */
function resolvedClaims({ claims, quarter }) {
  const start = toMillis(quarter.start, 'quarter start');
  const end = toMillis(quarter.end, 'quarter end');
  return Object.freeze(
    claims
      .filter(
        (claim) =>
          claim.state === 'settled' &&
          claim.settledAt !== undefined &&
          claim.settledAt !== null &&
          toMillis(claim.settledAt, 'settlement') >= start &&
          toMillis(claim.settledAt, 'settlement') <= end,
      )
      .map((claim) => {
        const lesson = typeof claim.lesson === 'string' ? claim.lesson : '';
        return Object.freeze({
          claimId: claim.id,
          proposition: claim.proposition ?? null,
          outcome: claim.outcome === true,
          lesson,
          lessonEmpty: lesson.trim().length === 0,
          band: bandFor(claim.confidence),
        });
      }),
  );
}

/**
 * The quarterly artifact content of FR-14: exactly the eight required quarterly
 * sections of the output contract, in order.
 */
export function buildQuarterlyArtifact({
  quarter,
  claims = [],
  concepts = [],
  recheckedThisQuarter = [],
  retries = [],
  subscriptions = [],
  expectations = [],
} = {}) {
  return Object.freeze({
    cadence: 'quarterly',
    quarter,
    sections: Object.freeze({
      'Per-band calibration': calibrationReport({ claims }),
      'Claims resolved in the quarter': resolvedClaims({ claims, quarter }),
      'Judgement audit': judgementAudit({ claims }),
      'Spine progress': spineProgress({ concepts, recheckedThisQuarter, retries }),
      'Subscription review': subscriptionReview({ subscriptions }),
      'Bias note': biasNote({ claims }),
      'Claim record': claimCountNote({ claims }),
      'Expectation comparison': expectationComparison({ expectations }),
    }),
  });
}
