import test from 'node:test';
import assert from 'node:assert/strict';

import { renderArtifact, renderArchive } from '../scripts/lib/render.mjs';
import { buildWeeklyArtifact } from '../scripts/lib/weekly.mjs';
import { buildMonthlyArtifact } from '../scripts/lib/monthly.mjs';
import { buildQuarterlyArtifact } from '../scripts/lib/quarterly.mjs';
import { buildYearlyArtifact } from '../scripts/lib/yearly.mjs';
import { proposeProxySet } from '../scripts/lib/proxy.mjs';
import { regimeAreaForSeries, regimeLabel, monthlyDirection, baseRate, buildTrendView } from '../scripts/lib/trend.mjs';
import { containsPlaceholderToken, policyRateHeadIssue } from '../scripts/lib/source.mjs';
import { sizeRatio, qualifies, isLargeMove } from '../scripts/lib/market.mjs';
import { bandFor, brierScore } from '../scripts/lib/calibration.mjs';
import { claimInvitation } from '../scripts/lib/practice.mjs';
import { createRecord } from '../scripts/lib/records.mjs';
import { tapeSummaryRows } from './helpers/tape-fixture.mjs';

const CANARY = 'CANARY-SECRET-123';
const LONG = `${CANARY}${'A'.repeat(4983)}`;
const DATE = '2026-12-11';

function hostile(kind = 'both') {
  const object = {};
  if (kind === 'toString' || kind === 'both') object.toString = () => { throw new Error(LONG); };
  if (kind === 'toJSON' || kind === 'both') object.toJSON = () => { throw new Error(LONG); };
  if (kind === 'primitive') object[Symbol.toPrimitive] = () => { throw new Error(LONG); };
  return object;
}

function hostileContent() {
  const content = {};
  for (const key of ['proposition', 'reasoning', 'lesson']) {
    Object.defineProperty(content, key, {
      enumerable: true,
      get() {
        throw new Error(LONG);
      },
    });
  }
  return content;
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
    if (typeof value === 'string') {
      parts.push(value);
      return;
    }
    if (typeof value !== 'object') return;
    if (depth > 2) {
      try {
        parts.push(JSON.stringify(value));
      } catch {
        /* ignore unserialisable depth */
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const entry of value) collect(entry, depth + 1);
      return;
    }
    for (const key of ['markdown', 'html', 'title', 'statement', 'note', 'sections', 'rows']) {
      if (key in value) collect(value[key], depth + 1);
    }
    try {
      parts.push(JSON.stringify(value));
    } catch {
      /* ignore unserialisable result */
    }
  };
  collect(result);
  const text = parts.join('\n');
  assert.ok(!text.includes(CANARY), `${label}: canary absent from result`);
  assert.ok(!/A{64}/.test(text), `${label}: no 64-char run in result`);
}

test('trend and monthly helpers are exception-safe with hostile objects (ADV20-2)', () => {
  for (const kind of ['toString', 'toJSON', 'both']) {
    const value = hostile(kind);
    assertSafe(`regimeAreaForSeries ${kind}`, () => regimeAreaForSeries(value));
    assertSafe(`regimeLabel area ${kind}`, () => regimeLabel({ area: value }));
    assertSafe(`regimeLabel month ${kind}`, () => regimeLabel({ month: value }));
    assertSafe(`monthlyDirection month ${kind}`, () => monthlyDirection({ month: value }));
    assertSafe(`baseRate series ${kind}`, () => baseRate({ series: value }));
    assertSafe(`buildTrendView month ${kind}`, () => buildTrendView({ month: value }));
    assertSafe(`buildMonthlyArtifact trend month ${kind}`, () => buildMonthlyArtifact({ trend: { month: value } }));
  }
});

test('source, market, calibration, practice and records helpers are exception-safe with hostile values (ADV20-2)', () => {
  const value = hostile('both');
  assertSafe('containsPlaceholderToken', () => containsPlaceholderToken([value]));
  assertSafe('policyRateHeadIssue', () => policyRateHeadIssue([value, '4.50']));
  assertSafe('sizeRatio', () => sizeRatio(value, 1));
  assertSafe('qualifies', () => qualifies(value, 1));
  assertSafe('isLargeMove', () => isLargeMove(value, [1, 2]));
  assertSafe('bandFor', () => bandFor(value));
  assertSafe('brierScore', () => brierScore({ confidence: value, outcome: true }));
  assertSafe('claimInvitation', () => claimInvitation({ acceptedThisWeek: value }));
  assertSafe('createRecord hostile content', () => createRecord({ kind: 'claim', id: 'rs-1', content: hostileContent(), now: '2026-12-09T12:00:00+08:00' }));
  assertSafe('createRecord hostile function', () => createRecord({ kind: 'claim', id: 'rs-2', content: { proposition: () => { throw new Error(LONG); } }, now: '2026-12-09T12:00:00+08:00' }));
});

test('renderArtifact and renderArchive are exception-safe with hostile content fields (ADV20-2)', () => {
  const value = hostile('both');
  const daily = {
    cadence: 'daily',
    date: DATE,
    timeZone: 'Asia/Shanghai',
    generatedAt: `${DATE}T09:00:00+08:00`,
    marketSummary: tapeSummaryRows({ 'S&P 500': { status: 'open', value: 5123.45 }, copper: { status: 'unavailable' } }),
    clearedBarCount: 1,
    items: [
      {
        id: 'item-hostile',
        headline: value,
        domain: 'global_markets',
        mark: 'new',
        publicationTime: `${DATE}T06:00:00Z`,
        asOf: `${DATE}T06:30:00Z`,
        primary: { outlet: value, url: value },
        corroboration: [],
        figures: [
          {
            label: value,
            value: 5,
            unit: value,
            source: 'Example Market Data',
            publicationTime: `${DATE}T15:00:00+08:00`,
            asOf: `${DATE}T15:00:00+08:00`,
          },
        ],
        context: {
          label: 'S&P 500',
          level: 150,
          range: { window: '60-day', low: 100, high: 300 },
          source: 'Example Market Data',
          publicationTime: `${DATE}T15:00:00+08:00`,
          asOf: `${DATE}T15:00:00+08:00`,
        },
      },
    ],
    carry: { count: 0, items: [], deferred: 0 },
    retries: [],
    rehearsals: [],
    claimsSettled: [],
    claimInvitation: 'About one or two claims a week, chosen by the reader.',
    corrections: null,
  };
  assertSafe('renderArtifact daily hostile item fields', () => renderArtifact(daily));
  assertSafe('renderArchive hostile title', () => renderArchive({ entries: [{ title: value, cadence: 'daily', date: DATE, path: value }] }));
});

test('builders and rendered artifacts are exception-safe with hostile content fields (ADV20-2)', () => {
  const value = hostile('both');
  assertSafe('weekly hostile proposition', () => {
    const weekly = buildWeeklyArtifact({
      date: DATE,
      week: { start: '2026-12-04T00:00:00+08:00', end: '2026-12-10T23:59:00+08:00' },
      previousWeek: { start: '2026-11-27T00:00:00+08:00', end: '2026-12-03T23:59:00+08:00' },
      recordedAt: `${DATE}T09:00:00+08:00`,
      claims: [{ id: 'c1', kind: 'claim', proposition: value, lesson: value, state: 'settled', channel: value }],
      deepTreatment: { mechanism: value, origin: value, transmission: value, parallel: value, refute: value },
      calendar: { retrieved: true, releases: [value], decisions: [value] },
      gaps: [],
      items: [],
      tape: { current: [], previous: [] },
      account: { writtenWithoutArtifacts: true, explanations: [], domainMechanisms: [], whatWouldChangeMyMind: value },
    });
    return renderArtifact({ ...weekly, cadence: 'weekly' });
  });
  assertSafe('monthly hostile whatMoved/modelRevision', () => {
    const monthly = buildMonthlyArtifact({
      date: DATE,
      month: { start: '2026-12-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      proxy: { indices: proposeProxySet().indices },
      recordedAt: `${DATE}T09:00:00+08:00`,
      whatMoved: value,
      modelRevision: { text: value, asOf: '2026-12-09T09:00:00+08:00', recordedAt: '2026-12-09T09:05:00+08:00' },
    });
    return renderArtifact({ ...monthly, cadence: 'monthly' });
  });
  assertSafe('quarterly hostile proposition/expectation.holder', () => {
    const quarterly = buildQuarterlyArtifact({
      quarter: { start: '2026-10-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      claims: [{ id: 'c1', kind: 'claim', proposition: value, reasoning: value, lesson: value, state: 'settled', channel: value }],
      expectations: [{ holder: value, basis: value, asOf: `${DATE}T12:00:00+08:00`, expected: value, outcome: value }],
    });
    return renderArtifact({ ...quarterly, cadence: 'quarterly' });
  });
  assertSafe('yearly hostile letter text', () => {
    const yearly = buildYearlyArtifact({
      date: DATE,
      year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      recordedAt: `${DATE}T09:00:00+08:00`,
      letter: { text: value, nextYearFocus: value },
    });
    return renderArtifact({ ...yearly, cadence: 'yearly' });
  });
});
