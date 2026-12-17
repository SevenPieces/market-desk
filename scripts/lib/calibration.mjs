/**
 * Market Desk — calibration and the bias note (design FR-14, FR-23, 9.8, A.3).
 *
 * Pure functions over plain claim records. The module reads no clock, writes no
 * file and holds no mutable state. A claim record used here is `{ id, kind:
 * 'claim', state, confidence, outcome, direction, scored }`; `confidence` is the
 * stated probability recorded at claim time, `outcome` is the boolean recorded
 * at settlement, and `scored` is false for a draft, a superseded claim, an open
 * outcome, a voided claim, a disputed claim or an unscored reasoning entry.
 *
 * The Brier score is the primary proper score; the logarithmic score is
 * optional and no other scoring rule is used (9.8, A.3).
 */
import { normalizeClaimState } from './records.mjs';

/** The minimum resolved claims for a bias note (A.3). */
export const BIAS_NOTE_MINIMUM = 10;

/** The overconfidence boundary: an above-80 band hit rate below 70 per cent. */
export const OVERCONFIDENCE_HIT_RATE = 0.7;

/** The three confidence bands of 9.8, in order. */
export const CALIBRATION_BANDS = deepFreeze([
  {
    id: 'below_60',
    label: 'Below 60%',
    lower: 0,
    upper: 0.6,
    upperInclusive: false,
  },
  {
    id: '60_80',
    label: '60-80%',
    lower: 0.6,
    upper: 0.8,
    lowerInclusive: true,
    upperInclusive: true,
  },
  {
    id: 'above_80',
    label: 'Above 80%',
    lower: 0.8,
    upper: 1,
    lowerInclusive: false,
  },
]);

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function round(value, places = 6) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/** Exception-safe numeric coercion for calibration arithmetic. */
function coerceNumber(value, label) {
  try {
    return Number(value);
  } catch {
    throw new TypeError(`${label} must be a finite number`);
  }
}

/** The band a stated probability falls in: 0.6 and 0.8 lie in 60-80. */
export function bandFor(confidence) {
  const value = coerceNumber(confidence, 'confidence');
  if (value < 0.6) return 'below_60';
  if (value <= 0.8) return '60_80';
  return 'above_80';
}

/** The Brier score of one resolved claim: the squared error of the forecast. */
export function brierScore({ confidence, outcome } = {}) {
  const value = coerceNumber(confidence, 'confidence');
  return round((value - (outcome === true ? 1 : 0)) ** 2);
}

function resolvedClaims(claims) {
  const included = [];
  const excluded = {
    drafts: 0,
    superseded: 0,
    openOutcomes: 0,
    voided: 0,
    disputed: 0,
    unscored: 0,
    active: 0,
  };

  for (const claim of claims) {
    if (claim === null || typeof claim !== 'object') {
      excluded.unscored += 1;
      continue;
    }
    switch (normalizeClaimState(claim.state)) {
      case 'draft':
        excluded.drafts += 1;
        continue;
      case 'superseded':
        excluded.superseded += 1;
        continue;
      case 'open outcome':
        excluded.openOutcomes += 1;
        continue;
      case 'voided':
        excluded.voided += 1;
        continue;
      case 'disputed':
        excluded.disputed += 1;
        continue;
      case 'settled':
        break;
      default:
        if (claim.scored === false || claim.kind !== 'claim') excluded.unscored += 1;
        else excluded.active += 1;
        continue;
    }
    if (claim.scored === false) {
      excluded.unscored += 1;
      continue;
    }
    if (!Number.isFinite(claim.confidence) || typeof claim.outcome !== 'boolean') {
      excluded.unscored += 1;
      continue;
    }
    included.push(claim);
  }

  return { included, excluded };
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * The per-band calibration report of FR-23: every band appears with its count
 * and hit rate and a proper score, even a band that holds few claims.
 */
export function calibrationReport({ claims = [] } = {}) {
  if (!Array.isArray(claims)) throw new TypeError('calibrationReport requires an array');
  const { included, excluded } = resolvedClaims(claims);

  const bands = CALIBRATION_BANDS.map((band) => {
    const entries = included.filter((claim) => bandFor(claim.confidence) === band.id);
    const count = entries.length;
    const hits = entries.filter((claim) => claim.outcome === true).length;
    return Object.freeze({
      id: band.id,
      label: band.label,
      count,
      hits,
      hitRate: count === 0 ? null : round(hits / count),
      brierScore: count === 0 ? null : round(mean(entries.map((claim) => brierScore(claim)))),
      meanConfidence: count === 0 ? null : round(mean(entries.map((claim) => claim.confidence))),
    });
  });

  return Object.freeze({
    scoringRule: 'brier',
    bands: Object.freeze(bands),
    totalResolved: included.length,
    excluded: Object.freeze(excluded),
  });
}

function biasStatement({ reported, sampleSize, overconfidence, oneSidedness }) {
  if (!reported) {
    return `The sample is too small: ${sampleSize} resolved claims are below the ten-claim minimum for a bias note.`;
  }
  if (overconfidence && oneSidedness) {
    return 'The bias note flags overconfidence in the above-80 band and one-sidedness: every resolved claim shares a direction.';
  }
  if (overconfidence) {
    return 'The bias note flags overconfidence: the above-80 band hit rate is below 70 per cent.';
  }
  if (oneSidedness) {
    return 'The bias note flags one-sidedness: every resolved claim shares a direction.';
  }
  return `The bias note reports no overconfidence and no one-sidedness over ${sampleSize} resolved claims.`;
}

/**
 * The bias note of FR-14 and A.3: reported only with at least ten resolved
 * claims, overconfidence is an above-80 band hit rate below 70 per cent and
 * one-sidedness is every resolved claim sharing a direction.
 */
export function biasNote({ claims = [] } = {}) {
  const { included } = resolvedClaims(claims);
  const sampleSize = included.length;
  const reported = sampleSize >= BIAS_NOTE_MINIMUM;
  const tooSmall = !reported;

  const above = included.filter((claim) => bandFor(claim.confidence) === 'above_80');
  const aboveHits = above.filter((claim) => claim.outcome === true).length;
  const overconfidence =
    above.length > 0 && aboveHits / above.length < OVERCONFIDENCE_HIT_RATE;

  const directions = new Set(included.map((claim) => claim.direction));
  const oneSidedness =
    included.length > 0 &&
    directions.size === 1 &&
    (directions.has('up') || directions.has('down'));

  return Object.freeze({
    reported,
    sampleSize,
    tooSmall,
    overconfidence,
    oneSidedness,
    statement: biasStatement({ reported, sampleSize, overconfidence, oneSidedness }),
  });
}

/**
 * The count of claim records, how many were accepted and the fact that the
 * reader self-selected them (FR-14).
 */
export function claimCountNote({ claims = [] } = {}) {
  if (!Array.isArray(claims)) throw new TypeError('claimCountNote requires an array');
  // Only claims count: a reasoning entry or any other FR-27 kind is not an
  // accepted claim (FR-21, FR-14's claim-record note).
  const claimRecords = claims.filter(
    (claim) => claim !== null && typeof claim === 'object' && claim.kind === 'claim',
  );
  return Object.freeze({
    // FR-14's note is about claims recorded: a reasoning entry or another
    // FR-27 kind is neither recorded nor accepted as a claim (FR-21).
    recorded: claimRecords.length,
    accepted: claimRecords.filter((claim) => claim.state !== 'draft').length,
    selfSelected: true,
  });
}
