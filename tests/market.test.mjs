/**
 * inc2 / T-08 (R-024, R-026) — durable contract for `scripts/lib/market.mjs`,
 * the selection arithmetic and market-summary states (design FR-2, FR-4, 9.8,
 * A.3, A.4).
 *
 * CONTRACT (named exports, plain functions/objects, frozen data, no classes;
 * the module reads no clock and performs no I/O)
 *   NORMAL_RANGE_PARAMS : frozen `{ middlePercent: 50, dailyChanges: 60 }`.
 *   LARGE_MOVE_PARAMS   : frozen `{ standardDeviations: 2, tradingDays: 60 }`.
 *   FOLLOW_UP_WINDOW_DAYS : 7.
 *   TAPE_STATUS : frozen `{ open: 'open', closed: 'closed', unavailable: 'unavailable' }`.
 *   ISSUING_SCOPES : frozen `['global', 'regional', 'national', 'sector']`.
 *   TIERS : frozen `{ market: 1, rule: 2, explainer: 3 }`.
 *
 *   normalRange(changes) -> number
 *     Uses the last 60 changes (throws with fewer). Sorts ascending, drops the
 *     lowest 15 and highest 15 of the 60, and returns the max minus the min of
 *     the kept middle 50 per cent, in the instrument's native unit.
 *   largeMoveThreshold(changes) -> number
 *     Uses the last 60 changes (throws with fewer). Returns 2 times the
 *     population standard deviation of those 60 daily close-to-close changes.
 *   isLargeMove(change, changes) -> boolean
 *     `Math.abs(change) >= largeMoveThreshold(changes)`.
 *   sizeRatio(change, normalRangeValue) -> number
 *     `Math.abs(change) / normalRangeValue`.
 *   qualifies(change, normalRangeValue) -> boolean
 *     Qualification is strict: `Math.abs(change) > normalRangeValue`.
 *   rankItems(items) -> frozen item[]
 *     `items` are `{ id, tier: 1|2|3, sizeRatio?, issuingScope?, publicationTime }`.
 *     Tier 1 first, then tier 2, then tier 3. Tier 1: descending sizeRatio,
 *     ties by earliest publicationTime. Tier 2: ISSUING_SCOPES order
 *     (global, regional, national, sector), ties by earliest publicationTime;
 *     a tier-2 item must carry a valid scope. Tier 3: earliest
 *     publicationTime. Returns a new frozen array; the input is not mutated.
 *   planDailySelection({ newItems, carriedItems }) ->
 *       frozen { selected, carry: { count, items, deferred, incoming }, counts }
 *     Merges carried and new items into one rankItems ordering, selects up to
 *     five, carries the next up to five and defers any remainder;
 *     `carry.incoming = { merged, selected }` counts the incoming queue and how many selected
 *     items came from it, and `counts` carries clearedBarCount, selected,
 *     carried, deferred, incomingMerged and incomingSelected (K2, FR-11).
 *   recurrence({ firstAppearanceAt, reportedAt, hasNewFacts = false }) ->
 *       'same_item' | 'new_item'
 *     A re-report at or before 7 days (inclusive) is the same item; beyond
 *     7 days it is a new item. `hasNewFacts` never changes identity. A
 *     `reportedAt` earlier than `firstAppearanceAt` throws.
 *   assignDomain({ actorDomain = null, domains = [] }) -> domain id
 *     The causing actor's domain when supplied (must be one of the seven);
 *     otherwise the earliest of `domains` in 9.8 order. Throws when neither
 *     yields a domain (an item is assigned to exactly one of the seven).
 *   itemsInDomain(items, domainId) -> frozen item[]
 *     The items assigned to `domainId`, in input order; an empty array for a
 *     quiet domain (no placeholder or synthetic item is ever returned).
 *   tapeRow({ instrument, status, value, lastClose, asOf, source, publicationTime })
 *       -> frozen row
 *     `instrument` must be one of the twenty 9.8 tape instruments.
 *     - status 'open': finite `value` and `asOf` required.
 *     - status 'closed': finite `lastClose` and `asOf` required; the row
 *       carries `value` = lastClose and `mark = 'closed'`; it is never
 *       'unavailable'.
 *     - status 'unavailable': no value may be supplied; the row carries
 *       `value = null` and `mark = 'unavailable'`; it is never 'closed'.
 *   qualifyingSettledChanges({ sessions, normalRange }) -> frozen { changes, count }
 *     Each session is `{ settled: boolean, change: finite number, date?, at? }`.
 *     Only settled sessions with strict `abs(change) > normalRange` qualify
 *     (range 0 -> nonzero moves), returned in input order with the count;
 *     malformed input is refused with a bounded TypeError.
 *
 * The module does not exist yet, so this file is RED (missing module).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  NORMAL_RANGE_PARAMS,
  LARGE_MOVE_PARAMS,
  FOLLOW_UP_WINDOW_DAYS,
  TAPE_STATUS,
  ISSUING_SCOPES,
  TIERS,
  normalRange,
  largeMoveThreshold,
  isLargeMove,
  sizeRatio,
  qualifies,
  rankItems,
  recurrence,
  assignDomain,
  itemsInDomain,
  tapeRow,
  selectableTapeRows,
  qualifyingSettledChanges,
} from '../scripts/lib/market.mjs';
import { isRealSource, isPlaceholderText } from '../scripts/lib/source.mjs';
import * as MARKET from '../scripts/lib/market.mjs';

// 60 changes: 15 each of -2, -1, +1, +2. Sorted, the middle 30 values
// (indices 15..44) span -1..+1, so the middle-50-per-cent width is 2.
const SIXTY_CHANGES = [
  ...Array(15).fill(-2),
  ...Array(15).fill(-1),
  ...Array(15).fill(1),
  ...Array(15).fill(2),
];

// 60 changes of +1 and -1: mean 0, population standard deviation 1.
const UNIT_CHANGES = [...Array(30).fill(1), ...Array(30).fill(-1)];

test('the 9.8 statistical parameters and tier vocabulary are fixed', () => {
  assert.deepEqual({ ...NORMAL_RANGE_PARAMS }, { middlePercent: 50, dailyChanges: 60 });
  assert.deepEqual({ ...LARGE_MOVE_PARAMS }, { standardDeviations: 2, tradingDays: 60 });
  assert.equal(FOLLOW_UP_WINDOW_DAYS, 7);
  assert.deepEqual({ ...TAPE_STATUS }, { open: 'open', closed: 'closed', unavailable: 'unavailable' });
  assert.deepEqual([...ISSUING_SCOPES], ['global', 'regional', 'national', 'sector']);
  assert.deepEqual({ ...TIERS }, { market: 1, rule: 2, explainer: 3 });
});

test('normal range is the middle-50-per-cent width of the last 60 changes', () => {
  assert.equal(normalRange(SIXTY_CHANGES), 2);
  // Only the last 60 changes are used; an older outlier is ignored.
  assert.equal(normalRange([999, ...SIXTY_CHANGES]), 2);
  // It is a width in the native unit, so it is never negative.
  assert.ok(normalRange(SIXTY_CHANGES) > 0);
  assert.throws(() => normalRange(SIXTY_CHANGES.slice(0, 59)));
});

test('large move is at least 2 population standard deviations over 60 trading days', () => {
  const threshold = largeMoveThreshold(UNIT_CHANGES);
  assert.equal(threshold, 2);
  assert.equal(isLargeMove(2, UNIT_CHANGES), true);
  assert.equal(isLargeMove(-2, UNIT_CHANGES), true);
  assert.equal(isLargeMove(1.999, UNIT_CHANGES), false);
  assert.equal(largeMoveThreshold([999, ...UNIT_CHANGES]), 2);
  assert.throws(() => largeMoveThreshold(UNIT_CHANGES.slice(0, 59)));
});

test('size ratio is the absolute change over the normal range', () => {
  assert.equal(sizeRatio(3, 2), 1.5);
  assert.equal(sizeRatio(-3, 2), 1.5);
  assert.equal(sizeRatio(0, 2), 0);
});

test('qualification requires an absolute change strictly exceeding the normal range', () => {
  assert.equal(qualifies(2, 2), false, 'equal to the range does not qualify');
  assert.equal(qualifies(-2, 2), false);
  assert.equal(qualifies(2.0001, 2), true);
  assert.equal(qualifies(-2.0001, 2), true);
});

test('tier one ranks market items by size ratio, ties by earliest publication', () => {
  const items = [
    { id: 'small', tier: 1, sizeRatio: 1.2, publicationTime: '2026-12-09T09:00:00+08:00' },
    { id: 'large-late', tier: 1, sizeRatio: 3.4, publicationTime: '2026-12-09T11:00:00+08:00' },
    { id: 'large-early', tier: 1, sizeRatio: 3.4, publicationTime: '2026-12-09T08:00:00+08:00' },
    { id: 'medium', tier: 1, sizeRatio: 2.0, publicationTime: '2026-12-09T10:00:00+08:00' },
  ];
  const ranked = rankItems(items);
  assert.deepEqual(
    ranked.map((item) => item.id),
    ['large-early', 'large-late', 'medium', 'small'],
  );
  assert.ok(Object.isFrozen(ranked));
  assert.deepEqual(
    items.map((item) => item.id),
    ['small', 'large-late', 'large-early', 'medium'],
    'the input array and its order are untouched',
  );
});

test('tier two orders rule or budget changes global, regional, national, sector', () => {
  const items = [
    { id: 'sector', tier: 2, issuingScope: 'sector', publicationTime: '2026-12-09T08:00:00+08:00' },
    { id: 'national', tier: 2, issuingScope: 'national', publicationTime: '2026-12-09T08:00:00+08:00' },
    { id: 'regional', tier: 2, issuingScope: 'regional', publicationTime: '2026-12-09T08:00:00+08:00' },
    { id: 'global-late', tier: 2, issuingScope: 'global', publicationTime: '2026-12-09T10:00:00+08:00' },
    { id: 'global-early', tier: 2, issuingScope: 'global', publicationTime: '2026-12-09T07:00:00+08:00' },
  ];
  const ranked = rankItems(items);
  assert.deepEqual(
    ranked.map((item) => item.id),
    ['global-early', 'global-late', 'regional', 'national', 'sector'],
    'scope order first, then earliest publication inside the same scope',
  );
  assert.throws(
    () => rankItems([{ id: 'bad', tier: 2, issuingScope: 'planetary', publicationTime: '2026-12-09T08:00:00+08:00' }]),
    'a tier-two item must carry a valid issuing-body scope',
  );
});

test('tier three holds explainers, ordered by earliest publication', () => {
  const items = [
    { id: 'explain-late', tier: 3, publicationTime: '2026-12-09T12:00:00+08:00' },
    { id: 'explain-early', tier: 3, publicationTime: '2026-12-09T06:00:00+08:00' },
  ];
  assert.deepEqual(
    rankItems(items).map((item) => item.id),
    ['explain-early', 'explain-late'],
  );
});

test('the three tiers always order one, then two, then three', () => {
  const items = [
    { id: 'tier3', tier: 3, publicationTime: '2026-12-09T05:00:00+08:00' },
    { id: 'tier2', tier: 2, issuingScope: 'global', publicationTime: '2026-12-09T05:00:00+08:00' },
    { id: 'tier1', tier: 1, sizeRatio: 0.5, publicationTime: '2026-12-09T23:00:00+08:00' },
  ];
  assert.deepEqual(
    rankItems(items).map((item) => item.id),
    ['tier1', 'tier2', 'tier3'],
  );
});

test('seven-day follow-up identity: same item inside the window, new item beyond', () => {
  const firstAppearanceAt = '2026-12-01T00:00:00+08:00';
  assert.equal(
    recurrence({ firstAppearanceAt, reportedAt: '2026-12-08T00:00:00+08:00' }),
    'same_item',
    'exactly seven days is still within the window',
  );
  assert.equal(
    recurrence({ firstAppearanceAt, reportedAt: '2026-12-08T00:00:00.001+08:00' }),
    'new_item',
    'beyond seven days is a new item',
  );
  assert.equal(
    recurrence({ firstAppearanceAt, reportedAt: '2026-12-03T00:00:00+08:00', hasNewFacts: true }),
    'same_item',
    'new facts do not change identity inside the window',
  );
  assert.equal(
    recurrence({ firstAppearanceAt, reportedAt: '2026-12-20T00:00:00+08:00', hasNewFacts: true }),
    'new_item',
    'new facts do not keep an item open beyond the window',
  );
  assert.throws(() =>
    recurrence({ firstAppearanceAt: '2026-12-09T00:00:00+08:00', reportedAt: '2026-12-01T00:00:00+08:00' }),
  );
});

test('a spanning item goes to the causing actor domain, else the earliest 9.8 domain', () => {
  assert.equal(
    assignDomain({ actorDomain: 'china_markets', domains: ['global_markets', 'china_markets'] }),
    'china_markets',
    "the causing actor's domain wins over 9.8 order",
  );
  assert.equal(
    assignDomain({ domains: ['geopolitics_and_trade', 'global_markets'] }),
    'global_markets',
    'with no clear actor, the earliest domain in 9.8 order wins',
  );
  assert.equal(
    assignDomain({ domains: ['corporate_and_earnings', 'china_markets'] }),
    'china_markets',
    '9.8 order is global macro, China macro, global markets, China markets, ...',
  );
  assert.throws(() => assignDomain({ domains: [] }), 'an item must be assigned to exactly one domain');
  assert.throws(() => assignDomain({ actorDomain: 'planetary' }));
});

test('a quiet domain yields no item (and no placeholder)', () => {
  const items = [
    { id: 'a', domain: 'global_markets' },
    { id: 'b', domain: 'china_markets' },
  ];
  const quiet = itemsInDomain(items, 'geopolitics_and_trade');
  assert.deepEqual(quiet, []);
  assert.ok(Object.isFrozen(quiet));
  assert.deepEqual(
    itemsInDomain(items, 'china_markets').map((item) => item.id),
    ['b'],
  );
  assert.throws(() => itemsInDomain(items, 'planetary'));
});

test('a closed market shows its last close, as-of time and a closed mark', () => {
  const closed = tapeRow({
    instrument: 'Nikkei 225',
    status: 'closed',
    lastClose: 39100.5,
    asOf: '2026-12-09T15:00:00+08:00',
    source: 'Example Market Data',
    publicationTime: '2026-12-09T14:00:00+08:00',
    series: 'Example Market Data Nikkei 225 daily closes',
    priorClose: {
      value: 39450,
      source: 'Example Market Data',
      publicationTime: '2026-12-08T14:00:00+08:00',
      asOf: '2026-12-08T15:00:00+08:00',
      series: 'Example Market Data Nikkei 225 daily closes',
    },
    normalRange: 200,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-09T15:00:00+08:00',
    normalRangePublicationTime: '2026-12-09T14:00:00+08:00',
  });
  assert.equal(closed.status, 'closed');
  assert.equal(closed.value, 39100.5);
  assert.equal(closed.lastClose, 39100.5);
  assert.equal(closed.asOf, '2026-12-09T15:00:00+08:00');
  assert.equal(closed.mark, 'closed');
  assert.notEqual(closed.status, 'unavailable');
  assert.ok(Object.isFrozen(closed));
});

test('an unretrievable quote is unavailable, never closed', () => {
  const unavailable = tapeRow({ instrument: 'copper', status: 'unavailable' });
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(unavailable.value, null);
  assert.equal(unavailable.mark, 'unavailable');
  assert.notEqual(unavailable.status, 'closed');
  assert.ok(Object.isFrozen(unavailable));
});

test('an open quote carries its value and as-of time', () => {
  const open = tapeRow({
    instrument: 'S&P 500',
    status: 'open',
    value: 5123.45,
    asOf: '2026-12-09T15:00:00+08:00',
    source: 'Example Market Data',
    publicationTime: '2026-12-09T15:00:00+08:00',
    series: 'Example Market Data S&P 500 daily closes',
    priorClose: {
      value: 5090,
      source: 'Example Market Data',
      publicationTime: '2026-12-08T14:00:00+08:00',
      asOf: '2026-12-08T15:00:00+08:00',
      series: 'Example Market Data S&P 500 daily closes',
    },
    normalRange: 20,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-09T15:00:00+08:00',
    normalRangePublicationTime: '2026-12-09T14:00:00+08:00',
  });
  assert.equal(open.status, 'open');
  assert.equal(open.value, 5123.45);
  assert.equal(open.asOf, '2026-12-09T15:00:00+08:00');
});

test('the market row states reject closed/unavailable confusion and bare rows', () => {
  assert.throws(
    () =>
      tapeRow({
        instrument: 'Nikkei 225',
        status: 'closed',
        value: 39100.5,
        asOf: '2026-12-09T15:00:00+08:00',
      }),
    'a closed row is built from lastClose, not a live value',
  );
  assert.throws(
    () =>
      tapeRow({
        instrument: 'copper',
        status: 'unavailable',
        value: 4.2,
      }),
    'an unavailable row never carries a figure',
  );
  assert.throws(() =>
    tapeRow({
      instrument: 'Not a tape instrument',
      status: 'open',
      value: 1,
      asOf: '2026-12-09T15:00:00+08:00',
    }),
  );
});

function referenceRow(overrides = {}) {
  return {
    instrument: 'S&P 500',
    status: 'open',
    value: 5123.45,
    source: 'Example Market Data',
    publicationTime: '2026-12-09T15:00:00+08:00',
    asOf: '2026-12-09T15:00:00+08:00',
    series: 'Example Market Data S&P 500 daily closes',
    priorClose: {
      value: 5090,
      source: 'Example Market Data',
      publicationTime: '2026-12-08T14:00:00+08:00',
      asOf: '2026-12-08T15:00:00+08:00',
      series: 'Example Market Data S&P 500 daily closes',
    },
    normalRange: 20,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-09T15:00:00+08:00',
    normalRangePublicationTime: '2026-12-09T14:00:00+08:00',
    ...overrides,
  };
}

test('a tape row derives change, the normal-range ratio and the strict moved flag (D7)', () => {
  const row = tapeRow(referenceRow());
  assert.equal(row.change, 33.45, 'the change from the prior close is derived');
  assert.ok(
    Math.abs(row.normalRangeRatio - 33.45 / 20) < 0.02,
    'the normal-range ratio is the change divided by the normal range',
  );
  assert.equal(row.moved, true, 'a move beyond the normal range is moved');
  assert.equal(row.series, 'Example Market Data S&P 500 daily closes');
  assert.equal(row.priorClose.value, 5090);
  assert.equal(row.normalRange, 20);
  assert.equal(row.ambiguous, false, 'a row without a conflicting reading is not ambiguous');

  const equality = tapeRow(
    referenceRow({
      value: 5110,
      priorClose: {
        value: 5090,
        source: 'Example Market Data',
        publicationTime: '2026-12-08T14:00:00+08:00',
        asOf: '2026-12-08T15:00:00+08:00',
        series: 'Example Market Data S&P 500 daily closes',
      },
      normalRange: 20,
    }),
  );
  assert.equal(equality.change, 20);
  assert.equal(equality.moved, false, 'a change equal to the normal range is not moved (strict >)');

  const negative = tapeRow(
    referenceRow({
      value: 5070,
      priorClose: {
        value: 5090,
        source: 'Example Market Data',
        publicationTime: '2026-12-08T14:00:00+08:00',
        asOf: '2026-12-08T15:00:00+08:00',
        series: 'Example Market Data S&P 500 daily closes',
      },
      normalRange: 20,
    }),
  );
  assert.equal(negative.change, -20);
  assert.equal(negative.moved, false, 'a negative change equal to the range is not moved');

  const beyond = tapeRow(
    referenceRow({
      value: 5069,
      priorClose: {
        value: 5090,
        source: 'Example Market Data',
        publicationTime: '2026-12-08T14:00:00+08:00',
        asOf: '2026-12-08T15:00:00+08:00',
        series: 'Example Market Data S&P 500 daily closes',
      },
      normalRange: 20,
    }),
  );
  assert.equal(beyond.change, -21);
  assert.equal(beyond.moved, true, 'a negative change beyond the range is moved');
});

test('a tape row missing or with invalid reference context is refused naming the instrument (D7)', () => {
  const badCases = [
    ['missing priorClose', { priorClose: undefined }, 'delete'],
    ['priorClose without source', { priorClose: { value: 5090, publicationTime: '2026-12-08T14:00:00+08:00', asOf: '2026-12-08T15:00:00+08:00', series: 'Example Market Data S&P 500 daily closes' } }],
    ['priorClose with non-finite value', { priorClose: { value: NaN, source: 'Example Market Data', publicationTime: '2026-12-08T14:00:00+08:00', asOf: '2026-12-08T15:00:00+08:00', series: 'Example Market Data S&P 500 daily closes' } }],
    ['priorClose from another series', { priorClose: { value: 5090, source: 'Example Market Data', publicationTime: '2026-12-08T14:00:00+08:00', asOf: '2026-12-08T15:00:00+08:00', series: 'Another Series' } }],
    ['missing normalRange', { normalRange: undefined }, 'delete'],
    ['invalid normalRange', { normalRange: -1 }],
    ['missing series', { series: '' }],
    ['missing normalRangeSource', { normalRangeSource: '' }],
    ['missing normalRangeAsOf', { normalRangeAsOf: '' }],
    ['missing normalRangePublicationTime', { normalRangePublicationTime: undefined }, 'delete'],
  ];
  for (const [label, overrides, mode] of badCases) {
    const params = referenceRow();
    for (const [key, value] of Object.entries(overrides)) {
      if (mode === 'delete' && value === undefined) delete params[key];
      else params[key] = value;
    }
    assert.throws(
      () => tapeRow(params),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        assert.match(String(error.message), /S&P 500/, `${label}: names the instrument`);
        return true;
      },
    );
  }
});

test('conflicting readings mark a row ambiguous while corroborating readings do not (D6)', () => {
  const base = referenceRow({ value: 100, normalRange: 2 });
  const withPrior = {
    ...base,
    priorClose: {
      value: 99,
      source: 'Example Market Data',
      publicationTime: '2026-12-08T14:00:00+08:00',
      asOf: '2026-12-08T15:00:00+08:00',
      series: 'Example Market Data S&P 500 daily closes',
    },
  };
  const reading = (value) => ({
    value,
    source: 'Other Wire',
    publicationTime: '2026-12-09T15:00:00+08:00',
    asOf: '2026-12-09T15:00:00+08:00',
  });

  // Primary change 1 (not moved); a reading at 105 gives change 6 (moved).
  const conflict = tapeRow({
    ...withPrior,
    conflict: { ambiguous: true, readings: [reading(105)] },
  });
  assert.equal(conflict.ambiguous, true, 'a conflicting reading marks the row ambiguous');
  assert.equal(conflict.conflict.readings.length, 1);
  assert.equal(conflict.conflict.readings[0].source, 'Other Wire');

  // Both readings are not moved: recorded as corroboration, not a conflict.
  const corroboration = tapeRow({
    ...withPrior,
    conflict: { ambiguous: false, readings: [reading(100.5)] },
  });
  assert.equal(corroboration.ambiguous, false);

  // Equality with the range is not moved, so the verdict does not change.
  const equality = tapeRow({
    ...withPrior,
    conflict: { ambiguous: false, readings: [reading(101)] },
  });
  assert.equal(equality.ambiguous, false, 'a reading at the range boundary does not create a conflict');

  // Validation: a conflict must carry a boolean ambiguous flag and a non-empty
  // array of complete readings.
  const badConflicts = [
    ['missing ambiguous', { readings: [reading(105)] }],
    ['empty readings', { ambiguous: true, readings: [] }],
    ['non-array readings', { ambiguous: true, readings: 'one reading' }],
    ['reading without source', { ambiguous: true, readings: [{ value: 105, publicationTime: '2026-12-09T15:00:00+08:00', asOf: '2026-12-09T15:00:00+08:00' }] }],
    ['reading without as-of', { ambiguous: true, readings: [{ value: 105, source: 'Other Wire', publicationTime: '2026-12-09T15:00:00+08:00' }] }],
    ['reading with non-finite value', { ambiguous: true, readings: [{ value: NaN, source: 'Other Wire', publicationTime: '2026-12-09T15:00:00+08:00', asOf: '2026-12-09T15:00:00+08:00' }] }],
  ];
  for (const [label, conflictInput] of badConflicts) {
    assert.throws(
      () => tapeRow({ ...withPrior, conflict: conflictInput }),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        assert.match(String(error.message), /S&P 500/, `${label}: names the instrument`);
        return true;
      },
    );
  }
});

test('a material conflicting reading must be flagged ambiguous and held out of selection (ADV-2)', () => {
  const priorFor = (series) => ({
    value: 99,
    source: 'Example Market Data',
    publicationTime: '2026-12-08T14:00:00+08:00',
    asOf: '2026-12-08T15:00:00+08:00',
    series,
  });
  const reading = (value) => ({
    value,
    source: 'Other Wire',
    publicationTime: '2026-12-09T15:00:00+08:00',
    asOf: '2026-12-09T15:00:00+08:00',
  });
  const spSeries = 'Example Market Data S&P 500 daily closes';
  const goldSeries = 'Example Market Data gold daily closes';
  const withPrior = referenceRow({
    value: 100,
    normalRange: 2,
    series: spSeries,
    priorClose: priorFor(spSeries),
  });

  // A reading at 105 gives change 6 (moved) while the primary change 1 is not
  // moved: the conflict is material and cannot be declared non-ambiguous.
  assert.throws(
    () => tapeRow({ ...withPrior, conflict: { ambiguous: false, readings: [reading(105)] } }),
    (error) => {
      assert.ok(error instanceof TypeError, 'a material conflict declared non-ambiguous is refused');
      assert.match(String(error.message), /S&P 500/, 'the error names the instrument');
      return true;
    },
  );
  const material = tapeRow({
    ...withPrior,
    conflict: { ambiguous: true, readings: [reading(105)] },
  });
  assert.equal(material.ambiguous, true);

  const nonMaterial = tapeRow({
    ...withPrior,
    conflict: { ambiguous: false, readings: [reading(100.5)] },
  });
  assert.equal(nonMaterial.ambiguous, false, 'a non-material conflict may be corroboration');

  const gold = tapeRow(
    referenceRow({
      instrument: 'gold',
      value: 100,
      normalRange: 2,
      series: goldSeries,
      contract: 'Example Contract',
      priorClose: { ...priorFor(goldSeries), contract: 'Example Contract' },
    }),
  );
  const selected = selectableTapeRows([material, gold]);
  assert.deepEqual(
    selected.map((row) => row.instrument),
    ['gold'],
    'selectableTapeRows excludes ambiguous rows',
  );
  assert.ok(Object.isFrozen(selected));
});

test('a zero-width normal range builds a row and moves on any nonzero change (ADV-5)', () => {
  const series = 'Example Market Data policy rate series';
  const priorClose = {
    value: 4.5,
    source: 'Example Market Data',
    publicationTime: '2026-12-08T14:00:00+08:00',
    asOf: '2026-12-08T15:00:00+08:00',
    series,
  };
  const zeroRow = (value) =>
    tapeRow(
      referenceRow({
        instrument: 'Fed funds target upper bound',
        value,
        series,
        priorClose,
        normalRange: 0,
        normalRangePublicationTime: '2026-12-09T14:00:00+08:00',
      }),
    );

  const flat = zeroRow(4.5);
  assert.equal(flat.change, 0);
  assert.equal(flat.moved, false, 'no change against a zero range is not moved');
  assert.ok(
    flat.normalRangeRatio === null || flat.normalRangeRatio === 0,
    'the ratio is absent or zero for a zero range',
  );

  const changed = zeroRow(4.75);
  assert.equal(changed.change, 0.25);
  assert.equal(changed.moved, true, 'any nonzero change against a zero range is moved');

  const fallen = zeroRow(4.25);
  assert.equal(fallen.change, -0.25);
  assert.equal(fallen.moved, true, 'a negative nonzero change against a zero range is moved');
});

test('market validation errors stay bounded for long caller values (bounded errors)', () => {
  const longString = 'x'.repeat(5000);
  const longObject = { toString: () => 'y'.repeat(5000) };
  const boundedTypeError = (fn, label) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 200, `${label}: message bounded (saw ${message.length} chars)`);
      assert.ok(!/x{64,}/.test(message), `${label}: long string payload not echoed`);
      assert.ok(!/y{64,}/.test(message), `${label}: long toString payload not echoed`);
      return true;
    });
  };

  for (const bad of [longString, longObject]) {
    boundedTypeError(
      () => rankItems([{ tier: bad, publicationTime: '2026-12-09T15:00:00+08:00' }]),
      'rankItems item.tier',
    );
    boundedTypeError(() => assignDomain({ actorDomain: bad }), 'assignDomain actorDomain');
    boundedTypeError(() => itemsInDomain([], bad), 'itemsInDomain domainId');
  }

  assert.throws(
    () => rankItems([{ tier: 9, publicationTime: '2026-12-09T15:00:00+08:00' }]),
    (error) => {
      assert.ok(error instanceof TypeError);
      assert.match(String(error.message), /\b9\b/, 'a short invalid tier is still named');
      return true;
    },
  );
  assert.throws(
    () => assignDomain({ actorDomain: 'planetary' }),
    (error) => {
      assert.ok(error instanceof TypeError);
      assert.match(String(error.message), /planetary/, 'a short invalid domain is still named');
      return true;
    },
  );
  assert.throws(
    () => itemsInDomain([], 'planetary'),
    (error) => {
      assert.ok(error instanceof TypeError);
      assert.match(String(error.message), /planetary/, 'a short invalid domain is still named');
      return true;
    },
  );
});

test('a non-material conflict cannot be marked ambiguous (ADV2-2)', () => {
  const base = referenceRow({ value: 5123.45, normalRange: 20 });
  const reading = (value) => ({
    value,
    source: 'Other Wire',
    publicationTime: '2026-12-09T15:00:00+08:00',
    asOf: '2026-12-09T15:00:00+08:00',
  });
  assert.throws(
    () => tapeRow({ ...base, conflict: { ambiguous: true, readings: [reading(5124)] } }),
    (error) => {
      assert.ok(error instanceof TypeError, 'a non-material conflict marked ambiguous is refused');
      assert.match(String(error.message), /S&P 500/);
      return true;
    },
  );
  const corroborated = tapeRow({ ...base, conflict: { ambiguous: false, readings: [reading(5124)] } });
  assert.equal(corroborated.ambiguous, false);
});

test('tape rows reject invalid reference-context timestamps and blank sources (ADV2-8)', () => {
  const at = '2026-12-09T15:00:00+08:00';
  const cases = [
    ['prior publication banana', { priorClose: { value: 5090, source: 'Example Market Data', publicationTime: 'banana', asOf: at, series: 'Example Market Data S&P 500 daily closes' } }],
    ['prior impossible as-of', { priorClose: { value: 5090, source: 'Example Market Data', publicationTime: '2026-12-08T14:00:00+08:00', asOf: '2026-02-30 09:00', series: 'Example Market Data S&P 500 daily closes' } }],
    ['prior blank source', { priorClose: { value: 5090, source: '', publicationTime: '2026-12-08T14:00:00+08:00', asOf: at, series: 'Example Market Data S&P 500 daily closes' } }],
    ['bar publication invalid', { normalRangePublicationTime: 'not-a-time' }],
    ['bar blank source', { normalRangeSource: '' }],
    ['quote publication invalid', { publicationTime: 'not-a-time' }],
  ];
  for (const [label, overrides] of cases) {
    assert.throws(
      () => tapeRow(referenceRow(overrides)),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        assert.match(String(error.message), /S&P 500/, `${label}: names the instrument`);
        return true;
      },
    );
  }
  const longBadTime = 'not-a-time ' + 'x'.repeat(5000);
  assert.throws(
    () => tapeRow(referenceRow({ publicationTime: longBadTime })),
    (error) => {
      assert.ok(error instanceof TypeError);
      const message = String(error.message);
      assert.ok(message.length <= 200, `long invalid timestamp message is bounded (saw ${message.length})`);
      assert.ok(!/x{64,}/.test(message), 'the long timestamp payload is not echoed');
      return true;
    },
  );
});

test('tapeRow refuses placeholder sources with a bounded TypeError naming the instrument (ADV5-2)', () => {
  const placeholders = ['—', 'N/A', 'none', 'unknown', 'TBD', 'no source'];
  for (const placeholder of placeholders) {
    const cases = [
      ['row source', { source: placeholder }],
      ['prior source', { priorClose: { ...referenceRow().priorClose, source: placeholder } }],
      ['bar source', { normalRangeSource: placeholder }],
    ];
    for (const [label, overrides] of cases) {
      assert.throws(
        () => tapeRow(referenceRow(overrides)),
        (error) => {
          assert.ok(error instanceof TypeError, `${label} ${placeholder}: throws TypeError`);
          assert.match(String(error.message), /S&P 500/, `${label}: names the instrument`);
          assert.ok(String(error.message).length <= 200, `${label}: message bounded`);
          return true;
        },
      );
    }
  }
  const unavailable = tapeRow({ instrument: 'copper', status: 'unavailable' });
  assert.equal(unavailable.status, 'unavailable', 'an unavailable row with no source still builds');
});

test('an unavailable tape row carrying a conflict is refused (ADV6-1)', () => {
  const reading = {
    value: 4.2,
    source: 'Other Wire',
    publicationTime: '2026-12-09T15:00:00+08:00',
    asOf: '2026-12-09T16:00:00+08:00',
  };
  for (const conflict of [
    { ambiguous: true, readings: [reading] },
    { ambiguous: false, readings: [reading] },
  ]) {
    assert.throws(
      () => tapeRow({ instrument: 'copper', status: 'unavailable', conflict }),
      (error) => {
        assert.ok(error instanceof TypeError, 'an unavailable row with a conflict throws');
        assert.match(String(error.message), /an unavailable row cannot carry a conflict/);
        assert.ok(String(error.message).length <= 200, 'the message is bounded');
        return true;
      },
    );
  }
});

test('isRealSource and isPlaceholderText refuse phrase tokens and NA+digit/dash forms (ADV7-1 follow-up)', () => {
  for (const refused of [
    'Wire not recorded',
    'Example not recorded',
    'NA Corp not recorded',
    'NA 2',
    'N.A. 2',
    'NA - 2',
    'NA — 2',
    'NA—2',
    'NA.2',
    'NA;2',
    '(N.A.) 2',
    'NA 2 Corp',
    'NA',
    'N.A.',
    'N/A',
  ]) {
    assert.equal(isRealSource(refused), false, `isRealSource refuses ${JSON.stringify(refused)}`);
    assert.equal(isPlaceholderText(refused), true, `isPlaceholderText refuses ${JSON.stringify(refused)}`);
  }
  for (const accepted of [
    'NA Corp',
    'N.A. Corp',
    'N/A Corp',
    'NA École',
    'NA & Co',
    'NA Corp2',
    'Example — Wire',
    'Example Wire (research)',
  ]) {
    assert.equal(isRealSource(accepted), true, `isRealSource accepts ${JSON.stringify(accepted)}`);
    assert.equal(isPlaceholderText(accepted), false, `isPlaceholderText accepts ${JSON.stringify(accepted)}`);
  }
});

test('tapeRow refuses phrase-token sources and accepts NA-prefixed real names (phrase sources)', () => {
  for (const bad of ['Wire not recorded', 'Example not recorded', 'NA Corp not recorded']) {
    assert.throws(
      () => tapeRow(referenceRow({ source: bad })),
      (error) => {
        assert.ok(error instanceof TypeError, `tapeRow source ${JSON.stringify(bad)}: throws`);
        assert.match(String(error.message), /S&P 500/);
        assert.ok(String(error.message).length <= 200);
        return true;
      },
    );
  }
  for (const good of ['NA École', 'NA & Co', 'NA Corp2']) {
    assert.equal(tapeRow(referenceRow({ source: good })).source, good, `tapeRow accepts ${JSON.stringify(good)}`);
  }
});

test('NA-variant sources are refused by the source helpers and tapeRow (ADV8-3)', () => {
  for (const bad of ['Example N A', 'Example n a', 'Example n_a', 'Example n-a', 'NA2']) {
    assert.equal(isRealSource(bad), false, `isRealSource refuses ${JSON.stringify(bad)}`);
    assert.throws(
      () => tapeRow(referenceRow({ source: bad })),
      (error) => {
        assert.ok(error instanceof TypeError, `tapeRow refuses ${JSON.stringify(bad)}`);
        assert.match(String(error.message), /S&P 500/);
        assert.ok(String(error.message).length <= 200);
        return true;
      },
    );
  }
  for (const good of ['NA Corp', 'N.A. Corp', 'N/A Corp', 'NA École', 'NA & Co', 'NA Corp2']) {
    assert.equal(isRealSource(good), true, `isRealSource accepts ${JSON.stringify(good)}`);
    assert.equal(tapeRow(referenceRow({ source: good })).source, good, `tapeRow accepts ${JSON.stringify(good)}`);
  }
});

test('spaced-initial NA variants stay refused by the source helpers and tapeRow (ADV9-2)', () => {
  for (const bad of ['N A Corp', 'Example N A']) {
    assert.equal(isRealSource(bad), false, `isRealSource refuses ${JSON.stringify(bad)}`);
    assert.throws(
      () => tapeRow(referenceRow({ source: bad })),
      (error) => {
        assert.ok(error instanceof TypeError, `tapeRow refuses ${JSON.stringify(bad)}`);
        assert.match(String(error.message), /S&P 500/);
        assert.ok(String(error.message).length <= 200);
        return true;
      },
    );
  }
  for (const good of ['NA Corp', 'N.A. Corp', 'N/A Corp', 'NA École', 'NA & Co', 'NA Corp2']) {
    assert.equal(isRealSource(good), true, `isRealSource accepts ${JSON.stringify(good)}`);
    assert.equal(tapeRow(referenceRow({ source: good })).source, good, `tapeRow accepts ${JSON.stringify(good)}`);
  }
});

test('over-limit instrument, tier and actorDomain values are bounded with a length placeholder (ADV20-1)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(200)}`;
  const bounded = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      assert.ok(message.includes(`[value of ${long.length} chars]`), `${label}: length placeholder (${message})`);
      return true;
    });
  };
  bounded('tapeRow instrument', () => tapeRow({ instrument: long }));
  bounded('rankItems tier', () => rankItems([{ tier: long }]));
  bounded('assignDomain actorDomain', () => assignDomain({ actorDomain: long }));
});

function realTapeRow(
  instrument,
  { value, prior, normalRange, conflict, origin, contract, priorContract },
) {
  const series = `Example Market Data ${instrument} daily closes`;
  const params = {
    instrument,
    status: 'open',
    value,
    source: 'Example Market Data',
    publicationTime: '2026-12-27T15:00:00+08:00',
    asOf: '2026-12-27T15:00:00+08:00',
    series,
    priorClose: {
      value: prior,
      source: 'Example Market Data',
      publicationTime: '2026-12-24T15:00:00+08:00',
      asOf: '2026-12-24T16:00:00+08:00',
      series,
      ...(origin === undefined ? {} : { origin }),
      ...(priorContract === undefined ? {} : { contract: priorContract }),
    },
    normalRange,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-27T15:00:00+08:00',
    normalRangePublicationTime: '2026-12-27T14:00:00+08:00',
  };
  if (contract !== undefined) params.contract = contract;
  if (conflict !== undefined) params.conflict = conflict;
  return tapeRow(params);
}

test('a tape row rounds the change at instrument native precision and derives ratio/moved from it (H1)', () => {
  const cases = [
    ['US 10-year yield', 5.011, 4.98, 0.064, 0.031, 0.484, false],
    ['China 10-year yield', 1.5389, 1.5339, 0.0144, 0.005, 0.347, false],
    ['China 10-year yield', 1.5638, 1.5456, 0.0145, 0.0182, 1.255, true],
    ['US dollar index', 106.244, 106.109, 0.48, 0.135, 0.281, false],
    ['USD/CNH', 6.6845, 6.6794, 0.0067, 0.0051, 0.761, false],
    ['copper', 5.5125, 5.411, 0.115, 0.1015, 0.883, false],
  ];
  for (const [instrument, value, prior, normalRange, change, ratio, moved] of cases) {
    const contract = instrument === 'copper' ? 'Example Contract' : undefined;
    const row = realTapeRow(instrument, {
      value,
      prior,
      normalRange,
      ...(contract === undefined ? {} : { contract, priorContract: contract }),
    });
    assert.equal(row.change, change, `${instrument}: native-rounded change`);
    assert.equal(row.normalRangeRatio, ratio, `${instrument}: ratio from rounded change`);
    assert.equal(row.moved, moved, `${instrument}: moved from rounded change`);
  }

  // A raw move just over the range that rounds down to the range is not moved.
  const boundary = realTapeRow('China 10-year yield', {
    value: 1.5483,
    prior: 1.53386,
    normalRange: 0.0144,
  });
  assert.equal(boundary.change, 0.0144);
  assert.equal(boundary.moved, false, 'moved uses the rounded native change');
  assert.equal(boundary.normalRangeRatio, 1);
});

test('a conflict reading is judged against its own prior close when present (J1)', () => {
  const reading = (overrides = {}) => ({
    value: 1.539,
    source: 'CNBC',
    publicationTime: '2026-12-23T17:47:00+08:00',
    asOf: '2026-12-23T17:47:00+08:00',
    ...overrides,
  });
  const readingPrior = {
    value: 1.506,
    source: 'CNBC',
    publicationTime: '2026-12-22T16:00:00+08:00',
    asOf: '2026-12-22T16:00:00+08:00',
  };
  // Without its own prior close, CNBC 1.539 vs the shared prior 1.5339 is
  // +0.0051, not moved, so the reading is corroboration only.
  const corroborated = realTapeRow('China 10-year yield', {
    value: 1.5389,
    prior: 1.5339,
    normalRange: 0.0144,
    conflict: { ambiguous: false, readings: [reading()] },
  });
  assert.equal(corroborated.ambiguous, false, 'shared prior keeps the reading non-material');
  assert.ok(!('priorClose' in corroborated.conflict.readings[0]));
  assert.throws(
    () =>
      realTapeRow('China 10-year yield', {
        value: 1.5389,
        prior: 1.5339,
        normalRange: 0.0144,
        conflict: { ambiguous: true, readings: [reading()] },
      }),
    (error) => {
      assert.ok(error instanceof TypeError);
      assert.match(String(error.message), /China 10-year yield/);
      return true;
    },
  );

  // With its own prior close 1.506, CNBC 1.539 is +0.033 (moved) while the
  // primary +0.005 is not moved: the conflict is material and refuses an
  // ambiguous:false declaration.
  assert.throws(
    () =>
      realTapeRow('China 10-year yield', {
        value: 1.5389,
        prior: 1.5339,
        normalRange: 0.0144,
        conflict: { ambiguous: false, readings: [reading({ priorClose: readingPrior })] },
      }),
    (error) => {
      assert.ok(error instanceof TypeError, 'material own-prior conflict refuses ambiguous:false');
      assert.match(String(error.message), /China 10-year yield/);
      return true;
    },
  );
  const held = realTapeRow('China 10-year yield', {
    value: 1.5389,
    prior: 1.5339,
    normalRange: 0.0144,
    conflict: { ambiguous: true, readings: [reading({ priorClose: readingPrior })] },
  });
  assert.equal(held.ambiguous, true, 'material own-prior conflict marks the row ambiguous');
  assert.deepEqual(held.conflict.readings[0].priorClose, readingPrior, 'own prior preserved');
  assert.ok(Object.isFrozen(held.conflict.readings[0].priorClose), 'own prior is frozen');
  assert.deepEqual(
    selectableTapeRows([held]).map((row) => row.instrument),
    [],
    'the ambiguous row is held out of selection',
  );
});

test('a reading priorClose is optional and validated when present (J1)', () => {
  const readingPrior = {
    value: 1.506,
    source: 'CNBC',
    publicationTime: '2026-12-22T16:00:00+08:00',
    asOf: '2026-12-22T16:00:00+08:00',
  };
  const readingWith = (priorClose) => ({
    value: 1.5389,
    source: 'CNBC',
    publicationTime: '2026-12-23T17:47:00+08:00',
    asOf: '2026-12-23T17:47:00+08:00',
    priorClose,
  });
  for (const priorClose of [undefined, null]) {
    const row = realTapeRow('China 10-year yield', {
      value: 1.5389,
      prior: 1.5339,
      normalRange: 0.0144,
      conflict: { ambiguous: false, readings: [readingWith(priorClose)] },
    });
    assert.equal(row.ambiguous, false, 'null/undefined priorClose falls back to the row prior');
    assert.ok(!('priorClose' in row.conflict.readings[0]));
  }

  const badPriors = [
    ['non-object priorClose', 1.506],
    ['array priorClose', [1.506]],
    ['non-finite value', { ...readingPrior, value: NaN }],
    ['missing value', { source: 'CNBC', publicationTime: '2026-12-22T16:00:00+08:00', asOf: '2026-12-22T16:00:00+08:00' }],
    ['placeholder source', { ...readingPrior, source: 'n/a' }],
    ['invalid publicationTime', { ...readingPrior, publicationTime: 'banana' }],
    ['invalid asOf', { ...readingPrior, asOf: '2026-02-30 09:00' }],
    ['blank asOf', { ...readingPrior, asOf: '' }],
  ];
  for (const [label, priorClose] of badPriors) {
    assert.throws(
      () =>
        realTapeRow('China 10-year yield', {
          value: 1.5389,
          prior: 1.5339,
          normalRange: 0.0144,
          conflict: { ambiguous: true, readings: [readingWith(priorClose)] },
        }),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.match(message, /China 10-year yield/, `${label}: names the instrument`);
        assert.match(message, /priorClose/, `${label}: names the priorClose field`);
        assert.ok(message.length <= 200, `${label}: message bounded`);
        return true;
      },
    );
  }
});

test('normalRange refuses fewer than 60 actual changes and missing or non-finite changes without substitution (J3)', () => {
  assert.throws(
    () => normalRange(SIXTY_CHANGES.slice(0, 59)),
    (error) => {
      assert.ok(error instanceof RangeError, 'fewer than 60 changes throws a RangeError');
      assert.match(String(error.message), /60 daily changes/);
      return true;
    },
  );
  for (const [label, bad] of [
    ['undefined', undefined],
    ['null', null],
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['numeric string', '1'],
  ]) {
    const changes = [...SIXTY_CHANGES];
    changes[changes.length - 1] = bad;
    assert.throws(
      () => normalRange(changes),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        assert.match(String(error.message), /finite daily changes/);
        return true;
      },
      `${label}: a missing or non-finite change is refused`,
    );
  }
  const sparse = [...SIXTY_CHANGES];
  delete sparse[sparse.length - 1];
  assert.throws(() => normalRange(sparse), TypeError, 'a sparse hole is refused');
});

test('a same-series provider previous-close metadata prior is accepted and preserved (J3)', () => {
  const series = 'Yahoo Finance S&P 500 daily closes';
  const row = tapeRow({
    instrument: 'S&P 500',
    status: 'open',
    value: 100,
    source: 'Yahoo Finance',
    publicationTime: '2026-12-23T15:00:00+08:00',
    asOf: '2026-12-23T15:00:00+08:00',
    series,
    priorClose: {
      value: 99,
      source: 'Yahoo Finance',
      publicationTime: '2026-12-22T15:00:00+08:00',
      asOf: '2026-12-22T15:00:00+08:00',
      series,
      origin: 'provider_previous_close',
    },
    normalRange: 2,
    normalRangeSource: 'Yahoo Finance',
    normalRangePublicationTime: '2026-12-23T14:00:00+08:00',
    normalRangeAsOf: '2026-12-23T15:00:00+08:00',
  });
  assert.equal(row.priorClose.origin, 'provider_previous_close', 'metadata origin is preserved');
  assert.equal(row.priorClose.series, series, 'the prior close stays on the same named series');
  assert.equal(row.change, 1);
  assert.equal(row.normalRangeRatio, 0.5);
  assert.equal(row.moved, false);

  // The omitted origin is the daily_bar default and keeps the prior shape.
  const omitted = realTapeRow('S&P 500', { value: 100, prior: 99, normalRange: 2 });
  assert.ok(!('origin' in omitted.priorClose), 'omitted origin stays absent');
  const explicitDaily = realTapeRow('S&P 500', {
    value: 100,
    prior: 99,
    normalRange: 2,
    origin: 'daily_bar',
  });
  assert.equal(explicitDaily.priorClose.origin, 'daily_bar', 'daily_bar origin is accepted');
});

test('metadata prior close is accepted only for the same named series (J3)', () => {
  const series = 'Yahoo Finance S&P 500 daily closes';
  assert.throws(
    () =>
      tapeRow({
        instrument: 'S&P 500',
        status: 'open',
        value: 100,
        source: 'Yahoo Finance',
        publicationTime: '2026-12-23T15:00:00+08:00',
        asOf: '2026-12-23T15:00:00+08:00',
        series,
        priorClose: {
          value: 99,
          source: 'Yahoo Finance',
          publicationTime: '2026-12-22T15:00:00+08:00',
          asOf: '2026-12-22T15:00:00+08:00',
          series: 'Yahoo Finance S&P 500 index (other series)',
          origin: 'provider_previous_close',
        },
        normalRange: 2,
        normalRangeSource: 'Yahoo Finance',
        normalRangePublicationTime: '2026-12-23T14:00:00+08:00',
        normalRangeAsOf: '2026-12-23T15:00:00+08:00',
      }),
    (error) => {
      assert.ok(error instanceof TypeError, 'a mismatched series throws a TypeError');
      assert.match(String(error.message), /S&P 500/);
      assert.match(String(error.message), /same named series/);
      assert.ok(String(error.message).length <= 200);
      return true;
    },
  );
});

test('an invalid prior-close origin is refused with a bounded TypeError naming the instrument (J3)', () => {
  for (const [label, origin] of [
    ['unknown origin', 'provider_close'],
    ['wrong case', 'DAILY_BAR'],
    ['empty string', ''],
    ['null', null],
    ['number', 1],
    ['long hostile', `CANARY-SECRET-123${'A'.repeat(300)}`],
  ]) {
    assert.throws(
      () => realTapeRow('S&P 500', { value: 100, prior: 99, normalRange: 2, origin }),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.match(message, /S&P 500/, `${label}: names the instrument`);
        assert.match(message, /origin/, `${label}: names the origin field`);
        assert.ok(message.length <= 200, `${label}: message bounded (${message.length})`);
        assert.ok(!message.includes('CANARY-SECRET-123'), `${label}: canary absent`);
        return true;
      },
    );
  }
  const reading = (overrides = {}) => ({
    value: 100,
    source: 'Other Wire',
    publicationTime: '2026-12-27T15:00:00+08:00',
    asOf: '2026-12-27T15:00:00+08:00',
    ...overrides,
  });
  const readingPrior = {
    value: 99,
    source: 'Other Wire',
    publicationTime: '2026-12-24T15:00:00+08:00',
    asOf: '2026-12-24T16:00:00+08:00',
    origin: 'bogus',
  };
  assert.throws(
    () =>
      realTapeRow('S&P 500', {
        value: 100,
        prior: 99,
        normalRange: 2,
        conflict: { ambiguous: false, readings: [reading({ priorClose: readingPrior })] },
      }),
    (error) => {
      assert.ok(error instanceof TypeError, 'reading priorClose origin is validated');
      const message = String(error.message);
      assert.match(message, /S&P 500/);
      assert.match(message, /origin/);
      assert.ok(message.length <= 200);
      return true;
    },
  );
});

test('a missing provider daily session uses same-provider metadata without entering the normal-range history (J3)', () => {
  // 60 actual daily close-to-close changes (no reconstructed session) give a width of 2.
  const actualChanges = [...SIXTY_CHANGES];
  assert.equal(normalRange(actualChanges), 2, 'the bar comes from the 60 actual changes');
  const series = 'Yahoo Finance S&P 500 daily closes';
  const row = tapeRow({
    instrument: 'S&P 500',
    status: 'open',
    value: 5200,
    source: 'Yahoo Finance',
    publicationTime: '2026-12-23T15:00:00+08:00',
    asOf: '2026-12-23T23:00:00+08:00',
    series,
    priorClose: {
      value: 5170,
      source: 'Yahoo Finance',
      publicationTime: '2026-12-22T15:00:00+08:00',
      asOf: '2026-12-22T23:00:00+08:00',
      series,
      origin: 'provider_previous_close',
    },
    normalRange: normalRange(actualChanges),
    normalRangeSource: 'Yahoo Finance',
    normalRangePublicationTime: '2026-12-23T14:00:00+08:00',
    normalRangeAsOf: '2026-12-23T23:00:00+08:00',
  });
  assert.equal(row.priorClose.origin, 'provider_previous_close');
  assert.equal(row.normalRange, 2, 'the metadata prior is not added to the 60-day history');
  assert.equal(row.change, 30);
  assert.equal(row.moved, true);
  // With only 59 actual changes the bar cannot be computed; nothing is substituted.
  assert.throws(() => normalRange(actualChanges.slice(0, 59)), RangeError);
});

test('a contract roll between the prior and current bar is refused before change, ratio or moved (K3)', () => {
  const series = 'Yahoo Finance BZ=F continuous Brent (roll dates documented)';
  const params = (overrides = {}) => {
    const base = {
      instrument: 'Brent',
      status: 'open',
      value: 87.94,
      source: 'Yahoo Finance',
      publicationTime: '2026-12-24T20:05:00+08:00',
      asOf: '2026-12-24T20:05:00+08:00',
      series,
      contract: 'March 2027',
      priorClose: {
        value: 90.65,
        source: 'Yahoo Finance',
        publicationTime: '2026-12-23T20:05:00+08:00',
        asOf: '2026-12-23T20:05:00+08:00',
        series,
        contract: 'February 2027',
      },
      normalRange: 2.11,
      normalRangeSource: 'Yahoo Finance',
      normalRangePublicationTime: '2026-12-24T20:05:00+08:00',
      normalRangeAsOf: '2026-12-24T20:05:00+08:00',
    };
    const merged = { ...base, ...overrides };
    if (overrides.priorClose !== undefined) {
      merged.priorClose = { ...base.priorClose, ...overrides.priorClose };
    }
    return merged;
  };
  const rollCases = [
    ['mismatched contracts', params()],
    [
      'missing prior contract',
      params({ priorClose: { contract: undefined } }),
    ],
    ['missing current contract', params({ contract: undefined })],
  ];
  for (const [label, input] of rollCases) {
    assert.throws(
      () => tapeRow(input),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.match(message, /Brent/, `${label}: names the instrument`);
        assert.match(message, /contract roll/i, `${label}: states the contract roll`);
        assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
        return true;
      },
      label,
    );
  }
  for (const [label, contract] of [
    ['empty contract', ''],
    ['blank contract', '   '],
    ['non-string contract', 7],
    ['null contract', null],
  ]) {
    assert.throws(
      () => tapeRow(params({ contract })),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.match(message, /Brent/, `${label}: names the instrument`);
        assert.match(message, /contract/, `${label}: names the contract field`);
        assert.ok(message.length <= 200, `${label}: message bounded (${message.length})`);
        return true;
      },
    );
  }
  const long = `CANARY-SECRET-123${'A'.repeat(300)}`;
  assert.throws(
    () => tapeRow(params({ contract: long })),
    (error) => {
      const message = String(error.message);
      assert.match(message, /Brent/);
      assert.match(message, /contract roll/i);
      assert.ok(!message.includes('CANARY-SECRET-123'), 'canary absent');
      assert.ok(message.length <= 300, 'long contract value is bounded');
      return true;
    },
  );

  // A like-for-like same-contract prior builds with correct derived values.
  const likeForLike = tapeRow(
    params({
      value: 87.94,
      priorClose: { value: 88.45, contract: 'March 2027' },
    }),
  );
  assert.equal(likeForLike.contract, 'March 2027', 'row contract is preserved');
  assert.equal(likeForLike.priorClose.contract, 'March 2027', 'prior contract is preserved');
  assert.equal(likeForLike.change, -0.51);
  assert.equal(likeForLike.normalRangeRatio, 0.242);
  assert.equal(likeForLike.moved, false, 'March 87.94 vs own prior 88.45 is not a false move');

  // Rows without contract or roll-adjusted metadata are refused for a
  // commodity/contract instrument, naming the instrument.
  assert.throws(
    () => realTapeRow('Brent', { value: 90.8, prior: 90.65, normalRange: 2.11 }),
    (error) => {
      assert.ok(error instanceof TypeError, 'missing commodity metadata throws a TypeError');
      const message = String(error.message);
      assert.match(message, /Brent/);
      assert.match(message, /contract roll/i);
      assert.ok(message.length <= 300);
      return true;
    },
  );
});

function brentTapeInput(overrides = {}) {
  const series = overrides.series ?? 'Yahoo Finance BZ=F continuous Brent';
  const priorClose = {
    value: 90.65,
    source: 'Yahoo Finance',
    publicationTime: '2026-12-23T20:05:00+08:00',
    asOf: '2026-12-23T20:05:00+08:00',
    series,
    ...(overrides.priorClose ?? {}),
  };
  const { series: _series, priorClose: _priorClose, ...rest } = overrides;
  return {
    instrument: 'Brent',
    status: 'open',
    value: 87.94,
    source: 'Yahoo Finance',
    publicationTime: '2026-12-24T20:05:00+08:00',
    asOf: '2026-12-24T20:05:00+08:00',
    series,
    priorClose,
    normalRange: 2.11,
    normalRangeSource: 'Yahoo Finance',
    normalRangePublicationTime: '2026-12-24T20:05:00+08:00',
    normalRangeAsOf: '2026-12-24T20:05:00+08:00',
    ...rest,
  };
}

test('the legacy BZ=F continuous roll without structured series identity is refused by tapeRow (K3 Important 1)', () => {
  assert.throws(
    () => tapeRow(brentTapeInput()),
    (error) => {
      assert.ok(error instanceof TypeError, 'a no-metadata commodity row throws a TypeError');
      const message = String(error.message);
      assert.match(message, /Brent/, 'names the instrument');
      assert.match(message, /contract roll/i, 'states the contract roll');
      assert.ok(message.length <= 300, 'message is bounded');
      return true;
    },
  );
  // A row that is neither a specific contract nor flagged roll-adjusted is
  // refused even when a bare seriesRollAdjusted:false/rollDates combination is supplied.
  for (const [label, overrides] of [
    ['explicit false flag without a contract', { seriesRollAdjusted: false }],
    ['rollDates without the flag', { rollDates: ['2026-11-20'] }],
  ]) {
    assert.throws(
      () => tapeRow(brentTapeInput(overrides)),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        assert.match(String(error.message), /Brent/);
        assert.match(String(error.message), /contract roll|rollDates/i);
        assert.ok(String(error.message).length <= 300);
        return true;
      },
      label,
    );
  }
  // Unavailable commodity rows are exempt from the identity requirement.
  const unavailable = tapeRow({ instrument: 'Brent', status: 'unavailable' });
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(unavailable.value, null);
  assert.equal(unavailable.moved, false);
});

test('a documented roll-adjusted continuous commodity series with ordered real roll dates is accepted (K3)', () => {
  const row = tapeRow(
    brentTapeInput({
      series: 'Yahoo Finance BZ=F roll-adjusted Brent',
      seriesRollAdjusted: true,
      rollDates: ['2026-11-20', '2026-12-22'],
      priorClose: { value: 88.45 },
      value: 87.94,
    }),
  );
  assert.equal(row.seriesRollAdjusted, true, 'the roll-adjusted flag is preserved');
  assert.deepEqual([...row.rollDates], ['2026-11-20', '2026-12-22'], 'the roll dates are preserved');
  assert.ok(Object.isFrozen(row.rollDates), 'the roll dates are frozen');
  assert.ok(!('contract' in row), 'the roll-adjusted row carries no specific contract');
  assert.ok(Object.isFrozen(row), 'the row is frozen');
  assert.equal(row.change, -0.51);
  assert.equal(row.normalRangeRatio, 0.242);
  assert.equal(row.moved, false);
});

test('missing or invalid rollDates and ambiguous series identity are refused naming the instrument (K3)', () => {
  const cases = [
    ['missing rollDates', { seriesRollAdjusted: true, rollDates: undefined }],
    ['empty rollDates', { seriesRollAdjusted: true, rollDates: [] }],
    ['non-array rollDates', { seriesRollAdjusted: true, rollDates: '2026-11-20' }],
    ['invalid calendar date', { seriesRollAdjusted: true, rollDates: ['2026-02-30'] }],
    ['non YYYY-MM-DD date', { seriesRollAdjusted: true, rollDates: ['2026-1-1'] }],
    ['duplicate roll date', { seriesRollAdjusted: true, rollDates: ['2026-11-20', '2026-11-20'] }],
    ['descending roll dates', { seriesRollAdjusted: true, rollDates: ['2026-12-22', '2026-11-20'] }],
    ['non-boolean flag', { seriesRollAdjusted: 'yes', rollDates: ['2026-11-20'] }],
    [
      'contract and roll-adjusted together',
      {
        contract: 'March 2027',
        priorClose: { contract: 'March 2027' },
        seriesRollAdjusted: true,
        rollDates: ['2026-11-20'],
      },
    ],
  ];
  for (const [label, overrides] of cases) {
    assert.throws(
      () => tapeRow(brentTapeInput(overrides)),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.match(message, /Brent/, `${label}: names the instrument`);
        assert.ok(message.length <= 300, `${label}: message is bounded`);
        return true;
      },
      label,
    );
  }
});

test('provider previous-close metadata must come from the quote provider and a reading prior must match the row contract (J3 Minor 1, K3 Minor 2)', () => {
  const spSeries = 'Yahoo Finance S&P 500 daily closes';
  const spBase = (priorSource) => ({
    instrument: 'S&P 500',
    status: 'open',
    value: 100,
    source: 'Yahoo Finance',
    publicationTime: '2026-12-23T15:00:00+08:00',
    asOf: '2026-12-23T15:00:00+08:00',
    series: spSeries,
    priorClose: {
      value: 99,
      source: priorSource,
      publicationTime: '2026-12-22T15:00:00+08:00',
      asOf: '2026-12-22T15:00:00+08:00',
      series: spSeries,
      origin: 'provider_previous_close',
    },
    normalRange: 2,
    normalRangeSource: 'Yahoo Finance',
    normalRangePublicationTime: '2026-12-23T14:00:00+08:00',
    normalRangeAsOf: '2026-12-23T15:00:00+08:00',
  });
  const sameProvider = tapeRow(spBase('Yahoo Finance'));
  assert.equal(sameProvider.priorClose.origin, 'provider_previous_close');
  assert.throws(
    () => tapeRow(spBase('CNBC')),
    (error) => {
      assert.ok(error instanceof TypeError, 'a different-vendor metadata prior is refused');
      const message = String(error.message);
      assert.match(message, /S&P 500/, 'names the instrument');
      assert.match(message, /same provider|provider_previous_close/i, 'names the same-provider rule');
      assert.ok(message.length <= 300);
      return true;
    },
  );
  // A conflict reading's own metadata prior must come from that reading's provider.
  const reading = {
    value: 100,
    source: 'CNBC',
    publicationTime: '2026-12-23T17:47:00+08:00',
    asOf: '2026-12-23T17:47:00+08:00',
    priorClose: {
      value: 99,
      source: 'Yahoo Finance',
      publicationTime: '2026-12-22T16:00:00+08:00',
      asOf: '2026-12-22T16:00:00+08:00',
      origin: 'provider_previous_close',
    },
  };
  assert.throws(
    () =>
      tapeRow({
        ...spBase('Yahoo Finance'),
        priorClose: { ...spBase('Yahoo Finance').priorClose, origin: 'daily_bar' },
        conflict: { ambiguous: false, readings: [reading] },
      }),
    (error) => {
      assert.ok(error instanceof TypeError, 'a reading prior from another vendor is refused');
      assert.match(String(error.message), /S&P 500/);
      assert.match(String(error.message), /same provider|provider_previous_close/i);
      assert.ok(String(error.message).length <= 300);
      return true;
    },
  );

  // A specific-contract commodity row requires a matching contract on a
  // reading's own prior close; a cross-contract reading prior is a roll.
  const contractRow = (readingPriorContract) =>
    tapeRow(
      brentTapeInput({
        contract: 'March 2027',
        priorClose: { value: 88.45, contract: 'March 2027' },
        conflict: {
          ambiguous: false,
          readings: [
            {
              value: 87.94,
              source: 'ICE',
              publicationTime: '2026-12-24T20:05:00+08:00',
              asOf: '2026-12-24T20:05:00+08:00',
              priorClose: {
                value: 88.45,
                source: 'ICE',
                publicationTime: '2026-12-23T20:05:00+08:00',
                asOf: '2026-12-23T20:05:00+08:00',
                ...(readingPriorContract === undefined
                  ? {}
                  : { contract: readingPriorContract }),
              },
            },
          ],
        },
      }),
    );
  const sameContract = contractRow('March 2027');
  assert.equal(sameContract.ambiguous, false, 'a same-contract reading prior is like-for-like');
  for (const [label, readingPriorContract] of [
    ['cross-contract reading prior', 'February 2027'],
    ['missing contract on reading prior', undefined],
  ]) {
    assert.throws(
      () => contractRow(readingPriorContract),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.match(message, /Brent/, `${label}: names the instrument`);
        assert.match(message, /contract roll/i, `${label}: states the contract roll`);
        assert.ok(message.length <= 300, `${label}: message is bounded`);
        return true;
      },
      label,
    );
  }
});

test('insufficient actual daily history leaves the row unavailable with the gap stated (J3 Minor 4)', () => {
  let normalRangeError = null;
  try {
    normalRange(SIXTY_CHANGES.slice(0, 59));
  } catch (error) {
    normalRangeError = error;
  }
  assert.ok(normalRangeError instanceof RangeError, 'fewer than 60 actual changes throws a RangeError');
  assert.match(String(normalRangeError.message), /60 daily changes/, 'the gap names the missing history');
  const unavailable = tapeRow({ instrument: 'Brent', status: 'unavailable' });
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(unavailable.value, null);
  assert.equal(unavailable.priorClose, null);
  assert.equal(unavailable.normalRange, null);
  assert.equal(unavailable.series, null);
  assert.equal(unavailable.moved, false);
  assert.equal(unavailable.mark, 'unavailable');
  assert.ok(Object.isFrozen(unavailable));
});

test('covered-period settled changes count every qualifying session, including earlier ones and opposite moves (J2)', () => {
  // Covered period: the 2026-12-22 settlement fell after the prior completion
  // marker and the 2026-12-23 settlement is the current tape row's session.
  const sessions = [
    {
      date: '2026-12-22',
      at: '2026-12-23T02:30:00+08:00',
      settled: true,
      change: 6, // +3 x normal range 2
    },
    {
      date: '2026-12-23',
      at: '2026-12-24T03:30:00+08:00',
      settled: true,
      change: -8, // -4 x normal range 2; net change -2 is not moved
    },
  ];
  const result = qualifyingSettledChanges({ sessions, normalRange: 2 });
  assert.equal(result.count, 2, 'both settled sessions qualify even though the net change is not moved');
  assert.equal(result.changes.length, 2, 'both qualifying changes are returned');
  assert.deepEqual(result.changes.map((entry) => entry.change), [6, -8], 'input order is preserved');
  assert.deepEqual(result.changes.map((entry) => entry.date), ['2026-12-22', '2026-12-23']);
  assert.deepEqual(
    result.changes.map((entry) => entry.at),
    ['2026-12-23T02:30:00+08:00', '2026-12-24T03:30:00+08:00'],
    'each qualifying change keeps its settlement as-of time',
  );
  assert.ok(Object.isFrozen(result), 'the result is frozen');
  assert.ok(Object.isFrozen(result.changes), 'the changes array is frozen');
  assert.ok(Object.isFrozen(result.changes[0]), 'each qualifying change is frozen');

  // Qualification is strict: abs(change) > normal range; range 0 qualifies
  // every nonzero change and excludes a zero change.
  assert.equal(
    qualifyingSettledChanges({ sessions: [{ settled: true, change: 2 }], normalRange: 2 }).count,
    0,
    'a change equal to the normal range does not qualify',
  );
  assert.equal(
    qualifyingSettledChanges({ sessions: [{ settled: true, change: -2 }], normalRange: 2 }).count,
    0,
    'a negative change equal to the normal range does not qualify',
  );
  assert.equal(
    qualifyingSettledChanges({ sessions: [{ settled: true, change: 0 }], normalRange: 0 }).count,
    0,
    'a zero change does not qualify against a zero normal range',
  );
  assert.equal(
    qualifyingSettledChanges({ sessions: [{ settled: true, change: 0.0001 }], normalRange: 0 }).count,
    1,
    'a nonzero change qualifies against a zero normal range',
  );
  assert.equal(
    qualifyingSettledChanges({ sessions: [], normalRange: 2 }).count,
    0,
    'an empty covered period has no qualifying change',
  );
});

test('an open market live move is context only until its settled close enters a covered period (K1, J2)', () => {
  const liveSessions = [
    {
      date: '2026-12-23',
      at: '2026-12-23T18:17:00+08:00',
      settled: false,
      change: -5.6,
    },
  ];
  const open = qualifyingSettledChanges({ sessions: liveSessions, normalRange: 2.11 });
  assert.equal(open.count, 0, 'an unsettled live move cannot qualify');
  assert.deepEqual(open.changes, []);

  // Brent's official settlement (90.65 against prior close 93.90 = -3.25) is
  // evaluated in the next run's covered period as a settled close-to-close change.
  const settled = qualifyingSettledChanges({
    sessions: [
      ...liveSessions,
      {
        date: '2026-12-23',
        at: '2026-12-24T03:30:00+08:00',
        settled: true,
        change: -3.25,
      },
    ],
    normalRange: 2.11,
  });
  assert.equal(settled.count, 1, 'only the settled close-to-close change qualifies');
  assert.equal(settled.changes[0].change, -3.25);
  assert.equal(settled.changes[0].at, '2026-12-24T03:30:00+08:00');
});

test('malformed covered-period session input is refused with a bounded TypeError (J2, K1)', () => {
  const long = `CANARY-SECRET-123${'A'.repeat(300)}`;
  const cases = [
    ['missing options', undefined],
    ['null options', null],
    ['sessions not array', { sessions: 'not an array', normalRange: 2 }],
    ['missing normalRange', { sessions: [] }],
    ['negative normalRange', { sessions: [], normalRange: -1 }],
    ['non-finite normalRange', { sessions: [], normalRange: Number.NaN }],
    ['session not object', { sessions: [null], normalRange: 2 }],
    ['session missing settled', { sessions: [{ change: 5 }], normalRange: 2 }],
    ['session non-boolean settled', { sessions: [{ settled: 'true', change: 5 }], normalRange: 2 }],
    [
      'session non-finite change',
      { sessions: [{ settled: true, change: Number.POSITIVE_INFINITY }], normalRange: 2 },
    ],
    ['session non-numeric change', { sessions: [{ settled: true, change: long }], normalRange: 2 }],
    ['session invalid date', { sessions: [{ settled: true, change: 5, date: long }], normalRange: 2 }],
    ['session invalid at', { sessions: [{ settled: true, change: 5, at: 123 }], normalRange: 2 }],
  ];
  for (const [label, input] of cases) {
    assert.throws(
      () => qualifyingSettledChanges(input),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.ok(message.length <= 200, `${label}: message bounded (${message.length})`);
        assert.ok(!message.includes('CANARY-SECRET-123'), `${label}: canary absent`);
        return true;
      },
      label,
    );
  }

  const hostileSession = { settled: true };
  Object.defineProperty(hostileSession, 'change', {
    enumerable: true,
    get() {
      throw new Error(long);
    },
  });
  assert.throws(
    () => qualifyingSettledChanges({ sessions: [hostileSession], normalRange: 2 }),
    (error) => {
      assert.ok(error instanceof TypeError, 'a hostile change getter throws a TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 200, `message bounded (${message.length})`);
      assert.ok(!message.includes('CANARY-SECRET-123'), 'canary absent');
      return true;
    },
  );

  const hostileOptions = {};
  Object.defineProperty(hostileOptions, 'sessions', {
    enumerable: true,
    get() {
      throw new Error(long);
    },
  });
  assert.throws(
    () => qualifyingSettledChanges(hostileOptions),
    (error) => {
      assert.ok(error instanceof TypeError, 'a hostile options getter throws a TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 200, `message bounded (${message.length})`);
      assert.ok(!message.includes('CANARY-SECRET-123'), 'canary absent');
      return true;
    },
  );
});

function selectionItem(id, overrides = {}) {
  return {
    id,
    tier: 1,
    sizeRatio: 1,
    publicationTime: '2026-12-09T08:00:00+08:00',
    ...overrides,
  };
}

function selectionItems(prefix, count, startRatio, startHour = 1) {
  return Array.from({ length: count }, (_, index) =>
    selectionItem(`${prefix}-${index + 1}`, {
      sizeRatio: startRatio - index,
      publicationTime: `2026-12-09T${String(startHour + index).padStart(2, '0')}:00:00+08:00`,
    }),
  );
}

test('planDailySelection validates both item arrays with bounded TypeErrors (K2)', () => {
  assert.equal(typeof MARKET.planDailySelection, 'function', 'planDailySelection is exported');
  const CANARY = 'CANARY-SECRET-123';
  const long = `${CANARY}${'A'.repeat(5000 - CANARY.length)}`;
  for (const [label, input] of [
    ['no options', undefined],
    ['null options', null],
    ['string options', 'items'],
    ['newItems missing', { carriedItems: [] }],
    ['newItems object', { newItems: {}, carriedItems: [] }],
    ['newItems string', { newItems: 'items', carriedItems: [] }],
    ['newItems null', { newItems: null, carriedItems: [] }],
    ['carriedItems missing', { newItems: [] }],
    ['carriedItems null', { newItems: [], carriedItems: null }],
    ['carriedItems object', { newItems: [], carriedItems: {} }],
  ]) {
    assert.throws(
      () => MARKET.planDailySelection(input),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: TypeError`);
        const message = String(error.message);
        assert.ok(message.length <= 200, `${label}: bounded (${message.length})`);
        assert.ok(!message.includes(CANARY), `${label}: canary absent`);
        return true;
      },
      label,
    );
  }
  const hostileOptions = {};
  Object.defineProperty(hostileOptions, 'newItems', {
    enumerable: true,
    get() {
      throw new Error(long);
    },
  });
  assert.throws(
    () => MARKET.planDailySelection(hostileOptions),
    (error) => {
      assert.ok(error instanceof TypeError, 'a hostile options getter is a TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 200, `message bounded (${message.length})`);
      assert.ok(!message.includes(CANARY), 'canary absent');
      return true;
    },
  );
  const hostileItem = selectionItem('bad', { tier: { toString: () => long } });
  assert.throws(
    () => MARKET.planDailySelection({ newItems: [hostileItem], carriedItems: [] }),
    (error) => {
      assert.ok(error instanceof TypeError, 'an invalid item tier is a TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 200, `message bounded (${message.length})`);
      assert.ok(!message.includes(CANARY), 'canary absent');
      return true;
    },
  );
  const throwingItem = {};
  Object.defineProperty(throwingItem, 'tier', {
    enumerable: true,
    get() {
      throw new Error(long);
    },
  });
  assert.throws(
    () => MARKET.planDailySelection({ newItems: [throwingItem], carriedItems: [] }),
    (error) => {
      assert.ok(error instanceof TypeError, 'a throwing item getter is a TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 200, `message bounded (${message.length})`);
      assert.ok(!message.includes(CANARY), 'canary absent');
      return true;
    },
  );
});

test('planDailySelection merges carried and new items into one ranking and counts incoming (K2)', () => {
  const n1 = selectionItem('n1', { sizeRatio: 3, publicationTime: '2026-12-09T09:00:00+08:00' });
  const n2 = selectionItem('n2', { sizeRatio: 1, publicationTime: '2026-12-09T11:00:00+08:00' });
  const c1 = selectionItem('c1', { sizeRatio: 2, publicationTime: '2026-12-08T09:00:00+08:00' });
  const c2 = selectionItem('c2', { sizeRatio: 0.5, publicationTime: '2026-12-08T10:00:00+08:00' });
  const newItems = [n2, n1];
  const carriedItems = [c2, c1];
  const plan = MARKET.planDailySelection({ newItems, carriedItems });
  assert.deepEqual(plan.selected.map((item) => item.id), ['n1', 'c1', 'n2', 'c2']);
  assert.equal(plan.selected[0], n1, 'selected keeps the input item reference');
  assert.deepEqual(plan.carry, {
    count: 0,
    items: [],
    deferred: 0,
    incoming: { merged: 2, selected: 2 },
  });
  assert.deepEqual(plan.counts, {
    clearedBarCount: 2,
    selected: 4,
    carried: 0,
    deferred: 0,
    incomingMerged: 2,
    incomingSelected: 2,
  });
  assert.deepEqual(newItems.map((item) => item.id), ['n2', 'n1'], 'newItems is not mutated');
  assert.deepEqual(carriedItems.map((item) => item.id), ['c2', 'c1'], 'carriedItems is not mutated');
  assert.ok(Object.isFrozen(plan), 'plan is frozen');
  assert.ok(Object.isFrozen(plan.selected), 'selected is frozen');
  assert.ok(Object.isFrozen(plan.carry), 'carry is frozen');
  assert.ok(Object.isFrozen(plan.carry.items), 'carry.items is frozen');
  assert.ok(Object.isFrozen(plan.carry.incoming), 'carry.incoming is frozen');
  assert.ok(Object.isFrozen(plan.counts), 'counts is frozen');
});

test('planDailySelection ranks the merged pool with rankItems tier and tie ordering (K2)', () => {
  const newItems = [
    selectionItem('n-market-late', { sizeRatio: 2, publicationTime: '2026-12-09T10:00:00+08:00' }),
    selectionItem('n-rule', { tier: 2, issuingScope: 'national', publicationTime: '2026-12-09T07:00:00+08:00' }),
    selectionItem('n-explainer', { tier: 3, publicationTime: '2026-12-09T06:00:00+08:00' }),
  ];
  const carriedItems = [
    selectionItem('c-market-early', { sizeRatio: 2, publicationTime: '2026-12-08T10:00:00+08:00' }),
    selectionItem('c-rule', { tier: 2, issuingScope: 'global', publicationTime: '2026-12-09T11:00:00+08:00' }),
    selectionItem('c-explainer', { tier: 3, publicationTime: '2026-12-07T06:00:00+08:00' }),
  ];
  const plan = MARKET.planDailySelection({ newItems, carriedItems });
  const expected = rankItems([...newItems, ...carriedItems]).map((item) => item.id);
  assert.deepEqual(expected, [
    'c-market-early',
    'n-market-late',
    'c-rule',
    'n-rule',
    'c-explainer',
    'n-explainer',
  ]);
  assert.deepEqual(plan.selected.map((item) => item.id), expected.slice(0, 5));
  assert.deepEqual(plan.carry.items.map((item) => item.id), ['n-explainer']);
  assert.equal(plan.carry.count, 1);
  assert.equal(plan.counts.carried, 1);
  assert.equal(plan.counts.deferred, 0);
  assert.deepEqual(plan.carry.incoming, { merged: 3, selected: 3 });
});

test('planDailySelection caps selected at five, carries at most five and counts deferred overflow (K2)', () => {
  const newItems = selectionItems('new', 7, 20, 1);
  const carriedItems = selectionItems('carried', 5, 13, 8);
  const plan = MARKET.planDailySelection({ newItems, carriedItems });
  assert.equal(plan.selected.length, 5);
  assert.deepEqual(plan.selected.map((item) => item.id), ['new-1', 'new-2', 'new-3', 'new-4', 'new-5']);
  assert.equal(plan.carry.count, 5);
  assert.deepEqual(plan.carry.items.map((item) => item.id), [
    'new-6',
    'new-7',
    'carried-1',
    'carried-2',
    'carried-3',
  ]);
  assert.equal(plan.carry.deferred, 2);
  assert.deepEqual(plan.carry.incoming, { merged: 5, selected: 0 });
  assert.deepEqual(plan.counts, {
    clearedBarCount: 7,
    selected: 5,
    carried: 5,
    deferred: 2,
    incomingMerged: 5,
    incomingSelected: 0,
  });
  assert.ok(plan.selected.length <= 5, 'selected cap holds');
  assert.ok(plan.carry.count <= 5, 'carry cap holds');
  assert.ok(plan.carry.deferred >= 0, 'deferred is non-negative');

  const plan8 = MARKET.planDailySelection({
    newItems: selectionItems('a', 8, 10, 1),
    carriedItems: [],
  });
  assert.equal(plan8.selected.length, 5);
  assert.equal(plan8.carry.count, 3);
  assert.equal(plan8.carry.deferred, 0);
  assert.equal(plan8.counts.carried, 3);
  assert.equal(plan8.counts.deferred, 0);

  const plan6 = MARKET.planDailySelection({
    newItems: selectionItems('b', 6, 10, 1),
    carriedItems: [],
  });
  assert.equal(plan6.selected.length, 5);
  assert.equal(plan6.carry.count, 1);
  assert.equal(plan6.carry.deferred, 0);

  const plan5 = MARKET.planDailySelection({
    newItems: selectionItems('c', 5, 10, 1),
    carriedItems: [],
  });
  assert.equal(plan5.selected.length, 5);
  assert.equal(plan5.carry.count, 0);
  assert.equal(plan5.carry.deferred, 0);

  const empty = MARKET.planDailySelection({ newItems: [], carriedItems: [] });
  assert.deepEqual(empty.selected, []);
  assert.deepEqual(empty.carry, {
    count: 0,
    items: [],
    deferred: 0,
    incoming: { merged: 0, selected: 0 },
  });
  assert.deepEqual(empty.counts, {
    clearedBarCount: 0,
    selected: 0,
    carried: 0,
    deferred: 0,
    incomingMerged: 0,
    incomingSelected: 0,
  });
});

test('planDailySelection counts only selected carried items in incoming.selected (K2)', () => {
  const carriedItems = selectionItems('c', 6, 20, 1);
  const newItems = selectionItems('n', 5, 5, 8);
  const plan = MARKET.planDailySelection({ newItems, carriedItems });
  assert.equal(plan.selected.length, 5);
  assert.ok(plan.selected.every((item) => item.id.startsWith('c-')), 'only the carried items are selected');
  assert.deepEqual(plan.carry.incoming, { merged: 6, selected: 5 });
  assert.equal(plan.counts.incomingMerged, 6);
  assert.equal(plan.counts.incomingSelected, 5);
  assert.equal(plan.carry.count, 5);
  assert.equal(plan.carry.deferred, 1);
  assert.deepEqual(plan.carry.items.map((item) => item.id), ['c-6', 'n-1', 'n-2', 'n-3', 'n-4']);
  assert.deepEqual(plan.counts, {
    clearedBarCount: 5,
    selected: 5,
    carried: 5,
    deferred: 1,
    incomingMerged: 6,
    incomingSelected: 5,
  });
});

test('unselected carried items roll forward into the next run and are consumed without silent drop (K2)', () => {
  const run1 = MARKET.planDailySelection({
    newItems: selectionItems('d1', 7, 7, 1),
    carriedItems: [],
  });
  assert.deepEqual(run1.selected.map((item) => item.id), ['d1-1', 'd1-2', 'd1-3', 'd1-4', 'd1-5']);
  assert.deepEqual(run1.carry.items.map((item) => item.id), ['d1-6', 'd1-7']);
  assert.deepEqual(run1.carry.incoming, { merged: 0, selected: 0 });

  const run2 = MARKET.planDailySelection({
    newItems: [
      selectionItem('d4-1', { sizeRatio: 10, publicationTime: '2026-12-04T09:00:00+08:00' }),
      selectionItem('d4-2', { sizeRatio: 9, publicationTime: '2026-12-04T10:00:00+08:00' }),
      selectionItem('d4-3', { sizeRatio: 8, publicationTime: '2026-12-04T11:00:00+08:00' }),
      selectionItem('d4-4', { sizeRatio: 7, publicationTime: '2026-12-04T12:00:00+08:00' }),
    ],
    carriedItems: run1.carry.items,
  });
  assert.deepEqual(run2.selected.map((item) => item.id), ['d4-1', 'd4-2', 'd4-3', 'd4-4', 'd1-6']);
  assert.deepEqual(run2.carry.items.map((item) => item.id), ['d1-7']);
  assert.deepEqual(run2.carry.incoming, { merged: 2, selected: 1 });
  assert.deepEqual(run2.counts, {
    clearedBarCount: 4,
    selected: 5,
    carried: 1,
    deferred: 0,
    incomingMerged: 2,
    incomingSelected: 1,
  });

  const run3 = MARKET.planDailySelection({
    newItems: [],
    carriedItems: run2.carry.items,
  });
  assert.deepEqual(run3.selected.map((item) => item.id), ['d1-7']);
  assert.deepEqual(run3.carry.items, []);
  assert.deepEqual(run3.carry.incoming, { merged: 1, selected: 1 });
  assert.equal(run3.counts.carried, 0);
  assert.equal(run3.counts.deferred, 0);
});
