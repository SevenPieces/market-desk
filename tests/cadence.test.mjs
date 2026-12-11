/**
 * inc1 / T-05 (R-055, R-056) — durable contract for `scripts/lib/cadence.mjs`,
 * the catch-up clock (design FR-33, FR-34, 9.5, 9.6, A.8).
 *
 * CONTRACT (named exports, plain functions, no classes)
 *   CADENCES : frozen string[5] === ['daily','weekly','monthly','quarterly','yearly']
 *              in the fixed daily->yearly order.
 *   capWindow(cadence, start, end) -> {
 *       start, end, nominalStart, capped, uncovered }
 *     - `start`/`end`/`nominalStart` are canonical ISO-8601 UTC strings
 *       (`new Date(ms).toISOString()`); inputs are ISO-8601 strings.
 *     - The cap keeps the most recent part: when `end - start` exceeds the
 *       cadence cap, `start` becomes `end` minus the cap, `capped` is true and
 *       `uncovered` is `{ start: nominalStart, end: start }`; otherwise
 *       `start === nominalStart`, `capped` is false and `uncovered` is null.
 *     - Month/quarter/year caps use calendar arithmetic in the declared zone
 *       (`Asia/Shanghai`, fixed +08:00), clamping the day to the target
 *       month's last day (2026-05-31 minus 3 months is 2026-02-28).
 *   runPeriod({ cadence, now, marker }) -> {
 *       cadence, start, end, nominalStart, capped, uncovered, firstRun }
 *     - `marker` is the previous completion marker ISO string, or null on a
 *       first run; a first run starts at first use (`start === end === now`,
 *       `firstRun === true`). Otherwise it starts at the marker and is capped
 *       by capWindow.
 *   isDue(cadence, marker, now) -> boolean
 *     - daily: not yet completed today (same Asia/Shanghai calendar day);
 *       weekly: 7 days have passed; monthly: not yet completed in the current
 *       calendar month; quarterly: 13 weeks have passed; yearly: 12 calendar
 *       months have passed. A null marker is due; now earlier than marker is
 *       not due.
 *   dueCadences({ now, markers }) -> string[]
 *     - the due cadences in the fixed daily->yearly order; `markers` is an
 *       object keyed by cadence (missing/null means no completion).
 *   advanceCompletionMarker({ cadence, period }) -> {
 *       cadence, marker, uncovered }
 *     - a completing run sets `marker` to `period.end` (the covered end, not
 *       the nominal end) and carries `period.uncovered` forward; a cadence
 *       with nothing to do does not call it.
 *
 * Nothing is schedule-triggered: the module reads no ambient clock (no
 * `Date.now()`, no no-arg `new Date()`) and exports no scheduler, timer or
 * watcher. Callers pass `now` explicitly.
 *
 * A missing module fails at import (RED).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  CADENCES,
  capWindow,
  runPeriod,
  isDue,
  dueCadences,
  advanceCompletionMarker,
} from '../scripts/lib/cadence.mjs';

const iso = (value) => new Date(value).toISOString();

const NOW = '2026-12-09T12:00:00+08:00';
const NOW_ISO = iso(NOW);

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s\/\/[^\n]*/g, '');
}

test('cadence order is fixed daily -> weekly -> monthly -> quarterly -> yearly', () => {
  assert.deepEqual([...CADENCES], ['daily', 'weekly', 'monthly', 'quarterly', 'yearly']);
  assert.ok(Object.isFrozen(CADENCES));
});

test('a first run has no previous completion: its period begins at first use', () => {
  const period = runPeriod({ cadence: 'daily', now: NOW, marker: null });
  assert.equal(period.cadence, 'daily');
  assert.equal(period.firstRun, true);
  assert.equal(period.start, NOW_ISO);
  assert.equal(period.end, NOW_ISO);
  assert.equal(period.nominalStart, NOW_ISO);
  assert.equal(period.capped, false);
  assert.equal(period.uncovered, null);
});

test('a later run period starts at the previous completion marker', () => {
  const marker = '2026-12-08T12:00:00+08:00';
  const period = runPeriod({ cadence: 'weekly', now: NOW, marker });
  assert.equal(period.firstRun, false);
  assert.equal(period.start, iso(marker));
  assert.equal(period.nominalStart, iso(marker));
  assert.equal(period.end, NOW_ISO);
  assert.equal(period.capped, false);
  assert.equal(period.uncovered, null);
});

test('daily cap truncates from the start to 72 hours, keeping the most recent part', () => {
  const marker = '2026-12-01T12:00:00+08:00';
  const now = '2026-12-05T12:00:00+08:00';
  const period = runPeriod({ cadence: 'daily', now, marker });
  const expectedStart = '2026-12-02T12:00:00+08:00';
  assert.equal(period.start, iso(expectedStart));
  assert.equal(period.nominalStart, iso(marker));
  assert.equal(period.end, iso(now));
  assert.equal(period.capped, true);
  assert.deepEqual(period.uncovered, { start: iso(marker), end: iso(expectedStart) });
});

test('weekly cap truncates from the start to 4 weeks', () => {
  const marker = '2026-11-01T12:00:00+08:00';
  const period = runPeriod({ cadence: 'weekly', now: NOW, marker });
  assert.equal(period.start, iso('2026-11-11T12:00:00+08:00'));
  assert.equal(period.capped, true);
  assert.deepEqual(period.uncovered, {
    start: iso(marker),
    end: iso('2026-11-11T12:00:00+08:00'),
  });
});

test('monthly cap truncates from the start to 3 calendar months', () => {
  const marker = '2026-07-09T12:00:00+08:00';
  const period = runPeriod({ cadence: 'monthly', now: NOW, marker });
  assert.equal(period.start, iso('2026-09-09T12:00:00+08:00'));
  assert.equal(period.capped, true);
});

test('quarterly cap truncates from the start to 2 quarters (6 calendar months)', () => {
  const marker = '2025-12-09T12:00:00+08:00';
  const period = runPeriod({ cadence: 'quarterly', now: NOW, marker });
  assert.equal(period.start, iso('2026-06-09T12:00:00+08:00'));
  assert.equal(period.capped, true);
});

test('yearly cap truncates from the start to 2 calendar years', () => {
  const marker = '2022-12-09T12:00:00+08:00';
  const period = runPeriod({ cadence: 'yearly', now: NOW, marker });
  assert.equal(period.start, iso('2024-12-09T12:00:00+08:00'));
  assert.equal(period.capped, true);
});

test('a calendar-month cap clamps to the target month end instead of overflowing', () => {
  const marker = '2026-01-31T12:00:00+08:00';
  const now = '2026-05-31T12:00:00+08:00';
  const period = runPeriod({ cadence: 'monthly', now, marker });
  assert.equal(period.start, iso('2026-02-28T12:00:00+08:00'));
  assert.equal(period.capped, true);
  assert.deepEqual(period.uncovered, {
    start: iso(marker),
    end: iso('2026-02-28T12:00:00+08:00'),
  });
});

test('capWindow is the pure cap helper runPeriod builds on', () => {
  const marker = '2026-12-01T12:00:00+08:00';
  const now = '2026-12-05T12:00:00+08:00';
  const capped = capWindow('daily', marker, now);
  assert.equal(capped.start, iso('2026-12-02T12:00:00+08:00'));
  assert.equal(capped.end, iso(now));
  assert.equal(capped.nominalStart, iso(marker));
  assert.equal(capped.capped, true);

  const short = capWindow('daily', '2026-12-04T12:00:00+08:00', now);
  assert.equal(short.capped, false);
  assert.equal(short.start, iso('2026-12-04T12:00:00+08:00'));
  assert.equal(short.uncovered, null);
});

test('a cap-reaching run completes and advances the marker to the covered end', () => {
  const marker = '2026-12-01T12:00:00+08:00';
  const now = '2026-12-05T12:00:00+08:00';
  const period = runPeriod({ cadence: 'daily', now, marker });
  const advanced = advanceCompletionMarker({ cadence: 'daily', period });
  assert.equal(advanced.cadence, 'daily');
  assert.equal(advanced.marker, iso(now));
  assert.equal(advanced.marker, period.end);
  assert.deepEqual(advanced.uncovered, period.uncovered);
});

test('due rules: daily means not completed today', () => {
  assert.equal(isDue('daily', '2026-12-09T00:30:00+08:00', NOW), false);
  assert.equal(isDue('daily', '2026-12-08T23:30:00+08:00', '2026-12-09T00:30:00+08:00'), true);
  assert.equal(isDue('daily', null, NOW), true);
});

test('due rules: weekly means not completed within seven days', () => {
  assert.equal(isDue('weekly', '2026-12-03T12:00:00+08:00', NOW), false);
  assert.equal(isDue('weekly', '2026-12-02T12:00:00+08:00', NOW), true);
  assert.equal(isDue('weekly', '2026-12-02T12:00:01+08:00', NOW), false);
});

test('due rules: monthly means not completed in the current calendar month', () => {
  assert.equal(isDue('monthly', '2026-12-01T00:00:00+08:00', NOW), false);
  assert.equal(isDue('monthly', '2026-11-30T23:00:00+08:00', NOW), true);
});

test('due rules: quarterly means not completed within thirteen weeks', () => {
  assert.equal(isDue('quarterly', '2026-09-16T12:00:00+08:00', NOW), false);
  assert.equal(isDue('quarterly', '2026-09-09T12:00:00+08:00', NOW), true);
});

test('due rules: yearly means not completed within twelve months', () => {
  assert.equal(isDue('yearly', '2026-01-09T12:00:00+08:00', NOW), false);
  assert.equal(isDue('yearly', '2025-12-10T12:00:00+08:00', NOW), false);
  assert.equal(isDue('yearly', '2025-12-09T12:00:00+08:00', NOW), true);
});

test('a marker later than now is never due', () => {
  assert.equal(isDue('daily', '2026-12-10T12:00:00+08:00', NOW), false);
  assert.equal(isDue('weekly', '2026-12-10T12:00:00+08:00', NOW), false);
  assert.equal(isDue('monthly', '2026-12-10T12:00:00+08:00', NOW), false);
});

test('several due cadences come back in the fixed daily -> yearly order', () => {
  assert.deepEqual(
    dueCadences({ now: NOW, markers: {} }),
    ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'],
  );
  assert.deepEqual(
    dueCadences({
      now: NOW,
      markers: {
        daily: '2026-12-09T00:30:00+08:00',
        weekly: null,
        monthly: null,
        quarterly: null,
        yearly: null,
      },
    }),
    ['weekly', 'monthly', 'quarterly', 'yearly'],
  );
  assert.deepEqual(
    dueCadences({
      now: NOW,
      markers: {
        daily: '2026-12-09T00:30:00+08:00',
        weekly: '2026-12-08T12:00:00+08:00',
        monthly: '2026-12-01T00:00:00+08:00',
        quarterly: '2026-12-02T12:00:00+08:00',
        yearly: '2026-06-09T12:00:00+08:00',
      },
    }),
    [],
  );
});

test('nothing is schedule-triggered: no scheduler, timer, watcher or ambient clock', async () => {
  const source = fs.readFileSync(new URL('../scripts/lib/cadence.mjs', import.meta.url), 'utf8');
  const code = stripComments(source);
  assert.doesNotMatch(code, /\bsetInterval\b|\bsetTimeout\b|\bsetImmediate\b|\bcron\b|\.watch\s*\(/);
  assert.doesNotMatch(code, /\bDate\.now\s*\(|\bnew Date\s*\(\s*\)/);

  const module = await import('../scripts/lib/cadence.mjs');
  const schedulingNames = Object.keys(module).filter((name) =>
    /schedule|cron|timer|interval|watch|autostart/i.test(name),
  );
  assert.deepEqual(schedulingNames, []);
});
