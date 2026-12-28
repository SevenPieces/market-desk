/**
 * inc1 / T-03 (R-054, R-063, R-089) — durable contract for
 * `scripts/lib/parameters.mjs`, the single machine-readable copy of the design's
 * fixed parameters (design 9.8, 9.9, A.1, A.3, A.4, A.8).
 *
 * The implementer must export exactly these names; this test deep-compares the
 * values against the frozen spec and is not to be weakened.
 *
 * CONTRACT
 *   TAPE_INSTRUMENTS : frozen string[20] in 9.8 order (the twenty tape instruments).
 *   DOMAINS          : frozen { id: string, label: string, market: boolean }[7]
 *                      in 9.8 order, labels verbatim from 9.8.
 *   MARKET_DOMAINS   : frozen string[] of the ids of the market domains,
 *                      exactly ['global_markets', 'china_markets'].
 *   SPINE            : frozen { order: number, mechanism: string, statement: string,
 *                      prerequisites: number[] }[12] in 9.9 order; `prerequisites`
 *                      holds the order numbers of the prerequisite mechanisms
 *                      (empty array for none).
 *   SPINE_CLOSED     : 12 (number; the spine is closed at twelve).
 *   CONFIDENCE_BANDS : frozen { id: string, label: string }[3] in 9.8 order.
 *   RETRY_SPACING    : frozen { id, label, unit, count }[3] in FR-17 order.
 *   LARGE_MOVE       : frozen { standardDeviations: 2, tradingDays: 60 }.
 *   NORMAL_RANGE     : frozen { middlePercent: 50, dailyChanges: 60 }.
 *   BASE_RATE        : frozen { monthlyObservations: 24, years: 10 }.
 *   CATCH_UP_CAPS    : frozen { daily|weekly|monthly|quarterly|yearly:
 *                      { label, unit, count } }; labels '72 hours', '4 weeks',
 *                      '3 months', '2 quarters', '2 years'.
 *   DECLARED_TIME_ZONE : 'Asia/Shanghai' (string).
 *   CLAIM_LIMITS     : frozen { maxStatedProbability: 0.95, maxAcceptedPerWeek: 2 }.
 *
 * A missing module fails at import (RED); every value below is normative.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TAPE_INSTRUMENTS,
  DOMAINS,
  MARKET_DOMAINS,
  SPINE,
  SPINE_CLOSED,
  CONFIDENCE_BANDS,
  RETRY_SPACING,
  LARGE_MOVE,
  NORMAL_RANGE,
  BASE_RATE,
  CATCH_UP_CAPS,
  DECLARED_TIME_ZONE,
  CLAIM_LIMITS,
  CONTRACT_INSTRUMENTS,
  PRIOR_CLOSE_ORIGINS,
} from '../scripts/lib/parameters.mjs';

const EXPECTED_TAPE = Object.freeze([
  'S&P 500',
  'Nasdaq 100',
  'STOXX 600',
  'Nikkei 225',
  'Hang Seng',
  'CSI 300',
  'Shanghai Composite',
  'Shenzhen Component',
  'US 10-year yield',
  'China 10-year yield',
  'German 10-year yield',
  'Fed funds target upper bound',
  'ECB deposit rate',
  'PBoC seven-day reverse repo',
  'US dollar index',
  'USD/JPY',
  'USD/CNH',
  'Brent',
  'gold',
  'copper',
]);

const EXPECTED_DOMAINS = Object.freeze([
  Object.freeze({ id: 'global_macro_and_policy', label: 'Global macro and policy', market: false }),
  Object.freeze({ id: 'china_macro_and_policy', label: 'China macro and policy', market: false }),
  Object.freeze({ id: 'global_markets', label: 'Global markets', market: true }),
  Object.freeze({ id: 'china_markets', label: 'China markets', market: true }),
  Object.freeze({ id: 'corporate_and_earnings', label: 'Corporate and earnings', market: false }),
  Object.freeze({ id: 'industry_and_technology', label: 'Industry and technology', market: false }),
  Object.freeze({ id: 'geopolitics_and_trade', label: 'Geopolitics and trade', market: false }),
]);

const EXPECTED_SPINE = Object.freeze([
  Object.freeze({
    order: 1,
    mechanism: 'Policy rates and money',
    statement: 'The central-bank policy rate and liquidity set the risk-free rate and money conditions.',
    prerequisites: Object.freeze([]),
  }),
  Object.freeze({
    order: 2,
    mechanism: 'Inflation',
    statement: 'The change in the price level, driven by demand, supply and expectations.',
    prerequisites: Object.freeze([1]),
  }),
  Object.freeze({
    order: 3,
    mechanism: 'Growth',
    statement: 'Output and activity, in real terms, relative to potential.',
    prerequisites: Object.freeze([1, 2]),
  }),
  Object.freeze({
    order: 4,
    mechanism: 'Credit',
    statement: 'Bank and bond financing conditions, spreads and default risk.',
    prerequisites: Object.freeze([1, 3]),
  }),
  Object.freeze({
    order: 5,
    mechanism: 'Currency',
    statement: 'The exchange rate as the relative price of two monies.',
    prerequisites: Object.freeze([1, 4]),
  }),
  Object.freeze({
    order: 6,
    mechanism: 'Asset prices',
    statement: 'Expected cash flows discounted at risk-adjusted rates.',
    prerequisites: Object.freeze([1, 2, 3, 4, 5]),
  }),
  Object.freeze({
    order: 7,
    mechanism: 'Fiscal policy',
    statement: 'Government spending, taxation and debt issuance.',
    prerequisites: Object.freeze([1, 3]),
  }),
  Object.freeze({
    order: 8,
    mechanism: 'Trade and supply chains',
    statement: 'Tariffs, export controls, logistics and sourcing shifts.',
    prerequisites: Object.freeze([2, 3, 5]),
  }),
  Object.freeze({
    order: 9,
    mechanism: 'Earnings and valuation',
    statement: 'Margins, earnings revisions and the equity risk premium.',
    prerequisites: Object.freeze([6]),
  }),
  Object.freeze({
    order: 10,
    mechanism: 'China credit and property',
    statement: 'Property, local-government finance and the credit impulse.',
    prerequisites: Object.freeze([4, 7]),
  }),
  Object.freeze({
    order: 11,
    mechanism: 'Liquidity and positioning',
    statement: 'Flows, leverage and crowding that amplify moves.',
    prerequisites: Object.freeze([6]),
  }),
  Object.freeze({
    order: 12,
    mechanism: 'Commodity supply shocks',
    statement: 'Inventories, supply disruptions and their price effects.',
    prerequisites: Object.freeze([2, 8]),
  }),
]);

test('tape: the twenty 9.8 instruments, in the 9.8 order', () => {
  assert.ok(Array.isArray(TAPE_INSTRUMENTS));
  assert.equal(TAPE_INSTRUMENTS.length, 20);
  assert.deepEqual([...TAPE_INSTRUMENTS], [...EXPECTED_TAPE]);
  assert.equal(new Set(TAPE_INSTRUMENTS).size, 20, 'tape instruments are unique');
  assert.ok(Object.isFrozen(TAPE_INSTRUMENTS), 'TAPE_INSTRUMENTS is frozen');
});

test('domains: the seven 9.8 domains, in order, with the two market domains', () => {
  assert.ok(Array.isArray(DOMAINS));
  assert.equal(DOMAINS.length, 7);
  assert.deepEqual(
    DOMAINS.map(({ id, label, market }) => ({ id, label, market })),
    EXPECTED_DOMAINS.map(({ id, label, market }) => ({ id, label, market })),
  );
  assert.deepEqual([...MARKET_DOMAINS], ['global_markets', 'china_markets']);
  const marketIds = DOMAINS.filter((d) => d.market === true).map((d) => d.id);
  assert.deepEqual(marketIds, ['global_markets', 'china_markets']);
  assert.equal(DOMAINS.filter((d) => d.market !== true && d.market !== false).length, 0);
  assert.ok(Object.isFrozen(DOMAINS), 'DOMAINS is frozen');
  assert.ok(Object.isFrozen(MARKET_DOMAINS), 'MARKET_DOMAINS is frozen');
});

test('spine: the twelve 9.9 mechanisms, in order, with exact statements and prerequisites', () => {
  assert.ok(Array.isArray(SPINE));
  assert.equal(SPINE.length, 12);
  assert.equal(SPINE_CLOSED, 12);
  assert.deepEqual(
    SPINE.map(({ order, mechanism, statement, prerequisites }) => ({
      order,
      mechanism,
      statement,
      prerequisites: [...prerequisites],
    })),
    EXPECTED_SPINE.map(({ order, mechanism, statement, prerequisites }) => ({
      order,
      mechanism,
      statement,
      prerequisites: [...prerequisites],
    })),
  );
  assert.deepEqual(SPINE.map((m) => m.order), Array.from({ length: 12 }, (_, i) => i + 1));
  assert.ok(Object.isFrozen(SPINE), 'SPINE is frozen');
});

test('confidence bands: the three 9.8 bands, in order', () => {
  assert.ok(Array.isArray(CONFIDENCE_BANDS));
  assert.deepEqual(
    CONFIDENCE_BANDS.map(({ id, label }) => ({ id, label })),
    [
      { id: 'below_60', label: 'Below 60%' },
      { id: '60_80', label: '60-80%' },
      { id: 'above_80', label: 'Above 80%' },
    ],
  );
});

test('retry spacing: two days, one week, one month, in that order', () => {
  assert.ok(Array.isArray(RETRY_SPACING));
  assert.deepEqual(
    RETRY_SPACING.map(({ id, label, unit, count }) => ({ id, label, unit, count })),
    [
      { id: 'two_days', label: 'two days', unit: 'days', count: 2 },
      { id: 'one_week', label: 'one week', unit: 'weeks', count: 1 },
      { id: 'one_month', label: 'one month', unit: 'months', count: 1 },
    ],
  );
});

test('large move: two standard deviations over sixty trading days', () => {
  assert.deepEqual({ ...LARGE_MOVE }, { standardDeviations: 2, tradingDays: 60 });
});

test('normal range: middle-50 per cent width over sixty daily changes', () => {
  assert.deepEqual({ ...NORMAL_RANGE }, { middlePercent: 50, dailyChanges: 60 });
});

test('base rate: twenty-four monthly observations over ten years', () => {
  assert.deepEqual({ ...BASE_RATE }, { monthlyObservations: 24, years: 10 });
});

test('catch-up caps: 72 hours / 4 weeks / 3 months / 2 quarters / 2 years', () => {
  assert.deepEqual(
    {
      daily: { ...CATCH_UP_CAPS.daily },
      weekly: { ...CATCH_UP_CAPS.weekly },
      monthly: { ...CATCH_UP_CAPS.monthly },
      quarterly: { ...CATCH_UP_CAPS.quarterly },
      yearly: { ...CATCH_UP_CAPS.yearly },
    },
    {
      daily: { label: '72 hours', unit: 'hours', count: 72 },
      weekly: { label: '4 weeks', unit: 'weeks', count: 4 },
      monthly: { label: '3 months', unit: 'months', count: 3 },
      quarterly: { label: '2 quarters', unit: 'quarters', count: 2 },
      yearly: { label: '2 years', unit: 'years', count: 2 },
    },
  );
});

test('declared time zone: one zone, Asia/Shanghai', () => {
  assert.equal(DECLARED_TIME_ZONE, 'Asia/Shanghai');
});

test('claim limits: stated probability at most 95 per cent, at most two accepted per week', () => {
  assert.deepEqual(
    { ...CLAIM_LIMITS },
    { maxStatedProbability: 0.95, maxAcceptedPerWeek: 2 },
  );
});

test('contract instruments and prior-close origins are fixed operational constants', () => {
  assert.deepEqual([...CONTRACT_INSTRUMENTS], ['Brent', 'gold', 'copper']);
  assert.deepEqual([...PRIOR_CLOSE_ORIGINS], ['daily_bar', 'provider_previous_close']);
  assert.ok(Object.isFrozen(CONTRACT_INSTRUMENTS));
  assert.ok(Object.isFrozen(PRIOR_CLOSE_ORIGINS));
});
