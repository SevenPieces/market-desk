/**
 * Market Desk — the selection arithmetic and the market-summary states
 * (design FR-2, FR-4, 9.8, A.3, A.4).
 *
 * Pure functions over caller-supplied series and items: this module reads no
 * clock, performs no I/O and holds no mutable state. Every fixed value is the
 * one the design fixes in 9.8; the human contracts state the same values.
 */
import { DOMAINS, TAPE_INSTRUMENTS } from './parameters.mjs';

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
  const time = Date.parse(value);
  if (Number.isNaN(time)) throw new TypeError(`invalid ${label} timestamp: ${String(value)}`);
  return time;
}

function scopeOf(item) {
  return ISSUING_SCOPES.indexOf(item.issuingScope);
}

function tierOf(item) {
  if (item.tier === TIERS.market || item.tier === TIERS.rule || item.tier === TIERS.explainer) {
    return item.tier;
  }
  throw new TypeError(`an item carries one of the three tiers, saw ${String(item.tier)}`);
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
      throw new TypeError(`unknown domain: ${String(actorDomain)}`);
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
  if (!DOMAIN_IDS.includes(domainId)) throw new TypeError(`unknown domain: ${String(domainId)}`);
  return Object.freeze(items.filter((item) => item.domain === domainId));
}

function requireFinite(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${label} needs a finite number`);
  }
}

/**
 * One market-summary row. A closed market carries its last close, the as-of
 * time and a closed mark; an unavailable quote carries no figure and is never
 * shown as a close (FR-4, 9.10).
 */
export function tapeRow({
  instrument,
  status,
  value,
  lastClose,
  asOf,
  source = null,
  publicationTime = null,
} = {}) {
  if (!TAPE_INDEX.has(instrument)) {
    throw new TypeError(`unknown tape instrument: ${String(instrument)}`);
  }
  if (status === TAPE_STATUS.open) {
    requireFinite(value, 'an open row');
    if (typeof asOf !== 'string' || asOf.length === 0) {
      throw new TypeError('an open row needs its as-of time');
    }
    return Object.freeze({
      instrument,
      status,
      value,
      asOf,
      source,
      publicationTime,
    });
  }
  if (status === TAPE_STATUS.closed) {
    if (value !== undefined) {
      throw new TypeError('build a closed row from lastClose, not from a live value');
    }
    requireFinite(lastClose, 'a closed row');
    if (typeof asOf !== 'string' || asOf.length === 0) {
      throw new TypeError('a closed row needs its as-of time');
    }
    return Object.freeze({
      instrument,
      status,
      value: lastClose,
      lastClose,
      asOf,
      source,
      publicationTime,
      mark: 'closed',
    });
  }
  if (status === TAPE_STATUS.unavailable) {
    if (value !== undefined) {
      throw new TypeError('an unavailable row cannot carry a figure');
    }
    return Object.freeze({
      instrument,
      status,
      value: null,
      asOf: typeof asOf === 'string' ? asOf : null,
      source,
      publicationTime,
      mark: 'unavailable',
    });
  }
  throw new TypeError(`unknown tape status: ${String(status)}`);
}
