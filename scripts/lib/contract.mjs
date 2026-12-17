/**
 * Market Desk — the artifact content model (design FR-1, FR-3, FR-28, FR-30,
 * FR-38, NFR-8, S-3, A.8).
 *
 * One item per development, primary source plus corroboration, mandatory
 * attribution in the one declared time zone, the inaccessible-article view and
 * the missing-data view. Pure functions over caller-supplied values: no I/O
 * and no ambient clock.
 */
import { isRealSource } from './source.mjs';
import { DECLARED_TIME_ZONE as ZONE } from './parameters.mjs';
import { isTimestamp, toMillis } from './time.mjs';

const ZONE_OFFSET_MS = 8 * 60 * 60 * 1000;

/** The one declared time zone for records and artifact headers (A.8). */
export const DECLARED_TIME_ZONE = ZONE;

/** The new/follow-up continuity marks (FR-37). */
export const ITEM_MARKS = Object.freeze({ new: 'New', follow_up: 'Follow-up' });

/** The report statuses an artifact may carry (FR-1, FR-30, FR-40). */
export const REPORT_STATUS = Object.freeze({
  confirmed: 'confirmed',
  unconfirmed: 'unconfirmed',
  developing: 'developing',
  inaccessible: 'inaccessible',
  missing: 'missing',
});

/** Fact and expectation labels (FR-8, S-2). */
export const EXPECTATION_LABELS = Object.freeze({
  fact: 'Fact',
  informed: 'Informed expectation',
  system: 'System expectation',
  reader: 'Reader expectation',
});

/** The required sections of each artifact, in order, plus Corrections when due. */
export const REQUIRED_SECTIONS = Object.freeze({
  daily: Object.freeze([
    'Market summary',
    'Selected items',
    'Due retries and rehearsal prompts',
    'Claims settled since the previous run',
    'Claim invitation',
  ]),
  weekly: Object.freeze([
    'Claims resolved since the previous weekly',
    'Deep treatment',
    "Coming week's calendar",
    'Explanation gaps',
    'Week-over-week comparison',
    "Reader's unaided account",
  ]),
  monthly: Object.freeze([
    'Regime check',
    'Trend and expectation view',
    'Month-over-month comparison',
    'Learning progress',
    'Claims due next month',
    'Proxy table',
    'Transmission map',
    'Practice exposure',
    'Model revision',
  ]),
  quarterly: Object.freeze([
    'Per-band calibration',
    'Claims resolved in the quarter',
    'Judgement audit',
    'Spine progress',
    'Subscription review',
    'Bias note',
    'Claim record',
    'Expectation comparison',
  ]),
  yearly: Object.freeze([
    'Framework diff',
    'Annual calibration review',
    'Spine unchanged',
    'Letter to self',
  ]),
  corrections: 'Corrections',
});

/** A bounded, exception-safe rendering of a caller value for error messages. */
function boundedValue(value, limit = 40) {
  let text;
  if (typeof value === 'string') text = value;
  else {
    try {
      text = JSON.stringify(value);
    } catch {
      text = undefined;
    }
    if (text === undefined) {
      try {
        text = String(value);
      } catch {
        text = '[unprintable]';
      }
    }
  }
  return text.length <= limit ? text : `[value of ${text.length} chars]`;
}

/**
 * Convert any ISO-8601 instant to a fixed `+08:00` (Asia/Shanghai) ISO string.
 * The declared zone is carried as the fixed offset the design fixes; an
 * invalid timestamp throws instead of yielding a silent wrong time.
 */
export function toDeclaredZone(iso) {
  if (typeof iso !== 'string' || iso.length === 0) {
    throw new TypeError(`invalid timestamp: ${boundedValue(iso)}`);
  }
  const millis = toMillis(iso);
  const shifted = new Date(millis + ZONE_OFFSET_MS).toISOString();
  const withoutMillis = shifted.endsWith('.000Z')
    ? `${shifted.slice(0, -'.000Z'.length)}Z`
    : shifted;
  return withoutMillis.replace(/Z$/, '+08:00');
}

/**
 * A quoted figure with its mandatory attribution: source, publication time and
 * as-of time, all in the declared zone. A multi-vintage item keeps each
 * figure's own as-of time (FR-1, S-3).
 */
export function createFigure({
  label,
  value,
  unit = null,
  source,
  publicationTime,
  asOf,
} = {}) {
  if (!isRealSource(source)) {
    throw new TypeError('a figure needs a real source, not a placeholder');
  }
  if (publicationTime === undefined || publicationTime === null) {
    throw new TypeError('a figure needs its publication time');
  }
  if (asOf === undefined || asOf === null) {
    throw new TypeError('a figure needs its as-of time');
  }
  return Object.freeze({
    label,
    value,
    unit,
    source,
    publicationTime: toDeclaredZone(publicationTime),
    asOf: toDeclaredZone(asOf),
  });
}

function normalizeReport(report) {
  if (report === null || typeof report !== 'object' || Array.isArray(report)) {
    throw new TypeError('a report must be an object');
  }
  if (!isRealSource(report.outlet)) {
    throw new TypeError('a report needs a real outlet');
  }
  if (report.source !== undefined && report.source !== null && !isRealSource(report.source)) {
    throw new TypeError('a report source must be a real source');
  }
  return Object.freeze({
    ...report,
    publicationTime: toDeclaredZone(report.publicationTime),
    asOf: toDeclaredZone(report.asOf),
  });
}

function publicationOrder(a, b) {
  const timeA = toMillis(a.publicationTime, 'publicationTime');
  const timeB = toMillis(b.publicationTime, 'publicationTime');
  if (timeA !== timeB) return timeA - timeB;
  return String(a.outlet ?? '').localeCompare(String(b.outlet ?? ''));
}

function latestAsOf(reports, figures) {
  const times = [
    ...reports.map((report) => report.asOf),
    ...figures.map((figure) => figure.asOf),
  ].filter(isTimestamp);
  if (times.length === 0) return null;
  return times.reduce((latest, value) => (toMillis(value) > toMillis(latest) ? value : latest));
}

/**
 * One item for one development: the primary-class report (earliest
 * publication, then outlet) is cited, every other report is corroboration in
 * publication order, and each figure keeps its own as-of time (FR-3, FR-1).
 */
export function createItem({
  id,
  headline,
  domain,
  mark = 'new',
  followsUp = null,
  reports = [],
  figures = [],
} = {}) {
  if (!Array.isArray(reports) || reports.length === 0) {
    throw new TypeError('item report/source required');
  }
  const normalized = reports.map(normalizeReport);
  const primaryCandidates = normalized.filter((report) => report.sourceClass === 'primary');
  const primaryPool = primaryCandidates.length > 0 ? primaryCandidates : normalized;
  const sorted = [...primaryPool].sort(publicationOrder);
  const primary = sorted.length > 0 ? sorted[0] : null;
  const primaryIndex = primary === null ? -1 : normalized.indexOf(primary);
  const corroboration = normalized
    .filter((_, index) => index !== primaryIndex)
    .sort(publicationOrder);
  const frozenFigures = Object.freeze([...figures]);
  return Object.freeze({
    id,
    headline,
    domain,
    mark,
    followsUp,
    primary,
    corroboration: Object.freeze(corroboration),
    figures: frozenFigures,
    publicationTime: primary === null ? null : primary.publicationTime,
    asOf: latestAsOf(normalized, frozenFigures),
  });
}

/**
 * Exactly one item per `developmentId`, in first-appearance order. Several
 * reports of one development never become several items (FR-3).
 */
export function itemsFromReports(reports) {
  if (!Array.isArray(reports)) throw new TypeError('itemsFromReports requires an array');
  const order = [];
  const groups = new Map();
  for (const report of reports) {
    const id = report.developmentId;
    if (!groups.has(id)) {
      groups.set(id, []);
      order.push(id);
    }
    groups.get(id).push(report);
  }
  const items = order.map((id) => {
    const group = groups.get(id);
    const [first] = group;
    return createItem({
      id,
      headline: first.headline,
      domain: first.domain,
      reports: group,
    });
  });
  return Object.freeze(items);
}

/**
 * The headline-only view of an article whose full text cannot be fetched: it
 * is shown by headline, outlet and link and is excluded from explanation and
 * claims (FR-1).
 */
export function inaccessibleReport({ headline, outlet, url } = {}) {
  if (!isRealSource(outlet)) {
    throw new TypeError('an inaccessible report needs a real outlet');
  }
  return Object.freeze({
    headline,
    outlet,
    url,
    status: REPORT_STATUS.inaccessible,
    explainable: false,
    claimable: false,
  });
}

/**
 * Missing data marked missing: no value is filled, estimated or substituted
 * (FR-30, S-3).
 */
export function missingField({ field, source = null, asOf = null } = {}) {
  return Object.freeze({
    field,
    status: REPORT_STATUS.missing,
    value: null,
    source,
    asOf: asOf === null || asOf === undefined ? null : toDeclaredZone(asOf),
  });
}
