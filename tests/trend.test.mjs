/**
 * inc5 / T-21 (R-031) — durable behavioural contract for
 * `scripts/lib/trend.mjs`, the monthly trend and expectation view of design
 * FR-9, read against 9.8's regime labels and base-rate outcome, A.3's base-rate
 * minima, A.4's series per domain and A.5's expectations.
 *
 * The module is a set of pure functions over plain records. It reads no clock,
 * writes no file and holds no mutable state. A missing module fails at import
 * (RED) until T-21 implements it; these assertions are not to be weakened.
 *
 * CONTRACT (named exports, plain functions/objects, frozen data, no classes)
 *
 *   REGIME_LABELS : frozen `['easing', 'neutral', 'tightening']` (9.8 order).
 *   REGIME_AREAS  : frozen `['USD', 'EUR', 'CNY', 'JPY']`.
 *   SERIES_BY_DOMAIN : frozen object, the A.4 market series per market domain:
 *     global_markets: S&P 500, Nasdaq 100, STOXX 600, Nikkei 225,
 *       US 10-year yield, US dollar index, Brent, gold, copper,
 *       German 10-year yield, USD/JPY
 *     china_markets: CSI 300, Shanghai Composite, Shenzhen Component,
 *       Hang Seng, China 10-year yield, USD/CNH
 *
 *   regimeAreaForSeries(series) -> 'USD' | 'EUR' | 'CNY' | 'JPY'
 *     The 9.8 home currency area of one series: USD series use the Fed funds
 *     target, EUR the ECB deposit rate, CNY the PBoC seven-day reverse repo and
 *     JPY the BoJ policy rate; commodity series use USD; Hong Kong series take
 *     the China label; a cross-currency series takes the non-USD leg's area
 *     (USD/JPY -> JPY, USD/CNH -> CNY). An unknown series throws.
 *
 *   regimeLabel({ decisions = [], area, month }) -> {
 *     area, month, label, previousLabel, shifted, inherited, decision
 *   }
 *     `month` is `YYYY-MM`; `decisions` are recorded policy-rate decisions
 *     `{ area, month, action: 'raise' | 'cut' | 'hold', guidance? }`. A raise
 *     is tightening, a cut easing and a hold neutral; a month without a
 *     decision inherits the previous month's label. A raise, cut or hold
 *     assigns its label whether or not the record also carries guidance: the
 *     guidance text is never read for a direction, so it neither creates nor
 *     changes a label, and a hold record is a policy-rate decision (neutral),
 *     never a decision to ignore (A-5). A decision record without a recognised
 *     action is ignored. `shifted` is true exactly when a decision month's
 *     label differs from the previous month's. `inherited` is true for a month
 *     with no decision of its own.
 *
 *   regimeLabelForSeries({ decisions = [], series, month }) -> same, plus
 *     `series`; it resolves the series' area through regimeAreaForSeries.
 *
 *   monthlyDirection({ history = [], series, month }) -> {
 *     series, month, value, previousMonth, previousValue, change, direction
 *   }
 *     `history` entries are `{ series, month, value }` monthly closes (a
 *     count for a non-market series); a move in month M is value(M) minus
 *     value(M-1); direction is 'up', 'down', 'flat' or null when no previous
 *     month is recorded.
 *
 *   baseRate({ history = [], decisions = [], series, month }) -> {
 *     series, month, label, horizonMonths: 1, windowYears: 10,
 *     computable, observations, sameDirectionCount, value,
 *     eventFrequency: { labelled: true, totalObserved, sameDirectionCount,
 *                       value }, statement
 *   }
 *     The observed move is the completed month's change; the window is the
 *     120 calendar months immediately before `month`, and only window months
 *     whose regime label equals `month`'s label and which have a defined 'up'
 *     or 'down' direction are observations. The base rate is the one-month
 *     same-direction frequency under that label; it is computable only with at
 *     least 24 such observations, and otherwise `value` is null and the
 *     statement says it cannot be computed. Event frequency (the
 *     same-direction share of every observed month in the window, either
 *     label) is always present as a labelled supplement, never a probability.
 *     A non-computable statement states its true cause: a genuine sub-24
 *     observation count says the count is below the 24 required; a flat
 *     current month says its move is flat; a missing current month says the
 *     current month has no recorded value; and a missing previous month (with a
 *     recorded current value) says the previous month has no recorded value,
 *     never that the current month is unrecorded. A sufficient count's
 *     statement never claims the count is below 24.
 *
 *   countBarClearingItems({ items = [], month, domains = DOMAINS }) ->
 *       [{ domainId, domain, market, count }]
 *     `items` are `{ domain (the 9.8 label), month, clearedBar: true }`; the
 *     count is per domain for that month and never invents an item.
 *
 *   buildTrendView({ month, domains = DOMAINS, items = [], history = [],
 *                    decisions = [], expectations = [] }) -> {
 *     month, views: [{ domain, domainId, market,
 *                      series: [{ series, kind, count?, direction,
 *                                 area, regimeLabel, previousLabel, shifted,
 *                                 baseRate }],
 *                      uncertainty, whatWouldChangeIt,
 *                      expectations: { recorded, entries, statement } }]
 *   }
 *     Every covered domain has a view. A market domain's series are exactly
 *     the A.4 instruments, in A.4 order, each `kind: 'market'`; a non-market
 *     domain's series is one `kind: 'item_count'` entry carrying the monthly
 *     count of bar-clearing items. Every view states its uncertainty and the
 *     observation that would change it, exposes no invented probability, and
 *     carries the A.5 expectations that name their holder, basis and as-of
 *     time; a domain with none states that none was available.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { BASE_RATE, DOMAINS } from '../scripts/lib/parameters.mjs';
import * as TREND from '../scripts/lib/trend.mjs';

const MONTH = '2026-12';

const GLOBAL_SERIES = [
  'S&P 500',
  'Nasdaq 100',
  'STOXX 600',
  'Nikkei 225',
  'US 10-year yield',
  'US dollar index',
  'Brent',
  'gold',
  'copper',
  'German 10-year yield',
  'USD/JPY',
];

const CHINA_SERIES = [
  'CSI 300',
  'Shanghai Composite',
  'Shenzhen Component',
  'Hang Seng',
  'China 10-year yield',
  'USD/CNH',
];

const VALUED_AREAS = {
  'S&P 500': 'USD',
  'Nasdaq 100': 'USD',
  'STOXX 600': 'EUR',
  'Nikkei 225': 'JPY',
  'US 10-year yield': 'USD',
  'US dollar index': 'USD',
  'Brent': 'USD',
  'gold': 'USD',
  'copper': 'USD',
  'German 10-year yield': 'EUR',
  'USD/JPY': 'JPY',
  'CSI 300': 'CNY',
  'Shanghai Composite': 'CNY',
  'Shenzhen Component': 'CNY',
  'Hang Seng': 'CNY',
  'China 10-year yield': 'CNY',
  'USD/CNH': 'CNY',
  'Fed funds target upper bound': 'USD',
  'ECB deposit rate': 'EUR',
  'PBoC seven-day reverse repo': 'CNY',
};

function decision(overrides = {}) {
  return { area: 'USD', month: '2026-11', action: 'hold', ...overrides };
}

/** Every `YYYY-MM` from start to end inclusive. */
function monthsBetween(start, end) {
  const [startYear, startMonth] = start.split('-').map(Number);
  const [endYear, endMonth] = end.split('-').map(Number);
  const months = [];
  let year = startYear;
  let month = startMonth;
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}

/**
 * Monthly history from `start` to `end`; `deltas[i]` is the move of the
 * (i + 1)th month relative to the one before it, so the fixture controls every
 * month's direction exactly.
 */
function historyFor(series, start, end, deltas) {
  const months = monthsBetween(start, end);
  assert.equal(deltas.length, months.length - 1, 'fixture delta count');
  const rows = [{ series, month: months[0], value: 100 }];
  let value = 100;
  for (let index = 1; index < months.length; index += 1) {
    value += deltas[index - 1];
    rows.push({ series, month: months[index], value });
  }
  return rows;
}

/** The 120-month window before MONTH plus the current month, all one label. */
function fullWindowHistory(series, deltasForWindow, currentDelta) {
  const deltas = [...deltasForWindow, currentDelta];
  return historyFor(series, '2016-11', '2026-12', deltas);
}

function withoutRates(value) {
  if (Array.isArray(value)) return value.map(withoutRates);
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const [key, entry] of Object.entries(value)) {
      if (key === 'baseRate' || key === 'eventFrequency') continue;
      out[key] = withoutRates(entry);
    }
    return out;
  }
  return value;
}

test('the regime labels and areas are the 9.8 sets', () => {
  assert.deepEqual(TREND.REGIME_LABELS, ['easing', 'neutral', 'tightening']);
  assert.deepEqual(TREND.REGIME_AREAS, ['USD', 'EUR', 'CNY', 'JPY']);
  assert.equal(BASE_RATE.monthlyObservations, 24);
  assert.equal(BASE_RATE.years, 10);
});

test('a recorded decision sets the label for its home currency area', () => {
  assert.equal(
    TREND.regimeLabel({
      decisions: [decision({ month: MONTH, action: 'raise' })],
      area: 'USD',
      month: MONTH,
    }).label,
    'tightening',
  );
  assert.equal(
    TREND.regimeLabel({
      decisions: [decision({ month: MONTH, action: 'cut' })],
      area: 'USD',
      month: MONTH,
    }).label,
    'easing',
  );
  const hold = TREND.regimeLabel({
    decisions: [decision({ month: MONTH, action: 'hold' })],
    area: 'USD',
    month: MONTH,
  });
  assert.equal(hold.label, 'neutral');
  assert.equal(hold.inherited, false);
  assert.equal(hold.decision.action, 'hold');
});

test('a month without a decision inherits the previous label and is not a shift', () => {
  const decisions = [decision({ area: 'USD', month: '2026-09', action: 'raise' })];
  const october = TREND.regimeLabel({ decisions, area: 'USD', month: '2026-10' });

  assert.equal(october.label, 'tightening');
  assert.equal(october.previousLabel, 'tightening');
  assert.equal(october.inherited, true);
  assert.equal(october.shifted, false);
  assert.equal(october.decision, null);
});

test('a series has shifted when its label differs from the previous month', () => {
  const decisions = [
    decision({ area: 'USD', month: '2026-10', action: 'hold' }),
    decision({ area: 'USD', month: '2026-11', action: 'raise' }),
  ];
  const november = TREND.regimeLabel({ decisions, area: 'USD', month: '2026-11' });

  assert.equal(november.label, 'tightening');
  assert.equal(november.previousLabel, 'neutral');
  assert.equal(november.shifted, true);
  assert.equal(november.inherited, false);
});

test('guidance language neither creates nor changes a label', () => {
  // A hold that carries guidance is still a recorded policy-rate decision: the
  // month is neutral and is not inherited. The guidance direction is never
  // read, and a record with guidance but no policy-rate action creates no
  // label at all (the month inherits the previous one).
  const decisions = [
    decision({ area: 'USD', month: '2026-10', action: 'hold', guidance: 'expects to cut' }),
    { area: 'USD', month: '2026-11', guidance: 'will cut next meeting' },
  ];
  const october = TREND.regimeLabel({ decisions, area: 'USD', month: '2026-10' });
  const november = TREND.regimeLabel({ decisions, area: 'USD', month: '2026-11' });

  assert.equal(october.label, 'neutral', 'a hold is neutral, not the guidance direction');
  assert.equal(october.inherited, false, 'the hold month has its own decision');
  assert.equal(october.decision.action, 'hold');

  assert.equal(november.label, 'neutral', 'a guidance-only record creates no label');
  assert.equal(november.inherited, true, 'the month inherits the previous neutral label');
  assert.equal(november.decision, null);
});

test('a raise carrying guidance still shifts the label under a differing prior label', () => {
  // F-1: a recorded raise is a decision whether or not it also carries
  // guidance; the guidance text is never read as a direction. A September cut
  // (easing) then an October raise with guidance must be tightening, not a
  // second easing month.
  const decisions = [
    decision({ area: 'USD', month: '2026-09', action: 'cut' }),
    decision({
      area: 'USD',
      month: '2026-10',
      action: 'raise',
      guidance: 'Inflation is above target; further increases may be needed.',
    }),
  ];
  const october = TREND.regimeLabel({ decisions, area: 'USD', month: '2026-10' });

  assert.equal(october.label, 'tightening');
  assert.equal(october.previousLabel, 'easing');
  assert.equal(october.shifted, true);
  assert.equal(october.inherited, false);
  assert.equal(october.decision.action, 'raise');
});

test('a cut carrying guidance still shifts the label under a differing prior label', () => {
  const decisions = [
    decision({ area: 'USD', month: '2026-09', action: 'raise' }),
    decision({
      area: 'USD',
      month: '2026-10',
      action: 'cut',
      guidance: 'Growth has slowed and inflation is falling.',
    }),
  ];
  const october = TREND.regimeLabel({ decisions, area: 'USD', month: '2026-10' });

  assert.equal(october.label, 'easing');
  assert.equal(october.previousLabel, 'tightening');
  assert.equal(october.shifted, true);
  assert.equal(october.inherited, false);
  assert.equal(october.decision.action, 'cut');
});

test('a hold carrying guidance is a neutral decision under a differing prior label (A-5)', () => {
  // A hold is a policy-rate decision: 9.8 assigns neutral to it whether or not
  // it carries guidance. The guidance text is never read for a direction, but
  // it does not make the hold record disappear from the sequence.
  const decisions = [
    decision({ area: 'USD', month: '2026-09', action: 'raise' }),
    decision({
      area: 'USD',
      month: '2026-10',
      action: 'hold',
      guidance: 'The committee expects to ease later this year.',
    }),
  ];
  const october = TREND.regimeLabel({ decisions, area: 'USD', month: '2026-10' });

  assert.equal(october.label, 'neutral');
  assert.equal(october.previousLabel, 'tightening');
  assert.equal(october.shifted, true);
  assert.equal(october.inherited, false);
  assert.equal(october.decision.action, 'hold');
});

test('each series maps to its home currency area, with China for Hong Kong and USD for commodities', () => {
  for (const [series, area] of Object.entries(VALUED_AREAS)) {
    assert.equal(TREND.regimeAreaForSeries(series), area, series);
  }
  assert.throws(() => TREND.regimeAreaForSeries('Not an instrument'), TypeError);
});

test('regimeLabelForSeries resolves the series area and takes the China label for Hang Seng', () => {
  const decisions = [
    decision({ area: 'CNY', month: '2026-11', action: 'cut' }),
    decision({ area: 'USD', month: '2026-11', action: 'raise' }),
  ];

  assert.equal(
    TREND.regimeLabelForSeries({ decisions, series: 'Hang Seng', month: '2026-11' }).label,
    'easing',
  );
  assert.equal(
    TREND.regimeLabelForSeries({ decisions, series: 'CSI 300', month: '2026-11' }).label,
    'easing',
  );
  assert.equal(
    TREND.regimeLabelForSeries({ decisions, series: 'S&P 500', month: '2026-11' }).label,
    'tightening',
  );
  assert.equal(
    TREND.regimeLabelForSeries({ decisions, series: 'Brent', month: '2026-11' }).label,
    'tightening',
  );
});

test('a market domain follows A.4 and a non-market series is the monthly bar-clearing count', () => {
  assert.deepEqual(TREND.SERIES_BY_DOMAIN.global_markets, GLOBAL_SERIES);
  assert.deepEqual(TREND.SERIES_BY_DOMAIN.china_markets, CHINA_SERIES);

  const items = [
    { domain: 'Global macro and policy', month: MONTH, clearedBar: true },
    { domain: 'Global macro and policy', month: MONTH, clearedBar: true },
    { domain: 'Global macro and policy', month: '2026-11', clearedBar: true },
    { domain: 'China macro and policy', month: MONTH, clearedBar: true },
    { domain: 'Global markets', month: MONTH, clearedBar: true },
  ];
  const views = TREND.buildTrendView({ month: MONTH, items });
  const globalMarkets = views.views.find((view) => view.domainId === 'global_markets');
  const globalMacro = views.views.find((view) => view.domainId === 'global_macro_and_policy');
  const chinaMacro = views.views.find((view) => view.domainId === 'china_macro_and_policy');

  assert.deepEqual(globalMarkets.series.map((entry) => entry.series), GLOBAL_SERIES);
  assert.equal(globalMarkets.series.every((entry) => entry.kind === 'market'), true);
  assert.equal(globalMacro.series.length, 1);
  assert.equal(globalMacro.series[0].kind, 'item_count');
  assert.equal(globalMacro.series[0].count, 2);
  assert.equal(chinaMacro.series[0].count, 1);
});

test('every covered domain has a view in the 9.8 domain order', () => {
  const result = TREND.buildTrendView({ month: MONTH });

  assert.equal(result.month, MONTH);
  assert.equal(result.views.length, DOMAINS.length);
  assert.deepEqual(
    result.views.map((view) => view.domain),
    DOMAINS.map((domain) => domain.label),
  );
  assert.deepEqual(
    result.views.map((view) => view.market),
    DOMAINS.map((domain) => domain.market),
  );
});

test('the base rate is the one-month same-direction frequency under the same label over the preceding ten years', () => {
  const windowDeltas = Array.from({ length: 120 }, (_, index) => (index < 24 ? 1 : -1));
  const history = fullWindowHistory('S&P 500', windowDeltas, 1);
  const decisions = [decision({ area: 'USD', month: '2016-11', action: 'raise' })];
  const result = TREND.baseRate({ history, decisions, series: 'S&P 500', month: MONTH });

  assert.equal(result.label, 'tightening');
  assert.equal(result.horizonMonths, 1);
  assert.equal(result.windowYears, 10);
  assert.equal(result.computable, true);
  assert.equal(result.observations, 120);
  assert.equal(result.sameDirectionCount, 24);
  assert.equal(result.value, 0.2);
  assert.match(result.statement, /tightening/i);
  assert.equal(result.eventFrequency.labelled, true);
});

test('the base rate is computed at exactly twenty-four same-label observations', () => {
  const history = historyFor(
    'S&P 500',
    '2024-11',
    '2026-12',
    Array.from({ length: 25 }, () => 1),
  );
  const decisions = [decision({ area: 'USD', month: '2024-11', action: 'raise' })];
  const result = TREND.baseRate({ history, decisions, series: 'S&P 500', month: MONTH });

  assert.equal(result.observations, 24);
  assert.equal(result.computable, true);
  assert.equal(result.value, 1);
});

test('the base rate cannot be computed below twenty-four same-label observations and states so with a labelled event frequency', () => {
  const history = historyFor(
    'S&P 500',
    '2024-12',
    '2026-12',
    Array.from({ length: 24 }, () => 1),
  );
  const decisions = [decision({ area: 'USD', month: '2024-12', action: 'raise' })];
  const result = TREND.baseRate({ history, decisions, series: 'S&P 500', month: MONTH });

  assert.equal(result.observations, 23);
  assert.equal(result.computable, false);
  assert.equal(result.value, null);
  assert.match(result.statement, /cannot be computed/i);
  assert.equal(result.eventFrequency.labelled, true);
  assert.equal(result.eventFrequency.totalObserved, 23);
});

test('a different label excludes its months from the observation count', () => {
  const windowDeltas = Array.from({ length: 120 }, () => 1);
  const history = fullWindowHistory('S&P 500', windowDeltas, 1);
  const decisions = [
    decision({ area: 'USD', month: '2016-11', action: 'raise' }),
    decision({ area: 'USD', month: '2026-01', action: 'cut' }),
  ];
  const result = TREND.baseRate({ history, decisions, series: 'S&P 500', month: MONTH });

  assert.equal(result.label, 'easing');
  assert.equal(result.observations, 11);
  assert.equal(result.computable, false);
  assert.match(result.statement, /cannot be computed/i);
  assert.equal(result.eventFrequency.totalObserved, 120);
});

test('every view states its uncertainty and what observation would change it', () => {
  const history = fullWindowHistory(
    'S&P 500',
    Array.from({ length: 120 }, () => 1),
    1,
  );
  const decisions = [decision({ area: 'USD', month: '2016-11', action: 'raise' })];
  const result = TREND.buildTrendView({ month: MONTH, history, decisions });

  for (const view of result.views) {
    assert.equal(typeof view.uncertainty, 'string', view.domain);
    assert.ok(view.uncertainty.trim().length > 0, view.domain);
    assert.equal(typeof view.whatWouldChangeIt, 'string', view.domain);
    assert.ok(view.whatWouldChangeIt.trim().length > 0, view.domain);
    for (const entry of view.series) {
      assert.ok(entry.baseRate, `${view.domain} / ${entry.series} carries a base rate view`);
      assert.ok(entry.regimeLabel, `${view.domain} / ${entry.series} carries a regime label`);
    }
  }
});

test('no invented probability appears in a trend view', () => {
  const history = fullWindowHistory(
    'S&P 500',
    Array.from({ length: 120 }, () => 1),
    1,
  );
  const decisions = [decision({ area: 'USD', month: '2016-11', action: 'raise' })];
  const result = TREND.buildTrendView({
    month: MONTH,
    history,
    decisions,
    expectations: [
      {
        domain: 'Global markets',
        holder: 'informed',
        basis: 'Published consensus for the release',
        asOf: '2026-12-01T09:00:00+08:00',
        recordedAt: '2026-11-30T20:00:00+08:00',
        expectation: 'The policy rate is unchanged',
      },
    ],
  });
  const text = JSON.stringify(result.views.map(withoutRates));

  assert.doesNotMatch(text, /"probabilit(y|ies)"/i);
  assert.doesNotMatch(text, /\bprobability of\b/i);
  assert.doesNotMatch(text, /\b\d+(?:\.\d+)?\s*%\s*(?:chance|probability|odds)/i);
});

test('A.5 expectations carry holder, basis and as-of time, or state that none was available', () => {
  const result = TREND.buildTrendView({
    month: MONTH,
    expectations: [
      {
        domain: 'Global markets',
        holder: 'informed',
        basis: 'Published consensus for the December release',
        asOf: '2026-12-01T09:00:00+08:00',
        recordedAt: '2026-11-30T20:00:00+08:00',
        expectation: 'The policy rate is unchanged',
      },
    ],
  });
  const withExpectation = result.views.find((view) => view.domainId === 'global_markets');
  const withoutExpectation = result.views.find(
    (view) => view.domainId === 'geopolitics_and_trade',
  );

  assert.equal(withExpectation.expectations.recorded, 1);
  assert.equal(withExpectation.expectations.entries.length, 1);
  const [entry] = withExpectation.expectations.entries;
  assert.equal(entry.holder, 'informed');
  assert.ok(entry.basis.length > 0);
  assert.ok(entry.asOf.length > 0);
  assert.equal(entry.scored, false);

  assert.equal(withoutExpectation.expectations.recorded, 0);
  assert.match(withoutExpectation.expectations.statement, /none (was|were) (available|recorded)/i);
});

/*
 * F-inc5-g-1: the cause of a non-computable base rate must be stated truthfully.
 *
 * `computable` is false for two different reasons: too few same-label
 * observations, or a current month with no observed direction (a flat move or a
 * missing value) even when the count is at least 24. The observation count is
 * forty-one in both fixtures below, so the "below the 24 required" wording is
 * false and a statement that names a low count is a truthfulness defect in the
 * monthly artifact (R-031 / FR-9 / S-2).
 *
 * The wording itself is not fixed by the contract; what is fixed is that the
 * statement names the current month and its absent direction, keeps the
 * labelled event-frequency supplement, and never claims a sub-24 count.
 */
const LOW_COUNT_CLAIM =
  /(?:below|fewer than|less than|short of)\s+(?:the\s+)?(?:24|twenty-four)\b|below (?:the )?(?:required )?minimum|insufficient (?:monthly )?observations/i;

const CURRENT_MONTH_WITHOUT_DIRECTION =
  /no (?:observed |recorded )?(?:direction|move|value)|(?:direction|move|value) (?:is )?(?:flat|null|missing|absent|unrecorded|unobserved|not recorded)|unobserved|missing (?:direction|move|value|observation)/i;

test('a flat current month with at least twenty-four observations blames the absent direction, not a low count', () => {
  // Forty-two recorded monthly moves, all non-flat, then the current month is
  // forced flat: forty-one window observations under the neutral label, which
  // is above the twenty-four minimum, so only the flat current month makes the
  // base rate non-computable.
  const history = historyFor('S&P 500', '2023-06', '2026-12', [...Array(41).fill(1), 0]);
  const result = TREND.baseRate({ history, decisions: [], series: 'S&P 500', month: MONTH });

  assert.equal(result.label, 'neutral');
  assert.equal(result.observations, 41);
  assert.ok(result.observations >= BASE_RATE.monthlyObservations);
  assert.equal(result.computable, false);
  assert.equal(result.value, null);
  assert.match(result.statement, /cannot be computed/i);
  assert.match(result.statement, /current month/i);
  assert.match(result.statement, CURRENT_MONTH_WITHOUT_DIRECTION);
  assert.doesNotMatch(result.statement, LOW_COUNT_CLAIM);
  assert.equal(result.eventFrequency.labelled, true);
  assert.equal(result.eventFrequency.totalObserved, 41);
});

test('a missing current month with at least twenty-four observations blames the absent value, not a low count', () => {
  // The same non-flat history ending one month early: the current month has no
  // recorded value and therefore no observed direction, while the window still
  // holds forty-one same-label observations.
  const history = historyFor('S&P 500', '2023-06', '2026-11', Array(41).fill(1));
  const result = TREND.baseRate({ history, decisions: [], series: 'S&P 500', month: MONTH });

  assert.equal(result.label, 'neutral');
  assert.equal(result.observations, 41);
  assert.ok(result.observations >= BASE_RATE.monthlyObservations);
  assert.equal(result.computable, false);
  assert.equal(result.value, null);
  assert.match(result.statement, /cannot be computed/i);
  assert.match(result.statement, /current month/i);
  assert.match(result.statement, CURRENT_MONTH_WITHOUT_DIRECTION);
  assert.doesNotMatch(result.statement, LOW_COUNT_CLAIM);
  assert.equal(result.eventFrequency.labelled, true);
  assert.equal(result.eventFrequency.totalObserved, 41);
});

test('a genuine sub-24 observation count still says the count is below the twenty-four required', () => {
  // The current month has an observed up move; the only reason the base rate is
  // non-computable is the twenty-three observations, so the statement keeps the
  // below-24 wording and does not invent an absent current-month direction.
  const history = historyFor('S&P 500', '2024-12', '2026-12', Array(24).fill(1));
  const decisions = [decision({ area: 'USD', month: '2024-12', action: 'raise' })];
  const result = TREND.baseRate({ history, decisions, series: 'S&P 500', month: MONTH });

  assert.equal(result.label, 'tightening');
  assert.equal(result.observations, 23);
  assert.ok(result.observations < BASE_RATE.monthlyObservations);
  assert.equal(result.computable, false);
  assert.equal(result.value, null);
  assert.match(result.statement, /cannot be computed/i);
  assert.match(result.statement, /below the 24 required/i);
  assert.doesNotMatch(result.statement, /no (?:observed )?direction/i);
  assert.equal(result.eventFrequency.labelled, true);
  assert.equal(result.eventFrequency.totalObserved, 23);
});

/*
 * F-inc5-k-1: the cause clause must distinguish WHICH side of the monthly
 * comparison is missing.
 *
 * `monthlyDirection` compares the current month's value with the previous
 * month's. `direction` is null when either side has no recorded value, so a
 * non-computable statement that always blames "the current month" is false
 * whenever it is the previous month's value that is absent. The fixtures below
 * all keep the same-label observation count above twenty-four and vary only
 * which side is missing, so only the statement's cause is under test.
 */

/**
 * The cause part of a non-computable statement: the text after "cannot be
 * computed:" and before the trailing observation-count clause. Asserting on the
 * cause clause keeps a count sentence or a truthful contrast elsewhere in the
 * statement from satisfying or violating an assertion about the stated cause.
 */
function causeClause(statement) {
  const afterPrefix = /cannot be computed:\s*(.*)$/i.exec(statement);
  const remainder = afterPrefix === null ? statement : afterPrefix[1];
  const cause = /^(.*?)(?:;\s*\d+ monthly observations\b|\.?$)/i.exec(remainder);
  return (cause === null ? remainder : cause[1]).trim();
}

// In these fixtures the current month records a value, so the cause clause must
// not claim the current month has no value or that its move is flat. The
// lookahead stops the match from crossing into a truthful previous-month clause.
const CURRENT_MONTH_FALSE_CAUSE =
  /current[\s-]month(?:(?!previous[\s-]month)[^.;]){0,60}?(?:has\s+no\s+(?:recorded\s+)?value\b|no\s+(?:recorded\s+|observed\s+)?value\b|value\s+(?:is\s+|was\s+)?(?:missing|absent|unrecorded|not\s+recorded|unavailable)|is\s+flat\b|records?\s+nothing)/i;

// The cause clause must still say an input is absent, not merely name a month.
const ABSENCE_CAUSE =
  /no\s+(?:recorded\s+|observed\s+)?(?:value|change|observation|close|reading|entry)\b|nothing\s+(?:is\s+)?recorded|(?:value|change|close|reading|entry)\s+(?:is\s+|was\s+)?(?:missing|absent|unrecorded|not\s+recorded|unavailable)|cannot\s+be\s+computed|uncomputable|missing\b|absent\b|unrecorded\b|not\s+recorded|unavailable/i;

test('a missing previous month with at least twenty-four observations blames the absent previous value, not the current month', () => {
  // F-inc5-k-1. Forty-eight recorded monthly values from 2023-01 to 2026-12
  // moving +1 each month, with the previous month 2026-11 removed: the current
  // month records 147, the previous month records nothing, and forty-five
  // same-label observations (2023-02 through 2026-10) remain in the window.
  const history = historyFor('S&P 500', '2023-01', '2026-12', Array(47).fill(1))
    .filter((row) => row.month !== '2026-11');

  const observed = TREND.monthlyDirection({ history, series: 'S&P 500', month: MONTH });
  assert.equal(observed.value, 147);
  assert.equal(observed.previousMonth, '2026-11');
  assert.equal(observed.previousValue, null);
  assert.equal(observed.direction, null);

  const result = TREND.baseRate({ history, decisions: [], series: 'S&P 500', month: MONTH });

  assert.equal(result.label, 'neutral');
  assert.equal(result.observations, 45);
  assert.ok(result.observations >= BASE_RATE.monthlyObservations);
  assert.equal(result.computable, false);
  assert.equal(result.value, null);
  assert.match(result.statement, /cannot be computed/i);
  const cause = causeClause(result.statement);
  assert.match(cause, /previous[\s-]month/i);
  assert.match(cause, ABSENCE_CAUSE);
  assert.doesNotMatch(cause, CURRENT_MONTH_FALSE_CAUSE);
  assert.doesNotMatch(result.statement, LOW_COUNT_CLAIM);
  assert.equal(result.eventFrequency.labelled, true);
  assert.equal(result.eventFrequency.totalObserved, 45);
});

test('a missing current value and a missing previous value state different causes', () => {
  // Two fixtures, each well above twenty-four same-label observations, but with
  // opposite sides of the comparison absent. The current-missing statement must
  // name the current month, the previous-missing statement must name the
  // previous month, and the two causes must not be the same sentence.
  const previousMissing = historyFor('S&P 500', '2023-01', '2026-12', Array(47).fill(1))
    .filter((row) => row.month !== '2026-11');
  const currentMissing = historyFor('S&P 500', '2023-06', '2026-11', Array(41).fill(1));

  const previousResult = TREND.baseRate({
    history: previousMissing,
    decisions: [],
    series: 'S&P 500',
    month: MONTH,
  });
  const currentResult = TREND.baseRate({
    history: currentMissing,
    decisions: [],
    series: 'S&P 500',
    month: MONTH,
  });

  assert.equal(previousResult.computable, false);
  assert.equal(currentResult.computable, false);
  const currentCause = causeClause(currentResult.statement);
  const previousCause = causeClause(previousResult.statement);
  assert.match(currentCause, /current[\s-]month/i);
  assert.match(currentCause, ABSENCE_CAUSE);
  assert.match(previousCause, /previous[\s-]month/i);
  assert.match(previousCause, ABSENCE_CAUSE);
  assert.doesNotMatch(previousCause, CURRENT_MONTH_FALSE_CAUSE);
  assert.notEqual(currentCause, previousCause);
});

test('a flat current month keeps its flat wording and does not blame a missing previous month', () => {
  // Both sides of the comparison are recorded and the current month's move is
  // zero: the current month is flat, not missing, and the new previous-month
  // cause must not capture it.
  const history = historyFor('S&P 500', '2023-06', '2026-12', [...Array(41).fill(1), 0]);
  const observed = TREND.monthlyDirection({ history, series: 'S&P 500', month: MONTH });
  assert.equal(observed.value, observed.previousValue);
  assert.equal(observed.direction, 'flat');

  const result = TREND.baseRate({ history, decisions: [], series: 'S&P 500', month: MONTH });

  assert.equal(result.observations, 41);
  assert.equal(result.computable, false);
  assert.equal(result.value, null);
  assert.match(result.statement, /cannot be computed/i);
  const cause = causeClause(result.statement);
  assert.match(cause, /current[\s-]month/i);
  assert.match(cause, /flat/i);
  assert.doesNotMatch(cause, /previous[\s-]month/i);
  assert.doesNotMatch(result.statement, LOW_COUNT_CLAIM);
});


test('a September cut and an October hold carrying guidance is a neutral shift (A-5)', () => {
  const decisions = [
    decision({ area: 'USD', month: '2026-09', action: 'cut' }),
    decision({
      area: 'USD',
      month: '2026-10',
      action: 'hold',
      guidance: 'The committee expects to ease later this year.',
    }),
  ];
  const october = TREND.regimeLabel({ decisions, area: 'USD', month: '2026-10' });

  assert.equal(october.label, 'neutral', 'the hold month is neutral');
  assert.equal(october.previousLabel, 'easing', 'September was easing');
  assert.equal(october.shifted, true, 'the label shifted from easing to neutral');
  assert.equal(october.inherited, false, 'the month has its own hold decision');
  assert.equal(october.decision.action, 'hold');
});
