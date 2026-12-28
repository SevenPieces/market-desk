import test from 'node:test';
import assert from 'node:assert/strict';

import { renderArtifact } from '../scripts/lib/render.mjs';
import { buildWeeklyArtifact } from '../scripts/lib/weekly.mjs';
import { buildMonthlyArtifact } from '../scripts/lib/monthly.mjs';
import { buildQuarterlyArtifact, subscriptionReview, expectationComparison } from '../scripts/lib/quarterly.mjs';
import { buildYearlyArtifact } from '../scripts/lib/yearly.mjs';
import { proposeProxySet, proxyTable, transmissionMap } from '../scripts/lib/proxy.mjs';
import { buildTrendView } from '../scripts/lib/trend.mjs';
import { settleClaim, disputeClaim } from '../scripts/lib/practice.mjs';
import { quarterlyRecheck, diagnosticPlacement, dueRetries } from '../scripts/lib/learning.mjs';
import { tapeSummaryRows } from './helpers/tape-fixture.mjs';

const CANARY = 'CANARY-SECRET-123';
const LONG = `${CANARY}${'A'.repeat(4983)}`;
const DATE = '2026-12-11';
const NOW = '2026-12-09T12:00:00+08:00';

function hostileCoercion() {
  return {
    toString() { throw new Error(LONG); },
    toJSON() { throw new Error(LONG); },
    toFixed() { throw new Error(LONG); },
    valueOf() { throw new Error(LONG); },
  };
}

function hostileGetter(name = 'value') {
  const object = {};
  Object.defineProperty(object, name, {
    enumerable: true,
    get() { throw new Error(LONG); },
  });
  return object;
}

function assertSafe(label, fn) {
  let result;
  let error = null;
  try {
    result = fn();
  } catch (caught) {
    error = caught;
  }
  if (error !== null) {
    assert.ok(error instanceof Error, `${label}: throws an Error`);
    const message = String(error.message);
    assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
    assert.ok(!message.includes(CANARY), `${label}: canary absent from error`);
    assert.ok(!/A{64}/.test(message), `${label}: no 64-char run in error`);
    return;
  }
  const parts = [];
  const collect = (value, depth = 0) => {
    if (value === null || value === undefined) return;
    if (typeof value === 'string') { parts.push(value); return; }
    if (typeof value !== 'object') return;
    if (depth > 2) {
      try { parts.push(JSON.stringify(value)); } catch { /* ignore */ }
      return;
    }
    if (Array.isArray(value)) { for (const entry of value) collect(entry, depth + 1); return; }
    for (const key of ['markdown', 'html', 'title', 'statement', 'note', 'sections', 'rows']) {
      if (key in value) collect(value[key], depth + 1);
    }
    try { parts.push(JSON.stringify(value)); } catch { /* ignore */ }
  };
  collect(result);
  const text = parts.join('\n');
  assert.ok(!text.includes(CANARY), `${label}: canary absent from result`);
  assert.ok(!/A{64}/.test(text), `${label}: no 64-char run in result`);
}

function dailyArtifact(overrides = {}) {
  return {
    cadence: 'daily',
    date: DATE,
    timeZone: 'Asia/Shanghai',
    generatedAt: `${DATE}T09:00:00+08:00`,
    marketSummary: tapeSummaryRows({ 'S&P 500': { status: 'open', value: 5123.45 }, copper: { status: 'unavailable' } }),
    clearedBarCount: 1,
    items: [],
    carry: { count: 0, items: [], deferred: 0 },
    retries: [],
    rehearsals: [],
    claimsSettled: [],
    claimInvitation: 'About one or two claims a week, chosen by the reader.',
    corrections: null,
    ...overrides,
  };
}

test('render count/date/moved/carry fields are exception-safe with hostile coercions (ADV20-2 remaining)', () => {
  const hostile = hostileCoercion();
  assertSafe('daily carry.count hostile', () => renderArtifact(dailyArtifact({ carry: { count: hostile, items: [], deferred: hostile } })));

  const weeklyInput = {
    date: DATE,
    week: { start: '2026-12-04T00:00:00+08:00', end: '2026-12-10T23:59:00+08:00' },
    previousWeek: { start: '2026-11-27T00:00:00+08:00', end: '2026-12-03T23:59:00+08:00' },
    recordedAt: `${DATE}T09:00:00+08:00`,
    claims: [],
    deepTreatment: null,
    calendar: { retrieved: false, statement: 'The calendar could not be retrieved.' },
    gaps: [],
    items: [],
    tape: { current: [], previous: [] },
    account: { writtenWithoutArtifacts: true, explanations: [], domainMechanisms: [], whatWouldChangeMyMind: 'A different week would change my mind.' },
  };
  const weekly = buildWeeklyArtifact(weeklyInput);
  assertSafe('weekly counts hostile', () => renderArtifact({ ...weekly, cadence: 'weekly', counts: hostile, movedCount: hostile }));
  assertSafe('weekly comparison dailyChangeDates hostile', () => {
    const weeklyTape = buildWeeklyArtifact({
      ...weeklyInput,
      tape: {
        current: [
          {
            instrument: 'S&P 500',
            value: 5123.45,
            driver: 'Asset prices',
            series: 'Example Market Data S&P 500 daily closes',
            dailyChanges: [0.5],
            dailyChangeDates: [hostile],
            normalRange: 20,
            normalRangeSource: 'Example Market Data',
            normalRangeAsOf: `${DATE}T14:00:00+08:00`,
            normalRangePublicationTime: `${DATE}T13:00:00+08:00`,
            source: 'Example Market Data',
            publicationTime: `${DATE}T15:00:00+08:00`,
            asOf: `${DATE}T15:00:00+08:00`,
          },
        ],
        previous: [],
      },
      account: {
        writtenWithoutArtifacts: true,
        explanations: [],
        domainMechanisms: [],
        whatWouldChangeMyMind: 'A different week would change my mind.',
        addressedMoved: hostile,
        movedCount: hostile,
      },
    });
    return renderArtifact({ ...weeklyTape, cadence: 'weekly' });
  });

  const monthly = buildMonthlyArtifact({
    date: DATE,
    month: { start: '2026-12-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    proxy: { indices: proposeProxySet().indices },
    recordedAt: `${DATE}T09:00:00+08:00`,
    modelRevision: { text: 'Revision.', asOf: '2026-12-09T09:00:00+08:00', recordedAt: '2026-12-09T09:05:00+08:00' },
  });
  assertSafe('monthly counts hostile', () => renderArtifact({ ...monthly, cadence: 'monthly', claims: { count: hostile }, learning: { orders: hostile } }));
  assertSafe('monthly baseRateCell hostile value', () =>
    renderArtifact(
      buildMonthlyArtifact({
        date: DATE,
        month: { start: '2026-12-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
        proxy: { indices: proposeProxySet().indices },
        recordedAt: `${DATE}T09:00:00+08:00`,
        trend: {
          month: '2026-12',
          history: [
            { series: 'S&P 500', month: '2026-11', value: hostile },
            { series: 'S&P 500', month: '2026-12', value: hostile },
          ],
          decisions: [{ area: 'Asset prices', month: '2026-11', decision: 'up', value: hostile }],
          expectations: [],
        },
        modelRevision: { text: 'Revision.', asOf: '2026-12-09T09:00:00+08:00', recordedAt: '2026-12-09T09:05:00+08:00' },
      }),
    ),
  );

  const quarterly = buildQuarterlyArtifact({
    quarter: { start: '2026-10-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    expectations: [
      { holder: 'informed', basis: 'consensus', asOf: `${DATE}T12:00:00+08:00`, recorded: `${DATE}T09:00:00+08:00`, expected: hostile, outcome: hostile, scored: 'yes' },
    ],
    claims: [{ id: 'c1', kind: 'claim', proposition: 'p', reasoning: 'r', lesson: 'l', state: 'settled', paid: hostile }],
  });
  assertSafe('quarterly excluded/hitRate/brierScore/comparedCount hostile', () =>
    renderArtifact({
      ...quarterly,
      cadence: 'quarterly',
      excluded: { count: hostile },
      hitRate: hostile,
      brierScore: { toFixed() { throw new Error(LONG); } },
      comparedCount: hostile,
    }),
  );

  const yearly = buildYearlyArtifact({
    date: DATE,
    year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    recordedAt: `${DATE}T09:00:00+08:00`,
    letter: { text: 'Dear self.', nextYearFocus: 'Focus.' },
  });
  assertSafe('yearly diff counts hostile', () => renderArtifact({ ...yearly, cadence: 'yearly', diff: { counts: hostile, added: hostile, removed: hostile } }));
});

test('trend domains, monthly learning, practice claim settle/dispute and quarterly subscription are exception-safe (ADV20-2 remaining)', () => {
  const hostile = hostileCoercion();
  assertSafe('buildTrendView domains hostile', () =>
    buildTrendView({ month: '2026-12', domains: [{ id: hostile, label: hostile }] }),
  );
  assertSafe('buildMonthlyArtifact trend domains hostile', () =>
    buildMonthlyArtifact({ trend: { month: '2026-12', domains: [{ id: hostile, label: hostile }] } }),
  );
  assertSafe('monthly learning concepts/deferred hostile', () =>
    buildMonthlyArtifact({
      date: DATE,
      month: { start: '2026-12-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      proxy: { indices: proposeProxySet().indices },
      recordedAt: `${DATE}T09:00:00+08:00`,
      learning: {
        concepts: [{ order: hostile, at: hostile, route: hostile }],
        deferred: [{ order: hostile, at: hostile, reason: hostile }],
      },
      modelRevision: { text: 'Revision.', asOf: '2026-12-09T09:00:00+08:00', recordedAt: '2026-12-09T09:05:00+08:00' },
    }),
  );
  assertSafe('settleClaim hostile state', () =>
    settleClaim({ claim: { id: 'c1', kind: 'claim', state: hostile }, now: NOW }),
  );
  assertSafe('disputeClaim hostile claim.id getter', () => {
    const claim = { id: 'claim-1', kind: 'claim', state: 'active' };
    Object.defineProperty(claim, 'id', {
      enumerable: true,
      get() {
        throw new Error(LONG);
      },
    });
    return disputeClaim({ claim, evidence: 'e', now: NOW });
  });
  assertSafe('subscriptionReview hostile monthlyUsd', () =>
    subscriptionReview({ subscriptions: [{ name: 'feed', requirement: 'must read', monthlyUsd: hostile }] }),
  );
  assertSafe('expectationComparison hostile counts', () =>
    expectationComparison({ expectations: [{ holder: hostile, basis: hostile, asOf: `${DATE}T12:00:00+08:00`, recorded: `${DATE}T09:00:00+08:00`, expected: 'a', outcome: hostile, scored: 'yes' }] }),
  );

  const indices = proposeProxySet().indices.map((index, position) =>
    position === 0 ? { ...index, name: hostile } : index,
  );
  assertSafe('proxyTable hostile index.name', () => proxyTable({ indices, month: '2026-12', moves: [] }));
  assertSafe('transmissionMap hostile index.name', () => transmissionMap({ indices }));
});

test('learning quarterlyRecheck and diagnosticPlacement are exception-safe with hostile fields (NEW-1)', () => {
  const hostile = hostileCoercion();
  assertSafe('quarterlyRecheck hostile concepts order', () =>
    quarterlyRecheck({
      conceptOrder: 1,
      route: 'after-explanation',
      passed: true,
      at: NOW,
      concepts: [{ order: hostile, at: NOW, route: 'after-explanation' }],
    }),
  );
  assertSafe('diagnosticPlacement hostile outcomes[].correct', () =>
    diagnosticPlacement({
      outcomes: [{ order: 1, correct: hostile }],
      priorConcepts: [],
    }),
  );
});

test('learning dueRetries is exception-safe with hostile records and concepts (H2)', () => {
  const hostile = hostileCoercion();
  const schedule = [{ attempt: 1, due: '2026-12-10' }];
  const concepts = [{ order: 1, state: 'admitted' }];

  assertSafe('dueRetries hostile concepts order', () =>
    dueRetries({
      retries: [],
      concepts: [{ order: hostile, state: 'admitted' }],
      now: NOW,
    }),
  );
  assertSafe('dueRetries hostile retry conceptOrder', () =>
    dueRetries({
      retries: [{ kind: 'retry', content: { state: 'queued', conceptOrder: hostile, schedule } }],
      concepts,
      now: NOW,
    }),
  );
  assertSafe('dueRetries hostile retry getter', () => {
    const content = { state: 'queued', schedule };
    Object.defineProperty(content, 'conceptOrder', {
      enumerable: true,
      get() {
        throw new Error(LONG);
      },
    });
    return dueRetries({ retries: [{ kind: 'retry', content }], concepts, now: NOW });
  });
  assertSafe('dueRetries hostile due value', () =>
    dueRetries({
      retries: [
        {
          kind: 'retry',
          content: { state: 'queued', conceptOrder: 1, schedule: [{ due: hostile }] },
        },
      ],
      concepts,
      now: NOW,
    }),
  );
});
