/**
 * Market Desk — the selection arithmetic and the market-summary states
 * (design FR-2, FR-4, 9.8, A.3, A.4).
 *
 * Pure functions over caller-supplied series and items: this module reads no
 * clock, performs no I/O and holds no mutable state. Every fixed value is the
 * one the design fixes in 9.8; the human contracts state the same values.
 */
import { CONTRACT_INSTRUMENTS, DOMAINS, PRIOR_CLOSE_ORIGINS, TAPE_INSTRUMENTS } from './parameters.mjs';
import { isRealSource } from './source.mjs';
import {
  requireReadingPriorContract,
  requireSameProviderMetadata,
  requireSeriesIdentity,
} from './tape-identity.mjs';
import {
  movedForChange,
  nativeChange,
  ratioForChange,
} from './tape-format.mjs';
import { boundedValue, isTimestamp, toMillis } from './time.mjs';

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

/** Exception-safe numeric coercion for arithmetic helpers. */
function coerceNumber(value, label) {
  try {
    return Number(value);
  } catch {
    throw new TypeError(`${label} must be a finite number`);
  }
}

/** Whether a close-to-close change is a large move under FR-24's definition. */
export function isLargeMove(change, changes) {
  const c = coerceNumber(change, 'change');
  return Math.abs(c) >= largeMoveThreshold(changes);
}

/** An item's size of move: absolute change divided by the normal range. */
export function sizeRatio(change, normalRangeValue) {
  const c = coerceNumber(change, 'change');
  const r = coerceNumber(normalRangeValue, 'normalRange');
  return Math.abs(c) / r;
}

/** Qualification is strict: the absolute change must exceed the normal range. */
export function qualifies(change, normalRangeValue) {
  const c = coerceNumber(change, 'change');
  const r = coerceNumber(normalRangeValue, 'normalRange');
  return Math.abs(c) > r;
}

/** Exception-safe field read for the settled-change helper. */
function readField(object, key, where) {
  try {
    return object[key];
  } catch {
    throw new TypeError(`${where}: ${key} is unreadable`);
  }
}

/**
 * The qualifying settled close-to-close changes over a run's covered period
 * (FR-2, FR-33; J2, K1). `sessions` lists covered-period sessions as
 * `{ settled: boolean, change: finite number, date?, at? }`. Only a settled
 * session qualifies; an unsettled or live session is context and is skipped.
 * Each settled change is tested strictly against the normal range (range 0 ->
 * any nonzero move), and qualifying changes are returned in input order with
 * the count. The input is not mutated; the result and its entries are frozen.
 */
export function qualifyingSettledChanges(input) {
  if (input === null || typeof input !== 'object') {
    throw new TypeError('qualifyingSettledChanges requires an options object');
  }
  const sessions = readField(input, 'sessions', 'qualifyingSettledChanges');
  if (!Array.isArray(sessions)) {
    throw new TypeError('qualifyingSettledChanges requires an array of sessions');
  }
  const range = readField(input, 'normalRange', 'qualifyingSettledChanges');
  if (typeof range !== 'number' || !Number.isFinite(range) || range < 0) {
    throw new TypeError('qualifyingSettledChanges requires a non-negative finite normalRange');
  }
  const changes = [];
  for (let index = 0; index < sessions.length; index += 1) {
    const where = `qualifyingSettledChanges session ${index}`;
    const session = readField(sessions, index, 'qualifyingSettledChanges');
    if (session === null || typeof session !== 'object' || Array.isArray(session)) {
      throw new TypeError(`${where} must be an object`);
    }
    const settled = readField(session, 'settled', where);
    if (typeof settled !== 'boolean') {
      throw new TypeError(`${where}: settled must be a boolean`);
    }
    const change = readField(session, 'change', where);
    if (typeof change !== 'number' || !Number.isFinite(change)) {
      throw new TypeError(`${where}: change must be a finite number`);
    }
    const date = readField(session, 'date', where);
    const at = readField(session, 'at', where);
    for (const [field, value] of [
      ['date', date],
      ['at', at],
    ]) {
      if (value !== undefined && (typeof value !== 'string' || !isTimestamp(value))) {
        throw new TypeError(`${where}: ${field} must be a valid timestamp`);
      }
    }
    if (!settled) continue;
    if (qualifies(change, range)) {
      changes.push(
        Object.freeze({
          change,
          ...(date === undefined ? {} : { date }),
          ...(at === undefined ? {} : { at }),
        }),
      );
    }
  }
  return Object.freeze({ changes: Object.freeze(changes), count: changes.length });
}

function timeOf(value, label) {
  return toMillis(value, label);
}

function scopeOf(item) {
  return ISSUING_SCOPES.indexOf(readField(item, 'issuingScope', 'item'));
}

function tierOf(item) {
  const tier = readField(item, 'tier', 'item');
  if (tier === TIERS.market || tier === TIERS.rule || tier === TIERS.explainer) {
    return tier;
  }
  throw new TypeError(`an item carries one of the three tiers, saw ${boundedValue(tier)}`);
}

function compareItems(a, b) {
  const tierA = tierOf(a);
  const tierB = tierOf(b);
  if (tierA !== tierB) return tierA - tierB;
  if (tierA === TIERS.market) {
    const ratioA = readField(a, 'sizeRatio', 'item') ?? 0;
    const ratioB = readField(b, 'sizeRatio', 'item') ?? 0;
    const difference = ratioB - ratioA;
    if (difference !== 0) return difference;
  }
  if (tierA === TIERS.rule) {
    const difference = scopeOf(a) - scopeOf(b);
    if (difference !== 0) return difference;
  }
  return (
    timeOf(readField(a, 'publicationTime', 'item'), 'publication') -
    timeOf(readField(b, 'publicationTime', 'item'), 'publication')
  );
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
 * Plan one daily selection from newly qualifying items and the persisted
 * incoming carry queue (K2, FR-11). Both pools are merged, ranked with the
 * same significance ordering as rankItems, selected up to five, and the next
 * five form the outgoing carry queue with any remainder counted as deferred
 * overflow. `carry.incoming.merged` is the incoming queue size and
 * `carry.incoming.selected` counts the selected items that came from it. The
 * input arrays and their items are not mutated; the result is frozen.
 */
export function planDailySelection(input) {
  if (input === null || typeof input !== 'object') {
    throw new TypeError('planDailySelection requires an options object');
  }
  const newItems = readField(input, 'newItems', 'planDailySelection');
  const carriedItems = readField(input, 'carriedItems', 'planDailySelection');
  if (!Array.isArray(newItems)) {
    throw new TypeError('planDailySelection requires an array of newItems');
  }
  if (!Array.isArray(carriedItems)) {
    throw new TypeError('planDailySelection requires an array of carriedItems');
  }
  const carriedSet = new Set(carriedItems);
  const ranked = rankItems([...newItems, ...carriedItems]);
  const selectedItems = ranked.slice(0, 5);
  const remaining = ranked.slice(5);
  const carryItems = remaining.slice(0, 5);
  const deferred = Math.max(0, remaining.length - 5);
  let incomingSelected = 0;
  for (const item of selectedItems) {
    if (carriedSet.has(item)) incomingSelected += 1;
  }
  const selected = Object.freeze([...selectedItems]);
  const carry = Object.freeze({
    count: carryItems.length,
    items: Object.freeze([...carryItems]),
    deferred,
    incoming: Object.freeze({ merged: carriedItems.length, selected: incomingSelected }),
  });
  const counts = Object.freeze({
    clearedBarCount: newItems.length,
    selected: selected.length,
    carried: carryItems.length,
    deferred,
    incomingMerged: carriedItems.length,
    incomingSelected,
  });
  return Object.freeze({ selected, carry, counts });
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


function requireText(value, where, field) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`${where}: ${field} must be non-empty text`);
  }
  return value;
}

function requireSource(value, where, field) {
  if (!isRealSource(value)) {
    throw new TypeError(`${where}: ${field} must be a real source, not a placeholder`);
  }
  return value;
}

function requirePriorOrigin(value, where, field) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !PRIOR_CLOSE_ORIGINS.includes(value)) {
    throw new TypeError(
      `${where}: ${field} must be one of ${PRIOR_CLOSE_ORIGINS.join(', ')}`,
    );
  }
  return value;
}

function requireOptionalContract(value, where, field) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`${where}: ${field} must be non-empty text`);
  }
  return value;
}

/**
 * Validate a conflict reading's optional own prior close (J1): finite value,
 * real source, valid timestamps, optional origin and optional non-empty
 * contract.
 */
function requireReadingPriorClose(value, where, field) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${where}: ${field} must be an object`);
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
  const origin = requirePriorOrigin(value.origin, where, `${field}.origin`);
  const contract = requireOptionalContract(value.contract, where, `${field}.contract`);
  return Object.freeze({
    value: value.value,
    source,
    publicationTime,
    asOf,
    ...(origin === undefined ? {} : { origin }),
    ...(contract === undefined ? {} : { contract }),
  });
}

function requireReading(value, where, field, { expectedContract } = {}) {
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
  const priorClose = requireReadingPriorClose(
    value.priorClose,
    where,
    `${field}.priorClose`,
  );
  if (priorClose !== null) {
    requireSameProviderMetadata({
      origin: priorClose.origin,
      priorSource: priorClose.source,
      quoteSource: source,
      where,
      field: `${field}.priorClose.source`,
    });
    requireReadingPriorContract({
      rowContract: expectedContract,
      priorContract: priorClose.contract,
      where,
      field: `${field}.priorClose.contract`,
    });
  }
  return Object.freeze({
    value: value.value,
    source,
    publicationTime,
    asOf,
    ...(priorClose === null ? {} : { priorClose }),
  });
}

function validateConflict(conflict, where, { rowContract } = {}) {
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
    requireReading(reading, where, `conflict.readings[${index}]`, {
      expectedContract: rowContract,
    }),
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
    contract,
    seriesRollAdjusted,
    rollDates,
    instrument,
    quoteSource,
  },
  where,
) {
  const base = requireReading(priorClose, where, 'priorClose');
  const priorSeries = requireText(priorClose.series, where, 'priorClose.series');
  const quoteSeries = requireText(series, where, 'series');
  if (priorSeries !== quoteSeries) {
    throw new TypeError(`${where}: priorClose.series must be the same named series as the quote`);
  }
  const priorOrigin = requirePriorOrigin(priorClose.origin, where, 'priorClose.origin');
  requireSameProviderMetadata({
    origin: priorOrigin,
    priorSource: base.source,
    quoteSource,
    where,
  });
  const identity = requireSeriesIdentity({
    contract,
    priorContract: priorClose.contract,
    hasPriorClose: true,
    seriesRollAdjusted,
    rollDates,
    contractInstrument: CONTRACT_INSTRUMENTS.includes(instrument),
    where,
  });
  const prior = Object.freeze({
    ...base,
    series: priorSeries,
    ...(priorOrigin === undefined ? {} : { origin: priorOrigin }),
    ...(identity.priorContract === undefined ? {} : { contract: identity.priorContract }),
  });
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
    ...(identity.contract === undefined ? {} : { contract: identity.contract }),
    ...(identity.seriesRollAdjusted === true
      ? { seriesRollAdjusted: true, rollDates: identity.rollDates }
      : {}),
  };
}

function conflictMateriality({ conflict, instrument, value, priorClose, normalRange, where }) {
  if (conflict === null) return null;
  const movedFor = (candidate, priorValue) =>
    movedForChange(nativeChange(instrument, candidate, priorValue), normalRange);
  const primaryMoved = movedFor(value, priorClose.value);
  const material = conflict.readings.some(
    (reading) =>
      movedFor(reading.value, reading.priorClose ? reading.priorClose.value : priorClose.value) !==
      primaryMoved,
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
  contract,
  seriesRollAdjusted,
  rollDates,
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
        contract,
        seriesRollAdjusted,
        rollDates,
        instrument,
        quoteSource,
      },
      where,
    );
    const validatedConflict = validateConflict(conflict, where, {
      rowContract: context.contract,
    });
    const change = nativeChange(instrument, value, context.priorClose.value);
    conflictMateriality({
      conflict: validatedConflict,
      instrument,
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
      normalRangeRatio: ratioForChange(change, context.normalRange),
      moved: movedForChange(change, context.normalRange),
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
        contract,
        seriesRollAdjusted,
        rollDates,
        instrument,
        quoteSource,
      },
      where,
    );
    const validatedConflict = validateConflict(conflict, where, {
      rowContract: context.contract,
    });
    const change = nativeChange(instrument, lastClose, context.priorClose.value);
    conflictMateriality({
      conflict: validatedConflict,
      instrument,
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
      normalRangeRatio: ratioForChange(change, context.normalRange),
      moved: movedForChange(change, context.normalRange),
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
