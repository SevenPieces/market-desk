/**
 * inc1 / T-06a (R-049, R-074, R-075) — durable contract for
 * `scripts/lib/state.mjs`, the durable local record store and its run lock
 * (design NFR-11, NFR-12, NFR-13, 9.5, 9.10, A.8).
 *
 * CONTRACT (named exports, plain functions, no classes; every write is inside
 * the records directory the caller passes, and every test below uses a temp dir
 * under `os.tmpdir()`).
 *   RECORDS_DIR_ENV : 'MARKET_DESK_RECORDS_DIR'
 *   resolveRecordsDir({ env = process.env, homedir = os.homedir() }) -> string
 *     - env override wins (resolved absolute); otherwise `<homedir>/.market-desk`.
 *       It never derives the records path from the skill install directory or
 *       from the current working directory, so replacing the skill files finds
 *       the same records.
 *   openDesk({ recordsDir, env, homedir }) -> {
 *       recordsDir, paths: { records, archive, markers, lock, runState },
 *       created }
 *     - creates the records root once and returns `created: false` on later
 *       opens; a second desk never creates a second archive. `runState` is the
 *       file, inside the records directory, that holds the persisted last-run
 *       state per cadence.
 *   acquireLock({ desk, owner, now }) -> {
 *       acquired: true, owner, lockPath } | { acquired: false, reason }
 *   releaseLock({ desk }) -> { released: true } | { released: false, reason }
 *   beginRun({ desk, cadence, owner, now }) -> {
 *       acquired: true, run, lock } | { acquired: false, reason }
 *     - a second record-modifying run while one is active is refused (or
 *       deferred) with no interleaved write. When the persisted state for the
 *       cadence is a failed run, the returned run carries
 *       retryingFailedRun: true and resumeFrom set to that failure point;
 *       otherwise retryingFailedRun is false and resumeFrom is null.
 *   finishRun({ desk, run, period }) -> {
 *       completed: true, marker, uncovered }
 *     - advances the completion marker to `period.end` and releases the lock.
 *   abortRun({ desk, run }) -> { aborted: true }
 *     - an interrupted run leaves the completion marker unmoved and earlier
 *       records intact; it only releases the lock.
 *   failRun({ desk, run, reason, stoppedAt }) -> {
 *       failed: true, run, cadence, reason, resumeFrom, markerUnmoved: true,
 *       retryAt: 'next_cadence' }
 *     - a run that fails part-way and cannot resume is marked failed in the
 *       persisted run state; the completion marker does not advance and only
 *       the lock is released. `stoppedAt` is the ISO 8601 instant where the run
 *       stopped, and it is the resume point the next run of that cadence starts
 *       from.
 *   readRunState({ desk }) -> {
 *       daily, weekly, monthly, quarterly, yearly }   (null when no run is marked)
 *     - a marked entry is { status: 'failed', runId, cadence, reason,
 *       startedAt, resumeFrom }.
 *   readCompletionMarkers({ desk }) -> {
 *       daily, weekly, monthly, quarterly, yearly }   (null when unset)
 *   writeCompletionMarker({ desk, cadence, marker }) -> { cadence, marker }
 *   writeRecord({ desk, record }) -> { id, path }
 *     - appends one record; `record` is `{ kind, content }`; the id is stable
 *       and unique. Records are append-only.
 *   readRecords({ desk }) -> object[]   (all persisted records)
 *   RETENTION : { indefinite: true, automaticDeletion: false,
 *                 requiresExplicitReaderAction: true }
 *
 * A missing module fails at import (RED).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as STATE from '../scripts/lib/state.mjs';
import { runPeriod } from '../scripts/lib/cadence.mjs';

const NOW = '2026-12-09T12:00:00+08:00';
const NOW2 = '2026-12-09T12:01:00+08:00';

function tempRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-state-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s\/\/[^\n]*/g, '');
}

test('the same records directory is resolved after the skill files are replaced', (t) => {
  const root = tempRoot(t);
  const custom = path.join(root, 'records-root');

  const first = STATE.resolveRecordsDir({
    env: { [STATE.RECORDS_DIR_ENV]: custom },
    homedir: '/home/reader',
    skillRoot: '/opt/skills/market-desk-v1',
  });
  const second = STATE.resolveRecordsDir({
    env: { [STATE.RECORDS_DIR_ENV]: custom },
    homedir: '/home/reader',
    skillRoot: '/opt/skills/market-desk-v2',
  });
  assert.equal(first, path.resolve(custom));
  assert.equal(second, first, 'skill replacement does not move the records directory');

  const fallback = STATE.resolveRecordsDir({ env: {}, homedir: '/home/reader' });
  assert.equal(fallback, path.join('/home/reader', '.market-desk'));
});

test('opening the desk twice creates no second archive', (t) => {
  const root = tempRoot(t);
  const recordsDir = path.join(root, 'desk');

  const first = STATE.openDesk({ recordsDir });
  assert.equal(first.recordsDir, path.resolve(recordsDir));
  assert.equal(first.created, true);
  assert.ok(fs.existsSync(first.paths.records));
  assert.ok(fs.existsSync(first.paths.archive));

  const second = STATE.openDesk({ recordsDir });
  assert.equal(second.created, false);
  assert.equal(second.paths.archive, first.paths.archive);
  assert.equal(second.paths.records, first.paths.records);

  const archiveDirs = fs
    .readdirSync(recordsDir)
    .filter((name) => /^archive/.test(name) && fs.statSync(path.join(recordsDir, name)).isDirectory());
  assert.equal(archiveDirs.length, 1, 'exactly one archive exists');
});

test('a second record-modifying run is refused with no interleaved write', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'lock') });

  const first = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: NOW });
  assert.equal(first.acquired, true);
  assert.ok(first.run, 'a started run is returned');
  assert.ok(fs.existsSync(desk.paths.lock), 'the lock file exists while the run is active');

  const before = STATE.readRecords({ desk }).length;
  const second = STATE.beginRun({ desk, cadence: 'weekly', owner: 'other', now: NOW2 });
  assert.equal(second.acquired, false);
  assert.equal(second.run, undefined);
  assert.match(String(second.reason), /lock|already|active|in progress/i);
  assert.equal(STATE.readRecords({ desk }).length, before, 'the refused run wrote nothing');

  assert.deepEqual(STATE.abortRun({ desk, run: first.run }).aborted, true);
  assert.equal(fs.existsSync(desk.paths.lock), false, 'aborting releases the lock');

  const third = STATE.beginRun({ desk, cadence: 'weekly', owner: 'reader', now: NOW2 });
  assert.equal(third.acquired, true);
  STATE.abortRun({ desk, run: third.run });
});

test('acquireLock / releaseLock expose the same serialization guard', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'lock2') });

  const held = STATE.acquireLock({ desk, owner: 'reader', now: NOW });
  assert.equal(held.acquired, true);
  const refused = STATE.acquireLock({ desk, owner: 'other', now: NOW });
  assert.equal(refused.acquired, false);
  assert.match(String(refused.reason), /lock|already|active/i);

  assert.equal(STATE.releaseLock({ desk }).released, true);
  const again = STATE.acquireLock({ desk, owner: 'reader', now: NOW2 });
  assert.equal(again.acquired, true);
  STATE.releaseLock({ desk });
});

test('an interrupted run leaves the completion marker unmoved and records intact', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'interrupted') });
  const marker = '2026-12-08T12:00:00+08:00';

  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker });
  const earlier = STATE.writeRecord({
    desk,
    record: { kind: 'observation', content: { subject: 'CPI', value: '3.1%' } },
  });

  const run = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: NOW });
  assert.equal(run.acquired, true);
  STATE.writeRecord({
    desk,
    record: { kind: 'observation', content: { subject: 'CPI', value: '3.2%' } },
  });

  // Simulation of an interruption: the run stops without finishRun.
  STATE.abortRun({ desk, run: run.run });

  assert.equal(STATE.readCompletionMarkers({ desk }).daily, marker);
  const records = STATE.readRecords({ desk });
  assert.equal(records.length, 2, 'earlier and newly written records both stand');
  const original = records.find((record) => record.id === earlier.id);
  assert.deepEqual(original.content, { subject: 'CPI', value: '3.1%' }, 'earlier record is unchanged');
});

test('a completing run advances the marker to the covered end', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'complete') });
  const newMarker = '2026-12-09T12:00:00+08:00';

  const run = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: NOW });
  assert.equal(run.acquired, true);
  const done = STATE.finishRun({ desk, run: run.run, period: { end: newMarker, uncovered: null } });

  assert.equal(done.completed, true);
  assert.equal(done.marker, newMarker);
  assert.deepEqual(STATE.readCompletionMarkers({ desk }), {
    daily: newMarker,
    weekly: null,
    monthly: null,
    quarterly: null,
    yearly: null,
  });
  assert.equal(fs.existsSync(desk.paths.lock), false, 'completion releases the lock');
});

test('a run that fails part-way is marked failed and retried from the failure point at the next cadence', (t) => {
  assert.equal(typeof STATE.failRun, 'function', 'failRun marks a failed run in the persisted run state');
  assert.equal(typeof STATE.readRunState, 'function', 'readRunState exposes the persisted run state');

  const root = tempRoot(t);
  const recordsDir = path.join(root, 'failed-run');
  const desk = STATE.openDesk({ recordsDir });
  const marker = '2026-12-08T12:00:00+08:00';
  const stoppedAt = '2026-12-09T12:30:00+08:00';

  assert.ok(desk.paths.runState, 'the desk exposes the persisted run-state path');
  assert.ok(
    desk.paths.runState.startsWith(`${desk.recordsDir}${path.sep}`),
    'the run state lives inside the records directory',
  );

  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker });
  STATE.writeRecord({ desk, record: { kind: 'observation', content: { value: 1 } } });

  const started = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: NOW });
  assert.equal(started.acquired, true);
  assert.equal(started.run.retryingFailedRun, false, 'an ordinary run is not a retry');
  assert.equal(started.run.resumeFrom, null);

  STATE.writeRecord({ desk, record: { kind: 'observation', content: { value: 2 } } });

  // The run fails part-way and cannot resume: the failure point is where it stopped.
  const failed = STATE.failRun({
    desk,
    run: started.run,
    reason: 'market data retrieval failed irrecoverably',
    stoppedAt,
  });

  assert.equal(failed.failed, true);
  assert.equal(failed.run, started.run.id);
  assert.equal(failed.cadence, 'daily');
  assert.equal(failed.resumeFrom, stoppedAt);
  assert.equal(failed.markerUnmoved, true);
  assert.equal(failed.retryAt, 'next_cadence');
  assert.equal(fs.existsSync(desk.paths.lock), false, 'the failed run releases the lock');
  assert.equal(STATE.readCompletionMarkers({ desk }).daily, marker, 'the completion marker does not advance');

  const stateAfterFailure = STATE.readRunState({ desk });
  assert.equal(stateAfterFailure.daily.status, 'failed');
  assert.equal(stateAfterFailure.daily.runId, started.run.id);
  assert.equal(stateAfterFailure.daily.cadence, 'daily');
  assert.equal(stateAfterFailure.daily.reason, 'market data retrieval failed irrecoverably');
  assert.equal(stateAfterFailure.daily.startedAt, NOW);
  assert.equal(stateAfterFailure.daily.resumeFrom, stoppedAt, 'the failure point is the resume point');
  assert.equal(stateAfterFailure.weekly, null, 'other cadences are untouched');
  assert.equal(fs.existsSync(desk.paths.runState), true, 'the failed run state is persisted');

  // The marking survives a fresh desk object: it is persisted, not held in memory.
  const reopened = STATE.openDesk({ recordsDir });
  assert.equal(STATE.readRunState({ desk: reopened }).daily.status, 'failed');
  assert.equal(STATE.readRecords({ desk }).length, 2, 'records written before the failure stand');

  // The next cadence retries: its run starts from the recorded failure point.
  const nextNow = '2026-12-10T12:00:00+08:00';
  const retry = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: nextNow });
  assert.equal(retry.acquired, true);
  assert.equal(retry.run.retryingFailedRun, true);
  assert.equal(retry.run.resumeFrom, stoppedAt);
  const nextPeriod = runPeriod({ cadence: 'daily', now: nextNow, marker: retry.run.resumeFrom });
  assert.equal(
    Date.parse(nextPeriod.start),
    Date.parse(stoppedAt),
    "the next run's period starts from the failure point",
  );
  STATE.abortRun({ desk, run: retry.run });
});

test('retention is indefinite and there is no automatic deletion path', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'retention') });

  assert.deepEqual(
    { ...STATE.RETENTION },
    { indefinite: true, automaticDeletion: false, requiresExplicitReaderAction: true },
  );

  STATE.writeRecord({ desk, record: { kind: 'observation', content: { value: 1 } } });
  STATE.writeRecord({ desk, record: { kind: 'observation', content: { value: 2 } } });
  const before = STATE.readRecords({ desk }).length;

  // Ordinary reads and a run cycle must never sweep records away.
  STATE.openDesk({ recordsDir: desk.recordsDir });
  STATE.readCompletionMarkers({ desk });
  STATE.readRecords({ desk });
  const run = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: NOW });
  STATE.abortRun({ desk, run: run.run });
  assert.equal(STATE.readRecords({ desk }).length, before);

  const forbidden = Object.keys(STATE).filter(
    (name) =>
      typeof STATE[name] === 'function' &&
      /(delete|prune|purge|expire|cleanup|remove|truncate|sweep|gc)/i.test(name),
  );
  assert.deepEqual(forbidden, [], 'no exported deletion path exists');

  const source = fs.readFileSync(new URL('../scripts/lib/state.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(stripComments(source), /\bsetInterval\b|\bsetTimeout\b|\bsetImmediate\b|\bcron\b/);
});
