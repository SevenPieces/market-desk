/**
 * inc1 / T-05 (R-055, R-056) — durable contract for `scripts/lib/cadence.mjs`,
 * the catch-up clock (design FR-33, FR-34, 9.5, 9.6, A.8).
 *
 * Operator ruling (2026-12-11 hardening run): due-ness and the run period are
 * calendar-unit based, not rolling-window based. A cadence is due on its
 * current calendar day / week / month / quarter / year in Asia/Shanghai
 * (fixed +08:00), with ISO weeks starting Monday. This replaces the rolling
 * 7-day / 13-week / 12-month windows and the zero-length first run.
 *
 * CONTRACT (named exports, plain functions, no classes)
 *   CADENCES : frozen string[5] === ['daily','weekly','monthly','quarterly','yearly']
 *              in the fixed daily->yearly order.
 *   capWindow(cadence, start, end) -> {
 *       start, end, nominalStart, capped, uncovered }
 *     - unchanged by the calendar-unit ruling: `start`/`end`/`nominalStart`
 *       are canonical ISO-8601 UTC strings (`new Date(ms).toISOString()`);
 *       inputs are ISO-8601 strings.
 *     - The cap keeps the most recent part: when `end - start` exceeds the
 *       cadence cap, `start` becomes `end` minus the cap, `capped` is true and
 *       `uncovered` is `{ start: nominalStart, end: start }`; otherwise
 *       `start === nominalStart`, `capped` is false and `uncovered` is null.
 *     - Month/quarter/year caps use calendar arithmetic in the declared zone
 *       (`Asia/Shanghai`, fixed +08:00), clamping the day to the target
 *       month's last day (2026-05-31 minus 3 months is 2026-02-28).
 *   runPeriod({ cadence, now, marker, resumeFrom }) -> {
 *       cadence, start, end, nominalStart, capped, uncovered, firstRun }
 *     - `marker` present: the period is `[marker, now]`, capped by capWindow
 *       (the pre-existing behaviour).
 *     - `resumeFrom` (optional, ISO string): when it is later than `marker` the
 *       period starts at `resumeFrom` instead, capped the same way, so a retry
 *       of a failed run does not re-cover the stages already collected. An
 *       earlier or null `resumeFrom` changes nothing.
 *     - `marker` null (a first run): the period starts at the start of the
 *       calendar unit containing `now` in Asia/Shanghai and runs to `now`,
 *       capped by capWindow. The unit start is 00:00 for the calendar day,
 *       Monday 00:00 for the ISO week, the 1st 00:00 for the calendar month,
 *       Jan/Apr/Jul/Oct 1st 00:00 for the calendar quarter and Jan 1st 00:00
 *       for the calendar year. The window is zero-length only when `now` is
 *       exactly the unit-start instant (no time has elapsed in the unit); one
 *       millisecond later it is positive.
 *     - `firstRun` is true exactly when `marker` is null.
 *   isDue(cadence, marker, now) -> boolean
 *     - a cadence is due when the calendar unit containing `now` has no
 *       completion marker: marker null -> true; marker inside the current unit
 *       -> false; marker in an earlier unit -> true; marker later than `now`
 *       -> false. The units are the current calendar day, ISO week (Monday
 *       00:00 start), calendar month, calendar quarter (Jan/Apr/Jul/Oct 1st)
 *       and calendar year (Jan 1st), all in Asia/Shanghai (+08:00).
 *     - an unparseable marker is a visible error, never a silent false.
 *   dueCadences({ now, markers }) -> string[]
 *     - the due cadences in the fixed daily->yearly order; `markers` is an
 *       object keyed by cadence (missing/null means no completion). A fresh
 *       desk with no marker reports all five due by design.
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
  requestedCadences,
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

test('a first daily run starts at the start of the current day in Asia/Shanghai', () => {
  const period = runPeriod({ cadence: 'daily', now: NOW, marker: null });
  assert.equal(period.cadence, 'daily');
  assert.equal(period.firstRun, true);
  assert.equal(period.start, iso('2026-12-09T00:00:00+08:00'));
  assert.equal(period.end, NOW_ISO);
  assert.equal(period.nominalStart, period.start);
  assert.equal(period.capped, false);
  assert.equal(period.uncovered, null);
});

test('a first weekly run taken mid-week starts at Monday 00:00 Asia/Shanghai', () => {
  // 2026-12-10 is a Thursday; its ISO week began Monday 2026-12-07.
  const now = '2026-12-10T12:00:00+08:00';
  const period = runPeriod({ cadence: 'weekly', now, marker: null });
  assert.equal(period.firstRun, true);
  assert.equal(period.start, iso('2026-12-07T00:00:00+08:00'));
  assert.equal(period.end, iso(now));
  assert.equal(period.nominalStart, period.start);
  assert.equal(period.capped, false);
  assert.equal(period.uncovered, null);
});

test('a first monthly run starts at the first of the current month', () => {
  const now = '2026-11-15T12:00:00+08:00';
  const period = runPeriod({ cadence: 'monthly', now, marker: null });
  assert.equal(period.firstRun, true);
  assert.equal(period.start, iso('2026-11-01T00:00:00+08:00'));
  assert.equal(period.end, iso(now));
  assert.equal(period.nominalStart, period.start);
  assert.equal(period.capped, false);
  assert.equal(period.uncovered, null);
});

test('a first quarterly run starts at the current calendar quarter start', () => {
  const now = '2026-11-15T12:00:00+08:00';
  const period = runPeriod({ cadence: 'quarterly', now, marker: null });
  assert.equal(period.firstRun, true);
  assert.equal(period.start, iso('2026-10-01T00:00:00+08:00'));
  assert.equal(period.end, iso(now));
  assert.equal(period.nominalStart, period.start);
  assert.equal(period.capped, false);
  assert.equal(period.uncovered, null);
});

test('a first yearly run starts at the current calendar year start', () => {
  const now = '2026-11-15T12:00:00+08:00';
  const period = runPeriod({ cadence: 'yearly', now, marker: null });
  assert.equal(period.firstRun, true);
  assert.equal(period.start, iso('2026-01-01T00:00:00+08:00'));
  assert.equal(period.end, iso(now));
  assert.equal(period.nominalStart, period.start);
  assert.equal(period.capped, false);
  assert.equal(period.uncovered, null);
});

test('a first run exactly at the unit start is zero-length; one millisecond later it is positive', () => {
  const starts = [
    ['daily', '2026-12-11T00:00:00+08:00'],
    ['weekly', '2026-12-14T00:00:00+08:00'],
    ['monthly', '2026-12-01T00:00:00+08:00'],
    ['quarterly', '2026-10-01T00:00:00+08:00'],
    ['yearly', '2026-01-01T00:00:00+08:00'],
  ];
  for (const [cadence, unitStart] of starts) {
    const zero = runPeriod({ cadence, now: unitStart, marker: null });
    assert.equal(zero.start, iso(unitStart), `${cadence}: starts at the unit start`);
    assert.equal(zero.end, iso(unitStart), `${cadence}: no time has elapsed in the unit`);
    assert.equal(zero.firstRun, true);

    const oneMsLater = new Date(Date.parse(unitStart) + 1).toISOString();
    const positive = runPeriod({ cadence, now: oneMsLater, marker: null });
    assert.equal(positive.start, iso(unitStart), `${cadence}: one millisecond later still starts at the unit`);
    assert.ok(
      Date.parse(positive.end) > Date.parse(positive.start),
      `${cadence}: one millisecond past the unit start is a positive window`,
    );
  }
});

test('a retry starts its period at resumeFrom when it is later than the marker', () => {
  const marker = '2026-12-08T00:00:00+08:00';
  const resumeFrom = '2026-12-09T06:00:00+08:00';
  const period = runPeriod({ cadence: 'daily', now: NOW, marker, resumeFrom });
  assert.equal(period.firstRun, false);
  assert.equal(period.start, iso(resumeFrom));
  assert.equal(period.nominalStart, iso(resumeFrom));
  assert.equal(period.end, NOW_ISO);
  assert.equal(period.capped, false);
  assert.equal(period.uncovered, null);
});

test('a resumeFrom earlier than the marker does not rewind the period', () => {
  const marker = '2026-12-09T00:00:00+08:00';
  const period = runPeriod({
    cadence: 'daily',
    now: NOW,
    marker,
    resumeFrom: '2026-12-08T12:00:00+08:00',
  });
  assert.equal(period.start, iso(marker));
  assert.equal(period.nominalStart, iso(marker));
  assert.equal(period.end, NOW_ISO);
});

test('a period resumed from a failure point is capped like any other run', () => {
  const marker = '2026-11-01T00:00:00+08:00';
  const resumeFrom = '2026-11-15T00:00:00+08:00';
  const period = runPeriod({
    cadence: 'daily',
    now: NOW,
    marker,
    resumeFrom,
  });
  const cappedStart = '2026-12-06T12:00:00+08:00';
  assert.equal(period.start, iso(cappedStart));
  assert.equal(period.nominalStart, iso(resumeFrom));
  assert.equal(period.end, NOW_ISO);
  assert.equal(period.capped, true);
  assert.deepEqual(period.uncovered, { start: iso(resumeFrom), end: iso(cappedStart) });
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

test('due rules: daily is due when the current calendar day has no completion', () => {
  assert.equal(isDue('daily', '2026-12-09T00:30:00+08:00', NOW), false);
  assert.equal(isDue('daily', '2026-12-09T00:00:00+08:00', NOW), false);
  assert.equal(isDue('daily', '2026-12-08T23:59:59.999+08:00', NOW), true);
  assert.equal(isDue('daily', '2026-12-08T23:30:00+08:00', '2026-12-09T00:30:00+08:00'), true);
  assert.equal(isDue('daily', null, NOW), true);
});

test('due rules: weekly is due when the current ISO week (Monday start) has no completion', () => {
  // A Sunday completion and a Monday run are different calendar weeks.
  const mondayNow = '2026-12-14T00:01:00+08:00';
  assert.equal(isDue('weekly', '2026-12-13T23:59:00+08:00', mondayNow), true);
  assert.equal(isDue('weekly', '2026-12-13T23:59:59.999+08:00', '2026-12-14T00:00:00+08:00'), true);
  // A completion at the Monday boundary is inside the new week: not due.
  assert.equal(isDue('weekly', '2026-12-14T00:00:00+08:00', mondayNow), false);
  // Thursday -> Sunday of the same week: still the current week.
  assert.equal(isDue('weekly', '2026-12-10T12:00:00+08:00', '2026-12-13T23:00:00+08:00'), false);
  // The previous week's last instant is an earlier week: due.
  assert.equal(isDue('weekly', '2026-12-06T23:59:00+08:00', '2026-12-07T00:01:00+08:00'), true);
  assert.equal(isDue('weekly', '2026-12-01T12:00:00+08:00', NOW), true);
  assert.equal(isDue('weekly', '2026-12-07T00:00:00+08:00', NOW), false);
  assert.equal(isDue('weekly', null, NOW), true);
});

test('due rules: monthly is due when the current calendar month has no completion', () => {
  assert.equal(isDue('monthly', '2026-12-01T00:00:00+08:00', NOW), false);
  assert.equal(isDue('monthly', '2026-11-30T23:59:59.999+08:00', '2026-12-01T00:00:00+08:00'), true);
  assert.equal(isDue('monthly', '2026-11-30T23:00:00+08:00', NOW), true);
  assert.equal(isDue('monthly', null, NOW), true);
});

test('due rules: quarterly is due when the current calendar quarter has no completion', () => {
  // 2026-03-31 is Q1; 2026-04-01 opens Q2.
  assert.equal(isDue('quarterly', '2026-03-31T23:59:59.999+08:00', '2026-04-01T00:00:00+08:00'), true);
  assert.equal(isDue('quarterly', '2026-03-31T12:00:00+08:00', '2026-04-01T00:01:00+08:00'), true);
  // 2026-06-30 is Q2; 2026-07-01 opens Q3.
  assert.equal(isDue('quarterly', '2026-06-30T23:59:00+08:00', '2026-07-01T00:01:00+08:00'), true);
  // A completion inside the current quarter is not due even late in it.
  assert.equal(isDue('quarterly', '2026-10-01T00:00:00+08:00', NOW), false);
  assert.equal(isDue('quarterly', '2026-04-01T00:00:00+08:00', '2026-06-30T23:59:00+08:00'), false);
  // A completion in the previous quarter is due.
  assert.equal(isDue('quarterly', '2026-09-16T12:00:00+08:00', NOW), true);
  assert.equal(isDue('quarterly', null, NOW), true);
});

test('due rules: yearly is due when the current calendar year has no completion', () => {
  // 2025-12-31 is 2025; 2026-01-01 opens 2026.
  assert.equal(isDue('yearly', '2025-12-31T23:59:59.999+08:00', '2026-01-01T00:00:00+08:00'), true);
  assert.equal(isDue('yearly', '2025-12-31T23:59:00+08:00', '2026-01-01T00:01:00+08:00'), true);
  // A completion inside the current year is not due even at its last instant.
  assert.equal(isDue('yearly', '2026-01-01T00:00:00+08:00', '2026-12-31T23:59:00+08:00'), false);
  assert.equal(isDue('yearly', '2026-01-09T12:00:00+08:00', NOW), false);
  // A completion in the previous year is due.
  assert.equal(isDue('yearly', '2025-12-10T12:00:00+08:00', NOW), true);
  assert.equal(isDue('yearly', null, NOW), true);
});

test('a marker later than now is never due, for any cadence', () => {
  const later = '2026-12-20T00:00:00+08:00';
  for (const cadence of CADENCES) {
    assert.equal(isDue(cadence, later, NOW), false, `${cadence}: a future marker is not due`);
  }
  assert.equal(isDue('daily', '2026-12-10T12:00:00+08:00', NOW), false);
  assert.equal(isDue('weekly', '2026-12-10T12:00:00+08:00', NOW), false);
});

test('an empty marker set reports all five cadences due', () => {
  const allFive = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'];
  assert.deepEqual(dueCadences({ now: NOW, markers: {} }), allFive);
  assert.deepEqual(dueCadences({ now: NOW }), allFive);
  assert.deepEqual(
    dueCadences({
      now: NOW,
      markers: { daily: null, weekly: null, monthly: null, quarterly: null, yearly: null },
    }),
    allFive,
  );
});

test('several due cadences come back in the fixed daily -> yearly order', () => {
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
  // Markers in earlier calendar units are due even when the clock gap is small.
  assert.deepEqual(
    dueCadences({
      now: NOW,
      markers: {
        daily: '2026-12-09T00:30:00+08:00',
        weekly: '2026-12-06T23:59:00+08:00',
        monthly: '2026-11-30T23:59:00+08:00',
        quarterly: '2026-09-30T23:59:00+08:00',
        yearly: '2025-12-31T23:59:00+08:00',
      },
    }),
    ['weekly', 'monthly', 'quarterly', 'yearly'],
  );
  // Markers inside the current calendar units: nothing is due.
  assert.deepEqual(
    dueCadences({
      now: NOW,
      markers: {
        daily: '2026-12-09T00:30:00+08:00',
        weekly: '2026-12-07T00:00:00+08:00',
        monthly: '2026-12-01T00:00:00+08:00',
        quarterly: '2026-10-01T00:00:00+08:00',
        yearly: '2026-06-09T12:00:00+08:00',
      },
    }),
    [],
  );
});

test('due-ness is computed in Asia/Shanghai from UTC inputs', () => {
  // 2026-12-13T16:01Z is Monday 2026-12-14 00:01 in Shanghai, one minute after
  // Sunday 2026-12-13 23:59 local: the Sunday completion is the previous week.
  assert.equal(isDue('weekly', '2026-12-13T15:59:00Z', '2026-12-13T16:01:00Z'), true);
  // Both instants are Monday 2026-12-14 in Shanghai, 00:30 and 23:00 local.
  assert.equal(isDue('weekly', '2026-12-13T16:30:00Z', '2026-12-14T15:00:00Z'), false);
  // 2026-12-10T16:30Z is 2026-12-11 00:30 local, an hour after 23:30 local on
  // 2026-12-10: a different Shanghai calendar day / month / quarter / year.
  assert.equal(isDue('daily', '2026-12-10T15:30:00Z', '2026-12-10T16:30:00Z'), true);
  assert.equal(isDue('monthly', '2026-11-30T15:30:00Z', '2026-11-30T16:30:00Z'), true);
  assert.equal(isDue('quarterly', '2026-09-30T15:30:00Z', '2026-09-30T16:30:00Z'), true);
  assert.equal(isDue('yearly', '2025-12-31T15:30:00Z', '2025-12-31T16:30:00Z'), true);

  // The first-run week start is the Shanghai Monday even for a UTC `now`.
  const period = runPeriod({ cadence: 'weekly', now: '2026-12-10T04:00:00Z', marker: null });
  assert.equal(period.start, iso('2026-12-07T00:00:00+08:00'));
  assert.equal(period.end, iso('2026-12-10T04:00:00Z'));
});

test('an unparseable marker is a visible error, not a silent not-due', () => {
  assert.throws(() => isDue('weekly', 'not-a-timestamp', NOW), /invalid/i);
  assert.throws(() => dueCadences({ now: NOW, markers: { daily: 'not-a-timestamp' } }), /invalid/i);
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

test('requestedCadences returns only the asked due cadences in daily-to-yearly order (ADV-13)', () => {
  const due = ['yearly', 'weekly', 'daily', 'monthly'];
  assert.deepEqual(
    requestedCadences({ due, asked: ['weekly', 'daily'] }),
    ['daily', 'weekly'],
    'asked and due cadences are returned in daily-to-yearly order',
  );
  assert.deepEqual(
    requestedCadences({ due, asked: ['quarterly'] }),
    [],
    'an asked cadence that is not due does not run',
  );
  assert.deepEqual(requestedCadences({ due, asked: [] }), [], 'nothing runs when nothing is asked');
  assert.deepEqual(due, ['yearly', 'weekly', 'daily', 'monthly'], 'the due list is not mutated');

  const now = '2026-12-09T12:00:00+08:00';
  const dueNow = dueCadences({ now, markers: {} });
  const toRun = requestedCadences({ due: dueNow, asked: ['weekly'] });
  assert.deepEqual(toRun, ['weekly']);
  for (const unasked of ['daily', 'monthly', 'quarterly', 'yearly']) {
    assert.ok(dueNow.includes(unasked), `${unasked} is still due`);
    assert.ok(!toRun.includes(unasked), `${unasked} was not asked and does not run`);
  }

  for (const bad of [
    undefined,
    null,
    {},
    { due: 'daily', asked: [] },
    { due: [], asked: 'weekly' },
    { due: ['bogus'], asked: [] },
    { due: ['daily'], asked: ['bogus'] },
  ]) {
    assert.throws(
      () => requestedCadences(bad),
      TypeError,
      `invalid arguments ${JSON.stringify(bad)} throw a TypeError`,
    );
  }
});

test('cadence validation errors stay bounded for long caller values (bounded errors)', () => {
  const longString = 'x'.repeat(5000);
  const longObject = { toString: () => 'y'.repeat(5000) };
  const start = '2026-12-08T00:00:00+08:00';
  const end = '2026-12-09T00:00:00+08:00';
  const now = '2026-12-09T12:00:00+08:00';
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
    boundedTypeError(() => capWindow(bad, start, end), 'capWindow cadence');
    boundedTypeError(() => isDue(bad, null, now), 'isDue cadence');
    boundedTypeError(
      () => advanceCompletionMarker({ cadence: bad, period: { end, uncovered: null } }),
      'advanceCompletionMarker cadence',
    );
  }

  for (const [label, fn] of [
    ['capWindow', () => capWindow('hourly', start, end)],
    ['isDue', () => isDue('hourly', null, now)],
    [
      'advanceCompletionMarker',
      () => advanceCompletionMarker({ cadence: 'hourly', period: { end, uncovered: null } }),
    ],
  ]) {
    assert.throws(
      fn,
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        assert.match(String(error.message), /hourly/, `${label}: a short invalid cadence is named`);
        return true;
      },
    );
  }
});

test('over-limit cadence and period values are bounded with a length placeholder (ADV20-1)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(200)}`;
  assert.throws(
    () => advanceCompletionMarker({ cadence: long, period: '2026-12' }),
    (error) => {
      assert.ok(error instanceof TypeError, 'long cadence throws a TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, `message bounded (${message.length})`);
      assert.ok(!message.includes(canary), 'canary absent');
      assert.ok(!/A{64}/.test(message), 'no long payload run');
      assert.ok(message.includes(`[value of ${long.length} chars]`), `length placeholder (${message})`);
      return true;
    },
  );
});
