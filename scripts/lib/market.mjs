/**
 * Market Desk — the selection arithmetic and the market-summary states
 * (design FR-2, FR-4, 9.8, A.3, A.4).
 *
 * Pure functions over caller-supplied series and items: this module reads no
 * clock, performs no I/O and holds no mutable state. Every fixed value is the
 * one the design fixes in 9.8; the human contracts state the same values.
 */
import { DOMAINS, TAPE_INSTRUMENTS } from './parameters.mjs';
import { isTimestamp, toMillis } from './time.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The normal-range definition: middle 50 per cent over 60 daily changes. */
export const NORMAL_RANGE_PARAMS = Object.freeze({ middlePercent: 50, dailyChanges: 60 });

/** The large-move definition: at least 2 standard deviations over 60 trading days. */
export const LARGE_MOVE_PARAMS = Object.freeze({ standardDeviations: 2, tradingDays: 60 });

/** A re-report within seven days of first appearance is the same item. */
export const FOLLOW_UP_WINDOW_DAYS = 7;

/** The three market-summary states. A closed market is never unavailable. */
export const TAPE_STATUS = Object.freeze({
  open: 'open',
  closed: 'closed',
  unavailable: 'unavailable',
});

/** Issuing-body scope, ordered for tier two. */
export const ISSUING_SCOPES = Object.freeze(['global', 'regional', 'national', 'sector']);

/** The three selection tiers, in ranking order. */
export const TIERS = Object.freeze({ market: 1, rule: 2, explainer: 3 });

const DOMAIN_IDS = DOMAINS.map((domain) => domain.id);
const TAPE_INDEX = new Map(TAPE_INSTRUMENTS.map((instrument, index) => [instrument, index]));

function tail60(changes, label) {
  if (!Array.isArray(changes)) throw new TypeError(`${label} requires an array of changes`);
  if (changes.length < NORMAL_RANGE_PARAMS.dailyChanges) {
    throw new RangeError(
      `${label} requires at least ${NORMAL_RANGE_PARAMS.dailyChanges} daily changes`,
    );
  }
  const tail = changes.slice(-NORMAL_RANGE_PARAMS.dailyChanges);
  for (const change of tail) {
    if (typeof change !== 'number' || !Number.isFinite(change)) {
      throw new TypeError(`${label} requires finite daily changes`);
    }
  }
  return tail;
}

/**
 * The width of the middle 50 per cent of the preceding 60 daily close-to-close
 * changes, in the instrument's native unit (design 9.8, A.3).
 */
export function normalRange(changes) {
  const tail = [...tail60(changes, 'normalRange')].sort((a, b) => a - b);
  const drop = Math.floor(tail.length * ((100 - NORMAL_RANGE_PARAMS.middlePercent) / 2 / 100));
  const kept = tail.slice(drop, tail.length - drop);
  return kept[kept.length - 1] - kept[0];
}

/**
 * The large-move threshold: the configured standard-deviation multiple times
 * the population standard deviation of the last 60 daily changes.
 */
export function largeMoveThreshold(changes) {
  const tail = tail60(changes, 'largeMoveThreshold');
  const mean = tail.reduce((sum, change) => sum + change, 0) / tail.length;
  const variance =
    tail.reduce((sum, change) => sum + (change - mean) ** 2, 0) / tail.length;
  return LARGE_MOVE_PARAMS.standardDeviations * Math.sqrt(variance);
}

/** Whether a close-to-close change is a large move under FR-24's definition. */
export function isLargeMove(change, changes) {
  return Math.abs(change) >= largeMoveThreshold(changes);
}

/** An item's size of move: absolute change divided by the normal range. */
export function sizeRatio(change, normalRangeValue) {
  return Math.abs(change) / normalRangeValue;
}

/** Qualification is strict: the absolute change must exceed the normal range. */
export function qualifies(change, normalRangeValue) {
  return Math.abs(change) > normalRangeValue;
}

function timeOf(value, label) {
  return toMillis(value, label);
}

function scopeOf(item) {
  return ISSUING_SCOPES.indexOf(item.issuingScope);
}

function tierOf(item) {
  if (item.tier === TIERS.market || item.tier === TIERS.rule || item.tier === TIERS.explainer) {
    return item.tier;
  }
  throw new TypeError(`an item carries one of the three tiers, saw ${boundedValue(item.tier)}`);
}

function compareItems(a, b) {
  const tierA = tierOf(a);
  const tierB = tierOf(b);
  if (tierA !== tierB) return tierA - tierB;
  if (tierA === TIERS.market) {
    const difference = (b.sizeRatio ?? 0) - (a.sizeRatio ?? 0);
    if (difference !== 0) return difference;
  }
  if (tierA === TIERS.rule) {
    const difference = scopeOf(a) - scopeOf(b);
    if (difference !== 0) return difference;
  }
  return timeOf(a.publicationTime, 'publication') - timeOf(b.publicationTime, 'publication');
}

/**
 * Rank items tier one (market, by size of move descending), then tier two
 * (rule or budget, by issuing-body scope), then tier three (explainers), with
 * earliest publication time breaking every tie. The input is not mutated.
 */
export function rankItems(items) {
  if (!Array.isArray(items)) throw new TypeError('rankItems requires an array');
  for (const item of items) {
    if (tierOf(item) === TIERS.rule && scopeOf(item) < 0) {
      throw new TypeError(
        `a tier-two item requires an issuing-body scope in ${ISSUING_SCOPES.join(', ')}`,
      );
    }
  }
  return Object.freeze([...items].sort(compareItems));
}

/**
 * Seven-day follow-up identity: a re-report at or before seven days is the
 * same item; beyond seven days it is a new item (FR-2). New facts never change
 * identity, only the window does.
 */
export function recurrence({ firstAppearanceAt, reportedAt, hasNewFacts = false } = {}) {
  void hasNewFacts;
  const first = timeOf(firstAppearanceAt, 'first-appearance');
  const reported = timeOf(reportedAt, 'reported');
  if (reported < first) {
    throw new RangeError('a report cannot precede the item first appearance');
  }
  return reported - first <= FOLLOW_UP_WINDOW_DAYS * DAY_MS ? 'same_item' : 'new_item';
}

/**
 * Assign an item to exactly one of the seven domains: the causing actor's
 * domain when that is known, otherwise the earliest of the candidate domains
 * in 9.8 order (FR-2).
 */
export function assignDomain({ actorDomain = null, domains = [] } = {}) {
  if (actorDomain !== null && actorDomain !== undefined) {
    if (!DOMAIN_IDS.includes(actorDomain)) {
      throw new TypeError(`unknown domain: ${boundedValue(actorDomain)}`);
    }
    return actorDomain;
  }
  const candidates = Array.isArray(domains)
    ? domains
        .filter((domain) => DOMAIN_IDS.includes(domain))
        .map((domain) => DOMAIN_IDS.indexOf(domain))
    : [];
  if (candidates.length === 0) {
    throw new TypeError('no domain can be assigned for this item');
  }
  return DOMAIN_IDS[Math.min(...candidates)];
}

/** The items assigned to one domain, in input order; a quiet domain is empty. */
export function itemsInDomain(items, domainId) {
  if (!DOMAIN_IDS.includes(domainId)) throw new TypeError(`unknown domain: ${boundedValue(domainId)}`);
  return Object.freeze(items.filter((item) => item.domain === domainId));
}

function requireFinite(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${label} needs a finite number`);
  }
}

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
  return text.length <= limit ? text : `${text.slice(0, limit)}...`;
}

function round(value, places = 6) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function requireText(value, where, field) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`${where}: ${field} must be non-empty text`);
  }
  return value;
}

function isPlaceholderSource(value) {
  const text = String(value ?? '').trim();
  if (text.length === 0) return true;
  if (/^[—–\-\s]+$/.test(text)) return true;
  return /^(?:n\/?a|na|none|null|nil|unknown|tbd|todo|placeholder|not available|no source)$/i.test(text);
}

function requireSource(value, where, field) {
  if (typeof value !== 'string' || isPlaceholderSource(value)) {
    throw new TypeError(`${where}: ${field} must be a real source, not a placeholder`);
  }
  return value;
}

function requireReading(value, where, field) {
  if (value === null || typeof value !== 'object') {
    throw new TypeError(`${where}: ${field} is required`);
  }
  if (typeof value.value !== 'number' || !Number.isFinite(value.value)) {
    throw new TypeError(`${where}: ${field}.value must be a finite number`);
  }
  const source = requireSource(value.source, where, `${field}.source`);
  const publicationTime = requireText(value.publicationTime, where, `${field}.publicationTime`);
  const asOf = requireText(value.asOf, where, `${field}.asOf`);
  if (!isTimestamp(publicationTime)) {
    throw new TypeError(`${where}: ${field}.publicationTime must be a valid timestamp`);
  }
  if (!isTimestamp(asOf)) {
    throw new TypeError(`${where}: ${field}.asOf must be a valid timestamp`);
  }
  return Object.freeze({ value: value.value, source, publicationTime, asOf });
}

function validateConflict(conflict, where) {
  if (conflict === null || conflict === undefined) return null;
  if (typeof conflict !== 'object' || Array.isArray(conflict)) {
    throw new TypeError(`${where}: conflict must be an object`);
  }
  if (typeof conflict.ambiguous !== 'boolean') {
    throw new TypeError(`${where}: conflict.ambiguous must be a boolean`);
  }
  if (!Array.isArray(conflict.readings) || conflict.readings.length === 0) {
    throw new TypeError(`${where}: conflict.readings must be a non-empty array`);
  }
  const readings = conflict.readings.map((reading, index) =>
    requireReading(reading, where, `conflict.readings[${index}]`),
  );
  return Object.freeze({
    ambiguous: conflict.ambiguous,
    readings: Object.freeze(readings),
  });
}

function tapeContext(
  {
    priorClose,
    normalRange,
    normalRangeSource,
    normalRangeAsOf,
    normalRangePublicationTime,
    series,
  },
  where,
) {
  const base = requireReading(priorClose, where, 'priorClose');
  const priorSeries = requireText(priorClose.series, where, 'priorClose.series');
  const quoteSeries = requireText(series, where, 'series');
  if (priorSeries !== quoteSeries) {
    throw new TypeError(`${where}: priorClose.series must be the same named series as the quote`);
  }
  const prior = Object.freeze({ ...base, series: priorSeries });
  // A zero normal range is allowed (a flat series): the ratio is null and the
  // moved flag compares the change against zero (9.8, ADV-5).
  if (
    typeof normalRange !== 'number' ||
    !Number.isFinite(normalRange) ||
    normalRange < 0
  ) {
    throw new TypeError(`${where}: normalRange must be a non-negative finite number`);
  }
  const barSource = requireSource(normalRangeSource, where, 'normalRangeSource');
  const barPublication = requireText(
    normalRangePublicationTime,
    where,
    'normalRangePublicationTime',
  );
  const barAsOf = requireText(normalRangeAsOf, where, 'normalRangeAsOf');
  if (!isTimestamp(barPublication)) {
    throw new TypeError(`${where}: normalRangePublicationTime must be a valid timestamp`);
  }
  if (!isTimestamp(barAsOf)) {
    throw new TypeError(`${where}: normalRangeAsOf must be a valid timestamp`);
  }
  return {
    priorClose: prior,
    normalRange,
    normalRangeSource: barSource,
    normalRangePublicationTime: barPublication,
    normalRangeAsOf: barAsOf,
    series: quoteSeries,
  };
}

function normalRangeMoved(change, normalRange) {
  return normalRange > 0 ? Math.abs(change) > normalRange : Math.abs(change) > 0;
}

function normalRangeRatio(change, normalRange) {
  return normalRange > 0 ? round(Math.abs(change) / normalRange, 3) : null;
}

function conflictMateriality({ conflict, value, priorClose, normalRange, where }) {
  if (conflict === null) return null;
  const primaryMoved = normalRangeMoved(round(value - priorClose.value), normalRange);
  const material = conflict.readings.some(
    (reading) => normalRangeMoved(round(reading.value - priorClose.value), normalRange) !== primaryMoved,
  );
  if (material && conflict.ambiguous !== true) {
    throw new TypeError(
      `${where}: a conflicting reading that changes qualification must be marked ambiguous`,
    );
  }
  if (!material && conflict.ambiguous === true) {
    throw new TypeError(
      `${where}: a conflict that does not change qualification must not be marked ambiguous`,
    );
  }
  return conflict;
}

/**
 * One market-summary row. A closed market carries its last close, the as-of
 * time and a closed mark; an unavailable quote carries no figure and is never
 * shown as a close (FR-4, 9.10). An open or closed row carries its reference
 * context — the prior close with its own source and as-of, the daily change
 * and normal-range ratio derived from it, the moved flag and the normal-range
 * bar — and may carry a conflicting market-data reading (FR-2, FR-4, 9.8).
 */
export function tapeRow({
  instrument,
  status,
  value,
  lastClose,
  asOf,
  source = null,
  publicationTime = null,
  priorClose,
  normalRange,
  normalRangeSource,
  normalRangePublicationTime,
  normalRangeAsOf,
  series,
  conflict = null,
} = {}) {
  if (!TAPE_INDEX.has(instrument)) {
    throw new TypeError(`unknown tape instrument: ${boundedValue(instrument)}`);
  }
  const where = `daily tape row ${boundedValue(instrument)}`;
  if (status === TAPE_STATUS.open) {
    requireFinite(value, 'an open row');
    const quoteSource = requireSource(source, where, 'source');
    if (typeof asOf !== 'string' || asOf.length === 0) {
      throw new TypeError('an open row needs its as-of time');
    }
    if (!isTimestamp(asOf)) throw new TypeError(`${where}: asOf must be a valid timestamp`);
    if (!isTimestamp(publicationTime)) {
      throw new TypeError(`${where}: publicationTime must be a valid timestamp`);
    }
    const context = tapeContext(
      {
        priorClose,
        normalRange,
        normalRangeSource,
        normalRangePublicationTime,
        normalRangeAsOf,
        series,
      },
      where,
    );
    const validatedConflict = validateConflict(conflict, where);
    const change = round(value - context.priorClose.value);
    conflictMateriality({
      conflict: validatedConflict,
      value,
      priorClose: context.priorClose,
      normalRange: context.normalRange,
      where,
    });
    return Object.freeze({
      instrument,
      status,
      value,
      asOf,
      source: quoteSource,
      publicationTime,
      ...context,
      change,
      normalRangeRatio: normalRangeRatio(change, context.normalRange),
      moved: normalRangeMoved(change, context.normalRange),
      conflict: validatedConflict,
      ambiguous: validatedConflict?.ambiguous === true,
    });
  }
  if (status === TAPE_STATUS.closed) {
    if (value !== undefined) {
      throw new TypeError('build a closed row from lastClose, not from a live value');
    }
    requireFinite(lastClose, 'a closed row');
    const quoteSource = requireSource(source, where, 'source');
    if (typeof asOf !== 'string' || asOf.length === 0) {
      throw new TypeError('a closed row needs its as-of time');
    }
    if (!isTimestamp(asOf)) throw new TypeError(`${where}: asOf must be a valid timestamp`);
    if (!isTimestamp(publicationTime)) {
      throw new TypeError(`${where}: publicationTime must be a valid timestamp`);
    }
    const context = tapeContext(
      {
        priorClose,
        normalRange,
        normalRangeSource,
        normalRangePublicationTime,
        normalRangeAsOf,
        series,
      },
      where,
    );
    const validatedConflict = validateConflict(conflict, where);
    const change = round(lastClose - context.priorClose.value);
    conflictMateriality({
      conflict: validatedConflict,
      value: lastClose,
      priorClose: context.priorClose,
      normalRange: context.normalRange,
      where,
    });
    return Object.freeze({
      instrument,
      status,
      value: lastClose,
      lastClose,
      asOf,
      source: quoteSource,
      publicationTime,
      mark: 'closed',
      ...context,
      change,
      normalRangeRatio: normalRangeRatio(change, context.normalRange),
      moved: normalRangeMoved(change, context.normalRange),
      conflict: validatedConflict,
      ambiguous: validatedConflict?.ambiguous === true,
    });
  }
  if (status === TAPE_STATUS.unavailable) {
    if (value !== undefined) {
      throw new TypeError('an unavailable row cannot carry a figure');
    }
    if (conflict !== null && conflict !== undefined) {
      throw new TypeError('an unavailable row cannot carry a conflict');
    }
    return Object.freeze({
      instrument,
      status,
      value: null,
      asOf: typeof asOf === 'string' ? asOf : null,
      source,
      publicationTime,
      mark: 'unavailable',
      priorClose: null,
      normalRange: null,
      normalRangeSource: null,
      normalRangePublicationTime: null,
      normalRangeAsOf: null,
      series: null,
      change: null,
      normalRangeRatio: null,
      moved: false,
      conflict: null,
      ambiguous: false,
    });
  }
  throw new TypeError(`unknown tape status: ${boundedValue(status)}`);
}


/**
 * The tape rows eligible for selection: rows not marked ambiguous by a
 * material conflicting market-data reading are selectable; ambiguous rows are
 * held out until the conflict is resolved (9.8, ADV-2).
 */
export function selectableTapeRows(rows) {
  if (!Array.isArray(rows)) {
    throw new TypeError('selectableTapeRows requires an array of tape rows');
  }
  return Object.freeze(
    rows.filter((row) => row !== null && typeof row === 'object' && row.ambiguous !== true),
  );
}
