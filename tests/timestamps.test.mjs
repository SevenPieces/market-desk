/**
 * H-16 — the declared zone governs every caller timestamp (design C-12, A.8,
 * NFR-7; hardening batch 2b).
 *
 * CONTRACT
 *   Every module that parses a caller timestamp reads it in the one declared
 *   zone, Asia/Shanghai (+08:00), applied as the fixed offset the design fixes:
 *   - a bare ISO date-time (`2026-12-09T12:00:00`) is 12:00 in Asia/Shanghai;
 *   - a bare ISO date (`2026-12-09`) is 00:00 in Asia/Shanghai;
 *   - an explicit `Z` or `±offset` is honoured as written;
 *   - the parsed instant is identical under TZ=UTC, TZ=Asia/Shanghai and
 *     TZ=America/New_York (host time zone never leaks into the result);
 *   - a numeric value (including 0, which `Date.parse` would read as
 *     "0" -> 2000-01-01), garbage, or a non-ISO date string is a descriptive
 *     TypeError, never silently re-interpreted.
 *
 *   Modules covered (every module that parses caller timestamps): cadence,
 *   learning, market, practice, monthly, contract, quarterly and yearly.
 *   `trend.mjs` parses only `YYYY-MM` month keys, not timestamps, so it has no
 *   H-16 parse surface.
 *
 *   Batch 3 additions: the shared parser's TypeError echoes at most a bounded
 *   prefix of a long invalid value and names the field (NEW-24), and
 *   contract.toDeclaredZone carries no unreachable NaN guard after the
 *   throwing parser (NEW-23).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { capWindow } from '../scripts/lib/cadence.mjs';
import { retryPlan } from '../scripts/lib/learning.mjs';
import { recurrence } from '../scripts/lib/market.mjs';
import { dueClaims } from '../scripts/lib/practice.mjs';
import { buildMonthlyArtifact } from '../scripts/lib/monthly.mjs';
import { proposeProxySet } from '../scripts/lib/proxy.mjs';
import { toDeclaredZone } from '../scripts/lib/contract.mjs';
import { buildQuarterlyArtifact } from '../scripts/lib/quarterly.mjs';
import { buildYearlyArtifact } from '../scripts/lib/yearly.mjs';
import { toMillis } from '../scripts/lib/time.mjs';

const LIB = new URL('../scripts/lib/', import.meta.url);
const TZS = ['UTC', 'Asia/Shanghai', 'America/New_York'];

/** A child-process probe: bare/date-time and explicit-offset pairs per module. */
function probeSource() {
  const cadence = JSON.stringify(new URL('cadence.mjs', LIB).href);
  const learning = JSON.stringify(new URL('learning.mjs', LIB).href);
  const market = JSON.stringify(new URL('market.mjs', LIB).href);
  const practice = JSON.stringify(new URL('practice.mjs', LIB).href);
  const monthly = JSON.stringify(new URL('monthly.mjs', LIB).href);
  const proxy = JSON.stringify(new URL('proxy.mjs', LIB).href);
  const contract = JSON.stringify(new URL('contract.mjs', LIB).href);
  const quarterly = JSON.stringify(new URL('quarterly.mjs', LIB).href);
  const yearly = JSON.stringify(new URL('yearly.mjs', LIB).href);
  return `
import * as C from ${cadence};
import * as L from ${learning};
import * as M from ${market};
import * as P from ${practice};
import * as MO from ${monthly};
import * as PROXY from ${proxy};
import * as T from ${contract};
import * as QU from ${quarterly};
import * as Y from ${yearly};

const obs = {};
const record = (name, bare, explicit, fn) => {
  obs[name] = { bare: fn(bare), explicit: fn(explicit) };
};

// cadence: the canonical ISO instants capWindow derives from the parse.
record(
  'cadence_datetime',
  '2026-12-09T12:00:00',
  '2026-12-09T12:00:00+08:00',
  (value) => C.capWindow('daily', value, '2026-12-09T13:00:00+08:00').start,
);
record(
  'cadence_date',
  '2026-12-09',
  '2026-12-09T00:00:00+08:00',
  (value) => C.capWindow('daily', value, '2026-12-09T13:00:00+08:00').start,
);

// learning: the declared-offset retry dates derived from the now input.
record(
  'learning_datetime',
  '2026-12-09T12:00:00',
  '2026-12-09T12:00:00+08:00',
  (value) =>
    L.retryPlan({ conceptOrder: 1, now: value, concepts: [{ order: 1, state: 'admitted' }] }).steps.map(
      (step) => step.dueAt,
    ),
);
record(
  'learning_date',
  '2026-12-09',
  '2026-12-09T00:00:00+08:00',
  (value) =>
    L.retryPlan({ conceptOrder: 1, now: value, concepts: [{ order: 1, state: 'admitted' }] }).steps.map(
      (step) => step.dueAt,
    ),
);

// market: the seven-day follow-up window derived from the parsed instants.
record(
  'market_datetime',
  '2026-12-09T12:00:00',
  '2026-12-09T12:00:00+08:00',
  (value) => M.recurrence({ firstAppearanceAt: value, reportedAt: '2026-12-16T12:00:00+08:00' }),
);
record(
  'market_date',
  '2026-12-09',
  '2026-12-09T00:00:00+08:00',
  (value) => M.recurrence({ firstAppearanceAt: value, reportedAt: '2026-12-16T00:00:00+08:00' }),
);

// practice: which claims are due at the parsed instant.
record(
  'practice_datetime',
  '2026-12-09T12:00:00',
  '2026-12-09T12:00:00+08:00',
  (value) =>
    P.dueClaims({
      claims: [{ id: 'claim-1', state: 'active', resolutionTime: value }],
      now: '2026-12-09T12:00:00+08:00',
    }).map((claim) => claim.id),
);
record(
  'practice_date',
  '2026-12-09',
  '2026-12-09T00:00:00+08:00',
  (value) =>
    P.dueClaims({
      claims: [{ id: 'claim-1', state: 'active', resolutionTime: value }],
      now: '2026-12-09T00:00:00+08:00',
    }).map((claim) => claim.id),
);

// monthly: the declared-zone YYYY-MM key derived from the month start.
record(
  'monthly_datetime',
  '2026-11-30T20:00:00',
  '2026-11-30T20:00:00+08:00',
  (value) =>
    MO.buildMonthlyArtifact({
      date: '2026-12-09',
      month: { start: value, end: '2026-12-31T23:59:59+08:00' },
      proxy: { indices: PROXY.proposeProxySet().indices },
      recordedAt: '2026-12-09T12:00:00+08:00',
      modelRevision: { text: 'A recorded monthly model revision.', asOf: '2026-12-09T09:00:00+08:00', recordedAt: '2026-12-09T08:00:00+08:00' },
    }).sections['Regime check'].month,
);
record(
  'monthly_date',
  '2026-11-30',
  '2026-11-30T00:00:00+08:00',
  (value) =>
    MO.buildMonthlyArtifact({
      date: '2026-12-09',
      month: { start: value, end: '2026-12-31T23:59:59+08:00' },
      proxy: { indices: PROXY.proposeProxySet().indices },
      recordedAt: '2026-12-09T12:00:00+08:00',
      modelRevision: { text: 'A recorded monthly model revision.', asOf: '2026-12-09T09:00:00+08:00', recordedAt: '2026-12-09T08:00:00+08:00' },
    }).sections['Regime check'].month,
);

// contract: the declared-zone conversion of a caller timestamp.
record(
  'contract_datetime',
  '2026-12-09T12:00:00',
  '2026-12-09T12:00:00+08:00',
  (value) => T.toDeclaredZone(value),
);
record(
  'contract_date',
  '2026-12-09',
  '2026-12-09T00:00:00+08:00',
  (value) => T.toDeclaredZone(value),
);

// quarterly: a settlement just before the quarter start is excluded.
record(
  'quarterly_datetime',
  '2026-09-30T23:59:00',
  '2026-09-30T23:59:00+08:00',
  (value) =>
    QU.buildQuarterlyArtifact({
      quarter: { start: '2026-10-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      claims: [{ id: 'claim-q', state: 'settled', settledAt: value, lesson: 'lesson' }],
    }).sections['Claims resolved in the quarter'].map((entry) => entry.claimId),
);

// yearly: the declared-zone year key of the year start.
record(
  'yearly_datetime',
  '2025-12-31T20:00:00',
  '2025-12-31T20:00:00+08:00',
  (value) =>
    Y.buildYearlyArtifact({
      date: '2026-12-09',
      year: { start: value, end: '2026-12-31T23:59:59+08:00' },
      recordedAt: '2026-12-09T12:00:00+08:00',
      letter: { text: 'A recorded yearly letter to self.', nextYearFocus: 'Trace the channel first.' },
    }).records[0].content.year,
);

process.stdout.write(JSON.stringify(obs));
`;
}

function runProbe(t, timeZone) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-tz-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const probe = path.join(dir, 'probe.mjs');
  fs.writeFileSync(probe, probeSource(), 'utf8');

  const result = spawnSync(process.execPath, [probe], {
    encoding: 'utf8',
    env: { ...process.env, TZ: timeZone },
  });
  assert.equal(result.status, 0, `${timeZone} probe failed: ${result.stderr}`);
  return JSON.parse(result.stdout);
}

test('bare ISO date-times and bare ISO dates are read in Asia/Shanghai and identical under any host TZ', (t) => {
  const observations = Object.fromEntries(TZS.map((timeZone) => [timeZone, runProbe(t, timeZone)]));

  // The host time zone never leaks into the parsed instant.
  assert.deepEqual(observations['UTC'], observations['Asia/Shanghai'], 'UTC and Shanghai agree');
  assert.deepEqual(
    observations['America/New_York'],
    observations['Asia/Shanghai'],
    'New York and Shanghai agree',
  );

  // A bare timestamp is the same instant as its explicit +08:00 form.
  for (const [name, pair] of Object.entries(observations['Asia/Shanghai'])) {
    assert.deepEqual(pair.bare, pair.explicit, `${name}: bare input equals the +08:00 form`);
  }

  // The canonical instants are the Shanghai interpretation, in UTC form.
  const cadenceDateTime = observations['UTC'].cadence_datetime;
  assert.equal(cadenceDateTime.bare, '2026-12-09T04:00:00.000Z', 'bare date-time is 12:00 +08:00');
  const cadenceDate = observations['UTC'].cadence_date;
  assert.equal(cadenceDate.bare, '2026-12-08T16:00:00.000Z', 'bare date is 00:00 +08:00');
  assert.equal(observations['UTC'].market_datetime.bare, 'same_item');
  assert.deepEqual(observations['UTC'].practice_datetime.bare, ['claim-1']);
  assert.equal(observations['UTC'].monthly_datetime.bare, '2026-11');
  assert.equal(
    observations['UTC'].contract_datetime.bare,
    '2026-12-09T12:00:00+08:00',
    'a bare date-time converts to the declared zone',
  );
  assert.equal(observations['UTC'].contract_date.bare, '2026-12-09T00:00:00+08:00');
  assert.deepEqual(
    observations['UTC'].quarterly_datetime.bare,
    [],
    'a settlement before the quarter start in Shanghai is excluded',
  );
  assert.equal(observations['UTC'].yearly_datetime.bare, '2025', 'the year key is the Shanghai year');
  assert.deepEqual(
    observations['UTC'].learning_datetime.bare,
    observations['UTC'].learning_datetime.explicit,
  );

  // In-process spot check: the canonical UTC string exposes the parsed instant.
  assert.equal(
    capWindow('daily', '2026-12-09T12:00:00', '2026-12-09T13:00:00+08:00').start,
    '2026-12-09T04:00:00.000Z',
  );
});

const INVALID_INPUTS = [
  ['numeric zero', 0],
  ['garbage', 'not-a-timestamp'],
  ['non-ISO date', '12/09/2026'],
];

const INVALID_CLAIM = { id: 'claim-1', state: 'active', resolutionTime: '2026-12-09T12:00:00+08:00' };

const PARSERS = {
  cadence: (value) => capWindow('daily', value, '2026-12-09T13:00:00+08:00'),
  learning: (value) =>
    retryPlan({ conceptOrder: 1, now: value, concepts: [{ order: 1, state: 'admitted' }] }),
  market: (value) => recurrence({ firstAppearanceAt: value, reportedAt: '2026-12-10T00:00:00+08:00' }),
  practice: (value) => dueClaims({ claims: [INVALID_CLAIM], now: value }),
  monthly: (value) =>
    buildMonthlyArtifact({
      date: '2026-12-09',
      month: { start: value, end: '2026-12-31T23:59:59+08:00' },
      proxy: { indices: proposeProxySet().indices },
      recordedAt: '2026-12-09T12:00:00+08:00',
      modelRevision: { text: 'A recorded monthly model revision.', asOf: '2026-12-09T09:00:00+08:00', recordedAt: '2026-12-09T08:00:00+08:00' },
    }),
  contract: (value) => toDeclaredZone(value),
  quarterly: (value) =>
    buildQuarterlyArtifact({
      quarter: { start: value, end: '2026-12-31T23:59:59+08:00' },
    }),
  yearly: (value) =>
    buildYearlyArtifact({
      date: '2026-12-09',
      year: { start: value, end: '2026-12-31T23:59:59+08:00' },
      recordedAt: '2026-12-09T12:00:00+08:00',
      letter: { text: 'A recorded yearly letter to self.', nextYearFocus: 'Trace the channel first.' },
    }),
};

test('a numeric, garbage or non-ISO caller timestamp is a descriptive TypeError in every parsing module', () => {
  for (const [moduleName, parse] of Object.entries(PARSERS)) {
    for (const [label, value] of INVALID_INPUTS) {
      assert.throws(
        () => parse(value),
        (error) => {
          assert.ok(error instanceof TypeError, `${moduleName} / ${label}: TypeError`);
          assert.match(String(error.message), /invalid|timestamp/i, `${moduleName} / ${label}: descriptive`);
          return true;
        },
        `${moduleName} rejects ${label}`,
      );
    }
  }

  // Numeric zero must never be silently read as 2000-01-01.
  assert.throws(
    () => capWindow('daily', 0, '2026-12-09T13:00:00+08:00'),
    (error) => !/2000-01-01|1999-12-31/.test(String(error.message)),
    'numeric zero is not re-interpreted as a year-2000 date',
  );
});


test('a long invalid timestamp is a bounded TypeError that names the field and does not echo the value (NEW-24)', () => {
  const canary = 'CANARY-TIMESTAMP-123';
  const longValue = `${'A'.repeat(200)}${canary}${'B'.repeat(4800)}`;

  let error = null;
  try {
    toMillis(longValue, 'marker');
  } catch (caught) {
    error = caught;
  }
  assert.ok(error, 'the long invalid timestamp is surfaced');
  assert.ok(error instanceof TypeError, 'a TypeError');
  const message = String(error.message);
  assert.match(message, /marker/i, 'the error names the field');
  assert.ok(message.length <= 100, `the message is bounded (got ${message.length} chars)`);
  assert.ok(!message.includes(longValue), 'the full value is not echoed');
  assert.ok(!message.includes(canary), 'the canary embedded in the value is not echoed');

  let echoedPrefix = 0;
  for (let length = 1; length <= longValue.length; length += 1) {
    if (message.includes(longValue.slice(0, length))) echoedPrefix = length;
  }
  assert.ok(echoedPrefix <= 40, `at most 40 characters of the value are echoed (got ${echoedPrefix})`);

  // A short invalid value may still be echoed whole.
  let shortError = null;
  try {
    toMillis('nope', 'run');
  } catch (caught) {
    shortError = caught;
  }
  assert.ok(shortError instanceof TypeError);
  assert.match(String(shortError.message), /run/i, 'the field is named for a short value too');
});

test('contract.toDeclaredZone carries no unreachable NaN guard after the shared parser (NEW-23)', () => {
  const source = fs.readFileSync(new URL('../scripts/lib/contract.mjs', import.meta.url), 'utf8');
  const start = source.indexOf('export function toDeclaredZone');
  assert.ok(start >= 0, 'toDeclaredZone exists in contract.mjs');
  const end = source.indexOf('\n}', start);
  assert.ok(end > start, 'the toDeclaredZone body is delimited');
  const body = source.slice(start, end);
  assert.doesNotMatch(body, /Number\.isNaN/, 'no dead NaN guard remains after the throwing parser');

  // Behaviour pin: an invalid value still throws, naming the timestamp.
  assert.throws(
    () => toDeclaredZone('not-a-timestamp'),
    (caught) => caught instanceof TypeError && /invalid|timestamp/i.test(String(caught.message)),
  );
});


test('the unlabelled timestamp error does not repeat the word "timestamp" (NEW-25)', () => {
  let unlabelled = null;
  try {
    toMillis('nope');
  } catch (caught) {
    unlabelled = caught;
  }
  assert.ok(unlabelled instanceof TypeError);
  const message = String(unlabelled.message);
  assert.match(message, /^invalid timestamp:/);
  assert.doesNotMatch(message, /timestamp\s+timestamp/i);

  let labelled = null;
  try {
    toMillis('nope', 'marker');
  } catch (caught) {
    labelled = caught;
  }
  assert.match(String(labelled.message), /^invalid marker timestamp:/, 'a labelled call keeps the field');
});

test('toMillis refuses a hostile value with a bounded safe error (ADV20-2)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(200)}`;
  const hostile = {
    toString() {
      throw new Error(long);
    },
    toJSON() {
      throw new Error(long);
    },
  };
  assert.throws(
    () => toMillis(hostile, 'probe'),
    (error) => {
      const message = String(error.message);
      assert.ok(message.length <= 300, `message bounded (${message.length})`);
      assert.ok(!message.includes(canary), 'canary absent');
      assert.ok(!/A{64}/.test(message), 'no long payload run');
      assert.ok(message.includes('[unprintable]'), `safe placeholder (${message})`);
      return true;
    },
  );
});

test('toMillis keeps its default label and bounds over-limit or hostile field labels (ADV21-2)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(200)}`;
  const hostileLabel = {
    toString() {
      throw new Error(long);
    },
    toJSON() {
      throw new Error(long);
    },
  };
  assert.throws(
    () => toMillis('nope', long),
    (error) => {
      assert.ok(error instanceof TypeError, 'long label throws a TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, `long label message bounded (${message.length})`);
      assert.ok(!message.includes(canary), 'canary absent');
      assert.ok(!/A{64}/.test(message), 'no long payload run');
      assert.ok(message.includes(`[value of ${long.length} chars]`), `length placeholder (${message})`);
      return true;
    },
  );
  assert.throws(
    () => toMillis('nope', hostileLabel),
    (error) => {
      const message = String(error.message);
      assert.ok(message.length <= 300, `hostile label message bounded (${message.length})`);
      assert.ok(!message.includes(canary), 'hostile canary absent');
      assert.ok(!/A{64}/.test(message), 'hostile no payload run');
      assert.ok(message.includes('[unprintable]'), `safe placeholder (${message})`);
      return true;
    },
  );
  assert.throws(
    () => toMillis('nope'),
    (error) => {
      const message = String(error.message);
      assert.match(message, /^invalid timestamp:/, 'default label unchanged');
      assert.doesNotMatch(message, /timestamp\s+timestamp/i);
      return true;
    },
  );
});
