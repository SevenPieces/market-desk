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
 *       recordsDir, paths: { records, archive, markers, lock, runState, carryQueue },
 *       created }
 *     - creates the records root once and returns `created: false` on later
 *       opens; a second desk never creates a second archive. `runState` is the
 *       file, inside the records directory, that holds the persisted last-run
 *       state per cadence.
 *   acquireLock({ desk, owner, now, cadence, runId }) -> {
 *       acquired: true, owner, lockPath, token } | { acquired: false, reason }
 *   releaseLock({ desk, run, token, owner }) -> { released: true } | { released: false, reason }
 *     - a lock taken for a run (a runId/token is recorded) is released only by
 *       that run: its token (or the run object carrying it) releases it, while
 *       an owner-only release is refused and the lock stays.
 *     - a lock taken owner-only (no cadence/runId) is released by the same
 *       owner label; a different owner, or an ownerless release, is refused.
 *   beginRun({ desk, cadence, owner, now }) -> {
 *       acquired: true, run, lock } | { acquired: false, reason }
 *     - a second record-modifying run while one is active is refused (or
 *       deferred) with no interleaved write. When the persisted state for the
 *       cadence is a failed run, the returned run carries
 *       retryingFailedRun: true and resumeFrom set to that failure point;
 *       otherwise retryingFailedRun is false and resumeFrom is null.
 *     - a lock whose recorded owner pid is no longer alive is a crashed run:
 *       beginRun recovers it as a failed run for that cadence (with a resume
 *       point), leaves the completion marker unmoved, and acquires the lock
 *       for the new run. A lock held by a live pid is still refused.
 *     - a stale lock whose run already completed (the cadence's completion
 *       marker is at or after the lock's recorded run start) is only cleared:
 *       no failed run is recorded, retryingFailedRun is false and the marker is
 *       untouched.
 *   finishRun({ desk, run, period }) -> {
 *       completed: true, marker, uncovered }
 *     - advances the completion marker to `period.end`, releases the lock, and
 *       persists a cap-reaching run's `uncovered` period as a durable
 *       `gap_record` (state 'open', carrying `cadence` and `uncovered`) that a
 *       later `readRecords` returns. A run with no uncovered period records no
 *       gap.
 *   readCarryQueue({ desk }) -> frozen { items, deferred, updatedAt }
 *     - the persisted daily carry queue (K2, FR-11); a missing file is the
 *       empty state `{ items: [], deferred: 0, updatedAt: null }`; a corrupt or
 *       invalid queue is a StateCorruptionError naming `carry-queue.json`,
 *       never silently reset.
 *   writeCarryQueue({ desk, items, deferred = 0, now }) ->
 *       frozen { items, count, deferred, updatedAt }
 *     - validates at most five plain-object items and a non-negative integer
 *       deferred count, writes `{ updatedAt, items, deferred }` atomically with
 *       `updatedAt` in the declared zone, and refuses to reset a corrupt queue.
 *   finishRun({ desk, run, period, carry }) -> completed result plus `carry`
 *     - the optional `carry` is allowed only for the daily cadence (otherwise a
 *       TypeError), is validated before any state write, and persists the carry
 *       queue with `updatedAt` equal to the declared-zone period end on
 *       completion; omitted `carry` leaves the queue unchanged.
 *   abortRun({ desk, run }) -> { aborted: true }
 *     - an interrupted run leaves the completion marker unmoved and earlier
 *       records intact; it only releases the lock, and only when the run owns it.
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
 *     - a corrupt or unreadable run-state file is a visible error naming
 *       `run-state.json`, never a silent empty state.
 *   readCompletionMarkers({ desk }) -> {
 *       daily, weekly, monthly, quarterly, yearly }   (null when unset)
 *     - a corrupt or invalid completion-markers file is a visible
 *       StateCorruptionError naming `completion-markers.json` and the offending
 *       cadence, never a silent all-null reset and never a raw uncaught
 *       TypeError from the cadence layer. An invalid value is never echoed in
 *       full: at most a bounded prefix (<= 40 characters) may appear.
 *   readUncoveredPeriods({ desk }) -> {
 *       daily, weekly, monthly, quarterly, yearly }   (null when no gap)
 *     - the stated uncovered periods persisted with the completion markers; a
 *       window is `{ start, end }` with both parseable timestamps and
 *       start <= end. A corrupt entry (non-string start/end, unparseable
 *       timestamp, or start > end) throws a StateCorruptionError naming
 *       `completion-markers.json`, never returns the bad value.
 *   writeCompletionMarker({ desk, cadence, marker, uncovered }) -> { cadence, marker }
 *     - refuses to overwrite a corrupt markers file; corruption is surfaced,
 *       not silently reset to empty. A supplied `uncovered` window is
 *       persisted; `null` clears it.
 *   writeRecord({ desk, record }) -> { id, path }
 *     - appends one record; the WHOLE record is persisted (every field it
 *       carries — state, createdAt, the six FR-21 claim fields, nested objects
 *       and arrays), with a generated id when absent and the given id otherwise.
 *       No field is silently dropped. Records are append-only.
 *   readRecords({ desk }) -> object[]   (all persisted records)
 *     - a corrupt record-log line is an error whose message names
 *       `records/records.jsonl` and the 1-based line number, so the failure is
 *       diagnosable from the output. The message never echoes the line's
 *       content (a canary or any record text must not appear in it).
 *     - a line that parses as JSON but is not an object (`null`, a string, an
 *       array, a number) is rejected the same way; valid object lines read.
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
import { spawnSync } from 'node:child_process';

import * as STATE from '../scripts/lib/state.mjs';
import * as PRACTICE from '../scripts/lib/practice.mjs';
import * as MARKET from '../scripts/lib/market.mjs';
import { runPeriod } from '../scripts/lib/cadence.mjs';

const NOW = '2026-12-09T12:00:00+08:00';
const NOW2 = '2026-12-09T12:01:00+08:00';

function tempRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-state-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

/** A pid that is certainly dead: a child that has already exited. */
function deadPid() {
  const child = spawnSync(process.execPath, ['-e', '']);
  assert.ok(child.pid > 0, 'a throwaway child process was started and exited');
  return child.pid;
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

  assert.equal(STATE.releaseLock({ desk, owner: 'reader' }).released, true);
  const again = STATE.acquireLock({ desk, owner: 'reader', now: NOW2 });
  assert.equal(again.acquired, true);
  STATE.releaseLock({ desk, owner: 'reader' });
});

test('releaseLock releases only the lock its owner holds', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'lock-owner') });

  const held = STATE.acquireLock({ desk, owner: 'reader', now: NOW });
  assert.equal(held.acquired, true);

  const foreign = STATE.releaseLock({ desk, owner: 'other' });
  assert.equal(foreign.released, false, "a different owner's release is refused");
  assert.ok(fs.existsSync(desk.paths.lock), "a different owner's release leaves the lock in place");

  const anonymous = STATE.releaseLock({ desk });
  assert.equal(anonymous.released, false, 'a release with no owner is refused');
  assert.ok(fs.existsSync(desk.paths.lock), 'an ownerless release leaves the lock in place');

  const own = STATE.releaseLock({ desk, owner: 'reader' });
  assert.equal(own.released, true);
  assert.equal(fs.existsSync(desk.paths.lock), false);

  assert.deepEqual(STATE.releaseLock({ desk, owner: 'reader' }).released, false);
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
  const nextPeriod = runPeriod({
    cadence: 'daily',
    now: nextNow,
    marker,
    resumeFrom: retry.run.resumeFrom,
  });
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

test('a claim record round-trips writeRecord -> readRecords with state, createdAt and the six FR-21 fields', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'claim-round-trip') });

  const base = {
    settlingSource: { name: 'BLS', consultable: true },
    resolutionTime: '2026-12-20T00:00:00+08:00',
    confidence: 0.7,
    reasoning: 'Shelter inflation transmits through asset prices and keeps CPI above 3%.',
    falsifier: 'A print below 3% shows the channel absent.',
    now: NOW,
  };
  const active = PRACTICE.assessClaim({
    ...base,
    id: 'claim-active',
    proposition: 'CPI above 3% in December',
  }).claim;
  const settled = PRACTICE.settleClaim({
    claim: PRACTICE.assessClaim({
      ...base,
      id: 'claim-settled',
      proposition: 'Payrolls below 150,000 in December',
    }).claim,
    now: '2026-12-21T00:00:00+08:00',
    reading: { status: 'published', outcome: true, value: '3.1' },
  }).claim;
  assert.equal(active.state, 'active');
  assert.equal(settled.state, 'settled');

  STATE.writeRecord({ desk, record: active });
  STATE.writeRecord({ desk, record: settled });

  const stored = STATE.readRecords({ desk });
  const byId = new Map(stored.map((record) => [record.id, record]));
  for (const original of [active, settled]) {
    const persisted = byId.get(original.id);
    assert.ok(persisted, `${original.id} is persisted`);
    assert.deepEqual(persisted, { ...original }, `${original.id} round-trips every field`);
    for (const field of PRACTICE.CLAIM_FIELDS) {
      assert.deepEqual(persisted[field], original[field], `${original.id}.${field} is kept`);
    }
    assert.equal(persisted.state, original.state, `${original.id}.state is kept`);
    assert.equal(persisted.createdAt, NOW, `${original.id}.createdAt is kept`);
  }

  // The fields are on disk, not reconstructed by the reader.
  const raw = fs.readFileSync(path.join(desk.paths.records, 'records.jsonl'), 'utf8');
  assert.match(raw, /"state":"active"/);
  assert.match(raw, /"createdAt":"2026-12-09T12:00:00\+08:00"/);
});

test('writeRecord persists every record field, not a hand-picked subset', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'record-fields') });

  const record = {
    id: 'obs-1',
    kind: 'observation',
    state: 'read',
    createdAt: NOW,
    content: { subject: 'CPI', value: '3.1%' },
    tags: ['macro'],
    nested: { links: [1, 2] },
    count: 3,
  };
  STATE.writeRecord({ desk, record });
  const [stored] = STATE.readRecords({ desk });
  assert.deepEqual(stored, { ...record });

  // A record with no supplied id gets a generated id that is itself persisted.
  const anonymous = STATE.writeRecord({
    desk,
    record: { kind: 'event', state: 'recorded', content: { name: 'budget' } },
  });
  const found = STATE.readRecords({ desk }).find((entry) => entry.id === anonymous.id);
  assert.ok(found, 'the generated id is persisted on the record');
  assert.equal(found.kind, 'event');
  assert.deepEqual(found.content, { name: 'budget' });
});

test('a lock left by a crashed process is recovered as a failed run and the retry acquires', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'crash-recovery') });
  const marker = '2026-12-08T00:00:00+08:00';

  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker });
  STATE.writeRecord({ desk, record: { kind: 'observation', state: 'read', content: { subject: 'CPI' } } });

  // The crashed run begins and takes the lock at NOW, then writes a partial stage.
  const crashed = STATE.beginRun({ desk, cadence: 'daily', owner: 'crashed', now: NOW });
  assert.equal(crashed.acquired, true);
  const lock = JSON.parse(fs.readFileSync(desk.paths.lock, 'utf8'));
  assert.equal(lock.pid, process.pid);
  STATE.writeRecord({ desk, record: { kind: 'observation', state: 'unread', content: { subject: 'Payrolls' } } });

  // SIGKILL emulation: the lock survives but its recorded owner pid is dead.
  fs.writeFileSync(desk.paths.lock, `${JSON.stringify({ ...lock, pid: deadPid() })}\n`, 'utf8');

  const nextNow = '2026-12-10T12:00:00+08:00';
  const retry = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: nextNow });
  assert.equal(retry.acquired, true, 'the stale lock is recovered and the retry acquires');
  assert.equal(retry.run.retryingFailedRun, true, 'the crashed run is marked failed');
  assert.ok(retry.run.resumeFrom, 'the crashed run has a resume point');
  const resumeMs = Date.parse(retry.run.resumeFrom);
  assert.ok(!Number.isNaN(resumeMs), 'the resume point is a parseable instant');
  assert.ok(
    resumeMs >= Date.parse(NOW) && resumeMs <= Date.parse(nextNow),
    'the resume point lies between the crashed run start and the retry',
  );

  assert.equal(STATE.readCompletionMarkers({ desk }).daily, marker, 'the completion marker is unmoved');
  const failed = STATE.readRunState({ desk });
  assert.equal(failed.daily.status, 'failed');
  assert.equal(failed.daily.cadence, 'daily');
  assert.equal(failed.daily.resumeFrom, retry.run.resumeFrom);
  assert.ok(
    typeof failed.daily.reason === 'string' && failed.daily.reason.length > 0,
    'the crashed run records a reason',
  );
  assert.equal(failed.weekly, null, 'other cadences are untouched');
  assert.equal(STATE.readRecords({ desk }).length, 2, 'records written before the crash stand');

  const recoveredLock = JSON.parse(fs.readFileSync(desk.paths.lock, 'utf8'));
  assert.equal(recoveredLock.owner, 'reader', 'the recovered lock belongs to the new run');
  assert.equal(recoveredLock.pid, process.pid);

  // The retry does not re-cover stages before the crash point.
  const period = runPeriod({ cadence: 'daily', now: nextNow, marker, resumeFrom: retry.run.resumeFrom });
  assert.equal(Date.parse(period.start), resumeMs, 'the retry starts at resumeFrom');
  STATE.abortRun({ desk, run: retry.run });
});

test('a lock held by a live process is still refused and marks no failed run', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'live-lock') });

  const held = STATE.acquireLock({ desk, owner: 'live-run', now: NOW });
  assert.equal(held.acquired, true);

  const refused = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: NOW2 });
  assert.equal(refused.acquired, false, 'a live owner still holds the lock');
  assert.equal(refused.run, undefined);
  assert.match(String(refused.reason), /lock|held|active/i);
  assert.deepEqual(STATE.readRunState({ desk }), {
    daily: null,
    weekly: null,
    monthly: null,
    quarterly: null,
    yearly: null,
  });
  assert.ok(fs.existsSync(desk.paths.lock), 'the live lock is left in place');
});

test("a foreign run's abort does not release the lock", (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'foreign-abort') });

  const held = STATE.acquireLock({ desk, owner: 'reader', now: NOW });
  assert.equal(held.acquired, true);
  STATE.abortRun({ desk, run: { id: 'run-foreign', cadence: 'daily', owner: 'other', startedAt: NOW } });
  assert.ok(fs.existsSync(desk.paths.lock), "a foreign run's abort leaves the holder's lock");
  assert.equal(STATE.releaseLock({ desk, owner: 'reader' }).released, true);
});

test('corrupt persisted state is a visible error naming the file, not a silent empty read', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'corrupt-state') });

  fs.writeFileSync(desk.paths.markers, '{not json', 'utf8');
  assert.throws(
    () => STATE.readCompletionMarkers({ desk }),
    /completion-markers\.json/i,
    'a corrupt markers file is surfaced with its path, never read as all-null',
  );
  assert.throws(
    () => STATE.writeCompletionMarker({ desk, cadence: 'daily', marker: NOW }),
    /completion-markers\.json/i,
    'a write does not silently reset a corrupt markers file',
  );

  fs.writeFileSync(desk.paths.runState, '{not json', 'utf8');
  assert.throws(
    () => STATE.readRunState({ desk }),
    /run-state\.json/i,
    'a corrupt run-state file is surfaced with its path, never read as an empty state',
  );
});

test('an invalid persisted marker value is surfaced with the file, not a silent null', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'invalid-marker') });
  fs.writeFileSync(desk.paths.markers, `${JSON.stringify({ daily: 'not-a-timestamp' })}\n`, 'utf8');

  let surfaced = null;
  try {
    STATE.readCompletionMarkers({ desk });
  } catch (error) {
    surfaced = error;
  }
  assert.ok(surfaced, 'an invalid marker value is surfaced, not read as null');
  assert.match(String(surfaced.message), /completion-markers\.json/i, 'the error names the file');
  assert.match(String(surfaced.message), /daily|not-a-timestamp/i, 'the error names the offending marker');
});

test('a corrupt record log read error names records/records.jsonl', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'corrupt-log') });
  fs.writeFileSync(path.join(desk.paths.records, 'records.jsonl'), '{not json\n', 'utf8');

  assert.throws(
    () => STATE.readRecords({ desk }),
    /records[\\/]records\.jsonl/i,
    'the read error names the record-log path',
  );
});

test('a cap-reaching finishRun persists the uncovered period as a durable gap record', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'uncovered') });
  const marker = '2026-12-01T12:00:00+08:00';
  const now = '2026-12-05T12:00:00+08:00';

  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker });
  const run = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now });
  assert.equal(run.acquired, true);
  const period = runPeriod({ cadence: 'daily', now, marker });
  assert.equal(period.capped, true, 'the run reaches the daily catch-up cap');

  const done = STATE.finishRun({ desk, run: run.run, period });
  assert.deepEqual(done.uncovered, period.uncovered, 'finishRun still returns the uncovered period');

  // finishRun's API return keeps the caller's period, while the persisted gap
  // record states the uncovered instants in the declared +08:00 zone (A-21).
  const declaredZone = (value) =>
    new Date(Date.parse(value) + 8 * 60 * 60 * 1000).toISOString().replace(/Z$/, '+08:00');
  const declaredGap = {
    start: declaredZone(period.uncovered.start),
    end: declaredZone(period.uncovered.end),
  };

  const gaps = STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record');
  assert.equal(gaps.length, 1, 'the uncovered period is persisted as one gap record');
  assert.equal(gaps[0].cadence, 'daily');
  assert.equal(gaps[0].state, 'open');
  assert.deepEqual(gaps[0].uncovered, declaredGap);

  // The stated gap survives a fresh open of the same records directory.
  const reopened = STATE.openDesk({ recordsDir: desk.recordsDir });
  const persisted = STATE.readRecords({ desk: reopened }).filter((record) => record.kind === 'gap_record');
  assert.equal(persisted.length, 1, 'the gap survives a later read');
  assert.deepEqual(persisted[0].uncovered, declaredGap);

  // A run with nothing uncovered records no gap.
  const uncapped = STATE.beginRun({ desk, cadence: 'weekly', owner: 'reader', now: NOW2 });
  STATE.finishRun({ desk, run: uncapped.run, period: { end: NOW2, uncovered: null } });
  assert.equal(
    STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record').length,
    1,
    'an uncapped run records no gap',
  );
});

test('a stale lock from a run that already completed is cleared without a failed-run mark', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'completed-crash') });
  const oldMarker = '2026-12-08T09:00:00+08:00';
  const newMarker = '2026-12-09T12:05:00+08:00';

  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker: oldMarker });
  const completed = STATE.beginRun({ desk, cadence: 'daily', owner: 'completed', now: NOW });
  assert.equal(completed.acquired, true);

  // Emulate finishRun's marker advance, then the crash before the lock release.
  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker: newMarker });
  const lock = JSON.parse(fs.readFileSync(desk.paths.lock, 'utf8'));
  fs.writeFileSync(desk.paths.lock, `${JSON.stringify({ ...lock, pid: deadPid() })}\n`, 'utf8');

  const nextNow = '2026-12-10T12:00:00+08:00';
  const retry = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: nextNow });
  assert.equal(retry.acquired, true, 'the completed run lock is cleaned and the next run acquires');
  assert.equal(retry.run.retryingFailedRun, false, 'a completed run is not retried as failed');
  assert.equal(retry.run.resumeFrom, null);

  assert.equal(STATE.readRunState({ desk }).daily, null, 'no failed run is recorded');
  assert.equal(STATE.readCompletionMarkers({ desk }).daily, newMarker, 'the advanced marker is untouched');

  const freshLock = JSON.parse(fs.readFileSync(desk.paths.lock, 'utf8'));
  assert.equal(freshLock.owner, 'reader', 'the completed run lock was replaced by the new run');
  STATE.abortRun({ desk, run: retry.run });
});

test('a run-held lock is released only by its token, never by the owner label alone', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'token-ownership') });

  // Owner-only acquisition: the same owner label releases it.
  const ownerOnly = STATE.acquireLock({ desk, owner: 'reader', now: NOW });
  assert.equal(ownerOnly.acquired, true);
  assert.equal(STATE.releaseLock({ desk, owner: 'reader' }).released, true);
  assert.equal(fs.existsSync(desk.paths.lock), false);

  // Run-held acquisition: the owner label is not proof.
  const runLock = STATE.acquireLock({
    desk,
    owner: 'market-desk',
    now: NOW,
    cadence: 'daily',
    runId: 'run-A',
  });
  assert.equal(runLock.acquired, true);
  assert.ok(runLock.token, 'a run-held lock carries its token');

  assert.equal(
    STATE.releaseLock({ desk, owner: 'market-desk' }).released,
    false,
    'an owner-only release cannot release a run-held lock',
  );
  assert.ok(fs.existsSync(desk.paths.lock), 'the run-held lock stays');

  assert.equal(
    STATE.releaseLock({ desk, run: { id: 'run-B', owner: 'market-desk' } }).released,
    false,
    "another run's id cannot release it",
  );
  assert.ok(fs.existsSync(desk.paths.lock), 'a foreign run id leaves the lock');

  assert.equal(STATE.releaseLock({ desk, token: runLock.token }).released, true, 'the owning token releases');
  assert.equal(fs.existsSync(desk.paths.lock), false);

  // A begun run carries its token and can release its own lock.
  const begun = STATE.beginRun({ desk, cadence: 'weekly', owner: 'reader', now: NOW });
  assert.equal(begun.acquired, true);
  assert.equal(STATE.releaseLock({ desk, run: begun.run }).released, true, 'the owning run releases its lock');
});

test('a corrupt persisted uncovered window is a StateCorruptionError; a valid window round-trips', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'uncovered-validation') });
  const marker = '2026-12-09T12:00:00+08:00';

  const badWindows = [
    { start: 123, end: 'nonsense' },
    { start: 'not-a-timestamp', end: '2026-12-09T00:00:00+08:00' },
    { start: '2026-12-09T00:00:00+08:00', end: '2026-12-01T00:00:00+08:00' },
  ];
  for (const window of badWindows) {
    // The persisted shape is a per-cadence list; a corrupt entry in the list
    // is surfaced. A legacy single-object value is validated the same way.
    for (const persisted of [[window], window]) {
      fs.writeFileSync(
        desk.paths.markers,
        `${JSON.stringify({ daily: marker, uncovered: { daily: persisted } })}\n`,
        'utf8',
      );
      assert.throws(
        () => STATE.readUncoveredPeriods({ desk }),
        (error) => {
          assert.ok(error instanceof STATE.StateCorruptionError, 'a corrupt uncovered window is a StateCorruptionError');
          assert.match(String(error.message), /completion-markers\.json/i, 'the error names the file');
          return true;
        },
      );
    }
  }

  // A valid stated window round-trips as a one-entry list through the write and the read.
  const valid = { start: '2026-11-01T00:00:00+08:00', end: '2026-11-11T12:00:00+08:00' };
  fs.writeFileSync(desk.paths.markers, '{}\n', 'utf8');
  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker, uncovered: valid });
  assert.deepEqual(STATE.readUncoveredPeriods({ desk }).daily, [valid]);
  assert.deepEqual(STATE.readUncoveredPeriods({ desk }).weekly, [], 'an unset cadence is an empty list');
  assert.equal(STATE.readCompletionMarkers({ desk }).daily, marker, 'the markers still read');

  // A legacy single-object value still reads as a one-entry list.
  fs.writeFileSync(
    desk.paths.markers,
    `${JSON.stringify({ daily: marker, uncovered: { daily: valid } })}\n`,
    'utf8',
  );
  assert.deepEqual(STATE.readUncoveredPeriods({ desk }).daily, [valid], 'a legacy single object reads as one entry');
});

test('a non-object JSON line in the record log is rejected with the path and line number', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'non-object-lines') });
  const log = path.join(desk.paths.records, 'records.jsonl');

  STATE.writeRecord({ desk, record: { kind: 'observation', content: { value: 1 } } });
  STATE.writeRecord({ desk, record: { kind: 'event', content: { value: 2 } } });
  assert.equal(STATE.readRecords({ desk }).length, 2, 'valid object lines still read');

  for (const badLine of ['null', '"hello"', '[1,2]', '42']) {
    fs.writeFileSync(log, `{"id":"ok","kind":"observation"}\n${badLine}\n`, 'utf8');
    assert.throws(
      () => STATE.readRecords({ desk }),
      (error) => {
        assert.match(String(error.message), /records[\\/]records\.jsonl/i, 'names the record-log path');
        assert.match(String(error.message), /line\s+2\b/i, 'names the 1-based line number');
        return true;
      },
      `the non-object JSON line ${badLine} is rejected`,
    );
  }
});

test('a corrupt record log is reported without echoing record content (canary)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'canary-log') });
  const log = path.join(desk.paths.records, 'records.jsonl');
  const canary = 'CANARY-SECRET-123';

  // A malformed JSON line containing the canary.
  fs.writeFileSync(log, `{"id":"ok","kind":"observation"}\n{"proposition":"${canary}"\n`, 'utf8');
  let error = null;
  try {
    STATE.readRecords({ desk });
  } catch (caught) {
    error = caught;
  }
  assert.ok(error, 'the malformed line is surfaced');
  assert.match(String(error.message), /records[\\/]records\.jsonl/i);
  assert.match(String(error.message), /line\s+2\b/i);
  assert.doesNotMatch(String(error.message), new RegExp(canary), 'the malformed line content is not echoed');

  // A valid-JSON line that is not an object and whose content is the canary.
  fs.writeFileSync(log, `"${canary}"\n`, 'utf8');
  error = null;
  try {
    STATE.readRecords({ desk });
  } catch (caught) {
    error = caught;
  }
  assert.ok(error, 'the non-object line is surfaced');
  assert.match(String(error.message), /records[\\/]records\.jsonl/i);
  assert.match(String(error.message), /line\s+1\b/i);
  assert.doesNotMatch(String(error.message), new RegExp(canary), 'the non-object line content is not echoed');
});

test('a long invalid completion-marker value is echoed only as a bounded prefix', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'long-invalid-marker') });
  const longValue = `INVALID-${'x'.repeat(60)}`;
  fs.writeFileSync(desk.paths.markers, `${JSON.stringify({ daily: longValue })}\n`, 'utf8');

  let error = null;
  try {
    STATE.readCompletionMarkers({ desk });
  } catch (caught) {
    error = caught;
  }
  assert.ok(error, 'the long invalid marker is surfaced');
  assert.ok(error instanceof STATE.StateCorruptionError, 'StateCorruptionError');
  const message = String(error.message);
  assert.match(message, /completion-markers\.json/i, 'the error names the file');
  assert.match(message, /daily/i, 'the error names the cadence');
  assert.ok(!message.includes(longValue), 'the full value is not echoed');

  let echoedPrefix = 0;
  for (let length = 1; length <= longValue.length; length += 1) {
    if (message.includes(longValue.slice(0, length))) echoedPrefix = length;
  }
  assert.ok(
    echoedPrefix <= 40,
    `at most 40 characters of the bad value are echoed (got ${echoedPrefix})`,
  );
});


test('persisted completion markers and uncovered gap instants use the declared +08:00 zone (A-21)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'declared-zone-gap') });
  const marker = '2026-12-01T12:00:00+08:00';
  const now = '2026-12-05T12:00:00+08:00';

  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker });
  const run = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now });
  assert.equal(run.acquired, true);
  const period = runPeriod({ cadence: 'daily', now, marker });
  assert.equal(period.capped, true);
  STATE.finishRun({ desk, run: run.run, period });

  const rawMarkers = JSON.parse(fs.readFileSync(desk.paths.markers, 'utf8'));
  assert.match(String(rawMarkers.daily), /\+08:00$/, 'the completion marker is declared-zone');

  const gap = STATE.readRecords({ desk }).find((record) => record.kind === 'gap_record');
  assert.ok(gap, 'the uncovered period is persisted as a gap record');
  assert.match(String(gap.createdAt), /\+08:00$/, 'the gap createdAt is declared-zone');
  assert.match(String(gap.uncovered.start), /\+08:00$/, 'the uncovered start is declared-zone');
  assert.match(String(gap.uncovered.end), /\+08:00$/, 'the uncovered end is declared-zone');
});


test('a prior uncovered period survives a later non-capped run alongside the markers (G1)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'gap-survives') });
  const declared = (value) =>
    new Date(Date.parse(value) + 8 * 60 * 60 * 1000).toISOString().replace(/Z$/, '+08:00');
  const periodsOf = (result, cadence) => {
    const value = result?.[cadence];
    if (value === null || value === undefined) return [];
    return Array.isArray(value) ? value : [value];
  };
  const sameWindow = (left, right) =>
    left.start === right.start && left.end === right.end;

  const marker = '2026-12-01T12:00:00+08:00';
  const cappedNow = '2026-12-05T12:00:00+08:00';
  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker });
  const cappedRun = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: cappedNow });
  const cappedPeriod = runPeriod({ cadence: 'daily', now: cappedNow, marker });
  assert.equal(cappedPeriod.capped, true);
  STATE.finishRun({ desk, run: cappedRun.run, period: cappedPeriod });
  const priorWindow = {
    start: declared(cappedPeriod.uncovered.start),
    end: declared(cappedPeriod.uncovered.end),
  };
  assert.ok(
    periodsOf(STATE.readUncoveredPeriods({ desk }), 'daily').some((entry) => sameWindow(entry, priorWindow)),
    'the uncovered period is present right after the capped run',
  );

  // A later non-capped daily run must not clear the prior uncovered period.
  const uncappedNow = '2026-12-05T13:00:00+08:00';
  const uncappedRun = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: uncappedNow });
  STATE.finishRun({ desk, run: uncappedRun.run, period: { end: uncappedNow, uncovered: null } });
  assert.ok(
    periodsOf(STATE.readUncoveredPeriods({ desk }), 'daily').some((entry) => sameWindow(entry, priorWindow)),
    'the prior uncovered period survives the next non-capped run',
  );
  const gapRecords = STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record');
  assert.ok(
    gapRecords.some((record) => sameWindow(record.uncovered, priorWindow)),
    'the gap_record is retained in the record log',
  );

  // A later capped weekly run adds its own entry without clearing the daily one.
  const weeklyMarker = '2026-11-01T12:00:00+08:00';
  STATE.writeCompletionMarker({ desk, cadence: 'weekly', marker: weeklyMarker });
  const weeklyNow = '2026-12-20T12:00:00+08:00';
  const weeklyRun = STATE.beginRun({ desk, cadence: 'weekly', owner: 'reader', now: weeklyNow });
  const weeklyPeriod = runPeriod({ cadence: 'weekly', now: weeklyNow, marker: weeklyMarker });
  assert.equal(weeklyPeriod.capped, true);
  STATE.finishRun({ desk, run: weeklyRun.run, period: weeklyPeriod });
  const afterWeekly = STATE.readUncoveredPeriods({ desk });
  assert.ok(periodsOf(afterWeekly, 'weekly').length > 0, 'the later capped weekly run records its own uncovered entry');
  assert.ok(
    periodsOf(afterWeekly, 'daily').some((entry) => sameWindow(entry, priorWindow)),
    'another cadence does not clear the daily uncovered period',
  );

  // A second capped daily run adds or supersedes only its own entry; the weekly one stays.
  const dailyMarker = STATE.readCompletionMarkers({ desk }).daily;
  const secondNow = '2026-12-12T13:00:00+08:00';
  const secondRun = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: secondNow });
  const secondPeriod = runPeriod({ cadence: 'daily', now: secondNow, marker: dailyMarker });
  assert.equal(secondPeriod.capped, true);
  STATE.finishRun({ desk, run: secondRun.run, period: secondPeriod });
  const afterSecond = STATE.readUncoveredPeriods({ desk });
  const secondWindow = {
    start: declared(secondPeriod.uncovered.start),
    end: declared(secondPeriod.uncovered.end),
  };
  assert.ok(
    periodsOf(afterSecond, 'daily').some((entry) => sameWindow(entry, secondWindow)),
    'the later capped daily run records its own uncovered period',
  );
  assert.ok(
    periodsOf(afterSecond, 'weekly').length > 0,
    'the later capped daily run leaves the unrelated weekly entry in place',
  );
});


test('blocking a started weekly run for missing reader input records a gap and releases the lock (D1)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'block-weekly') });
  const begun = STATE.beginRun({ desk, cadence: 'weekly', owner: 'reader', now: NOW });
  assert.equal(begun.acquired, true, 'the weekly run started and holds the lock');

  const result = STATE.blockCadence({ desk, run: begun.run, cadence: 'weekly', now: NOW2 });
  assert.equal(result.blocked, true);
  assert.equal(result.cadence, 'weekly');
  assert.equal(result.missing, 'reader account');
  assert.equal(result.released, true);
  assert.ok(result.record && typeof result.record.id === 'string', 'the returned block carries the gap record');

  const records = STATE.readRecords({ desk });
  const gap = records.find((record) => record.id === result.record.id);
  assert.ok(gap, 'the gap record is persisted');
  assert.equal(gap.kind, 'gap_record');
  assert.equal(gap.state, 'open');
  assert.equal(gap.cadence, 'weekly');
  assert.equal(gap.gap, 'missing_reader_input');
  assert.equal(gap.missing, 'reader account');

  assert.equal(STATE.readCompletionMarkers({ desk }).weekly, null, 'the weekly completion marker does not advance');
  assert.deepEqual(STATE.readRunState({ desk }).weekly, null, 'no failed run-state entry is written');
  const again = STATE.beginRun({ desk, cadence: 'weekly', owner: 'reader', now: NOW2 });
  assert.equal(again.acquired, true, 'the lock was released so a later beginRun succeeds');
  assert.equal(again.run.retryingFailedRun, false, 'the next run is not a failed-run retry');
  STATE.abortRun({ desk, run: again.run });
});

test('blocking for missing reader input never creates a reader-authored record (D1)', (t) => {
  const root = tempRoot(t);
  for (const { cadence, missing, forbiddenKinds } of [
    { cadence: 'monthly', missing: 'model revision', forbiddenKinds: ['model_revision'] },
    { cadence: 'yearly', missing: 'letter to self', forbiddenKinds: ['framework_version', 'letter'] },
  ]) {
    const desk = STATE.openDesk({ recordsDir: path.join(root, `block-${cadence}`) });
    const begun = STATE.beginRun({ desk, cadence, owner: 'reader', now: NOW });
    const result = STATE.blockCadence({ desk, run: begun.run, cadence, now: NOW2 });
    assert.equal(result.blocked, true);
    assert.equal(result.cadence, cadence);
    assert.equal(result.missing, missing);
    assert.equal(result.released, true);

    const records = STATE.readRecords({ desk });
    const gaps = records.filter((record) => record.kind === 'gap_record');
    assert.equal(gaps.length, 1, `one gap record is written for the ${cadence} cadence`);
    assert.equal(gaps[0].state, 'open');
    assert.equal(gaps[0].cadence, cadence);
    assert.equal(gaps[0].gap, 'missing_reader_input');
    assert.equal(gaps[0].missing, missing);
    for (const kind of forbiddenKinds) {
      assert.equal(
        records.some((record) => record.kind === kind),
        false,
        `no ${kind} record is created for the blocked ${cadence} cadence`,
      );
    }
    assert.equal(STATE.readCompletionMarkers({ desk })[cadence], null, 'the completion marker stays unset');
    assert.equal(STATE.readRunState({ desk })[cadence], null, 'no failed run-state entry is written');
  }

  // A run-less block holds no lock and is refused without writing a gap.
  const deskNull = STATE.openDesk({ recordsDir: path.join(root, 'block-null') });
  assert.throws(
    () => STATE.blockCadence({ desk: deskNull, run: null, cadence: 'monthly', now: NOW }),
    TypeError,
    'a run-less block is refused',
  );
  assert.equal(
    STATE.readRecords({ desk: deskNull }).filter((record) => record.kind === 'gap_record').length,
    0,
    'no gap record is written without a held run',
  );

  // An invalid cadence or a run of another cadence is a TypeError.
  const deskBad = STATE.openDesk({ recordsDir: path.join(root, 'block-invalid') });
  const weekly = STATE.beginRun({ desk: deskBad, cadence: 'weekly', owner: 'reader', now: NOW });
  assert.throws(
    () => STATE.blockCadence({ desk: deskBad, run: weekly.run, cadence: 'daily', now: NOW2 }),
    TypeError,
    'the daily cadence has no reader-written input and is not blockable',
  );
  assert.throws(
    () => STATE.blockCadence({ desk: deskBad, run: weekly.run, cadence: 'monthly', now: NOW2 }),
    TypeError,
    'a run of another cadence cannot be blocked as this cadence',
  );
  assert.throws(
    () => STATE.blockCadence({ desk: deskBad, run: null, cadence: 'daily', now: NOW2 }),
    TypeError,
    'an invalid cadence is refused even without a run',
  );
  STATE.abortRun({ desk: deskBad, run: weekly.run });
});

test('blockCadence bounds its invalid-cadence error message instead of echoing the payload (D1)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'block-long-cadence') });
  const longString = 'x'.repeat(5000);
  const longObject = { toString: () => 'y'.repeat(5000) };

  for (const cadence of [longString, longObject]) {
    assert.throws(
      () => STATE.blockCadence({ desk, run: null, cadence, now: NOW }),
      (error) => {
        assert.ok(error instanceof TypeError, 'an invalid cadence throws a TypeError');
        const message = String(error.message);
        assert.ok(message.length <= 200, `the error message is bounded (saw ${message.length} chars)`);
        assert.ok(!message.includes('x'.repeat(64)), 'the long string payload is not echoed in full');
        assert.ok(!message.includes('y'.repeat(64)), 'the long toString payload is not echoed in full');
        return true;
      },
    );
  }
  assert.equal(
    STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record').length,
    0,
    'an invalid cadence writes no gap record',
  );
});

test('blockCadence refuses a run whose token does not own the lock (ADV3-8)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'block-wrong-token') });
  const begun = STATE.beginRun({ desk, cadence: 'weekly', owner: 'reader', now: NOW });
  assert.equal(begun.acquired, true, 'the weekly run holds the lock');

  const forgedRun = { ...begun.run, token: 'not-the-lock-token' };
  assert.throws(
    () => STATE.blockCadence({ desk, run: forgedRun, cadence: 'weekly', now: NOW2 }),
    TypeError,
    'a run that does not own the lock is refused',
  );
  assert.ok(fs.existsSync(desk.paths.lock), 'the lock file remains held');
  assert.equal(
    STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record').length,
    0,
    'no gap record is written by the forged run',
  );
  const other = STATE.beginRun({ desk, cadence: 'monthly', owner: 'another-owner', now: NOW2 });
  assert.equal(other.acquired, false, 'the still-held lock refuses a fresh beginRun');

  // The real begun run blocks and releases the lock.
  const real = STATE.blockCadence({ desk, run: begun.run, cadence: 'weekly', now: NOW2 });
  assert.equal(real.blocked, true);
  assert.equal(real.released, true);
  assert.equal(
    STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record').length,
    1,
    'the real run writes one open gap',
  );
  assert.equal(fs.existsSync(desk.paths.lock), false, 'the real run releases its lock');
});

test('an item record with pending admission round-trips through writeRecord and readRecords (ADV-10)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'pending-admission') });
  const written = STATE.writeRecord({
    desk,
    record: {
      kind: 'item',
      state: 'explained',
      itemId: 'item-1',
      pendingAdmission: { conceptOrder: 4, at: '2026-12-09T10:00:00+08:00' },
      createdAt: NOW,
    },
  });
  const stored = STATE.readRecords({ desk }).find((record) => record.id === written.id);
  assert.ok(stored, 'the item record is persisted');
  assert.equal(stored.kind, 'item');
  assert.deepEqual(
    stored.pendingAdmission,
    { conceptOrder: 4, at: '2026-12-09T10:00:00+08:00' },
    'pendingAdmission {conceptOrder, at} round-trips',
  );
});

test('blockCadence requires now, writes createdAt and reuses an existing open gap (ADV-11)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'block-created-at') });
  for (const now of [undefined, null, '', 'not-a-time']) {
    assert.throws(
      () => STATE.blockCadence({ desk, run: null, cadence: 'weekly', now }),
      TypeError,
      `now=${JSON.stringify(now)} is refused`,
    );
  }
  assert.equal(
    STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record').length,
    0,
    'no gap record is written without a valid now',
  );

  const begun = STATE.beginRun({ desk, cadence: 'weekly', owner: 'reader', now: NOW });
  const first = STATE.blockCadence({ desk, run: begun.run, cadence: 'weekly', now: NOW });
  assert.equal(first.blocked, true);
  const gaps = () => STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record');
  assert.equal(gaps().length, 1, 'one gap record is written');
  const gap = gaps()[0];
  assert.equal(typeof gap.createdAt, 'string', 'the gap record carries createdAt');
  assert.ok(Number.isFinite(Date.parse(gap.createdAt)), 'createdAt is a valid timestamp');
  assert.equal(Date.parse(gap.createdAt), Date.parse(NOW), 'createdAt is the caller now instant');

  const secondRun = STATE.beginRun({ desk, cadence: 'weekly', owner: 'reader', now: NOW2 });
  const second = STATE.blockCadence({ desk, run: secondRun.run, cadence: 'weekly', now: NOW2 });
  assert.equal(second.blocked, true);
  assert.equal(second.record.id, first.record.id, 'the existing open gap is returned');
  assert.equal(gaps().length, 1, 'no duplicate open gap is written');
  assert.equal(second.released, true, 'the repeat run released its lock');
});

test('finishRun closes the open missing-input gap and a later block records a new one (ADV2-5)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'block-close') });
  const begun = STATE.beginRun({ desk, cadence: 'monthly', owner: 'reader', now: NOW });
  const block = STATE.blockCadence({ desk, run: begun.run, cadence: 'monthly', now: NOW });
  const openId = block.record.id;
  assert.equal(
    STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record').length,
    1,
    'the blocked run records one open gap',
  );

  const completionNow = '2026-12-09T13:00:00+08:00';
  STATE.finishRun({
    desk,
    run: begun.run,
    period: { end: completionNow, uncovered: null },
  });
  const afterFinish = STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record');
  const original = afterFinish.find((record) => record.id === openId);
  assert.equal(original.state, 'open', 'the original open record remains immutable');
  const closed = afterFinish.find((record) => record.closes === openId);
  assert.ok(closed, 'finishRun appends a closed gap record that closes the open gap');
  assert.equal(closed.state, 'closed', 'the appended record is closed');
  assert.equal(closed.closes, openId, 'the closed record names the gap it closes');
  assert.equal(closed.closedBy, 'explanation', 'the closed record names who closed it');
  assert.ok(Number.isFinite(Date.parse(closed.closedAt)), 'the closed record carries closedAt');

  // A later decline after completion creates a new open gap, not the stale one.
  const laterNow = '2026-12-10T13:00:00+08:00';
  const laterRun = STATE.beginRun({ desk, cadence: 'monthly', owner: 'reader', now: laterNow });
  const later = STATE.blockCadence({ desk, run: laterRun.run, cadence: 'monthly', now: laterNow });
  assert.notEqual(later.record.id, openId, 'a later block records a new gap');
  assert.equal(later.record.state, 'open');
  const finalGaps = STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record');
  assert.equal(finalGaps.length, 3, 'the log holds the original open, the closed record and the new open gap');
  assert.ok(finalGaps.some((record) => record.id === openId && record.state === 'open'));
  assert.ok(finalGaps.some((record) => record.closes === openId && record.state === 'closed'));
  assert.ok(finalGaps.some((record) => record.id === later.record.id && record.state === 'open'));
});

test('blockCadence refuses a fabricated run without a held lock and leaves the lock untouched (ADV3-8)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'block-fake') });
  const fakeRun = { cadence: 'weekly', id: 'fake-run', token: 'fake-token' };
  assert.throws(
    () => STATE.blockCadence({ desk, run: fakeRun, cadence: 'weekly', now: NOW }),
    TypeError,
    'a fabricated run without a held lock is refused',
  );
  assert.equal(
    STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record').length,
    0,
    'no gap record is written for a fabricated run',
  );
  assert.equal(fs.existsSync(desk.paths.lock), false, 'no lock appears');

  // With a real held lock, a fabricated token is refused and the lock stays held.
  const begun = STATE.beginRun({ desk, cadence: 'weekly', owner: 'reader', now: NOW });
  assert.throws(
    () => STATE.blockCadence({ desk, run: fakeRun, cadence: 'weekly', now: NOW }),
    TypeError,
    'a fabricated run cannot block while another run holds the lock',
  );
  assert.ok(fs.existsSync(desk.paths.lock), 'the held lock is untouched');
  assert.equal(
    STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record').length,
    0,
    'no gap record is written by the fabricated run',
  );
  const real = STATE.blockCadence({ desk, run: begun.run, cadence: 'weekly', now: NOW });
  assert.equal(real.blocked, true);
  assert.equal(real.released, true);
  assert.equal(fs.existsSync(desk.paths.lock), false, 'the real run releases its lock');
});

test('blockCadence refuses a live lock token replayed under another cadence (ADV4-3)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'block-cross-cadence') });
  const begun = STATE.beginRun({ desk, cadence: 'weekly', owner: 'reader', now: NOW });
  assert.equal(begun.acquired, true);
  const lock = JSON.parse(fs.readFileSync(desk.paths.lock, 'utf8'));
  assert.equal(lock.cadence, 'weekly');
  const replay = { cadence: 'monthly', token: lock.token, id: lock.runId };
  assert.throws(
    () => STATE.blockCadence({ desk, run: replay, cadence: 'monthly', now: NOW2 }),
    TypeError,
    'a live token replayed under another cadence is refused',
  );
  assert.ok(fs.existsSync(desk.paths.lock), 'the live lock is untouched');
  assert.equal(
    STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record').length,
    0,
    'no gap record is written by the cross-cadence replay',
  );
  const real = STATE.blockCadence({ desk, run: begun.run, cadence: 'weekly', now: NOW2 });
  assert.equal(real.blocked, true);
  assert.equal(real.released, true);
  assert.equal(fs.existsSync(desk.paths.lock), false);
});

test('the pendingAdmission helper validates and round-trips the documented item field (ADV4-6)', async (t) => {
  const { pendingAdmission } = await import('../scripts/lib/learning.mjs');
  assert.equal(typeof pendingAdmission, 'function', 'learning exports pendingAdmission');
  const field = pendingAdmission({ conceptOrder: 4, at: '2026-12-09T10:00:00+08:00' });
  assert.equal(Object.isFrozen(field), true, 'the pendingAdmission field is frozen');
  assert.equal(field.conceptOrder, 4);
  assert.equal(field.at, '2026-12-09T10:00:00+08:00');

  for (const bad of [
    { conceptOrder: 0, at: '2026-12-09T10:00:00+08:00' },
    { conceptOrder: 13, at: '2026-12-09T10:00:00+08:00' },
    { conceptOrder: 'x', at: '2026-12-09T10:00:00+08:00' },
    { conceptOrder: 4, at: 'not-a-time' },
    { conceptOrder: 4, at: undefined },
  ]) {
    assert.throws(
      () => pendingAdmission(bad),
      TypeError,
      `pendingAdmission(${JSON.stringify(bad)}) throws a TypeError`,
    );
  }

  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'pending-admission-helper') });
  const written = STATE.writeRecord({
    desk,
    record: { kind: 'item', state: 'explained', itemId: 'item-1', pendingAdmission: field, createdAt: NOW },
  });
  const stored = STATE.readRecords({ desk }).find((record) => record.id === written.id);
  assert.ok(stored, 'the item record is persisted');
  assert.deepEqual(stored.pendingAdmission, { conceptOrder: 4, at: '2026-12-09T10:00:00+08:00' });
  assert.equal(stored.pendingAdmission, field, 'the frozen pendingAdmission field round-trips');
});

test('blockCadence refuses a hostile cadence object with a bounded safe error (ADV20-2)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(200)}`;
  const hostile = {
    toJSON() {
      throw new Error(long);
    },
  };
  assert.throws(
    () => STATE.blockCadence({ desk: null, run: null, cadence: hostile, now: NOW }),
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

test('state completion, lock, run and record functions are exception-safe with hostile objects (ADV20-2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'hostile') });
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const hostile = {
    toString() {
      throw new Error(long);
    },
    toJSON() {
      throw new Error(long);
    },
  };
  const hostileContent = {};
  Object.defineProperty(hostileContent, 'proposition', {
    enumerable: true,
    get() {
      throw new Error(long);
    },
  });
  const assertSafe = (label, fn) => {
    let result;
    let error = null;
    try {
      result = fn();
    } catch (caught) {
      error = caught;
    }
    if (error !== null) {
      const message = String(error.message);
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent from error`);
      assert.ok(!/A{64}/.test(message), `${label}: no 64-char run in error`);
      return;
    }
    let text = '';
    try {
      text = JSON.stringify(result) ?? '';
    } catch {
      text = String(result?.reason ?? result?.message ?? '');
    }
    assert.ok(!text.includes(canary), `${label}: canary absent from result`);
    assert.ok(!/A{64}/.test(text), `${label}: no 64-char run in result`);
  };

  assertSafe('blockCadence hostile cadence', () => STATE.blockCadence({ desk, cadence: hostile, now: NOW }));
  assertSafe('writeCompletionMarker hostile cadence', () =>
    STATE.writeCompletionMarker({ desk, cadence: hostile, marker: NOW, uncovered: null }),
  );
  assertSafe('writeCompletionMarker hostile marker', () =>
    STATE.writeCompletionMarker({ desk, cadence: 'daily', marker: hostile, uncovered: null }),
  );
  assertSafe('writeCompletionMarker hostile uncovered', () =>
    STATE.writeCompletionMarker({ desk, cadence: 'daily', marker: NOW, uncovered: { start: hostile, end: hostile } }),
  );
  assertSafe('writeRecord hostile content getter', () =>
    STATE.writeRecord({ desk, record: { id: 'r-hostile', kind: 'claim', state: 'draft', createdAt: NOW, content: hostileContent } }),
  );
  assertSafe('acquireLock hostile cadence', () =>
    STATE.acquireLock({ desk, owner: 'owner-1', now: NOW, cadence: hostile }),
  );
  assertSafe('beginRun hostile cadence', () => STATE.beginRun({ desk, cadence: hostile, owner: 'owner-1', now: NOW }));

  const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-1', now: NOW });
  const run = begun.run ?? begun;
  assertSafe('failRun hostile run.cadence', () =>
    STATE.failRun({ desk, run: { ...run, cadence: hostile }, reason: hostile, stoppedAt: NOW }),
  );
  const begun2 = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-2', now: NOW2 });
  const run2 = begun2.run ?? begun2;
  assertSafe('finishRun hostile run.cadence', () =>
    STATE.finishRun({ desk, run: { ...run2, cadence: hostile }, period: { start: NOW, end: NOW2 } }),
  );
});

test('finishRun period getters and abortRun run.id getter are exception-safe (ADV20-2 remaining)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'hostile-period') });
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const assertSafe = (label, fn) => {
    let error = null;
    let result;
    try {
      result = fn();
    } catch (caught) {
      error = caught;
    }
    if (error !== null) {
      const message = String(error.message);
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent from error`);
      assert.ok(!/A{64}/.test(message), `${label}: no 64-char run in error`);
      return;
    }
    let text = '';
    try { text = JSON.stringify(result) ?? ''; } catch { text = ''; }
    assert.ok(!text.includes(canary), `${label}: canary absent from result`);
    assert.ok(!/A{64}/.test(text), `${label}: no 64-char run in result`);
  };
  const getterObject = (name) => {
    const object = { start: NOW, end: NOW2 };
    Object.defineProperty(object, name, {
      enumerable: true,
      get() {
        throw new Error(long);
      },
    });
    return object;
  };

  const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-1', now: NOW });
  const run = begun.run ?? begun;
  assertSafe('finishRun hostile period.end getter', () =>
    STATE.finishRun({ desk, run, period: getterObject('end') }),
  );
  const begun2 = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-2', now: NOW2 });
  const run2 = begun2.run ?? begun2;
  assertSafe('finishRun hostile period.uncovered getter', () =>
    STATE.finishRun({
      desk,
      run: run2,
      period: { start: NOW, end: NOW2, uncovered: getterObject('end') },
    }),
  );
  const begun3 = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-3', now: NOW2 });
  const run3 = begun3.run ?? begun3;
  const runWithGetter = { ...run3 };
  Object.defineProperty(runWithGetter, 'id', {
    enumerable: true,
    get() {
      throw new Error(long);
    },
  });
  assertSafe('abortRun hostile run.id getter', () => STATE.abortRun({ desk, run: runWithGetter }));
});

test('finishRun refuses a null/undefined/omitted period and abortRun a missing run, leaving markers and lock intact (NEW-1)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'null-period') });
  const marker = '2026-12-16T10:00:00+08:00';
  const now = '2026-12-16T12:00:00+08:00';
  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker, uncovered: null });
  const markersBefore = fs.readFileSync(desk.paths.markers, 'utf8');
  const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-1', now });
  const run = begun.run ?? begun;
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };

  for (const [label, args] of [
    ['null', { period: null }],
    ['undefined', { period: undefined }],
    ['omitted', {}],
  ]) {
    boundedType(`finishRun period ${label}`, () => STATE.finishRun({ desk, run, ...args }));
    assert.equal(STATE.readCompletionMarkers({ desk }).daily, marker, `daily marker intact after ${label} period`);
    assert.equal(fs.readFileSync(desk.paths.markers, 'utf8'), markersBefore, `markers file unchanged after ${label} period`);
    const competing = STATE.acquireLock({ desk, owner: 'owner-competing', now, cadence: 'daily' });
    assert.equal(competing.acquired, false, `lock still held after ${label} period`);
  }

  for (const [label, badRun] of [
    ['null', null],
    ['undefined', undefined],
  ]) {
    boundedType(`abortRun run ${label}`, () => STATE.abortRun({ desk, run: badRun }));
    const competing = STATE.acquireLock({ desk, owner: 'owner-competing', now, cadence: 'daily' });
    assert.equal(competing.acquired, false, `lock not released after abortRun ${label}`);
  }
  void long;

  // Ordinary finishRun and abortRun remain unchanged.
  assert.equal(STATE.abortRun({ desk, run }).aborted, true);
  const begun2 = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-2', now });
  const run2 = begun2.run ?? begun2;
  const finished = STATE.finishRun({ desk, run: run2, period: { start: marker, end: now } });
  assert.equal(finished.completed, true);
  assert.equal(STATE.readCompletionMarkers({ desk }).daily, now);
});

test('finishRun and writeCompletionMarker reject malformed periods and markers with bounded errors, leaving state intact (ADV21-1)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'malformed-period') });
  const marker = '2026-12-16T10:00:00+08:00';
  const now = '2026-12-16T12:00:00+08:00';
  const now2 = '2026-12-16T13:00:00+08:00';
  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker, uncovered: null });
  const markersBefore = fs.readFileSync(desk.paths.markers, 'utf8');
  const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-1', now });
  const run = begun.run ?? begun;
  const canary = 'CANARY-SECRET-123';
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no 64-char run`);
      return true;
    });
  };

  for (const [label, period] of [
    ['empty period', {}],
    ['bad end timestamp', { start: now, end: 'not-a-timestamp' }],
    ['bad uncovered timestamps', { end: now, uncovered: { start: 'bad-start', end: 'bad-end' } }],
    ['reversed uncovered', { start: marker, end: now, uncovered: { start: now2, end: now } }],
  ]) {
    boundedType(`finishRun ${label}`, () => STATE.finishRun({ desk, run, period }));
    assert.equal(STATE.readCompletionMarkers({ desk }).daily, marker, `prior marker intact after ${label}`);
    assert.equal(fs.readFileSync(desk.paths.markers, 'utf8'), markersBefore, `markers file unchanged after ${label}`);
    assert.equal(
      STATE.acquireLock({ desk, owner: 'competing', now, cadence: 'daily' }).acquired,
      false,
      `lock still held after ${label}`,
    );
  }

  for (const [label, markerValue, uncovered] of [
    ['bad marker', 'not-a-timestamp', null],
    ['bad uncovered', now2, { start: 'bad-start', end: 'bad-end' }],
    ['reversed uncovered', now2, { start: now2, end: now }],
  ]) {
    boundedType(`writeCompletionMarker ${label}`, () =>
      STATE.writeCompletionMarker({ desk, cadence: 'daily', marker: markerValue, uncovered }),
    );
    assert.equal(fs.readFileSync(desk.paths.markers, 'utf8'), markersBefore, `markers unchanged after ${label}`);
  }
  void now2;

  // Ordinary operations remain unchanged.
  assert.equal(STATE.abortRun({ desk, run }).aborted, true);
  const begun2 = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-2', now });
  const run2 = begun2.run ?? begun2;
  const finished = STATE.finishRun({ desk, run: run2, period: { start: marker, end: now } });
  assert.equal(finished.completed, true);
  const marked = STATE.writeCompletionMarker({ desk, cadence: 'daily', marker: now2, uncovered: null });
  assert.equal(marked.marker, now2);
});

test('acquireLock and beginRun reject invalid now and invalid non-null cadence without creating a lock (NEW-2)', (t) => {
  const root = tempRoot(t);
  const validNow = '2026-12-09T12:00:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const hostile = {
    toString() { throw new Error(long); },
    toJSON() { throw new Error(long); },
  };
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  let counter = 0;
  const freshDesk = (label) => {
    counter += 1;
    return STATE.openDesk({ recordsDir: path.join(root, `${label}-${counter}`) });
  };

  for (const [label, badNow] of [
    ['undefined', undefined],
    ['null', null],
    ['not-a-timestamp', 'not-a-timestamp'],
    ['long', long],
    ['empty object', {}],
    ['hostile', hostile],
  ]) {
    const desk = freshDesk('acquire');
    boundedType(`acquireLock now ${label}`, () => STATE.acquireLock({ desk, owner: 'owner-1', now: badNow }));
    assert.equal(fs.existsSync(desk.paths.lock), false, `acquireLock now ${label}: lock file not created`);
    const acquired = STATE.acquireLock({ desk, owner: 'owner-2', now: validNow });
    assert.equal(acquired.acquired, true, `acquireLock now ${label}: no lock held by the refusal`);

    const desk2 = freshDesk('begin');
    boundedType(`beginRun now ${label}`, () => STATE.beginRun({ desk: desk2, cadence: 'daily', owner: 'owner-1', now: badNow }));
    assert.equal(fs.existsSync(desk2.paths.lock), false, `beginRun now ${label}: no lock written`);
    assert.equal(fs.existsSync(desk2.paths.runState), false, `beginRun now ${label}: no run-state written`);
    assert.equal(fs.existsSync(desk2.paths.markers), false, `beginRun now ${label}: no markers written`);
    const begun = STATE.beginRun({ desk: desk2, cadence: 'daily', owner: 'owner-2', now: validNow });
    assert.ok(begun.run ?? begun, `beginRun now ${label}: ordinary beginRun still works`);
  }

  for (const [label, badCadence] of [
    ['unknown', 'hourly'],
    ['long', long],
    ['object', {}],
  ]) {
    const desk = freshDesk('cadence');
    boundedType(`acquireLock cadence ${label}`, () =>
      STATE.acquireLock({ desk, owner: 'owner-1', now: validNow, cadence: badCadence }),
    );
    assert.equal(fs.existsSync(desk.paths.lock), false, `acquireLock cadence ${label}: lock file not created`);
  }

  // Ordinary acquireLock remains unchanged.
  const ordinaryDesk = freshDesk('ordinary');
  const acquired = STATE.acquireLock({ desk: ordinaryDesk, owner: 'owner-1', now: validNow, cadence: 'daily' });
  assert.equal(acquired.acquired, true, 'ordinary acquireLock works');
  assert.equal(fs.existsSync(ordinaryDesk.paths.lock), true, 'ordinary acquireLock writes the lock');
});

test('failRun rejects invalid run.startedAt or stoppedAt and leaves run-state unchanged (NEW-2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'failrun-guard') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const hostile = {
    toString() { throw new Error(long); },
    toJSON() { throw new Error(long); },
  };
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-1', now });
  const run = begun.run ?? begun;
  const runStateBefore = fs.existsSync(desk.paths.runState) ? fs.readFileSync(desk.paths.runState, 'utf8') : null;

  for (const [label, bad] of [
    ['not-a-timestamp', 'not-a-timestamp'],
    ['long', long],
    ['hostile', hostile],
  ]) {
    boundedType(`failRun run.startedAt ${label}`, () =>
      STATE.failRun({ desk, run: { ...run, startedAt: bad }, reason: 'boom', stoppedAt: now2 }),
    );
    const stateAfter = fs.existsSync(desk.paths.runState) ? fs.readFileSync(desk.paths.runState, 'utf8') : null;
    assert.equal(stateAfter, runStateBefore, `run-state unchanged after startedAt ${label}`);
    assert.equal(STATE.readRunState({ desk }).daily, null, `no failed entry after startedAt ${label}`);
    assert.equal(
      STATE.acquireLock({ desk, owner: 'competing', now: now2, cadence: 'daily' }).acquired,
      false,
      `lock still held after startedAt ${label}`,
    );

    boundedType(`failRun stoppedAt ${label}`, () =>
      STATE.failRun({ desk, run, reason: 'boom', stoppedAt: bad }),
    );
    const stateAfterStop = fs.existsSync(desk.paths.runState) ? fs.readFileSync(desk.paths.runState, 'utf8') : null;
    assert.equal(stateAfterStop, runStateBefore, `run-state unchanged after stoppedAt ${label}`);
    assert.equal(STATE.readRunState({ desk }).daily, null, `no failed entry after stoppedAt ${label}`);
  }

  // Ordinary failRun remains unchanged.
  const failed = STATE.failRun({ desk, run, reason: 'boom', stoppedAt: now2 });
  assert.equal(failed.failed, true, 'ordinary failRun succeeds');
  assert.equal(STATE.readRunState({ desk }).daily.status, 'failed', 'ordinary failRun records the failed state');
});

test('writeRecord rejects invalid createdAt and nested invalid periods or windows without touching records.jsonl (NEW-2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'record-guard') });
  const now = '2026-12-09T12:00:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const hostile = {
    toString() { throw new Error(long); },
    toJSON() { throw new Error(long); },
  };
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'r-valid', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };

  for (const [label, bad] of [
    ['not-a-timestamp', 'not-a-timestamp'],
    ['long', long],
    ['object', {}],
    ['hostile', hostile],
  ]) {
    boundedType(`writeRecord createdAt ${label}`, () =>
      STATE.writeRecord({ desk, record: { id: `r-${label}`, kind: 'claim', state: 'draft', createdAt: bad, content: { proposition: 'a', reasoning: 'b' } } }),
    );
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after createdAt ${label}`);
  }

  for (const [label, fields] of [
    ['period', { period: { start: 'bad-start', end: 'bad-end' } }],
    ['uncovered', { uncovered: { start: 'bad-start', end: 'bad-end' } }],
    ['window', { window: { start: 'bad-start', end: 'bad-end' } }],
    ['reversed window', { window: { start: '2026-12-10T00:00:00+08:00', end: '2026-12-09T00:00:00+08:00' } }],
  ]) {
    boundedType(`writeRecord ${label}`, () =>
      STATE.writeRecord({ desk, record: { id: `r-${label}`, kind: 'gap_record', state: 'open', createdAt: now, ...fields } }),
    );
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after ${label}`);
  }

  // Ordinary records still append.
  STATE.writeRecord({ desk, record: { id: 'r-valid-2', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'c', reasoning: 'd' } } });
  assert.equal(STATE.readRecords({ desk }).length, 2, 'ordinary records still append');
});

test('finishRun rejects an invalid present period.start but completes when start is absent (NEW-2 optional)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'finish-start') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-1', now });
  const run = begun.run ?? begun;
  assert.throws(
    () => STATE.finishRun({ desk, run, period: { start: 'not-a-timestamp', end: now2 } }),
    (error) => {
      assert.ok(error instanceof TypeError, 'invalid period.start throws TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, 'message bounded');
      assert.ok(!/A{64}/.test(message), 'no long payload run');
      return true;
    },
  );
  const finished = STATE.finishRun({ desk, run, period: { end: now2 } });
  assert.equal(finished.completed, true, 'an absent period.start still completes');
});

test('writeRecord validates settled/disputed/voided/superseded/closed timestamps and pendingAdmission.at (NEW-2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'record-timestamps') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const hostile = {
    toString() { throw new Error(long); },
    toJSON() { throw new Error(long); },
  };
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'base', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };

  const stampFields = ['settledAt', 'disputedAt', 'voidedAt', 'supersededAt', 'closedAt'];
  for (const field of stampFields) {
    for (const [label, bad] of [
      ['not-a-timestamp', 'not-a-timestamp'],
      ['long', long],
      ['hostile', hostile],
    ]) {
      boundedType(`writeRecord ${field} ${label}`, () =>
        STATE.writeRecord({
          desk,
          record: { id: `r-${field}-${label}`, kind: 'claim', state: 'settled', createdAt: now, [field]: bad },
        }),
      );
      assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after ${field} ${label}`);
    }
  }
  for (const [label, bad] of [
    ['not-a-timestamp', 'not-a-timestamp'],
    ['long', long],
    ['hostile', hostile],
  ]) {
    boundedType(`writeRecord pendingAdmission.at ${label}`, () =>
      STATE.writeRecord({
        desk,
        record: {
          id: `r-pending-${label}`,
          kind: 'claim',
          state: 'draft',
          createdAt: now,
          pendingAdmission: { conceptOrder: 1, at: bad },
        },
      }),
    );
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after pendingAdmission.at ${label}`);
  }

  // Valid timestamp fields and valid pendingAdmission still append.
  for (const field of stampFields) {
    STATE.writeRecord({
      desk,
      record: { id: `r-${field}-valid`, kind: 'claim', state: 'settled', createdAt: now, [field]: now2 },
    });
  }
  STATE.writeRecord({
    desk,
    record: {
      id: 'r-pending-valid',
      kind: 'claim',
      state: 'draft',
      createdAt: now,
      pendingAdmission: { conceptOrder: 1, at: now2 },
    },
  });
  assert.equal(STATE.readRecords({ desk }).length, 1 + stampFields.length + 1, 'valid records with timestamps still append');
});

test('stale-lock recovery with a corrupt failed run-state surfaces a bounded error and writes no corrupt state (NEW-2)', (t) => {
  const root = tempRoot(t);
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const marker = '2026-12-08T00:00:00+08:00';
  const nextNow = '2026-12-10T12:00:00+08:00';
  const boundedError = (label, fn) => {
    let error = null;
    let result;
    try {
      result = fn();
    } catch (caught) {
      error = caught;
    }
    if (error !== null) {
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: error bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no 64-char run`);
      assert.match(message, /run-state|startedAt|resumeFrom|daily|corrupt|failed/i, `${label}: names the corruption or field (${message})`);
      return { threw: true, message };
    }
    return { threw: false, result };
  };

  // Corrupt run-state seeded: daily failed with bad startedAt and resumeFrom.
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'stale-corrupt') });
  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker });
  const crashed = STATE.beginRun({ desk, cadence: 'daily', owner: 'crashed', now: NOW });
  assert.equal(crashed.acquired, true);
  const lock = JSON.parse(fs.readFileSync(desk.paths.lock, 'utf8'));
  fs.writeFileSync(desk.paths.lock, `${JSON.stringify({ ...lock, pid: deadPid() })}\n`, 'utf8');
  fs.writeFileSync(
    desk.paths.runState,
    `${JSON.stringify({
      daily: { status: 'failed', runId: 'run-bad', cadence: 'daily', reason: 'x', startedAt: 'not-a-timestamp', resumeFrom: 'also-bad' },
      weekly: null,
      monthly: null,
      quarterly: null,
      yearly: null,
    })}\n`,
    'utf8',
  );
  const runStateBefore = fs.readFileSync(desk.paths.runState, 'utf8');
  const outcome = boundedError('stale-lock corrupt run-state', () =>
    STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: nextNow }),
  );
  if (outcome.threw) {
    assert.equal(fs.readFileSync(desk.paths.runState, 'utf8'), runStateBefore, 'no corrupt run-state rewritten');
    let readError = null;
    try {
      STATE.readRunState({ desk });
    } catch (caught) {
      readError = caught;
    }
    if (readError !== null) {
      const message = String(readError.message);
      assert.ok(message.length <= 300, 'run-state read error bounded');
      assert.ok(!message.includes(canary), 'run-state read error canary absent');
      assert.match(message, /run-state\.json/i, 'run-state read error names the file');
    }
  } else {
    const written = fs.readFileSync(desk.paths.runState, 'utf8');
    assert.ok(!written.includes('not-a-timestamp'), 'no invalid startedAt written');
    assert.ok(!written.includes('also-bad'), 'no invalid resumeFrom written');
  }
  void long;

  // Valid stale-lock recovery still works.
  const desk2 = STATE.openDesk({ recordsDir: path.join(root, 'stale-valid') });
  STATE.writeCompletionMarker({ desk: desk2, cadence: 'daily', marker });
  const crashed2 = STATE.beginRun({ desk: desk2, cadence: 'daily', owner: 'crashed', now: NOW });
  assert.equal(crashed2.acquired, true);
  const lock2 = JSON.parse(fs.readFileSync(desk2.paths.lock, 'utf8'));
  fs.writeFileSync(desk2.paths.lock, `${JSON.stringify({ ...lock2, pid: deadPid() })}\n`, 'utf8');
  const retry = STATE.beginRun({ desk: desk2, cadence: 'daily', owner: 'reader', now: nextNow });
  assert.equal(retry.acquired, true, 'valid stale-lock recovery acquires');
  assert.equal(retry.run.retryingFailedRun, true, 'valid crashed run is marked failed');
  assert.ok(!Number.isNaN(Date.parse(retry.run.resumeFrom)), 'valid recovery resume point parses');
  const failed = STATE.readRunState({ desk: desk2 });
  assert.equal(failed.daily.status, 'failed');
});

test('finishRun rejects a reversed period and failRun a stoppedAt before startedAt (NEW-2 observations)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'reversed') });
  const now = '2026-12-09T12:00:00+08:00';
  const later = '2026-12-09T13:00:00+08:00';
  const earlier = '2026-12-09T11:00:00+08:00';
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-1', now });
  const run = begun.run ?? begun;
  boundedType('finishRun reversed period', () =>
    STATE.finishRun({ desk, run, period: { start: later, end: now } }),
  );
  const stateBefore = fs.existsSync(desk.paths.runState) ? fs.readFileSync(desk.paths.runState, 'utf8') : null;
  boundedType('failRun stoppedAt before startedAt', () =>
    STATE.failRun({ desk, run, reason: 'boom', stoppedAt: earlier }),
  );
  const stateAfter = fs.existsSync(desk.paths.runState) ? fs.readFileSync(desk.paths.runState, 'utf8') : null;
  assert.equal(stateAfter, stateBefore, 'run-state unchanged after reversed failRun');
  assert.equal(STATE.readRunState({ desk }).daily, null, 'no failed entry after reversed failRun');
  assert.equal(
    STATE.acquireLock({ desk, owner: 'competing', now: later, cadence: 'daily' }).acquired,
    false,
    'lock still held after the refusals',
  );

  // Valid order passes.
  assert.equal(
    STATE.failRun({ desk, run, reason: 'boom', stoppedAt: later }).failed,
    true,
    'failRun with stoppedAt after startedAt succeeds',
  );
  const desk2 = STATE.openDesk({ recordsDir: path.join(root, 'ordered') });
  const begun2 = STATE.beginRun({ desk: desk2, cadence: 'daily', owner: 'owner-2', now });
  const run2 = begun2.run ?? begun2;
  assert.equal(
    STATE.finishRun({ desk: desk2, run: run2, period: { start: now, end: later } }).completed,
    true,
    'finishRun with ordered period succeeds',
  );
});

test('writeRecord validates nested schema timestamps and valid nested records still append (NEW-2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'record-nested') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const hostile = {
    toString() { throw new Error(long); },
    toJSON() { throw new Error(long); },
  };
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'base', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const recordFor = (field, bad) => {
    const base = { id: `r-${field}`, kind: 'claim', state: 'settled', createdAt: now };
    if (field === 'settlement.settledAt') return { ...base, settlement: { settledAt: bad } };
    if (field === 'amendments[].recordedAt') return { ...base, amendments: [{ recordedAt: bad }] };
    if (field === 'amendments[].originalSettlement.settledAt') return { ...base, amendments: [{ originalSettlement: { settledAt: bad } }] };
    if (field === 'model_revision.content.asOf') return { ...base, kind: 'model_revision', state: 'written', content: { asOf: bad, recordedAt: now2 } };
    if (field === 'model_revision.content.recordedAt') return { ...base, kind: 'model_revision', state: 'written', content: { asOf: now2, recordedAt: bad } };
    if (field === 'content.pendingAdmission.at') return { ...base, content: { pendingAdmission: { conceptOrder: 1, at: bad } } };
    if (field === 'evidence[0].asOf') return { ...base, evidence: [{ asOf: bad }] };
    throw new Error(`unknown field ${field}`);
  };
  for (const field of [
    'settlement.settledAt',
    'amendments[].recordedAt',
    'amendments[].originalSettlement.settledAt',
    'model_revision.content.asOf',
    'model_revision.content.recordedAt',
    'content.pendingAdmission.at',
    'evidence[0].asOf',
  ]) {
    for (const [label, bad] of [
      ['not-a-timestamp', 'not-a-timestamp'],
      ['long', long],
      ['hostile', hostile],
    ]) {
      boundedType(`writeRecord ${field} ${label}`, () => STATE.writeRecord({ desk, record: recordFor(field, bad) }));
      assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after ${field} ${label}`);
    }
  }

  // Valid nested values still append.
  const validRecords = [
    { id: 'r-settlement', kind: 'claim', state: 'settled', createdAt: now, settlement: { settledAt: now2 } },
    { id: 'r-amendment', kind: 'claim', state: 'settled', createdAt: now, amendments: [{ recordedAt: now2, originalSettlement: { settledAt: now2 } }] },
    { id: 'r-revision', kind: 'model_revision', state: 'written', createdAt: now, content: { asOf: now2, recordedAt: now2 } },
    { id: 'r-pending', kind: 'claim', state: 'draft', createdAt: now, content: { pendingAdmission: { conceptOrder: 1, at: now2 } } },
    { id: 'r-evidence', kind: 'claim', state: 'settled', createdAt: now, evidence: [{ asOf: now2 }] },
  ];
  for (const record of validRecords) STATE.writeRecord({ desk, record });
  assert.equal(STATE.readRecords({ desk }).length, 1 + validRecords.length, 'valid nested records still append');
});

test('pendingAdmission requires conceptOrder and at; valid conceptOrder 1..12 appends (NEW-2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'pending-guard') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'base', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  for (const [label, record] of [
    ['top-level missing conceptOrder', { id: 'p1', kind: 'claim', state: 'draft', createdAt: now, pendingAdmission: { at: now2 } }],
    ['top-level undefined conceptOrder', { id: 'p2', kind: 'claim', state: 'draft', createdAt: now, pendingAdmission: { conceptOrder: undefined, at: now2 } }],
    ['content missing conceptOrder', { id: 'p3', kind: 'claim', state: 'draft', createdAt: now, content: { pendingAdmission: { at: now2 } } }],
    ['content undefined conceptOrder', { id: 'p4', kind: 'claim', state: 'draft', createdAt: now, content: { pendingAdmission: { conceptOrder: undefined, at: now2 } } }],
  ]) {
    boundedType(`writeRecord ${label}`, () => STATE.writeRecord({ desk, record }));
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after ${label}`);
  }
  for (const conceptOrder of [1, 12]) {
    STATE.writeRecord({ desk, record: { id: `p-ok-${conceptOrder}`, kind: 'claim', state: 'draft', createdAt: now, content: { pendingAdmission: { conceptOrder, at: now2 } } } });
  }
  assert.equal(STATE.readRecords({ desk }).length, 3, 'valid pendingAdmission records append');
});

test('writeCompletionMarker surfaces corrupt seeded markers/uncovered with a bounded StateCorruptionError and leaves the file untouched (NEW-2)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const marker = '2026-12-08T00:00:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const boundedCorruption = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      assert.equal(error.name, 'StateCorruptionError', `${label}: StateCorruptionError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  for (const [label, seeded] of [
    ['weekly bad marker', { daily: marker, weekly: 'not-a-timestamp', monthly: null, quarterly: null, yearly: null }],
    ['uncovered bad window', { daily: marker, weekly: null, monthly: null, quarterly: null, yearly: null, uncovered: { daily: [{ start: 'bad', end: 'bad' }] } }],
    ['marker long canary', { daily: long, weekly: null, monthly: null, quarterly: null, yearly: null }],
  ]) {
    const desk = STATE.openDesk({ recordsDir: path.join(root, `markers-${label.replace(/\s+/g, '-')}`) });
    fs.writeFileSync(desk.paths.markers, `${JSON.stringify(seeded)}\n`, 'utf8');
    const bytesBefore = fs.readFileSync(desk.paths.markers, 'utf8');
    boundedCorruption(`writeCompletionMarker ${label}`, () =>
      STATE.writeCompletionMarker({ desk, cadence: 'daily', marker: now, uncovered: null }),
    );
    assert.equal(fs.readFileSync(desk.paths.markers, 'utf8'), bytesBefore, `markers file unchanged after ${label}`);
  }
  const validDesk = STATE.openDesk({ recordsDir: path.join(root, 'markers-valid') });
  const written = STATE.writeCompletionMarker({ desk: validDesk, cadence: 'daily', marker: now, uncovered: { start: marker, end: now } });
  assert.equal(written.marker, now, 'valid markers/uncovered write passes');
});

test('readRunState and completed-lock recovery surface corrupt run-state with a bounded StateCorruptionError (NEW-2)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const marker = '2026-12-08T00:00:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const boundedCorruption = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      assert.equal(error.name, 'StateCorruptionError', `${label}: StateCorruptionError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      assert.match(message, /run-state\.json/i, `${label}: names the file`);
      return true;
    });
  };
  for (const [label, bad] of [
    ['startedAt not-a-timestamp', { status: 'failed', runId: 'r1', cadence: 'daily', reason: 'x', startedAt: 'not-a-timestamp', resumeFrom: now }],
    ['resumeFrom long', { status: 'failed', runId: 'r2', cadence: 'daily', reason: 'x', startedAt: now, resumeFrom: long }],
  ]) {
    const desk = STATE.openDesk({ recordsDir: path.join(root, `runstate-${label.replace(/\s+/g, '-')}`) });
    fs.writeFileSync(
      desk.paths.runState,
      `${JSON.stringify({ daily: bad, weekly: null, monthly: null, quarterly: null, yearly: null })}\n`,
      'utf8',
    );
    const bytesBefore = fs.readFileSync(desk.paths.runState, 'utf8');
    boundedCorruption(`readRunState ${label}`, () => STATE.readRunState({ desk }));
    assert.equal(fs.readFileSync(desk.paths.runState, 'utf8'), bytesBefore, `run-state unchanged after readRunState ${label}`);
  }

  // Completed-lock recovery with corrupt prior run-state surfaces the corruption and leaves state untouched.
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'completed-corrupt-state') });
  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker });
  const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'completed', now });
  assert.equal(begun.acquired, true);
  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker: now });
  const lock = JSON.parse(fs.readFileSync(desk.paths.lock, 'utf8'));
  fs.writeFileSync(desk.paths.lock, `${JSON.stringify({ ...lock, pid: deadPid() })}\n`, 'utf8');
  const corruptState = `${JSON.stringify({ daily: { status: 'failed', runId: 'r1', cadence: 'daily', reason: 'x', startedAt: 'not-a-timestamp', resumeFrom: 'also-bad' }, weekly: null, monthly: null, quarterly: null, yearly: null })}\n`;
  fs.writeFileSync(desk.paths.runState, corruptState, 'utf8');
  boundedCorruption('completed-lock recovery corrupt run-state', () =>
    STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: '2026-12-10T12:00:00+08:00' }),
  );
  assert.equal(fs.readFileSync(desk.paths.runState, 'utf8'), corruptState, 'corrupt run-state untouched');
});

test('writeRecord validates evidence shapes and settlement completeness while valid dispute/settlement records append (NEW-2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'evidence-shape') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'base', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };

  for (const [label, fields] of [
    ['array evidence publishedAt', { evidence: [{ publishedAt: 'not-a-timestamp' }] }],
    ['array evidence publicationTime', { evidence: [{ publicationTime: 'not-a-timestamp' }] }],
    ['settlement evidence publishedAt', { settlement: { settledAt: now, evidence: { publishedAt: 'not-a-timestamp' } } }],
    ['evidence object publishedAt long', { evidence: { publishedAt: long } }],
    ['evidence null entry', { evidence: [null] }],
    ['evidence string entry', { evidence: ['text'] }],
    ['evidence array entry', { evidence: [[]] }],
    ['evidence number entry', { evidence: [42] }],
    ['amendments string entry', { amendments: ['text'] }],
    ['amendments null entry', { amendments: [null] }],
    ['settlement without settledAt', { settlement: { source: 'Example Wire' } }],
    ['empty settlement', { settlement: {} }],
  ]) {
    boundedType(`writeRecord ${label}`, () =>
      STATE.writeRecord({
        desk,
        record: { id: `r-${label.replace(/\s+/g, '-')}`, kind: 'claim', state: 'disputed', createdAt: now, ...fields },
      }),
    );
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after ${label}`);
  }

  // Valid dispute-shaped object evidence, valid array evidence, and valid settlements append.
  const valid = [
    {
      id: 'r-dispute-object',
      kind: 'dispute',
      state: 'recorded',
      createdAt: now,
      evidence: { source: 'Example Wire', url: 'https://example.com/a', publishedAt: now, value: 5 },
    },
    {
      id: 'r-evidence-array',
      kind: 'claim',
      state: 'settled',
      createdAt: now,
      evidence: [{ source: 'Example Wire', url: 'https://example.com/b', publishedAt: now, value: 5 }],
    },
    {
      id: 'r-settlement-valid',
      kind: 'claim',
      state: 'settled',
      createdAt: now,
      settlement: { settledAt: now2, source: 'Example Wire' },
    },
    {
      id: 'r-settlement-evidence',
      kind: 'claim',
      state: 'settled',
      createdAt: now,
      settlement: { settledAt: now2, evidence: { source: 'Example Wire', publishedAt: now } },
    },
  ];
  for (const record of valid) STATE.writeRecord({ desk, record });
  assert.equal(STATE.readRecords({ desk }).length, 1 + valid.length, 'valid evidence/settlement records append');
});

test('writeRecord rejects non-plain evidence and settlement values while plain, frozen and JSON records append (NEW-2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'non-plain') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'base', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  class Thing {
    constructor() {
      this.source = 'Example Wire';
    }
  }
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };

  for (const [label, fields] of [
    ['evidence Date', { evidence: new Date(0) }],
    ['evidence [Date]', { evidence: [new Date(0)] }],
    ['amendments [Date]', { amendments: [new Date(0)] }],
    ['evidence Map', { evidence: new Map() }],
    ['evidence class instance', { evidence: new Thing() }],
    ['evidence RegExp', { evidence: /re/ }],
    ['evidence Set', { evidence: new Set() }],
    ['evidence String object', { evidence: new String('x') }], // eslint-disable-line no-new-wrappers
    ['evidence Error', { evidence: new Error('e') }],
    ['evidence Promise', { evidence: Promise.resolve() }],
    ['settlement decorated Date', { settlement: Object.assign(new Date(0), { settledAt: now }) }],
    ['originalSettlement evidence Date', { amendments: [{ originalSettlement: { settledAt: now, evidence: new Date(0) } }] }],
  ]) {
    boundedType(`writeRecord ${label}`, () =>
      STATE.writeRecord({
        desk,
        record: { id: `np-${label.replace(/[^a-z0-9]+/gi, '-')}`, kind: 'claim', state: 'settled', createdAt: now, ...fields },
      }),
    );
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after ${label}`);
  }

  // Plain, frozen and JSON-round-tripped records with plain evidence/settlement still append.
  const plainEvidence = { source: 'Example Wire', url: 'https://example.com/a', publishedAt: now, value: 5 };
  const plainSettlement = { settledAt: now2, source: 'Example Wire' };
  const controls = [
    { id: 'plain-record', kind: 'claim', state: 'settled', createdAt: now, evidence: plainEvidence, settlement: plainSettlement },
    Object.freeze({
      id: 'frozen-record',
      kind: 'claim',
      state: 'settled',
      createdAt: now,
      evidence: Object.freeze({ ...plainEvidence }),
      settlement: Object.freeze({ ...plainSettlement }),
    }),
    JSON.parse(JSON.stringify({ id: 'json-record', kind: 'claim', state: 'settled', createdAt: now, evidence: plainEvidence, settlement: plainSettlement })),
  ];
  for (const record of controls) STATE.writeRecord({ desk, record });
  assert.equal(STATE.readRecords({ desk }).length, 1 + controls.length, 'plain/frozen/JSON records with plain evidence/settlement append');
});

test('non-plain date/class-instance periods, uncovered windows and runs are rejected while plain/frozen/null-proto controls pass (NEW-2)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  class WindowLike {
    constructor() {
      this.start = now;
      this.end = now2;
    }
  }
  const dateWindow = Object.assign(new Date(0), { start: now, end: now2 });
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const plainWindow = { start: now, end: now2 };
  const frozenWindow = Object.freeze({ start: now, end: now2 });
  const nullProtoWindow = Object.assign(Object.create(null), { start: now, end: now2 });

  // writeRecord: non-plain uncovered/window rejected; plain/frozen/null-proto append.
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'non-plain-windows') });
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'base', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  for (const [label, fields] of [
    ['gap uncovered decorated Date', { uncovered: dateWindow }],
    ['gap window class instance', { window: new WindowLike() }],
  ]) {
    boundedType(`writeRecord ${label}`, () =>
      STATE.writeRecord({ desk, record: { id: `np-${label.replace(/\s+/g, '-')}`, kind: 'gap_record', state: 'open', createdAt: now, ...fields } }),
    );
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after ${label}`);
  }
  const controlRecords = [
    { id: 'win-plain', kind: 'gap_record', state: 'open', createdAt: now, uncovered: plainWindow },
    { id: 'win-frozen', kind: 'gap_record', state: 'open', createdAt: now, window: frozenWindow },
    { id: 'win-nullproto', kind: 'gap_record', state: 'open', createdAt: now, uncovered: nullProtoWindow },
  ];
  for (const record of controlRecords) STATE.writeRecord({ desk, record });
  assert.equal(STATE.readRecords({ desk }).length, 1 + controlRecords.length, 'plain/frozen/null-proto windows append');

  // writeCompletionMarker: non-plain uncovered rejected, markers unchanged.
  const deskM = STATE.openDesk({ recordsDir: path.join(root, 'non-plain-marker') });
  STATE.writeCompletionMarker({ desk: deskM, cadence: 'daily', marker: now, uncovered: null });
  const markersBefore = fs.readFileSync(deskM.paths.markers, 'utf8');
  boundedType('writeCompletionMarker decorated Date uncovered', () =>
    STATE.writeCompletionMarker({ desk: deskM, cadence: 'daily', marker: now2, uncovered: dateWindow }),
  );
  assert.equal(fs.readFileSync(deskM.paths.markers, 'utf8'), markersBefore, 'markers unchanged after rejected uncovered');
  boundedType('writeCompletionMarker class-instance uncovered', () =>
    STATE.writeCompletionMarker({ desk: deskM, cadence: 'daily', marker: now2, uncovered: new WindowLike() }),
  );
  assert.equal(fs.readFileSync(deskM.paths.markers, 'utf8'), markersBefore, 'markers unchanged after class-instance uncovered');
  assert.equal(
    STATE.writeCompletionMarker({ desk: deskM, cadence: 'daily', marker: now2, uncovered: frozenWindow }).marker,
    now2,
    'frozen uncovered window passes',
  );

  // finishRun: non-plain nested uncovered and class-instance period rejected; markers/lock intact.
  const deskF = STATE.openDesk({ recordsDir: path.join(root, 'non-plain-period') });
  STATE.writeCompletionMarker({ desk: deskF, cadence: 'daily', marker: now, uncovered: null });
  const markersBeforeF = fs.readFileSync(deskF.paths.markers, 'utf8');
  const begun = STATE.beginRun({ desk: deskF, cadence: 'daily', owner: 'owner-1', now: now2 });
  const run = begun.run ?? begun;
  boundedType('finishRun decorated Date uncovered', () =>
    STATE.finishRun({ desk: deskF, run, period: { start: now, end: now2, uncovered: dateWindow } }),
  );
  assert.equal(fs.readFileSync(deskF.paths.markers, 'utf8'), markersBeforeF, 'markers unchanged after rejected nested uncovered');
  assert.equal(
    STATE.acquireLock({ desk: deskF, owner: 'competing', now: now2, cadence: 'daily' }).acquired,
    false,
    'lock held after rejected nested uncovered finishRun',
  );
  boundedType('finishRun class-instance period', () =>
    STATE.finishRun({ desk: deskF, run, period: new WindowLike() }),
  );
  assert.equal(
    STATE.acquireLock({ desk: deskF, owner: 'competing', now: now2, cadence: 'daily' }).acquired,
    false,
    'lock held after rejected class-instance period',
  );
  const finished = STATE.finishRun({ desk: deskF, run, period: { start: now, end: now2 } });
  assert.equal(finished.completed, true, 'plain period still completes');

  // finishRun controls: frozen and null-proto periods pass.
  for (const [label, period] of [
    ['frozen period', Object.freeze({ start: now, end: now2 })],
    ['null-proto period', Object.assign(Object.create(null), { start: now, end: now2 })],
  ]) {
    const controlDesk = STATE.openDesk({ recordsDir: path.join(root, `period-${label.replace(/\s+/g, '-')}`) });
    STATE.writeCompletionMarker({ desk: controlDesk, cadence: 'daily', marker: now, uncovered: null });
    const controlBegun = STATE.beginRun({ desk: controlDesk, cadence: 'daily', owner: 'owner-c', now: now2 });
    const controlRun = controlBegun.run ?? controlBegun;
    assert.equal(STATE.finishRun({ desk: controlDesk, run: controlRun, period }).completed, true, `${label} passes`);
  }

  // abortRun: class-instance run rejected (lock/state intact); plain/frozen/null-proto runs pass.
  const deskA = STATE.openDesk({ recordsDir: path.join(root, 'non-plain-run') });
  const begunA = STATE.beginRun({ desk: deskA, cadence: 'daily', owner: 'owner-a', now });
  const runA = begunA.run ?? begunA;
  class RunLike {
    constructor(source) {
      Object.assign(this, source);
    }
  }
  boundedType('abortRun class-instance run', () =>
    STATE.abortRun({ desk: deskA, run: new RunLike(runA) }),
  );
  assert.equal(
    STATE.acquireLock({ desk: deskA, owner: 'competing', now, cadence: 'daily' }).acquired,
    false,
    'lock held after rejected class-instance abortRun',
  );
  assert.equal(STATE.abortRun({ desk: deskA, run: { ...runA } }).aborted, true, 'plain run abort passes');
  for (const [label, wrap] of [
    ['frozen run', (runValue) => Object.freeze({ ...runValue })],
    ['null-proto run', (runValue) => Object.assign(Object.create(null), runValue)],
  ]) {
    const controlDesk = STATE.openDesk({ recordsDir: path.join(root, `run-${label.replace(/\s+/g, '-')}`) });
    const controlBegun = STATE.beginRun({ desk: controlDesk, cadence: 'daily', owner: 'owner-r', now });
    const controlRun = controlBegun.run ?? controlBegun;
    assert.equal(STATE.abortRun({ desk: controlDesk, run: wrap(controlRun) }).aborted, true, `${label} abort passes`);
  }
});

test('finishRun/failRun/releaseLock reject class-instance and Date-decorated runs while plain runs and owner-only controls behave as before (NEW-2)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  class RunLike {
    constructor(source) {
      Object.assign(this, source);
    }
  }
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const snapshot = (desk) => ({
    markers: fs.existsSync(desk.paths.markers) ? fs.readFileSync(desk.paths.markers, 'utf8') : null,
    runState: fs.existsSync(desk.paths.runState) ? fs.readFileSync(desk.paths.runState, 'utf8') : null,
    lock: fs.existsSync(desk.paths.lock),
  });
  const assertUnchanged = (label, desk, before) => {
    const after = snapshot(desk);
    assert.equal(after.markers, before.markers, `${label}: markers unchanged`);
    assert.equal(after.runState, before.runState, `${label}: run-state unchanged`);
    assert.equal(after.lock, before.lock, `${label}: lock unchanged`);
  };

  for (const [runLabel, wrap] of [
    ['class instance', (run) => new RunLike(run)],
    ['Date decorated', (run) => Object.assign(new Date(0), run)],
  ]) {
    const desk = STATE.openDesk({ recordsDir: path.join(root, `bad-run-${runLabel.replace(/\s+/g, '-')}`) });
    STATE.writeCompletionMarker({ desk, cadence: 'daily', marker: now, uncovered: null });
    const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-1', now: now2 });
    const run = begun.run ?? begun;
    const before = snapshot(desk);
    const badRun = wrap(run);
    boundedType(`finishRun ${runLabel} run`, () =>
      STATE.finishRun({ desk, run: badRun, period: { start: now, end: now2 } }),
    );
    assertUnchanged(`finishRun ${runLabel} run`, desk, before);
    assert.equal(STATE.acquireLock({ desk, owner: 'competing', now: now2, cadence: 'daily' }).acquired, false, `finishRun ${runLabel}: lock held`);
    boundedType(`failRun ${runLabel} run`, () =>
      STATE.failRun({ desk, run: badRun, reason: 'boom', stoppedAt: now2 }),
    );
    assertUnchanged(`failRun ${runLabel} run`, desk, before);
  }

  // Ordinary plain runs unchanged.
  const deskPlain = STATE.openDesk({ recordsDir: path.join(root, 'plain-run') });
  STATE.writeCompletionMarker({ desk: deskPlain, cadence: 'daily', marker: now, uncovered: null });
  const begunPlain = STATE.beginRun({ desk: deskPlain, cadence: 'daily', owner: 'owner-1', now: now2 });
  const runPlain = begunPlain.run ?? begunPlain;
  assert.equal(STATE.finishRun({ desk: deskPlain, run: runPlain, period: { start: now, end: now2 } }).completed, true, 'plain finishRun passes');
  const deskPlainF = STATE.openDesk({ recordsDir: path.join(root, 'plain-fail') });
  const begunPlainF = STATE.beginRun({ desk: deskPlainF, cadence: 'daily', owner: 'owner-1', now: now2 });
  const runPlainF = begunPlainF.run ?? begunPlainF;
  assert.equal(STATE.failRun({ desk: deskPlainF, run: runPlainF, reason: 'boom', stoppedAt: now2 }).failed, true, 'plain failRun passes');
  void long;

  // releaseLock: class-instance run with matching token rejected, lock retained.
  const deskLock = STATE.openDesk({ recordsDir: path.join(root, 'lock-release') });
  const begunLock = STATE.beginRun({ desk: deskLock, cadence: 'daily', owner: 'owner-1', now: now2 });
  const runLock = begunLock.run ?? begunLock;
  boundedType('releaseLock class-instance run with matching token', () =>
    STATE.releaseLock({ desk: deskLock, run: new RunLike(runLock) }),
  );
  assert.equal(fs.existsSync(deskLock.paths.lock), true, 'lock retained after class-instance releaseLock');
  const ownerOnly = STATE.releaseLock({ desk: deskLock, owner: 'owner-1' });
  assert.equal(ownerOnly.released, false, 'owner-only release is allowed and does not release a run lock');
  assert.doesNotThrow(() => STATE.releaseLock({ desk: deskLock, run: null }), 'null run is allowed');
  assert.equal(fs.existsSync(deskLock.paths.lock), true, 'lock retained after null/owner-only calls');
  const getterRun = {
    id: runLock.id,
    get token() {
      return 'wrong-token';
    },
  };
  const getterResult = STATE.releaseLock({ desk: deskLock, run: getterRun });
  assert.equal(getterResult.released, false, 'a plain getter run with a wrong token still returns released:false');
  assert.equal(fs.existsSync(deskLock.paths.lock), true, 'lock retained after wrong-token getter run');
  assert.equal(STATE.releaseLock({ desk: deskLock, run: { ...runLock } }).released, true, 'plain run with matching token releases');
});

test('failRun and readRunState/recovery reject non-string run ids and stored runId values (NEW-2)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const nextNow = '2026-12-10T12:00:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  class IdLike {
    constructor() {
      this.x = 1;
    }
  }
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const boundedCorruption = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      assert.equal(error.name, 'StateCorruptionError', `${label}: StateCorruptionError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };

  // failRun run.id non-string.
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'bad-run-id') });
  const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-1', now });
  const run = begun.run ?? begun;
  const stateBefore = fs.existsSync(desk.paths.runState) ? fs.readFileSync(desk.paths.runState, 'utf8') : null;
  for (const [label, badId] of [
    ['object', { x: 1 }],
    ['Date', new Date(0)],
    ['number', 42],
    ['class instance', new IdLike()],
  ]) {
    boundedType(`failRun run.id ${label}`, () =>
      STATE.failRun({ desk, run: { ...run, id: badId }, reason: 'boom', stoppedAt: now2 }),
    );
    const stateAfter = fs.existsSync(desk.paths.runState) ? fs.readFileSync(desk.paths.runState, 'utf8') : null;
    assert.equal(stateAfter, stateBefore, `run-state unchanged after failRun run.id ${label}`);
  }
  void long;

  // readRunState stored runId non-string.
  for (const [label, badId] of [
    ['object', { x: 1 }],
    ['number', 42],
  ]) {
    const corruptDesk = STATE.openDesk({ recordsDir: path.join(root, `runstate-id-${label}`) });
    fs.writeFileSync(
      corruptDesk.paths.runState,
      `${JSON.stringify({ daily: { status: 'failed', runId: badId, cadence: 'daily', reason: 'x', startedAt: now, resumeFrom: now2 }, weekly: null, monthly: null, quarterly: null, yearly: null })}\n`,
      'utf8',
    );
    boundedCorruption(`readRunState stored runId ${label}`, () => STATE.readRunState({ desk: corruptDesk }));
  }

  // Completed-lock recovery with prior run-state runId non-string.
  const deskR = STATE.openDesk({ recordsDir: path.join(root, 'recover-bad-runid-state') });
  STATE.writeCompletionMarker({ desk: deskR, cadence: 'daily', marker: now });
  const begunR = STATE.beginRun({ desk: deskR, cadence: 'daily', owner: 'completed', now });
  assert.equal(begunR.acquired, true);
  STATE.writeCompletionMarker({ desk: deskR, cadence: 'daily', marker: now2 });
  const lockR = JSON.parse(fs.readFileSync(deskR.paths.lock, 'utf8'));
  fs.writeFileSync(deskR.paths.lock, `${JSON.stringify({ ...lockR, pid: deadPid() })}\n`, 'utf8');
  const corruptState = `${JSON.stringify({ daily: { status: 'failed', runId: { x: 1 }, cadence: 'daily', reason: 'x', startedAt: now, resumeFrom: now2 }, weekly: null, monthly: null, quarterly: null, yearly: null })}\n`;
  fs.writeFileSync(deskR.paths.runState, corruptState, 'utf8');
  boundedCorruption('recoverStaleLock prior run-state runId non-string', () =>
    STATE.beginRun({ desk: deskR, cadence: 'daily', owner: 'reader', now: nextNow }),
  );
  assert.equal(fs.readFileSync(deskR.paths.runState, 'utf8'), corruptState, 'corrupt run-state untouched');

  // recoverStaleLock with lock runId non-string.
  const deskL = STATE.openDesk({ recordsDir: path.join(root, 'recover-bad-lock-runid') });
  STATE.writeCompletionMarker({ desk: deskL, cadence: 'daily', marker: now });
  const begunL = STATE.beginRun({ desk: deskL, cadence: 'daily', owner: 'crashed', now });
  assert.equal(begunL.acquired, true);
  const lockL = JSON.parse(fs.readFileSync(deskL.paths.lock, 'utf8'));
  const corruptLock = `${JSON.stringify({ ...lockL, pid: deadPid(), runId: { x: 1 } })}\n`;
  fs.writeFileSync(deskL.paths.lock, corruptLock, 'utf8');
  const stateL = fs.existsSync(deskL.paths.runState) ? fs.readFileSync(deskL.paths.runState, 'utf8') : null;
  boundedCorruption('recoverStaleLock lock runId non-string', () =>
    STATE.beginRun({ desk: deskL, cadence: 'daily', owner: 'reader', now: nextNow }),
  );
  assert.equal(fs.readFileSync(deskL.paths.lock, 'utf8'), corruptLock, 'corrupt lock untouched');
  const stateLAfter = fs.existsSync(deskL.paths.runState) ? fs.readFileSync(deskL.paths.runState, 'utf8') : null;
  assert.equal(stateLAfter, stateL, 'run-state untouched after corrupt lock runId');
});

test('acquireLock and beginRun reject invalid owner values without creating a lock (NEW-2)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  class OwnerLike {
    constructor() {
      this.value = 1;
    }
  }
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  let counter = 0;
  for (const [label, badOwner] of [
    ['Date', new Date(0)],
    ['Map', new Map()],
    ['class instance', new OwnerLike()],
    ['object', { x: 1 }],
    ['number', 42],
    ['empty string', ''],
    ['long string', long],
  ]) {
    counter += 1;
    const desk = STATE.openDesk({ recordsDir: path.join(root, `owner-a-${counter}`) });
    boundedType(`acquireLock owner ${label}`, () => STATE.acquireLock({ desk, owner: badOwner, now }));
    assert.equal(fs.existsSync(desk.paths.lock), false, `acquireLock owner ${label}: no lock created`);
    counter += 1;
    const desk2 = STATE.openDesk({ recordsDir: path.join(root, `owner-b-${counter}`) });
    boundedType(`beginRun owner ${label}`, () => STATE.beginRun({ desk: desk2, cadence: 'daily', owner: badOwner, now }));
    assert.equal(fs.existsSync(desk2.paths.lock), false, `beginRun owner ${label}: no lock created`);
  }
  for (const goodOwner of ['reader', 'owner-1']) {
    const desk = STATE.openDesk({ recordsDir: path.join(root, `owner-ok-${goodOwner}`) });
    const acquired = STATE.acquireLock({ desk, owner: goodOwner, now });
    assert.equal(acquired.acquired, true, `acquireLock owner ${goodOwner} works`);
    const desk2 = STATE.openDesk({ recordsDir: path.join(root, `owner-run-${goodOwner}`) });
    const begun = STATE.beginRun({ desk: desk2, cadence: 'daily', owner: goodOwner, now });
    assert.ok(begun.run ?? begun, `beginRun owner ${goodOwner} works`);
  }
});

test('failRun surfaces corrupt stored other-cadence run-state entries with a bounded StateCorruptionError (NEW-2)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const boundedCorruption = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      assert.equal(error.name, 'StateCorruptionError', `${label}: StateCorruptionError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      assert.match(message, /run-state\.json/i, `${label}: names run-state.json (${message})`);
      return true;
    });
  };
  const baseRun = { status: 'failed', runId: 'run-old', cadence: 'weekly', reason: 'old', startedAt: now, resumeFrom: now2 };
  const variants = [
    ['status object', { ...baseRun, status: { x: 1 } }],
    ['runId object', { ...baseRun, runId: { bad: 1 } }],
    ['cadence hourly', { ...baseRun, cadence: 'hourly' }],
    ['reason object', { ...baseRun, reason: { x: 1 } }],
    ['startedAt bad', { ...baseRun, startedAt: 'bad' }],
    ['resumeFrom bad', { ...baseRun, resumeFrom: 'bad' }],
    ['all corrupt', { status: { x: 1 }, runId: { bad: 1 }, cadence: 'hourly', reason: { x: 1 }, startedAt: 'bad', resumeFrom: 'bad' }],
  ];
  for (const [label, weekly] of variants) {
    const desk = STATE.openDesk({ recordsDir: path.join(root, `other-cadence-${label.replace(/\s+/g, '-')}`) });
    const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-1', now });
    const run = begun.run ?? begun;
    const seeded = `${JSON.stringify({ daily: null, weekly, monthly: null, quarterly: null, yearly: null })}\n`;
    fs.writeFileSync(desk.paths.runState, seeded, 'utf8');
    boundedCorruption(`failRun corrupt weekly ${label}`, () =>
      STATE.failRun({ desk, run, reason: 'boom', stoppedAt: now2 }),
    );
    assert.equal(fs.readFileSync(desk.paths.runState, 'utf8'), seeded, `run-state unchanged after ${label}`);
  }
});

test('invalid lock pid values fail stale recovery with bounded output while a dead integer pid still recovers (NEW-2)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const nextNow = '2026-12-10T12:00:00+08:00';
  const marker = '2026-12-08T00:00:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const boundedError = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  let counter = 0;
  for (const [label, badPid] of [
    ['long canary string', long],
    ['object', { x: 1 }],
    ['zero', 0],
    ['negative', -1],
    ['fractional', 1.5],
  ]) {
    counter += 1;
    const desk = STATE.openDesk({ recordsDir: path.join(root, `bad-pid-${counter}`) });
    STATE.writeCompletionMarker({ desk, cadence: 'daily', marker });
    const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'crashed', now });
    assert.equal(begun.acquired, true);
    const lock = JSON.parse(fs.readFileSync(desk.paths.lock, 'utf8'));
    fs.writeFileSync(desk.paths.lock, `${JSON.stringify({ ...lock, pid: badPid })}\n`, 'utf8');
    const stateBefore = fs.existsSync(desk.paths.runState) ? fs.readFileSync(desk.paths.runState, 'utf8') : null;
    boundedError(`beginRun stale lock pid ${label}`, () =>
      STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: nextNow }),
    );
    const stateAfter = fs.existsSync(desk.paths.runState) ? fs.readFileSync(desk.paths.runState, 'utf8') : null;
    assert.equal(stateAfter, stateBefore, `run-state untouched after pid ${label}`);
    if (stateAfter !== null) {
      assert.ok(!stateAfter.includes(canary), `no canary/pid payload in run-state after ${label}`);
      assert.ok(!/A{64}/.test(stateAfter), `no 64-char payload in run-state after ${label}`);
    }
  }

  // Ordinary dead integer pid recovery still works.
  const controlDesk = STATE.openDesk({ recordsDir: path.join(root, 'dead-pid-control') });
  STATE.writeCompletionMarker({ desk: controlDesk, cadence: 'daily', marker });
  const controlBegun = STATE.beginRun({ desk: controlDesk, cadence: 'daily', owner: 'crashed', now });
  assert.equal(controlBegun.acquired, true);
  const controlLock = JSON.parse(fs.readFileSync(controlDesk.paths.lock, 'utf8'));
  fs.writeFileSync(controlDesk.paths.lock, `${JSON.stringify({ ...controlLock, pid: deadPid() })}\n`, 'utf8');
  const retry = STATE.beginRun({ desk: controlDesk, cadence: 'daily', owner: 'reader', now: nextNow });
  assert.equal(retry.acquired, true, 'dead integer pid recovery acquires');
  assert.equal(retry.run.retryingFailedRun, true, 'dead integer pid recovery marks failed run');
});

test('empty stored/lock runId is corruption and finishRun rejects non-string tokens (NEW-2)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const nextNow = '2026-12-10T12:00:00+08:00';
  const marker = '2026-12-08T00:00:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const boundedCorruption = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      assert.equal(error.name, 'StateCorruptionError', `${label}: StateCorruptionError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };

  // Stored run-state runId ''.
  const deskS = STATE.openDesk({ recordsDir: path.join(root, 'empty-stored-runid') });
  const corruptState = `${JSON.stringify({ daily: { status: 'failed', runId: '', cadence: 'daily', reason: 'x', startedAt: now, resumeFrom: now2 }, weekly: null, monthly: null, quarterly: null, yearly: null })}\n`;
  fs.writeFileSync(deskS.paths.runState, corruptState, 'utf8');
  boundedCorruption('readRunState empty stored runId', () => STATE.readRunState({ desk: deskS }));

  // Lock runId '' on stale/completed lock recovery.
  const deskL = STATE.openDesk({ recordsDir: path.join(root, 'empty-lock-runid') });
  STATE.writeCompletionMarker({ desk: deskL, cadence: 'daily', marker });
  const begunL = STATE.beginRun({ desk: deskL, cadence: 'daily', owner: 'crashed', now });
  assert.equal(begunL.acquired, true);
  const lockL = JSON.parse(fs.readFileSync(deskL.paths.lock, 'utf8'));
  const corruptLock = `${JSON.stringify({ ...lockL, pid: deadPid(), runId: '' })}\n`;
  fs.writeFileSync(deskL.paths.lock, corruptLock, 'utf8');
  const stateBefore = fs.existsSync(deskL.paths.runState) ? fs.readFileSync(deskL.paths.runState, 'utf8') : null;
  boundedCorruption('recoverStaleLock empty lock runId', () =>
    STATE.beginRun({ desk: deskL, cadence: 'daily', owner: 'reader', now: nextNow }),
  );
  assert.equal(fs.readFileSync(deskL.paths.lock, 'utf8'), corruptLock, 'corrupt lock untouched');
  const stateAfter = fs.existsSync(deskL.paths.runState) ? fs.readFileSync(deskL.paths.runState, 'utf8') : null;
  assert.equal(stateAfter, stateBefore, 'run-state untouched after empty lock runId');

  // finishRun non-string run.token.
  for (const [label, badToken] of [
    ['object token', { x: 1 }],
    ['number token', 42],
  ]) {
    const desk = STATE.openDesk({ recordsDir: path.join(root, `bad-token-${label.replace(/\s+/g, '-')}`) });
    STATE.writeCompletionMarker({ desk, cadence: 'daily', marker: now, uncovered: null });
    const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-1', now: now2 });
    const run = begun.run ?? begun;
    const markersBefore = fs.readFileSync(desk.paths.markers, 'utf8');
    const lockBefore = fs.readFileSync(desk.paths.lock, 'utf8');
    boundedType(`finishRun ${label}`, () =>
      STATE.finishRun({ desk, run: { ...run, token: badToken }, period: { start: now, end: now2 } }),
    );
    assert.equal(fs.readFileSync(desk.paths.markers, 'utf8'), markersBefore, `markers intact after ${label}`);
    assert.equal(fs.readFileSync(desk.paths.lock, 'utf8'), lockBefore, `lock intact after ${label}`);
  }
  const deskOk = STATE.openDesk({ recordsDir: path.join(root, 'string-token') });
  STATE.writeCompletionMarker({ desk: deskOk, cadence: 'daily', marker: now, uncovered: null });
  const begunOk = STATE.beginRun({ desk: deskOk, cadence: 'daily', owner: 'owner-1', now: now2 });
  const runOk = begunOk.run ?? begunOk;
  assert.equal(STATE.finishRun({ desk: deskOk, run: runOk, period: { start: now, end: now2 } }).completed, true, 'ordinary string token works');
});

test('runId/owner/token/cadence/status validation rejects blank and corrupt values while padded runId and valid controls work (NEW-2)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const nextNow = '2026-12-10T12:00:00+08:00';
  const marker = '2026-12-08T00:00:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const boundedCorruption = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      assert.equal(error.name, 'StateCorruptionError', `${label}: StateCorruptionError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  let counter = 0;
  const freshDesk = (label) => {
    counter += 1;
    return STATE.openDesk({ recordsDir: path.join(root, `${label}-${counter}`) });
  };

  // Blank runId rejected by acquireLock; no lock created.
  for (const [label, badRunId] of [
    ['empty', ''],
    ['whitespace', '   '],
  ]) {
    const desk = freshDesk('blank-runid');
    boundedType(`acquireLock runId ${label}`, () =>
      STATE.acquireLock({ desk, owner: 'reader', now, runId: badRunId }),
    );
    assert.equal(fs.existsSync(desk.paths.lock), false, `acquireLock runId ${label}: no lock created`);
  }

  // Padded runId accepted and stored; recovery from that lock works.
  const deskPad = freshDesk('padded-runid');
  const padded = STATE.acquireLock({ desk: deskPad, owner: 'reader', now, cadence: 'daily', runId: '  run-x  ' });
  assert.equal(padded.acquired, true, 'padded runId acquires');
  const paddedLock = JSON.parse(fs.readFileSync(deskPad.paths.lock, 'utf8'));
  assert.equal(typeof paddedLock.runId, 'string', 'padded runId is stored as a string');
  assert.equal(paddedLock.runId.trim(), 'run-x', 'padded runId is stored trimmed or verbatim to run-x');
  assert.ok(paddedLock.runId.length > 0, 'padded runId stored non-empty');
  fs.writeFileSync(deskPad.paths.lock, `${JSON.stringify({ ...paddedLock, pid: deadPid() })}\n`, 'utf8');
  const recovered = STATE.beginRun({ desk: deskPad, cadence: 'daily', owner: 'reader', now: nextNow });
  assert.equal(recovered.acquired, true, 'recovery from the padded-runId lock works');
  assert.equal(recovered.run.retryingFailedRun, true, 'recovery from the padded-runId lock marks failed run');
  void long;

  // Lock record owner/token empty or whitespace and cadence unknown string on recovery.
  for (const [label, field, bad] of [
    ['owner empty', 'owner', ''],
    ['owner whitespace', 'owner', '   '],
    ['token empty', 'token', ''],
    ['token whitespace', 'token', '   '],
    ['cadence unknown', 'cadence', 'hourly'],
  ]) {
    const desk = freshDesk('corrupt-lock');
    STATE.writeCompletionMarker({ desk, cadence: 'daily', marker });
    const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'crashed', now });
    assert.equal(begun.acquired, true);
    const lock = JSON.parse(fs.readFileSync(desk.paths.lock, 'utf8'));
    const corruptLock = `${JSON.stringify({ ...lock, pid: deadPid(), [field]: bad })}\n`;
    fs.writeFileSync(desk.paths.lock, corruptLock, 'utf8');
    const stateBefore = fs.existsSync(desk.paths.runState) ? fs.readFileSync(desk.paths.runState, 'utf8') : null;
    boundedCorruption(`recovery lock ${label}`, () =>
      STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: nextNow }),
    );
    assert.equal(fs.readFileSync(desk.paths.lock, 'utf8'), corruptLock, `corrupt lock untouched after ${label}`);
    const stateAfter = fs.existsSync(desk.paths.runState) ? fs.readFileSync(desk.paths.runState, 'utf8') : null;
    assert.equal(stateAfter, stateBefore, `run-state untouched after ${label}`);
  }

  // Stored run-state entry status ''.
  const deskStatus = freshDesk('empty-status');
  fs.writeFileSync(
    deskStatus.paths.runState,
    `${JSON.stringify({ daily: { status: '', runId: 'r1', cadence: 'daily', reason: 'x', startedAt: now, resumeFrom: now2 }, weekly: null, monthly: null, quarterly: null, yearly: null })}\n`,
    'utf8',
  );
  boundedCorruption('readRunState empty status', () => STATE.readRunState({ desk: deskStatus }));

  // Valid controls unchanged.
  const deskControl = freshDesk('valid-controls');
  const acquired = STATE.acquireLock({ desk: deskControl, owner: 'reader', now, runId: 'run-ok' });
  assert.equal(acquired.acquired, true, 'valid acquireLock with runId works');
  assert.equal(STATE.releaseLock({ desk: deskControl, token: acquired.token }).released, true, 'valid run release works');
  const deskBegin = freshDesk('valid-begin');
  STATE.writeCompletionMarker({ desk: deskBegin, cadence: 'daily', marker: now, uncovered: null });
  const begun = STATE.beginRun({ desk: deskBegin, cadence: 'daily', owner: 'owner-1', now: now2 });
  const run = begun.run ?? begun;
  assert.equal(STATE.finishRun({ desk: deskBegin, run, period: { start: now, end: now2 } }).completed, true, 'valid beginRun/finishRun works');
});

test('finishRun surfaces corrupt stored run-state and completes when run-state is missing (ADV22-1)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const boundedCorruption = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      assert.equal(error.name, 'StateCorruptionError', `${label}: StateCorruptionError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  let counter = 0;
  const freshDesk = (label, withMarker = true) => {
    counter += 1;
    const desk = STATE.openDesk({ recordsDir: path.join(root, `${label}-${counter}`) });
    if (withMarker) STATE.writeCompletionMarker({ desk, cadence: 'daily', marker: now, uncovered: null });
    return desk;
  };

  const badDaily = { status: 'failed', runId: 'r1', cadence: 'daily', reason: 'x', startedAt: 'bad', resumeFrom: 'bad' };
  const badWeekly = { status: 'failed', runId: 'r2', cadence: 'weekly', reason: 'y', startedAt: 'bad', resumeFrom: 'bad' };
  const validDaily = { status: 'failed', runId: 'r1', cadence: 'daily', reason: 'x', startedAt: now, resumeFrom: now2 };
  for (const [label, seeded] of [
    ['corrupt daily', { daily: badDaily, weekly: null, monthly: null, quarterly: null, yearly: null }],
    ['valid daily + corrupt weekly', { daily: validDaily, weekly: badWeekly, monthly: null, quarterly: null, yearly: null }],
    ['null json', null],
    ['array json', []],
  ]) {
    const desk = freshDesk('finish-corrupt');
    const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'owner-1', now: now2 });
    const run = begun.run ?? begun;
    if (seeded === null) fs.writeFileSync(desk.paths.runState, 'null\n', 'utf8');
    else fs.writeFileSync(desk.paths.runState, `${JSON.stringify(seeded)}\n`, 'utf8');
    const markersBefore = fs.readFileSync(desk.paths.markers, 'utf8');
    const stateBefore = fs.readFileSync(desk.paths.runState, 'utf8');
    boundedCorruption(`finishRun ${label}`, () =>
      STATE.finishRun({ desk, run, period: { start: now, end: now2 } }),
    );
    assert.equal(fs.readFileSync(desk.paths.markers, 'utf8'), markersBefore, `marker unchanged after ${label}`);
    assert.equal(fs.readFileSync(desk.paths.runState, 'utf8'), stateBefore, `run-state untouched after ${label}`);
  }

  // Missing run-state file still completes.
  const deskMissing = freshDesk('finish-missing-state');
  const begunMissing = STATE.beginRun({ desk: deskMissing, cadence: 'daily', owner: 'owner-1', now: now2 });
  const runMissing = begunMissing.run ?? begunMissing;
  if (fs.existsSync(deskMissing.paths.runState)) fs.rmSync(deskMissing.paths.runState);
  assert.equal(STATE.finishRun({ desk: deskMissing, run: runMissing, period: { start: now, end: now2 } }).completed, true, 'missing run-state still completes');

  // Ordinary failRun -> retry -> finishRun flow passes.
  const deskFlow = freshDesk('finish-flow');
  const begunFlow = STATE.beginRun({ desk: deskFlow, cadence: 'daily', owner: 'owner-1', now });
  const runFlow = begunFlow.run ?? begunFlow;
  assert.equal(STATE.failRun({ desk: deskFlow, run: runFlow, reason: 'boom', stoppedAt: now2 }).failed, true, 'failRun marks failed');
  const retryBegun = STATE.beginRun({ desk: deskFlow, cadence: 'daily', owner: 'owner-2', now: now2 });
  const retryRun = retryBegun.run ?? retryBegun;
  assert.equal(retryBegun.acquired, true, 'retry after failRun acquires');
  assert.equal(STATE.finishRun({ desk: deskFlow, run: retryRun, period: { start: now, end: now2 } }).completed, true, 'finishRun after failRun completes');
});

test('blockCadence handles throwing run getters with bounded errors while plain/frozen/null-proto runs work (ADV22-2)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const boundedError = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  let counter = 0;
  const freshRun = (cadence) => {
    counter += 1;
    const desk = STATE.openDesk({ recordsDir: path.join(root, `block-${cadence}-${counter}`) });
    const begun = STATE.beginRun({ desk, cadence, owner: 'owner-1', now });
    assert.equal(begun.acquired, true);
    return { desk, run: begun.run };
  };

  for (const field of ['cadence', 'token', 'id']) {
    const { desk, run } = freshRun('weekly');
    const getterRun = { ...run };
    Object.defineProperty(getterRun, field, {
      enumerable: true,
      get() {
        throw new Error(long);
      },
    });
    boundedError(`blockCadence throwing ${field} getter`, () =>
      STATE.blockCadence({ desk, run: getterRun, cadence: 'weekly', now: now2 }),
    );
  }

  for (const [label, wrap] of [
    ['plain run', (run) => ({ ...run })],
    ['frozen run', (run) => Object.freeze({ ...run })],
    ['null-proto run', (run) => Object.assign(Object.create(null), run)],
  ]) {
    const { desk, run } = freshRun('weekly');
    let result;
    assert.doesNotThrow(() => {
      result = STATE.blockCadence({ desk, run: wrap(run), cadence: 'weekly', now: now2 });
    }, `blockCadence with ${label} works`);
    assert.ok(result && typeof result === 'object', `blockCadence with ${label} returns a result`);
  }
});

test('writeRecord model_revision and expectation content schemas are validated (ADV22-3)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'model-rev-schema') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'base', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  for (const [label, record] of [
    ['model_revision no content', { id: 'mr1', kind: 'model_revision', state: 'written', createdAt: now }],
    ['model_revision content null', { id: 'mr2', kind: 'model_revision', state: 'written', createdAt: now, content: null }],
    ['model_revision missing asOf', { id: 'mr3', kind: 'model_revision', state: 'written', createdAt: now, content: { text: 'rev', recordedAt: now2 } }],
    ['expectation content invalid', { id: 'ex1', kind: 'expectation', state: 'recorded', createdAt: now, content: { asOf: 'bad', recorded: 'bad', evidence: { publishedAt: 'bad' } } }],
    ['expectation top-level invalid', { id: 'ex2', kind: 'expectation', state: 'recorded', createdAt: now, asOf: 'bad', recorded: 'bad', evidence: { publishedAt: 'bad' } }],
  ]) {
    boundedType(`writeRecord ${label}`, () => STATE.writeRecord({ desk, record }));
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after ${label}`);
  }

  const valid = [
    { id: 'mr-ok', kind: 'model_revision', state: 'written', createdAt: now, content: { text: 'rev', asOf: now, recordedAt: now2 } },
    { id: 'ex-ok', kind: 'expectation', state: 'recorded', createdAt: now, content: { holder: 'informed', basis: 'consensus', asOf: now, recorded: now2, expected: 'unchanged', evidence: { publishedAt: now } } },
  ];
  for (const record of valid) STATE.writeRecord({ desk, record });
  assert.equal(STATE.readRecords({ desk }).length, 1 + valid.length, 'valid model_revision and expectation content append');
});

test('finishRun bounds corrupt markers/records failures and ordinary gap close/add paths still pass (NEW-2)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const boundedError = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };

  // Seeded corrupt markers + open missing_reader_input gap: bounded error, records/markers unchanged, lock intact.
  const deskMarkers = STATE.openDesk({ recordsDir: path.join(root, 'finish-corrupt-markers') });
  const blockBegun = STATE.beginRun({ desk: deskMarkers, cadence: 'weekly', owner: 'reader', now });
  const block = STATE.blockCadence({ desk: deskMarkers, run: blockBegun.run, cadence: 'weekly', now });
  assert.equal(block.blocked, true, 'an open missing_reader_input gap exists');
  const activeBegun = STATE.beginRun({ desk: deskMarkers, cadence: 'weekly', owner: 'owner-2', now: now2 });
  assert.equal(activeBegun.acquired, true, 'a new active run holds the lock');
  const recordsBefore = fs.readFileSync(path.join(deskMarkers.paths.records, 'records.jsonl'), 'utf8');
  fs.writeFileSync(
    deskMarkers.paths.markers,
    `${JSON.stringify({ daily: null, weekly: 'not-a-timestamp', monthly: null, quarterly: null, yearly: null })}\n`,
    'utf8',
  );
  const markersBefore = fs.readFileSync(deskMarkers.paths.markers, 'utf8');
  boundedError('finishRun corrupt markers + open gap', () =>
    STATE.finishRun({ desk: deskMarkers, run: activeBegun.run, period: { start: now, end: now2 } }),
  );
  assert.equal(fs.readFileSync(path.join(deskMarkers.paths.records, 'records.jsonl'), 'utf8'), recordsBefore, 'records.jsonl unchanged (gap not closed)');
  assert.equal(fs.readFileSync(deskMarkers.paths.markers, 'utf8'), markersBefore, 'corrupt markers unchanged');
  assert.equal(fs.existsSync(deskMarkers.paths.lock), true, 'lock intact after refused finishRun');

  // Corrupt records.jsonl + period.uncovered: bounded error, records.jsonl unchanged (no appended open gap).
  const deskRecords = STATE.openDesk({ recordsDir: path.join(root, 'finish-corrupt-records') });
  const begunRecords = STATE.beginRun({ desk: deskRecords, cadence: 'daily', owner: 'owner-1', now });
  const recordsFile = path.join(deskRecords.paths.records, 'records.jsonl');
  fs.writeFileSync(recordsFile, '{not json\n', 'utf8');
  const corruptBytes = fs.readFileSync(recordsFile, 'utf8');
  boundedError('finishRun corrupt records.jsonl + uncovered', () =>
    STATE.finishRun({
      desk: deskRecords,
      run: begunRecords.run,
      period: { start: now, end: now2, uncovered: { start: now, end: now2 } },
    }),
  );
  assert.equal(fs.readFileSync(recordsFile, 'utf8'), corruptBytes, 'corrupt records.jsonl unchanged (no open gap appended)');

  // Ordinary gap add/close path passes.
  const deskClean = STATE.openDesk({ recordsDir: path.join(root, 'finish-gap-clean') });
  const begunClean = STATE.beginRun({ desk: deskClean, cadence: 'daily', owner: 'owner-1', now });
  const finishedClean = STATE.finishRun({
    desk: deskClean,
    run: begunClean.run,
    period: { start: now, end: now2, uncovered: { start: now, end: now2 } },
  });
  assert.equal(finishedClean.completed, true, 'ordinary finishRun with uncovered completes');
  assert.equal(
    STATE.readRecords({ desk: deskClean }).filter((record) => record.kind === 'gap_record').length,
    1,
    'an ordinary uncovered period records one gap',
  );
});

test('blockCadence validates reason and ordinary string reasons still record the gap (NEW-2)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'block-reason') });
  const begun = STATE.beginRun({ desk, cadence: 'weekly', owner: 'reader', now });
  const lockBefore = fs.readFileSync(desk.paths.lock, 'utf8');
  for (const [label, badReason] of [
    ['object', { x: 1 }],
    ['Date', new Date(0)],
    ['long canary string', long],
  ]) {
    boundedType(`blockCadence reason ${label}`, () =>
      STATE.blockCadence({ desk, run: begun.run, cadence: 'weekly', now: now2, reason: badReason }),
    );
    assert.equal(
      STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record').length,
      0,
      `no gap written after reason ${label}`,
    );
    assert.equal(fs.readFileSync(desk.paths.lock, 'utf8'), lockBefore, `lock unchanged after reason ${label}`);
  }

  const deskOk = STATE.openDesk({ recordsDir: path.join(root, 'block-reason-ok') });
  const begunOk = STATE.beginRun({ desk: deskOk, cadence: 'weekly', owner: 'reader', now });
  const blocked = STATE.blockCadence({
    desk: deskOk,
    run: begunOk.run,
    cadence: 'weekly',
    now: now2,
    reason: 'reader account missing',
  });
  assert.equal(blocked.blocked, true, 'ordinary string reason blocks and records the gap');
  assert.equal(blocked.missing, 'reader account');
});

test('expectation content rejects invalid publishedAt while valid content appends (NEW-2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'expectation-published') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'base', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  assert.throws(
    () =>
      STATE.writeRecord({
        desk,
        record: {
          id: 'ex-bad-pub',
          kind: 'expectation',
          state: 'recorded',
          createdAt: now,
          content: {
            holder: 'informed',
            basis: 'consensus',
            asOf: now,
            recorded: now2,
            expected: 'unchanged',
            publishedAt: 'bad',
            evidence: { publishedAt: 'bad' },
          },
        },
      }),
    (error) => {
      assert.ok(error instanceof TypeError, 'invalid expectation publishedAt throws TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, 'message bounded');
      assert.ok(!message.includes(canary), 'canary absent');
      assert.ok(!/A{64}/.test(message), 'no long payload run');
      return true;
    },
  );
  assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, 'records.jsonl unchanged after invalid expectation publishedAt');
  const valid = STATE.writeRecord({
    desk,
    record: {
      id: 'ex-valid',
      kind: 'expectation',
      state: 'recorded',
      createdAt: now,
      content: {
        holder: 'informed',
        basis: 'consensus',
        asOf: now,
        recorded: now2,
        expected: 'unchanged',
        publishedAt: now,
        evidence: { publishedAt: now },
      },
    },
  });
  assert.ok(valid.id === 'ex-valid', 'valid expectation content appends');
});

test('finishRun/failRun refuse wrong-cadence or fake runs and corruption while owned runs work (ADV23-1)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const boundedCorruption = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      assert.equal(error.name, 'StateCorruptionError', `${label}: StateCorruptionError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const recordsFile = (desk) => path.join(desk.paths.records, 'records.jsonl');
  const lockBytes = (desk) => fs.readFileSync(desk.paths.lock, 'utf8');

  // Weekly run holds lock; fake daily run refused; daily marker unchanged, weekly lock held, records unchanged.
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'wrong-cadence') });
  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker: now, uncovered: null });
  const weekly = STATE.beginRun({ desk, cadence: 'weekly', owner: 'reader', now: now2 });
  assert.equal(weekly.acquired, true, 'weekly run holds the lock');
  const lockBefore = lockBytes(desk);
  const recordsBefore = fs.existsSync(recordsFile(desk)) ? fs.readFileSync(recordsFile(desk), 'utf8') : null;
  boundedType('finishRun fake daily run with weekly lock', () =>
    STATE.finishRun({
      desk,
      run: { cadence: 'daily', token: 'fake' },
      period: { start: now, end: now2 },
    }),
  );
  assert.equal(STATE.readCompletionMarkers({ desk }).daily, now, 'daily marker unchanged');
  assert.equal(lockBytes(desk), lockBefore, 'weekly lock still held');
  assert.equal(
    fs.existsSync(recordsFile(desk)) ? fs.readFileSync(recordsFile(desk), 'utf8') : null,
    recordsBefore,
    'records unchanged',
  );
  const stateBefore = fs.existsSync(desk.paths.runState) ? fs.readFileSync(desk.paths.runState, 'utf8') : null;
  boundedType('failRun fake daily run with weekly lock', () =>
    STATE.failRun({
      desk,
      run: { cadence: 'daily', token: 'fake', id: 'fake-run', startedAt: now, stoppedAt: now2 },
      reason: 'boom',
    }),
  );
  assert.equal(
    fs.existsSync(desk.paths.runState) ? fs.readFileSync(desk.paths.runState, 'utf8') : null,
    stateBefore,
    'run-state unchanged after fake failRun',
  );
  assert.equal(lockBytes(desk), lockBefore, 'weekly lock untouched after fake failRun');

  // Token matching but cadence differs is refused.
  const realWeeklyRun = weekly.run;
  boundedType('finishRun weekly token with daily cadence', () =>
    STATE.finishRun({
      desk,
      run: { ...realWeeklyRun, cadence: 'daily' },
      period: { start: now, end: now2 },
    }),
  );
  assert.equal(lockBytes(desk), lockBefore, 'lock untouched after mismatched-cadence finishRun');
  boundedType('failRun weekly token with daily cadence', () =>
    STATE.failRun({
      desk,
      run: { ...realWeeklyRun, cadence: 'daily' },
      reason: 'boom',
      stoppedAt: now2,
    }),
  );
  assert.equal(
    fs.existsSync(desk.paths.runState) ? fs.readFileSync(desk.paths.runState, 'utf8') : null,
    stateBefore,
    'run-state unchanged after mismatched-cadence failRun',
  );

  // Corrupt lock + finishRun -> bounded StateCorruptionError, state untouched.
  const corruptLock = '{not json\n';
  fs.writeFileSync(desk.paths.lock, corruptLock, 'utf8');
  const markersBefore = fs.existsSync(desk.paths.markers) ? fs.readFileSync(desk.paths.markers, 'utf8') : null;
  boundedCorruption('finishRun corrupt lock', () =>
    STATE.finishRun({ desk, run: realWeeklyRun, period: { start: now, end: now2 } }),
  );
  assert.equal(fs.readFileSync(desk.paths.lock, 'utf8'), corruptLock, 'corrupt lock untouched');
  assert.equal(
    fs.existsSync(desk.paths.markers) ? fs.readFileSync(desk.paths.markers, 'utf8') : null,
    markersBefore,
    'markers untouched after corrupt lock',
 );

  // Controls: owned runs finishRun/failRun work; finishRun after blockCadence with no lock completes.
  const deskF = STATE.openDesk({ recordsDir: path.join(root, 'owned-finish') });
  const begunF = STATE.beginRun({ desk: deskF, cadence: 'daily', owner: 'reader', now });
  assert.equal(STATE.finishRun({ desk: deskF, run: begunF.run, period: { start: now, end: now2 } }).completed, true, 'owned finishRun works');
  const deskFail = STATE.openDesk({ recordsDir: path.join(root, 'owned-fail') });
  const begunFail = STATE.beginRun({ desk: deskFail, cadence: 'daily', owner: 'reader', now });
  assert.equal(STATE.failRun({ desk: deskFail, run: begunFail.run, reason: 'boom', stoppedAt: now2 }).failed, true, 'owned failRun works');
  const deskBlocked = STATE.openDesk({ recordsDir: path.join(root, 'blocked-finish') });
  const begunBlocked = STATE.beginRun({ desk: deskBlocked, cadence: 'monthly', owner: 'reader', now });
  const blocked = STATE.blockCadence({ desk: deskBlocked, run: begunBlocked.run, cadence: 'monthly', now });
  assert.equal(blocked.blocked, true, 'blockCadence opened a gap');
  assert.equal(fs.existsSync(deskBlocked.paths.lock), false, 'blockCadence released the lock');
  assert.equal(
    STATE.finishRun({ desk: deskBlocked, run: begunBlocked.run, period: { start: now, end: now2 } }).completed,
    true,
    'finishRun after blockCadence with no lock still completes',
  );
});

test('monthly block/finish cycles close each gap exactly once and repeat finish adds no duplicate (ADV23-2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'monthly-cycles') });
  const starts = [
    '2026-10-01T12:00:00+08:00',
    '2026-11-01T12:00:00+08:00',
    '2026-12-01T12:00:00+08:00',
  ];
  const ends = [
    '2026-10-02T12:00:00+08:00',
    '2026-11-02T12:00:00+08:00',
    '2026-12-02T12:00:00+08:00',
  ];
  const gaps = () => STATE.readRecords({ desk }).filter((record) => record.kind === 'gap_record');
  const openGapIds = [];
  for (let index = 0; index < 3; index += 1) {
    const begun = STATE.beginRun({ desk, cadence: 'monthly', owner: 'reader', now: starts[index] });
    assert.equal(begun.acquired, true, `cycle ${index}: monthly run acquires`);
    const blocked = STATE.blockCadence({ desk, run: begun.run, cadence: 'monthly', now: starts[index] });
    assert.equal(blocked.blocked, true, `cycle ${index}: blockCadence blocks`);
    const openId = blocked.record.id;
    openGapIds.push(openId);
    const finished = STATE.finishRun({ desk, run: begun.run, period: { start: starts[index], end: ends[index] } });
    assert.equal(finished.completed, true, `cycle ${index}: finishRun completes`);
    const closedForId = gaps().filter((record) => record.state === 'closed' && record.closes === openId);
    assert.equal(closedForId.length, 1, `cycle ${index}: gap ${openId} has exactly one closed record`);
  }
  for (const openId of openGapIds) {
    assert.equal(
      gaps().filter((record) => record.state === 'closed' && record.closes === openId).length,
      1,
      `gap ${openId} is closed exactly once across cycles`,
    );
  }
  const beforeSecondFinish = gaps().length;
  const begunExtra = STATE.beginRun({ desk, cadence: 'monthly', owner: 'reader', now: '2027-01-01T12:00:00+08:00' });
  assert.equal(begunExtra.acquired, true, 'a later monthly run acquires');
  const finishedAgain = STATE.finishRun({
    desk,
    run: begunExtra.run,
    period: { start: '2027-01-01T12:00:00+08:00', end: '2027-01-02T12:00:00+08:00' },
  });
  assert.equal(finishedAgain.completed, true, 'a finish with no new block completes');
  assert.equal(gaps().length, beforeSecondFinish, 'a finish with no new block adds no duplicate closed record');
  for (const openId of openGapIds) {
    assert.equal(
      gaps().filter((record) => record.state === 'closed' && record.closes === openId).length,
      1,
      `gap ${openId} still closed exactly once after repeat finish`,
    );
  }
});

test('expectation record schema validates top-level timestamps and content fields (ADV23-3)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'expectation-schema') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'base', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const validContent = { holder: 'informed', basis: 'consensus', asOf: now, recorded: now2, expected: 'unchanged', evidence: { publishedAt: now } };
  for (const [label, record] of [
    ['top-level fetchedAt bad', { id: 'ex-fetched', kind: 'expectation', state: 'recorded', createdAt: now, fetchedAt: 'bad', content: validContent }],
    ['top-level retrievedAt bad', { id: 'ex-retrieved', kind: 'expectation', state: 'recorded', createdAt: now, retrievedAt: 'bad', content: validContent }],
    ['content retrievedAt bad', { id: 'ex-content-retrieved', kind: 'expectation', state: 'recorded', createdAt: now, content: { ...validContent, retrievedAt: 'bad' } }],
    ['content missing fields', { id: 'ex-missing', kind: 'expectation', state: 'recorded', createdAt: now, content: { holder: 'reader', basis: 'x' } }],
    ['content corrections not array', { id: 'ex-corrections', kind: 'expectation', state: 'recorded', createdAt: now, content: { ...validContent, corrections: 'not-array' } }],
  ]) {
    boundedType(`writeRecord ${label}`, () => STATE.writeRecord({ desk, record }));
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after ${label}`);
  }
  STATE.writeRecord({
    desk,
    record: { id: 'ex-valid', kind: 'expectation', state: 'recorded', createdAt: now, content: validContent },
  });
  STATE.writeRecord({
    desk,
    record: { id: 'ex-valid-corrections', kind: 'expectation', state: 'recorded', createdAt: now, content: { ...validContent, corrections: [] } },
  });
  assert.equal(STATE.readRecords({ desk }).length, 3, 'valid expectation content and corrections array append');
});

test('live-lock ownership requires an owned token and untouched state on refusal (NEW-2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'live-lock-ownership') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  STATE.writeCompletionMarker({ desk, cadence: 'daily', marker: now, uncovered: null });
  const weekly = STATE.beginRun({ desk, cadence: 'weekly', owner: 'reader', now });
  assert.equal(weekly.acquired, true, 'weekly run holds the lock');
  const held = JSON.parse(fs.readFileSync(desk.paths.lock, 'utf8'));
  const lockBefore = fs.readFileSync(desk.paths.lock, 'utf8');
  const markersBefore = fs.readFileSync(desk.paths.markers, 'utf8');
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  const recordsBefore = fs.existsSync(recordsFile) ? fs.readFileSync(recordsFile, 'utf8') : null;
  const boundedOwnership = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      assert.match(message, /run does not own the lock/i, `${label}: names ownership (${message})`);
      return true;
    });
  };

  boundedOwnership('finishRun token-less daily run with weekly lock', () =>
    STATE.finishRun({
      desk,
      run: { cadence: 'daily', id: held.runId, startedAt: now },
      period: { start: now, end: now2 },
    }),
  );
  assert.equal(fs.readFileSync(desk.paths.markers, 'utf8'), markersBefore, 'markers unchanged after refused finishRun');
  assert.equal(fs.readFileSync(desk.paths.lock, 'utf8'), lockBefore, 'lock still held after refused finishRun');
  assert.equal(
    fs.existsSync(recordsFile) ? fs.readFileSync(recordsFile, 'utf8') : null,
    recordsBefore,
    'records unchanged after refused finishRun',
  );
  boundedOwnership('failRun token-less daily run with weekly lock', () =>
    STATE.failRun({
      desk,
      run: { cadence: 'daily', id: held.runId, startedAt: now },
      reason: 'boom',
      stoppedAt: now2,
    }),
  );
  assert.equal(fs.existsSync(desk.paths.runState), false, 'no run-state written after refused failRun');
  assert.equal(fs.readFileSync(desk.paths.lock, 'utf8'), lockBefore, 'lock still held after refused failRun');

  // Token-less matching runId on a no-lock after-blockCadence path: accept either safe completion or bounded ownership error.
  const deskBlocked = STATE.openDesk({ recordsDir: path.join(root, 'blocked-tokenless') });
  const begunBlocked = STATE.beginRun({ desk: deskBlocked, cadence: 'monthly', owner: 'reader', now });
  const blocked = STATE.blockCadence({ desk: deskBlocked, run: begunBlocked.run, cadence: 'monthly', now });
  assert.equal(blocked.blocked, true, 'blockCadence opened a gap');
  assert.equal(fs.existsSync(deskBlocked.paths.lock), false, 'blockCadence released the lock');
  let blockedError = null;
  let blockedResult = null;
  try {
    blockedResult = STATE.finishRun({
      desk: deskBlocked,
      run: { cadence: 'monthly', id: begunBlocked.run.id, startedAt: now },
      period: { start: now, end: now2 },
    });
  } catch (error) {
    blockedError = error;
  }
  if (blockedError !== null) {
    assert.ok(blockedError instanceof TypeError, 'token-less blocked finishRun refuses with TypeError');
    assert.ok(String(blockedError.message).length <= 300, 'token-less blocked error bounded');
  } else {
    assert.equal(blockedResult.completed, true, 'token-less blocked finishRun completes when lock is absent');
  }
});

test('releaseLock surfaces corrupt lock records and preserves valid release controls (NEW-2)', (t) => {
  const root = tempRoot(t);
  const now = '2026-12-09T12:00:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const boundedCorruption = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      assert.equal(error.name, 'StateCorruptionError', `${label}: StateCorruptionError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };

  // Lock with empty token (seeded from a real lock) -> StateCorruptionError, lock file unchanged.
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'release-corrupt-token') });
  const begun = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now });
  assert.equal(begun.acquired, true);
  const lock = JSON.parse(fs.readFileSync(desk.paths.lock, 'utf8'));
  const corruptTokenLock = `${JSON.stringify({ ...lock, token: '', owner: 'o' })}\n`;
  fs.writeFileSync(desk.paths.lock, corruptTokenLock, 'utf8');
  boundedCorruption('releaseLock empty token lock', () => STATE.releaseLock({ desk, token: '' }));
  assert.equal(fs.readFileSync(desk.paths.lock, 'utf8'), corruptTokenLock, 'empty-token lock file unchanged');

  // Invalid JSON lock -> StateCorruptionError, corrupt lock untouched.
  const deskJson = STATE.openDesk({ recordsDir: path.join(root, 'release-corrupt-json') });
  const corruptJsonLock = '{not json\n';
  fs.writeFileSync(deskJson.paths.lock, corruptJsonLock, 'utf8');
  boundedCorruption('releaseLock invalid JSON lock', () => STATE.releaseLock({ desk: deskJson, token: 'x' }));
  assert.equal(fs.readFileSync(deskJson.paths.lock, 'utf8'), corruptJsonLock, 'invalid-JSON lock untouched');

  // Valid controls unchanged: wrong token, owner-only, correct token.
  const deskOk = STATE.openDesk({ recordsDir: path.join(root, 'release-controls') });
  const begunOk = STATE.beginRun({ desk: deskOk, cadence: 'daily', owner: 'reader', now });
  assert.equal(begunOk.acquired, true);
  assert.equal(STATE.releaseLock({ desk: deskOk, token: 'wrong-token' }).released, false, 'wrong token not released');
  const deskOwnerOnly = STATE.openDesk({ recordsDir: path.join(root, 'release-owner-only') });
  const ownerLock = STATE.acquireLock({ desk: deskOwnerOnly, owner: 'reader', now });
  assert.equal(ownerLock.acquired, true, 'owner-only lock acquired');
  assert.equal(
    STATE.releaseLock({ desk: deskOwnerOnly, owner: 'reader' }).released,
    true,
    'owner-only release of an owner-only lock works',
  );
  assert.equal(
    STATE.acquireLock({ desk: deskOk, owner: 'reader', now }).acquired,
    false,
    'a run-held lock is not released by an owner label',
  );
  assert.equal(STATE.releaseLock({ desk: deskOk, run: begunOk.run }).released, true, 'correct run token releases');
});

test('expectation direct form requires holder, basis, asOf, recorded and evidence (NEW-2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'expectation-direct') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'base', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const validContent = { holder: 'informed', basis: 'consensus', asOf: now, recorded: now2, expected: 'unchanged', evidence: { publishedAt: now } };
  for (const [label, record] of [
    ['direct form missing holder/basis', { id: 'ed1', kind: 'expectation', state: 'recorded', createdAt: now, asOf: now, recorded: now2, evidence: { publishedAt: now } }],
    ['top-level holder object with valid content', { id: 'ed2', kind: 'expectation', state: 'recorded', createdAt: now, holder: {}, content: validContent }],
  ]) {
    boundedType(`writeRecord ${label}`, () => STATE.writeRecord({ desk, record }));
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after ${label}`);
  }
  const direct = STATE.writeRecord({
    desk,
    record: {
      id: 'ed-valid-direct',
      kind: 'expectation',
      state: 'recorded',
      createdAt: now,
      holder: 'informed',
      basis: 'consensus',
      asOf: now,
      recorded: now2,
      evidence: { publishedAt: now },
    },
  });
  assert.equal(direct.id, 'ed-valid-direct', 'valid direct expectation appends');
  const contentForm = STATE.writeRecord({
    desk,
    record: { id: 'ed-valid-content', kind: 'expectation', state: 'recorded', createdAt: now, content: validContent },
  });
  assert.equal(contentForm.id, 'ed-valid-content', 'valid content expectation passes');
});

test('expectation records accept recorded or recordedAt timestamps and reject missing or invalid ones (ADV24-1)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'expectation-recorded-alias') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'base', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const base = { holder: 'informed', basis: 'consensus', asOf: now, expected: 'unchanged', evidence: { publishedAt: now } };
  const contentRecord = (id, fields) => ({ id, kind: 'expectation', state: 'recorded', createdAt: now, content: { ...base, ...fields } });
  const directRecord = (id, fields) => ({ id, kind: 'expectation', state: 'recorded', createdAt: now, ...base, ...fields });

  for (const [label, record] of [
    ['content missing both recorded and recordedAt', contentRecord('ex-miss-c', {})],
    ['direct missing both recorded and recordedAt', directRecord('ex-miss-d', {})],
    ['content invalid recorded', contentRecord('ex-bad-rec-c', { recorded: 'bad', recordedAt: now2 })],
    ['content invalid recordedAt', contentRecord('ex-bad-recAt-c', { recorded: now2, recordedAt: 'bad' })],
    ['direct invalid recorded', directRecord('ex-bad-rec-d', { recorded: 'bad', recordedAt: now2 })],
    ['direct invalid recordedAt', directRecord('ex-bad-recAt-d', { recorded: now2, recordedAt: 'bad' })],
  ]) {
    boundedType(`writeRecord ${label}`, () => STATE.writeRecord({ desk, record }));
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after ${label}`);
  }

  const valid = [
    contentRecord('ex-c-recAt', { recordedAt: now2 }),
    directRecord('ex-d-recAt', { recordedAt: now2 }),
    contentRecord('ex-c-rec', { recorded: now2 }),
    directRecord('ex-d-rec', { recorded: now2 }),
    contentRecord('ex-c-both', { recorded: now2, recordedAt: now2 }),
    directRecord('ex-d-both', { recorded: now2, recordedAt: now2 }),
  ];
  for (const record of valid) STATE.writeRecord({ desk, record });
  assert.equal(STATE.readRecords({ desk }).length, 1 + valid.length, 'recorded/recordedAt expectation variants append');
});

test('expectation corrections accept null, empty array and plain dated entries while rejecting bad shapes (ADV24-2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'expectation-corrections') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'base', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const base = { holder: 'informed', basis: 'consensus', asOf: now, recorded: now2, expected: 'unchanged', evidence: { publishedAt: now } };
  const withCorrections = (id, corrections) => ({
    id,
    kind: 'expectation',
    state: 'recorded',
    createdAt: now,
    content: { ...base, corrections },
  });

  for (const [label, record] of [
    ['bad createdAt entry', withCorrections('cor-bad-1', [{ createdAt: 'bad' }])],
    ['string entry', withCorrections('cor-bad-2', ['rec-1'])],
    ['object entry with bad date', withCorrections('cor-bad-3', [{ createdAt: 'not-a-timestamp', note: 'x' }])],
  ]) {
    boundedType(`writeRecord ${label}`, () => STATE.writeRecord({ desk, record }));
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after ${label}`);
  }

  const valid = [
    withCorrections('cor-null', null),
    withCorrections('cor-empty', []),
    withCorrections('cor-valid', [{ createdAt: now2 }]),
  ];
  for (const record of valid) STATE.writeRecord({ desk, record });
  assert.equal(STATE.readRecords({ desk }).length, 1 + valid.length, 'null/empty/dated corrections append');
});

test('expectation and observation publicationTime values are validated (ADV24-3)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'publication-time-schema') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'base', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const base = { holder: 'informed', basis: 'consensus', asOf: now, recorded: now2, expected: 'unchanged', evidence: { publishedAt: now } };
  for (const [label, record] of [
    ['direct expectation publicationTime bad', { id: 'pub-ex-d', kind: 'expectation', state: 'recorded', createdAt: now, ...base, publicationTime: 'bad' }],
    ['content expectation publicationTime bad', { id: 'pub-ex-c', kind: 'expectation', state: 'recorded', createdAt: now, content: { ...base, publicationTime: 'bad' } }],
    ['observation publicationTime bad', { id: 'pub-obs', kind: 'observation', state: 'recorded', createdAt: now, content: { subject: 'CPI', value: '3.1%' }, publicationTime: 'bad' }],
  ]) {
    boundedType(`writeRecord ${label}`, () => STATE.writeRecord({ desk, record }));
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after ${label}`);
  }
  const valid = [
    { id: 'pub-ex-ok', kind: 'expectation', state: 'recorded', createdAt: now, ...base, publicationTime: now },
    { id: 'pub-obs-ok', kind: 'observation', state: 'recorded', createdAt: now, content: { subject: 'CPI', value: '3.1%' }, publicationTime: now },
  ];
  for (const record of valid) STATE.writeRecord({ desk, record });
  assert.equal(STATE.readRecords({ desk }).length, 1 + valid.length, 'valid publicationTime records append');
});

test('expectation content with recorded:null or recorded:undefined plus valid recordedAt still appends (ADV25-2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'expectation-null-recorded') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const base = { holder: 'informed', basis: 'consensus', asOf: now, expected: 'unchanged', evidence: { publishedAt: now } };
  const records = [
    { id: 'ex-null-recorded', kind: 'expectation', state: 'recorded', createdAt: now, content: { ...base, recorded: null, recordedAt: now2 } },
    { id: 'ex-undefined-recorded', kind: 'expectation', state: 'recorded', createdAt: now, content: { ...base, recorded: undefined, recordedAt: now2 } },
  ];
  for (const record of records) STATE.writeRecord({ desk, record });
  assert.equal(STATE.readRecords({ desk }).length, 2, 'null/undefined recorded with valid recordedAt appends');
});

test('expectation expected must be a non-empty string in content and direct forms (ADV25-1b)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'expectation-expected-type') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'base', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const base = { holder: 'informed', basis: 'consensus', asOf: now, recorded: now2, evidence: { publishedAt: now } };
  for (const [label, bad] of [
    ['number', 5],
    ['object', { x: 1 }],
    ['array', []],
    ['empty string', ''],
    ['whitespace', '   '],
  ]) {
    boundedType(`writeRecord content expected ${label}`, () =>
      STATE.writeRecord({
        desk,
        record: { id: `ex-c-${label.replace(/\s+/g, '-')}`, kind: 'expectation', state: 'recorded', createdAt: now, content: { ...base, expected: bad } },
      }),
    );
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after content expected ${label}`);
    boundedType(`writeRecord direct expected ${label}`, () =>
      STATE.writeRecord({
        desk,
        record: { id: `ex-d-${label.replace(/\s+/g, '-')}`, kind: 'expectation', state: 'recorded', createdAt: now, ...base, expected: bad },
      }),
    );
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after direct expected ${label}`);
  }
  STATE.writeRecord({ desk, record: { id: 'ex-c-valid', kind: 'expectation', state: 'recorded', createdAt: now, content: { ...base, expected: '3.1 per cent' } } });
  STATE.writeRecord({ desk, record: { id: 'ex-d-valid', kind: 'expectation', state: 'recorded', createdAt: now, ...base, expected: '3.1 per cent' } });
  assert.equal(STATE.readRecords({ desk }).length, 3, 'valid expected strings append in content and direct forms');
});

test('expectation field on expectation records must be a non-empty string and expected invalid still fails (ADV25-1c)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'expectation-field-type') });
  const now = '2026-12-09T12:00:00+08:00';
  const now2 = '2026-12-09T12:30:00+08:00';
  const canary = 'CANARY-SECRET-123';
  const recordsFile = path.join(desk.paths.records, 'records.jsonl');
  STATE.writeRecord({ desk, record: { id: 'base', kind: 'claim', state: 'draft', createdAt: now, content: { proposition: 'a', reasoning: 'b' } } });
  const bytesBefore = fs.readFileSync(recordsFile, 'utf8');
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  const base = { holder: 'informed', basis: 'consensus', asOf: now, recorded: now2, evidence: { publishedAt: now } };
  for (const [label, bad] of [
    ['object', {}],
    ['empty string', ''],
    ['whitespace', '   '],
    ['number', 42],
  ]) {
    boundedType(`writeRecord content expectation ${label}`, () =>
      STATE.writeRecord({
        desk,
        record: { id: `ex-c-exp-${label.replace(/\s+/g, '-')}`, kind: 'expectation', state: 'recorded', createdAt: now, content: { ...base, expected: '3.1 per cent', expectation: bad } },
      }),
    );
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after content expectation ${label}`);
    boundedType(`writeRecord direct expectation ${label}`, () =>
      STATE.writeRecord({
        desk,
        record: { id: `ex-d-exp-${label.replace(/\s+/g, '-')}`, kind: 'expectation', state: 'recorded', createdAt: now, ...base, expected: '3.1 per cent', expectation: bad },
      }),
    );
    assert.equal(fs.readFileSync(recordsFile, 'utf8'), bytesBefore, `records.jsonl unchanged after direct expectation ${label}`);
  }
  for (const [label, record] of [
    ['content valid expectation', { id: 'ex-c-exp-ok', kind: 'expectation', state: 'recorded', createdAt: now, content: { ...base, expectation: '3.1 per cent' } }],
    ['direct valid expectation', { id: 'ex-d-exp-ok', kind: 'expectation', state: 'recorded', createdAt: now, ...base, expectation: '3.1 per cent' }],
    ['both valid', { id: 'ex-both-ok', kind: 'expectation', state: 'recorded', createdAt: now, content: { ...base, expected: '3.2 per cent', expectation: '3.1 per cent' } }],
  ]) {
    assert.doesNotThrow(() => STATE.writeRecord({ desk, record }), `${label}: appends`);
  }
  assert.equal(STATE.readRecords({ desk }).length, 4, 'valid expectation/expected combinations append');
  boundedType('expected invalid + expectation valid', () =>
    STATE.writeRecord({
      desk,
      record: { id: 'ex-exp-expected-bad', kind: 'expectation', state: 'recorded', createdAt: now, content: { ...base, expected: 42, expectation: '3.1 per cent' } },
    }),
  );
  assert.equal(STATE.readRecords({ desk }).length, 4, 'invalid expected still refused');
});

test('long desk paths and corrupt state files produce bounded errors naming the basename (ADV30-2)', (t) => {
  const root = tempRoot(t);
  const canary = 'CANARY-SECRET-123';
  const longSegment = `${canary}${'A'.repeat(180)}`;
  const boundedError = (label, fn, namePattern, basename) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof Error, `${label}: throws an Error`);
      if (namePattern !== null) assert.equal(error.name, namePattern, `${label}: error name`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      assert.ok(message.includes(basename), `${label}: names ${basename} (${message})`);
      return true;
    });
  };

  // Long recordsDir with corrupt markers/records.
  const longDesk = STATE.openDesk({ recordsDir: path.join(root, longSegment) });
  fs.writeFileSync(longDesk.paths.markers, `${JSON.stringify({ daily: 'not-a-timestamp', weekly: null, monthly: null, quarterly: null, yearly: null })}\n`, 'utf8');
  boundedError('readCompletionMarkers long dir corrupt marker', () => STATE.readCompletionMarkers({ desk: longDesk }), 'StateCorruptionError', 'completion-markers.json');
  fs.writeFileSync(longDesk.paths.markers, '{not json\n', 'utf8');
  boundedError('readCompletionMarkers long dir invalid json', () => STATE.readCompletionMarkers({ desk: longDesk }), 'StateCorruptionError', 'completion-markers.json');
  fs.writeFileSync(path.join(longDesk.paths.records, 'records.jsonl'), '{not json\n', 'utf8');
  boundedError('readRecords long dir corrupt line', () => STATE.readRecords({ desk: longDesk }), null, 'records.jsonl');

  // Custom desk paths 5000+ chars.
  const longDir = `/${canary}${'A'.repeat(5000 - canary.length)}`;
  const customDesk = {
    ...longDesk,
    paths: {
      records: longDir,
      archive: longDir,
      markers: `${longDir}/completion-markers.json`,
      lock: `${longDir}/run.lock`,
      runState: `${longDir}/run-state.json`,
    },
  };
  boundedError('readCompletionMarkers 5000+ path', () => STATE.readCompletionMarkers({ desk: customDesk }), 'StateCorruptionError', 'completion-markers.json');
  boundedError('readRunState 5000+ path', () => STATE.readRunState({ desk: customDesk }), 'StateCorruptionError', 'run-state.json');
  boundedError('readRecords 5000+ path', () => STATE.readRecords({ desk: customDesk }), null, 'records.jsonl');

  // Normal short path still names the file.
  const shortDesk = STATE.openDesk({ recordsDir: path.join(root, 'short') });
  fs.writeFileSync(shortDesk.paths.markers, '{not json\n', 'utf8');
  boundedError('readCompletionMarkers short path', () => STATE.readCompletionMarkers({ desk: shortDesk }), 'StateCorruptionError', 'completion-markers.json');
  fs.writeFileSync(path.join(shortDesk.paths.records, 'records.jsonl'), '{not json\n', 'utf8');
  boundedError('readRecords short path', () => STATE.readRecords({ desk: shortDesk }), null, 'records.jsonl');
});

test('StateCorruptionError bounds long paths and details while keeping short detail (ADV30-1b)', () => {
  const canary = 'CANARY-SECRET-123';
  const longDetail = `${canary}${'A'.repeat(4991)}`;
  const longPath = `/${'P'.repeat(159)}`;
  const pathError = new STATE.StateCorruptionError(longPath, 'D'.repeat(120));
  assert.ok(pathError instanceof Error, 'long path error is an Error');
  assert.equal(pathError.name, 'StateCorruptionError', 'long path error name');
  assert.ok(String(pathError.message).length <= 300, `long path error message bounded (${String(pathError.message).length})`);

  const detailError = new STATE.StateCorruptionError('/tmp/x', longDetail);
  const detailMessage = String(detailError.message);
  assert.ok(detailMessage.length <= 300, `long detail message bounded (${detailMessage.length})`);
  assert.ok(!detailMessage.includes(canary), 'long detail canary absent');
  assert.ok(!/A{64}/.test(detailMessage), 'long detail no 64-char run');

  const shortError = new STATE.StateCorruptionError('/tmp/x', 'short detail');
  assert.match(String(shortError.message), /short detail/, 'short detail retained');
});

test('StateCorruptionError message formatting omits empty details and ellipsizes long basenames (ADV30-1c)', () => {
  const base = new STATE.StateCorruptionError('/tmp/x');
  assert.equal(base.message, 'corrupt persisted state: /tmp/x', 'no-detail message');
  for (const emptyDetail of [null, 0, false, '']) {
    const error = new STATE.StateCorruptionError('/tmp/x', emptyDetail);
    assert.equal(error.message, 'corrupt persisted state: /tmp/x', `detail ${JSON.stringify(emptyDetail)} omitted`);
  }
  const short = new STATE.StateCorruptionError('/tmp/x', 'short detail');
  assert.equal(short.message, 'corrupt persisted state: /tmp/x (short detail)', 'short detail retained in parentheses');

  const canary = 'CANARY-SECRET-123';
  const longDetail = `${canary}${'A'.repeat(5000 - canary.length)}`;
  const long = new STATE.StateCorruptionError('/tmp/x', longDetail);
  const longMessage = String(long.message);
  assert.ok(longMessage.length <= 300, `long detail bounded (${longMessage.length})`);
  assert.ok(!longMessage.includes(canary), 'long detail canary absent');
  assert.ok(!/A{64}/.test(longMessage), 'long detail no 64-char run');
  assert.ok(longMessage.includes('[value of 5000 chars]'), `long detail length placeholder (${longMessage})`);

  const longBasename = `/${'B'.repeat(200)}`;
  const longPathError = new STATE.StateCorruptionError(longBasename, 'x');
  const longPathMessage = String(longPathError.message);
  assert.ok(longPathMessage.length <= 300, `long path message bounded (${longPathMessage.length})`);
  assert.ok(!/B{64}/.test(longPathMessage), 'long path has no 64-char run');
  assert.equal((longPathMessage.match(/B/g) ?? []).length, 80, 'long path keeps the first and last 40 characters');
  assert.match(longPathMessage, /\.\.\.|…/, 'long path is ellipsized');

  const standard = new STATE.StateCorruptionError('/tmp/desk/completion-markers.json', 'short detail');
  assert.equal(
    standard.message,
    'corrupt persisted state: /tmp/desk/completion-markers.json (short detail)',
    'standard basename path message unchanged',
  );
});

test('StateCorruptionError bounds long paths by ellipsized basename while keeping standard paths (ADV30-1d)', () => {
  const canary = 'CANARY-SECRET-123';
  const boundedText = (label, errorMessage, max = 300) => {
    assert.ok(errorMessage.length <= max, `${label}: message bounded (${errorMessage.length})`);
    assert.ok(!/B{64}/.test(errorMessage), `${label}: no 64-char B run`);
    assert.ok(!/A{64}/.test(errorMessage), `${label}: no 64-char A run`);
    assert.ok(!/D{64}/.test(errorMessage), `${label}: no 64-char D run`);
  };

  const bPath = `/tmp/${'B'.repeat(121)}`;
  const bMessage = String(new STATE.StateCorruptionError(bPath, 'x').message);
  boundedText('long B path', bMessage);
  assert.equal((bMessage.match(/B/g) ?? []).length, 80, 'keeps first and last 40 B characters');
  assert.ok(bMessage.includes('B'.repeat(40)), 'contains a 40-char B fragment');
  assert.match(bMessage, /\.\.\.|…/, 'long B path is ellipsized');

  const canaryPath = `/tmp/${canary}${'A'.repeat(80)}`;
  const canaryMessage = String(new STATE.StateCorruptionError(canaryPath, 'x').message);
  boundedText('canary path', canaryMessage);
  assert.ok((canaryMessage.split(canary).length - 1) <= 1, 'canary appears at most once in the bounded path');
  assert.ok(!canaryMessage.includes('A'.repeat(64)), 'no long A run in canary path');

  const objectPath = { x: `${canary}${'A'.repeat(80)}` };
  const objectMessage = String(new STATE.StateCorruptionError(objectPath, 'x').message);
  boundedText('object path', objectMessage);
  assert.ok(!objectMessage.includes(canary), 'canary absent from object path message');
  assert.match(objectMessage, /\{\}|\[unprintable\]|\[value of \d+ chars\]/, 'object path rendered as bounded placeholder/object');

  const standard = new STATE.StateCorruptionError('/tmp/desk/completion-markers.json');
  assert.equal(
    standard.message,
    'corrupt persisted state: /tmp/desk/completion-markers.json',
    'standard short path unchanged',
  );

  const deepPath = `/${'D'.repeat(5000)}/completion-markers.json`;
  const deepMessage = String(new STATE.StateCorruptionError(deepPath, 'x').message);
  assert.ok(deepMessage.length <= 300, `deep path message bounded (${deepMessage.length})`);
  assert.ok(!/D{64}/.test(deepMessage), 'deep path has no 64-char run');
  assert.match(deepMessage, /(?:\.\.\.|…)\/completion-markers\.json/, 'deep path shows ellipsis + completion-markers.json');
});

test('StateCorruptionError renders non-string paths and long details with bounded placeholders (ADV30-1e)', () => {
  const canary = 'CANARY-SECRET-123';
  const bounded = (label, message, max = 300) => {
    assert.ok(message.length <= max, `${label}: message bounded (${message.length})`);
    assert.ok(!message.includes(canary), `${label}: canary absent`);
    assert.ok(!/A{64}/.test(message), `${label}: no 64-char A run`);
    assert.ok(!/D{64}/.test(message), `${label}: no 64-char D run`);
  };

  for (const [label, badPath] of [
    ['object path', { x: canary }],
    ['toJSON path', { toJSON() { return canary; } }],
    ['array path', [canary]],
    ['symbol path', Symbol(canary)],
    ['number path', 123],
    ['boolean path', true],
  ]) {
    const message = String(new STATE.StateCorruptionError(badPath, 'd').message);
    bounded(label, message);
    assert.ok(message.includes('[unprintable]'), `${label}: contains [unprintable] (${message})`);
  }

  const runDetail = 'A'.repeat(120);
  const runMessage = String(new STATE.StateCorruptionError('/tmp/x', runDetail).message);
  assert.ok(runMessage.length <= 300, `run detail message bounded (${runMessage.length})`);
  assert.ok(!/A{64}/.test(runMessage), 'run detail no 64-char run');
  assert.ok(runMessage.includes('[value of 120 chars]'), `run detail length placeholder (${runMessage})`);

  const rawDetail = `${'0123456789abcdef'.repeat(7)}0123456`;
  assert.equal(rawDetail.length, 119, 'raw detail is 119 chars');
  const rawMessage = String(new STATE.StateCorruptionError('/tmp/x', rawDetail).message);
  assert.ok(rawMessage.includes(rawDetail), '119-char non-run detail stays raw');

  const trailingSlashMessage = String(new STATE.StateCorruptionError(`/tmp/${'q'.repeat(200)}/`, 'x').message);
  assert.ok(trailingSlashMessage.length <= 300, `trailing slash message bounded (${trailingSlashMessage.length})`);
  assert.doesNotMatch(trailingSlashMessage, /(?:\.\.\.|…)\/ \(x\)\s*$/, 'no bare ellipsis/ path with detail');
  assert.match(trailingSlashMessage, /q/, 'bounded path display is non-empty');

  const dupMessage = String(new STATE.StateCorruptionError(`/tmp/${'D'.repeat(80)}/f.json`, 'x').message);
  assert.ok(dupMessage.length <= 300, `dup basename message bounded (${dupMessage.length})`);
  assert.ok(!/D{64}/.test(dupMessage), 'dup basename no 64-char D run');
  assert.match(dupMessage, /(?:\.\.\.|…)\/f\.json/, 'dup basename contains ellipsis/f.json');
  assert.equal((dupMessage.match(/f\.json/g) ?? []).length, 1, 'basename is not duplicated');
});

test('StateCorruptionError bounds non-string detail values while keeping string detail controls (ADV30-1f)', () => {
  const canary = 'CANARY-SECRET-123';
  const bounded = (label, message) => {
    assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
    assert.ok(!message.includes(canary), `${label}: canary absent`);
    assert.ok(!/A{64}/.test(message), `${label}: no 64-char A run`);
    assert.ok(!/B{64}/.test(message), `${label}: no 64-char B run`);
  };
  const hostileDetails = [
    ['array of long A', ['A'.repeat(64)]],
    ['object long A', { x: 'A'.repeat(64) }],
    ['toJSON long B', { toJSON() { return 'B'.repeat(64); } }],
    ['array canary', [canary]],
    ['object canary', { x: canary }],
    ['symbol canary', Symbol(canary)],
    ['number', 42],
    ['boolean', true],
  ];
  for (const [label, detail] of hostileDetails) {
    const message = String(new STATE.StateCorruptionError('/tmp/x', detail).message);
    bounded(label, message);
    assert.ok(message.includes('[unprintable]'), `${label}: contains [unprintable] (${message})`);
  }

  const shortMessage = String(new STATE.StateCorruptionError('/tmp/x', 'short detail').message);
  assert.match(shortMessage, /short detail/, 'short string detail stays raw');
  const runMessage = String(new STATE.StateCorruptionError('/tmp/x', 'A'.repeat(120)).message);
  bounded('120-char A detail', runMessage);
  assert.ok(runMessage.includes('[value of 120 chars]'), `120-char string detail placeholder (${runMessage})`);
  const longMessage = String(new STATE.StateCorruptionError('/tmp/x', `${canary}${'A'.repeat(5000 - canary.length)}`).message);
  bounded('5000-char canary detail', longMessage);
  assert.ok(longMessage.includes('[value of 5000 chars]'), `5000-char detail placeholder (${longMessage})`);
});

test('StateCorruptionError sanitises line terminators in paths and details (ADV30-1g)', () => {
  const assertSingleLineBounded = (label, message) => {
    assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
    assert.ok(!/[\r\n\u2028\u2029]/.test(message), `${label}: no raw line terminators`);
    assert.ok(!/(.)\1{63}/s.test(message), `${label}: no 64 identical-char run`);
  };
  for (const [label, terminator] of [
    ['newline', '\n'],
    ['carriage return', '\r'],
    ['line separator', '\u2028'],
    ['paragraph separator', '\u2029'],
  ]) {
    const message = String(new STATE.StateCorruptionError('/tmp/x', terminator.repeat(120)).message);
    assertSingleLineBounded(`detail ${label}`, message);
  }
  const mixedDetail = String(new STATE.StateCorruptionError('/tmp/x', `${'\n'.repeat(64)}foo`).message);
  assertSingleLineBounded('detail newline run + foo', mixedDetail);

  const aNewlineB = String(new STATE.StateCorruptionError('/tmp/x', 'a\nb').message);
  assert.ok(!/[\r\n\u2028\u2029]/.test(aNewlineB), 'a\\nb has no raw terminator');
  assert.ok(aNewlineB.includes('a b'), `a\\nb renders on a single line with a space (${aNewlineB})`);

  for (const [label, pathValue] of [
    ['newline path', `/tmp/${'\n'.repeat(100)}`],
    ['carriage return path', `/tmp/${'\r'.repeat(100)}`],
    ['line separator path', `/tmp/${'\u2028'.repeat(120)}`],
  ]) {
    const message = String(new STATE.StateCorruptionError(pathValue, 'x').message);
    assertSingleLineBounded(label, message);
  }

  const markerPathMessage = String(new STATE.StateCorruptionError(`/tmp/${'\n'.repeat(100)}/completion-markers.json`, 'x').message);
  assertSingleLineBounded('terminator path completion-markers', markerPathMessage);
  assert.match(markerPathMessage, /(?:\.\.\.|…)\/completion-markers\.json/, 'terminator path shows ellipsis + completion-markers.json');

  const fPathMessage = String(new STATE.StateCorruptionError(`/tmp/${'\n'.repeat(100)}/f.json`, 'x').message);
  assertSingleLineBounded('terminator path f.json', fPathMessage);
  assert.match(fPathMessage, /(?:\.\.\.|…)\/f\.json/, 'terminator path shows ellipsis + f.json');

  const short = String(new STATE.StateCorruptionError('/tmp/x', 'short detail').message);
  assert.match(short, /short detail/, 'short detail stays raw');
  const standard = new STATE.StateCorruptionError('/tmp/desk/completion-markers.json');
  assert.equal(
    standard.message,
    'corrupt persisted state: /tmp/desk/completion-markers.json',
    'standard path message unchanged',
  );
});

test('StateCorruptionError bounds short newline runs and keeps standard path/detail controls (ADV30-1h)', () => {
  const check = (label, message) => {
    assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
    assert.ok(!/[\r\n\u2028\u2029]/.test(message), `${label}: no raw line terminators`);
    assert.ok(!/([\s\S])\1{63,}/.test(message), `${label}: no 64-char run of any character`);
  };
  const pathRun = String(new STATE.StateCorruptionError(`/tmp/${'\n'.repeat(63)}`, 'x').message);
  check('path with 63 newlines', pathRun);
  const onlyRun = String(new STATE.StateCorruptionError('\n'.repeat(63), 'x').message);
  check('path of 63 newlines only', onlyRun);

  const standardWithDetail = new STATE.StateCorruptionError('/tmp/desk/completion-markers.json', 'short detail');
  assert.equal(
    standardWithDetail.message,
    'corrupt persisted state: /tmp/desk/completion-markers.json (short detail)',
    'standard path with short detail unchanged',
  );
  const standard = new STATE.StateCorruptionError('/tmp/desk/completion-markers.json');
  assert.equal(
    standard.message,
    'corrupt persisted state: /tmp/desk/completion-markers.json',
    'standard path without detail unchanged',
  );
  const rawShort = String(new STATE.StateCorruptionError('/tmp/x', 'short detail').message);
  assert.match(rawShort, /short detail/, 'short detail stays raw');
});

test('StateCorruptionError bounds 63-char terminator paths and keeps detail spacing (ADV33-1)', () => {
  const assertSafe = (label, message) => {
    assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
    assert.ok(!/[\r\n\u2028\u2029]/.test(message), `${label}: single-line, no raw terminators`);
    assert.ok(!/([\s\S])\1{63,}/.test(message), `${label}: no 64-char run of any character`);
  };
  for (const [label, pathValue] of [
    ['63 newlines', '\n'.repeat(63)],
    ['63 spaces', ' '.repeat(63)],
    ['63 CRLF', '\r\n'.repeat(63)],
    ['63 line separators', '\u2028'.repeat(63)],
    ['63 paragraph separators', '\u2029'.repeat(63)],
  ]) {
    const message = String(new STATE.StateCorruptionError(pathValue, 'x').message);
    assertSafe(label, message);
    assert.ok(message.includes(' (x)'), `${label}: space before parenthesised detail (${message})`);
    const shortMessage = String(new STATE.StateCorruptionError(pathValue, 'short detail').message);
    assertSafe(`${label} short detail`, shortMessage);
    assert.ok(shortMessage.includes(' (short detail)'), `${label}: space before short detail`);
    const bareMessage = String(new STATE.StateCorruptionError(pathValue).message);
    assertSafe(`${label} no detail`, bareMessage);
    assert.ok(!bareMessage.includes('(') && !bareMessage.includes(')'), `${label}: no parentheses without detail`);
  }

  const newlineRunMessage = String(new STATE.StateCorruptionError('\n'.repeat(63), 'x').message);
  assert.match(newlineRunMessage, /\[?63 chars\]?/, `placeholder counts 63 chars (${newlineRunMessage})`);
  assert.doesNotMatch(newlineRunMessage, /64 chars/, 'placeholder does not count the separator as 64');
  const spaceRunMessage = String(new STATE.StateCorruptionError(' '.repeat(63), 'x').message);
  assert.match(spaceRunMessage, /\[?63 chars\]?/, `space placeholder counts 63 chars (${spaceRunMessage})`);
  assert.doesNotMatch(spaceRunMessage, /64 chars/, 'space placeholder does not count the separator as 64');

  const trailingPath = `/tmp/${'\n'.repeat(63)}x`;
  const trailingMessage = String(new STATE.StateCorruptionError(trailingPath, 'x').message);
  assertSafe('trailing path', trailingMessage);
  assert.ok(trailingMessage.includes(`/tmp/${' '.repeat(63)}x`), `trailing path unchanged with 63 spaces (${trailingMessage})`);
  assert.ok(trailingMessage.endsWith('x (x)'), `trailing path ends with x (x) (${trailingMessage})`);

  assert.equal(
    new STATE.StateCorruptionError('/tmp/desk/completion-markers.json').message,
    'corrupt persisted state: /tmp/desk/completion-markers.json',
    'standard no-detail message exact',
  );
  assert.equal(
    new STATE.StateCorruptionError('/tmp/desk/completion-markers.json', 'short detail').message,
    'corrupt persisted state: /tmp/desk/completion-markers.json (short detail)',
    'standard short-detail message exact',
  );
});

test('StateCorruptionError bounds CRLF and mixed terminator details by character count (ADV33-2)', () => {
  const assertSafe = (label, message) => {
    assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
    assert.ok(!/[\r\n\u2028\u2029]/.test(message), `${label}: no raw terminators`);
    assert.ok(!/([\s\S])\1{63,}/.test(message), `${label}: no 64-char run of any character`);
  };
  for (const [label, detail, placeholder] of [
    ['CRLF x120', '\r\n'.repeat(120), '[value of 240 chars]'],
    ['CRLF x63', '\r\n'.repeat(63), '[value of 126 chars]'],
    ['aCRLF x63', 'a\r\n'.repeat(63), '[value of 189 chars]'],
    ['LF x120', '\n'.repeat(120), '[value of 120 chars]'],
    ['A x120', 'A'.repeat(120), '[value of 120 chars]'],
  ]) {
    const message = String(new STATE.StateCorruptionError('/tmp/x', detail).message);
    assertSafe(label, message);
    assert.ok(message.includes(placeholder), `${label}: includes ${placeholder} (${message})`);
  }
  const rawSpaces = String(new STATE.StateCorruptionError('/tmp/x', '\r\n'.repeat(60)).message);
  assertSafe('CRLF x60 raw', rawSpaces);
  assert.ok(rawSpaces.includes(' '.repeat(60)), `CRLF x60 keeps 60 raw spaces (${rawSpaces})`);
});

test('StateCorruptionError counts original path runs for CRLF and terminator paths (ADV33-1b)', () => {
  const assertSafe = (label, message) => {
    assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
    assert.ok(!/[\r\n\u2028\u2029]/.test(message), `${label}: single-line`);
    assert.ok(!/([\s\S])\1{63,}/.test(message), `${label}: no 64-char run`);
  };
  const crlfRun = String(new STATE.StateCorruptionError('\r\n'.repeat(63), 'x').message);
  assertSafe('CRLF run', crlfRun);
  assert.ok(crlfRun.includes(' (x)'), `CRLF run space before (x) (${crlfRun})`);
  assert.ok(crlfRun.includes('[126 chars]'), `CRLF run counts original 126 chars (${crlfRun})`);

  const crlfSuffix = String(new STATE.StateCorruptionError(`${'\r\n'.repeat(63)}x`, 'x').message);
  assertSafe('CRLF run + x', crlfSuffix);
  assert.ok(crlfSuffix.includes('[126 chars]x (x)'), `CRLF run + x renders [126 chars]x (x) (${crlfSuffix})`);

  const crlfBare = String(new STATE.StateCorruptionError('\r\n'.repeat(63)).message);
  assertSafe('CRLF run no detail', crlfBare);
  assert.ok(crlfBare.includes('[126 chars]'), `CRLF no-detail counts 126 chars (${crlfBare})`);
  assert.ok(!crlfBare.includes('(') && !crlfBare.includes(')'), 'CRLF no-detail has no parentheses');

  for (const [label, pathValue] of [
    ['newline', '\n'.repeat(63)],
    ['space', ' '.repeat(63)],
    ['line separator', '\u2028'.repeat(63)],
    ['paragraph separator', '\u2029'.repeat(63)],
  ]) {
    const message = String(new STATE.StateCorruptionError(pathValue, 'x').message);
    assertSafe(label, message);
    assert.ok(message.includes('[63 chars]'), `${label}: placeholder [63 chars] (${message})`);
    assert.ok(message.includes(' (x)'), `${label}: space before (x)`);
  }

  const crlfDetail = String(new STATE.StateCorruptionError('/tmp/x', '\r\n'.repeat(120)).message);
  assertSafe('CRLF detail', crlfDetail);
  assert.ok(crlfDetail.includes('[value of 240 chars]'), `CRLF detail counts 240 chars (${crlfDetail})`);

  assert.equal(
    new STATE.StateCorruptionError('/tmp/desk/completion-markers.json').message,
    'corrupt persisted state: /tmp/desk/completion-markers.json',
    'standard no-detail message exact',
  );
  assert.equal(
    new STATE.StateCorruptionError('/tmp/desk/completion-markers.json', 'short detail').message,
    'corrupt persisted state: /tmp/desk/completion-markers.json (short detail)',
    'standard short-detail message exact',
  );
});

function carryItem(id, overrides = {}) {
  return {
    id,
    tier: 1,
    sizeRatio: 1,
    publicationTime: '2026-12-09T09:00:00+08:00',
    ...overrides,
  };
}

function readFileIfExists(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

test('openDesk exposes the carry-queue path at the records root (K2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'carry-path') });
  assert.equal(
    desk.paths.carryQueue,
    path.join(desk.recordsDir, 'carry-queue.json'),
    'carryQueue is carry-queue.json at the records root',
  );
  assert.ok(desk.paths.carryQueue.startsWith(desk.recordsDir), 'the carry queue lives inside the records directory');
});

test('a missing carry queue is the empty frozen state and write/read round-trips in the declared zone (K2)', (t) => {
  assert.equal(typeof STATE.readCarryQueue, 'function', 'readCarryQueue is exported');
  assert.equal(typeof STATE.writeCarryQueue, 'function', 'writeCarryQueue is exported');
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'carry-round-trip') });

  const empty = STATE.readCarryQueue({ desk });
  assert.deepEqual(empty, { items: [], deferred: 0, updatedAt: null });
  assert.ok(Object.isFrozen(empty), 'the empty state is frozen');
  assert.ok(Object.isFrozen(empty.items), 'the empty items array is frozen');

  const items = [carryItem('dev-carry-1'), carryItem('dev-carry-2', { sizeRatio: 1.5 })];
  const written = STATE.writeCarryQueue({
    desk,
    items,
    deferred: 2,
    now: '2026-12-09T12:00:00+08:00',
  });
  assert.deepEqual(written, {
    items,
    count: 2,
    deferred: 2,
    updatedAt: '2026-12-09T12:00:00+08:00',
  });
  assert.ok(Object.isFrozen(written), 'the write summary is frozen');
  assert.ok(Object.isFrozen(written.items), 'the write summary items are frozen');

  const raw = JSON.parse(fs.readFileSync(desk.paths.carryQueue, 'utf8'));
  assert.deepEqual(raw, {
    updatedAt: '2026-12-09T12:00:00+08:00',
    items,
    deferred: 2,
  });
  assert.deepEqual(
    fs.readdirSync(desk.recordsDir).filter((name) => name.includes('.tmp-')),
    [],
    'no temporary files remain after the atomic write',
  );

  const reopened = STATE.openDesk({ recordsDir: desk.recordsDir });
  const read = STATE.readCarryQueue({ desk: reopened });
  assert.deepEqual(read, {
    items,
    deferred: 2,
    updatedAt: '2026-12-09T12:00:00+08:00',
  });
  assert.ok(Object.isFrozen(read), 'the read state is frozen');
  assert.ok(Object.isFrozen(read.items), 'the read items are frozen');

  const defaulted = STATE.writeCarryQueue({
    desk,
    items: [],
    now: '2026-12-09T12:00:00Z',
  });
  assert.equal(defaulted.count, 0, 'deferred defaults to zero');
  assert.equal(defaulted.deferred, 0);
  assert.equal(
    defaulted.updatedAt,
    '2026-12-09T20:00:00.000+08:00',
    'the updated timestamp is persisted in the declared +08:00 zone',
  );
});

test('writeCarryQueue enforces the cap and validates inputs with bounded TypeErrors (K2)', (t) => {
  assert.equal(typeof STATE.writeCarryQueue, 'function', 'writeCarryQueue is exported');
  const CANARY = 'CANARY-SECRET-123';
  const long = `${CANARY}${'A'.repeat(5000 - CANARY.length)}`;
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'carry-validation') });
  const validItem = carryItem('valid');

  const valid = STATE.writeCarryQueue({ desk, items: [validItem], deferred: 1, now: NOW });
  assert.equal(valid.count, 1);
  const before = fs.readFileSync(desk.paths.carryQueue, 'utf8');

  const sixItems = Array.from({ length: 6 }, (_, index) => carryItem(`six-${index}`));
  const cases = [
    ['invalid now', { items: [], now: 'not-a-timestamp' }],
    ['missing now', { items: [] }],
    ['items not array', { items: 'items', now: NOW }],
    ['items null', { items: null, now: NOW }],
    ['items too many', { items: sixItems, now: NOW }],
    ['item null', { items: [null], now: NOW }],
    ['item string', { items: ['item'], now: NOW }],
    ['item array', { items: [[]], now: NOW }],
    ['item date', { items: [new Date()], now: NOW }],
    ['deferred negative', { items: [], deferred: -1, now: NOW }],
    ['deferred fraction', { items: [], deferred: 1.5, now: NOW }],
    ['deferred string', { items: [], deferred: '2', now: NOW }],
    ['deferred non-finite', { items: [], deferred: Number.POSITIVE_INFINITY, now: NOW }],
    ['deferred long hostile', { items: [], deferred: { toJSON: () => { throw new Error(long); } }, now: NOW }],
  ];
  for (const [label, args] of cases) {
    assert.throws(
      () => STATE.writeCarryQueue({ desk, ...args }),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
        const message = String(error.message);
        assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
        assert.ok(!message.includes(CANARY), `${label}: canary absent`);
        return true;
      },
      label,
    );
    assert.equal(
      fs.readFileSync(desk.paths.carryQueue, 'utf8'),
      before,
      `${label}: an invalid write leaves the persisted queue unchanged`,
    );
  }

  assert.throws(
    () => STATE.writeCarryQueue({ desk, items: [validItem], now: { toString: () => long } }),
    (error) => {
      assert.ok(error instanceof TypeError, 'hostile now throws a TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, `hostile now message bounded (${message.length})`);
      assert.ok(!message.includes(CANARY), 'hostile now canary absent');
      return true;
    },
  );
});

test('readCarryQueue reports a corrupt or invalid queue naming the file and never resets it (K2)', (t) => {
  assert.equal(typeof STATE.readCarryQueue, 'function', 'readCarryQueue is exported');
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'carry-corrupt') });
  const file = desk.paths.carryQueue;

  const invalidPayloads = [
    ['not JSON', '{not json'],
    ['array', '[]'],
    ['null', 'null'],
    ['string', '"queue"'],
    ['number', '42'],
    ['items missing', JSON.stringify({ deferred: 0, updatedAt: null })],
    ['items object', JSON.stringify({ items: {}, deferred: 0, updatedAt: null })],
    [
      'items too many',
      JSON.stringify({
        items: Array.from({ length: 6 }, (_, index) => carryItem(`i-${index}`)),
        deferred: 0,
        updatedAt: null,
      }),
    ],
    ['item string', JSON.stringify({ items: ['x'], deferred: 0, updatedAt: null })],
    ['item null', JSON.stringify({ items: [null], deferred: 0, updatedAt: null })],
    ['deferred missing', JSON.stringify({ items: [], updatedAt: null })],
    ['deferred negative', JSON.stringify({ items: [], deferred: -1, updatedAt: null })],
    ['deferred fraction', JSON.stringify({ items: [], deferred: 1.5, updatedAt: null })],
    ['deferred string', JSON.stringify({ items: [], deferred: '2', updatedAt: null })],
    ['updatedAt missing', JSON.stringify({ items: [], deferred: 0 })],
    ['updatedAt invalid', JSON.stringify({ items: [], deferred: 0, updatedAt: 'not-a-timestamp' })],
    ['updatedAt number', JSON.stringify({ items: [], deferred: 0, updatedAt: 123 })],
  ];
  for (const [label, payload] of invalidPayloads) {
    fs.writeFileSync(file, payload, 'utf8');
    assert.throws(
      () => STATE.readCarryQueue({ desk }),
      (error) => {
        assert.ok(error instanceof STATE.StateCorruptionError, `${label}: StateCorruptionError`);
        assert.match(String(error.message), /carry-queue\.json/i, `${label}: names the file`);
        return true;
      },
      label,
    );
    assert.equal(fs.readFileSync(file, 'utf8'), payload, `${label}: the corrupt file is not reset`);
  }

  const validItems = Array.from({ length: 5 }, (_, index) => carryItem(`ok-${index}`));
  fs.writeFileSync(
    file,
    `${JSON.stringify({ items: validItems, deferred: 4, updatedAt: '2026-12-09T12:00:00+08:00' })}\n`,
    'utf8',
  );
  assert.deepEqual(STATE.readCarryQueue({ desk }), {
    items: validItems,
    deferred: 4,
    updatedAt: '2026-12-09T12:00:00+08:00',
  });
  fs.writeFileSync(
    file,
    `${JSON.stringify({ items: [], deferred: 0, updatedAt: null })}\n`,
    'utf8',
  );
  assert.deepEqual(STATE.readCarryQueue({ desk }), { items: [], deferred: 0, updatedAt: null });
});

test('writeCarryQueue refuses to silently reset a corrupt queue file (K2)', (t) => {
  assert.equal(typeof STATE.writeCarryQueue, 'function', 'writeCarryQueue is exported');
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'carry-write-corrupt') });
  fs.writeFileSync(desk.paths.carryQueue, '{not json', 'utf8');
  assert.throws(
    () => STATE.writeCarryQueue({ desk, items: [carryItem('new')], deferred: 0, now: NOW }),
    (error) => {
      assert.ok(error instanceof STATE.StateCorruptionError, 'writing over corrupt state is refused');
      assert.match(String(error.message), /carry-queue\.json/i, 'the error names the file');
      return true;
    },
  );
  assert.equal(fs.readFileSync(desk.paths.carryQueue, 'utf8'), '{not json', 'the corrupt queue is left intact');
});

test('finishRun persists the daily carry queue on completion and returns the frozen summary (K2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'carry-finish') });
  const run = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: NOW });
  const items = [carryItem('carry-a'), carryItem('carry-b')];
  const periodEnd = '2026-12-09T20:00:00+08:00';
  const done = STATE.finishRun({
    desk,
    run: run.run,
    period: { end: periodEnd, uncovered: null },
    carry: { items, deferred: 3 },
  });
  assert.equal(done.completed, true);
  assert.equal(done.marker, periodEnd);
  assert.deepEqual(done.carry, {
    items,
    count: 2,
    deferred: 3,
    updatedAt: periodEnd,
  });
  assert.ok(Object.isFrozen(done.carry), 'the returned carry summary is frozen');
  assert.deepEqual(STATE.readCarryQueue({ desk }), {
    items,
    deferred: 3,
    updatedAt: periodEnd,
  });
  assert.equal(STATE.readCompletionMarkers({ desk }).daily, periodEnd);
  assert.equal(fs.existsSync(desk.paths.lock), false, 'completion releases the lock');

  // A period end in Z persists its declared-zone equivalent.
  const run2 = STATE.beginRun({
    desk,
    cadence: 'daily',
    owner: 'reader',
    now: '2026-12-10T12:00:00+08:00',
  });
  const done2 = STATE.finishRun({
    desk,
    run: run2.run,
    period: { end: '2026-12-10T12:00:00Z', uncovered: null },
    carry: { items: [carryItem('carry-c')], deferred: 0 },
  });
  assert.equal(done2.carry.updatedAt, '2026-12-10T20:00:00.000+08:00');
  assert.equal(STATE.readCarryQueue({ desk }).updatedAt, '2026-12-10T20:00:00.000+08:00');
});

test('finishRun without carry leaves the carry queue file unchanged (K2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'carry-untouched') });
  const run1 = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: NOW });
  STATE.finishRun({
    desk,
    run: run1.run,
    period: { end: NOW, uncovered: null },
    carry: { items: [carryItem('kept')], deferred: 1 },
  });
  const before = fs.readFileSync(desk.paths.carryQueue, 'utf8');

  const run2 = STATE.beginRun({
    desk,
    cadence: 'daily',
    owner: 'reader',
    now: '2026-12-10T12:00:00+08:00',
  });
  const done = STATE.finishRun({
    desk,
    run: run2.run,
    period: { end: '2026-12-10T12:00:00+08:00', uncovered: null },
  });
  assert.equal(done.completed, true);
  assert.equal('carry' in done, false, 'no carry summary is returned when carry is omitted');
  assert.equal(fs.readFileSync(desk.paths.carryQueue, 'utf8'), before, 'the persisted queue is untouched');

  const run3 = STATE.beginRun({
    desk,
    cadence: 'weekly',
    owner: 'reader',
    now: '2026-12-11T12:00:00+08:00',
  });
  const weekly = STATE.finishRun({
    desk,
    run: run3.run,
    period: { end: '2026-12-11T12:00:00+08:00', uncovered: null },
  });
  assert.equal(weekly.completed, true);
  assert.equal(fs.readFileSync(desk.paths.carryQueue, 'utf8'), before, 'a non-daily run leaves the queue untouched');

  // A desk with no carry queue file creates none when carry is omitted.
  const fresh = STATE.openDesk({ recordsDir: path.join(root, 'carry-untouched-fresh') });
  const freshRun = STATE.beginRun({ desk: fresh, cadence: 'daily', owner: 'reader', now: NOW });
  STATE.finishRun({ desk: fresh, run: freshRun.run, period: { end: NOW, uncovered: null } });
  assert.equal(fs.existsSync(fresh.paths.carryQueue), false, 'no carry queue file is created without carry');
});

test('finishRun refuses carry for a non-daily cadence before any state write (K2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'carry-non-daily') });
  const weeklyRun = STATE.beginRun({ desk, cadence: 'weekly', owner: 'reader', now: NOW });
  const markersBefore = readFileIfExists(desk.paths.markers);
  const recordsBefore = STATE.readRecords({ desk }).length;
  assert.throws(
    () =>
      STATE.finishRun({
        desk,
        run: weeklyRun.run,
        period: { end: NOW, uncovered: null },
        carry: { items: [], deferred: 0 },
      }),
    (error) => {
      assert.ok(error instanceof TypeError, 'weekly carry is a TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, `message bounded (${message.length})`);
      assert.match(message, /daily/i, 'the message names the daily cadence');
      return true;
    },
  );
  assert.equal(readFileIfExists(desk.paths.markers), markersBefore, 'markers are unchanged');
  assert.equal(STATE.readRecords({ desk }).length, recordsBefore, 'no record is written');
  assert.equal(fs.existsSync(desk.paths.carryQueue), false, 'no carry file is created');
  assert.equal(fs.existsSync(desk.paths.lock), true, 'the run lock is still held');
  STATE.abortRun({ desk, run: weeklyRun.run });
});

test('finishRun validates the carry shape before any state write (K2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'carry-invalid-finish') });
  const run = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: NOW });
  const markersBefore = readFileIfExists(desk.paths.markers);
  const recordsBefore = STATE.readRecords({ desk }).length;
  const cases = [
    ['carry string', 'carry'],
    ['carry array', []],
    ['items missing', { deferred: 0 }],
    ['items not array', { items: 'items', deferred: 0 }],
    ['items too many', { items: Array.from({ length: 6 }, (_, i) => carryItem(`c-${i}`)), deferred: 0 }],
    ['item non-object', { items: ['item'], deferred: 0 }],
    ['deferred missing', { items: [] }],
    ['deferred negative', { items: [], deferred: -1 }],
    ['deferred fraction', { items: [], deferred: 0.5 }],
    ['deferred string', { items: [], deferred: '0' }],
  ];
  for (const [label, carry] of cases) {
    assert.throws(
      () =>
        STATE.finishRun({
          desk,
          run: run.run,
          period: { end: NOW, uncovered: null },
          carry,
        }),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: TypeError`);
        const message = String(error.message);
        assert.ok(message.length <= 300, `${label}: bounded (${message.length})`);
        return true;
      },
      label,
    );
    assert.equal(readFileIfExists(desk.paths.markers), markersBefore, `${label}: markers unchanged`);
    assert.equal(STATE.readRecords({ desk }).length, recordsBefore, `${label}: records unchanged`);
    assert.equal(fs.existsSync(desk.paths.carryQueue), false, `${label}: no carry file written`);
  }
  const done = STATE.finishRun({
    desk,
    run: run.run,
    period: { end: NOW, uncovered: null },
    carry: { items: [carryItem('valid')], deferred: 0 },
  });
  assert.equal(done.completed, true, 'a valid carry completes the run');
  const persisted = STATE.readCarryQueue({ desk });
  assert.equal(persisted.items.length, 1, 'the valid carry queue is persisted');
  assert.equal(persisted.deferred, 0);
});

test('finishRun reports a corrupt carry queue instead of resetting it (K2)', (t) => {
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'carry-finish-corrupt') });
  fs.writeFileSync(desk.paths.carryQueue, '{not json', 'utf8');
  const run = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: NOW });
  const markersBefore = readFileIfExists(desk.paths.markers);
  assert.throws(
    () =>
      STATE.finishRun({
        desk,
        run: run.run,
        period: { end: NOW, uncovered: null },
        carry: { items: [carryItem('new')], deferred: 0 },
      }),
    (error) => {
      assert.ok(error instanceof STATE.StateCorruptionError, 'corrupt carry state is surfaced');
      assert.match(String(error.message), /carry-queue\.json/i, 'the error names the file');
      return true;
    },
  );
  assert.equal(fs.readFileSync(desk.paths.carryQueue, 'utf8'), '{not json', 'the corrupt queue is left intact');
  assert.equal(readFileIfExists(desk.paths.markers), markersBefore, 'the completion marker is unmoved');
  STATE.abortRun({ desk, run: run.run });
});

test('a persisted daily carry queue survives a gap and its items are consumed, not dropped (K2)', (t) => {
  assert.equal(typeof STATE.readCarryQueue, 'function', 'readCarryQueue is exported');
  assert.equal(typeof STATE.writeCarryQueue, 'function', 'writeCarryQueue is exported');
  assert.equal(typeof MARKET.planDailySelection, 'function', 'planDailySelection is exported');
  const root = tempRoot(t);
  const desk = STATE.openDesk({ recordsDir: path.join(root, 'carry-gap') });
  const items = (prefix, count, startRatio, startHour) =>
    Array.from({ length: count }, (_, index) =>
      carryItem(`${prefix}-${index + 1}`, {
        sizeRatio: startRatio - index,
        publicationTime: `2026-12-${String(startHour).padStart(2, '0')}T09:00:00+08:00`,
      }),
    );

  // Day 1: seven qualifying items -> five selected, two carried.
  const day1 = MARKET.planDailySelection({
    newItems: items('d1', 7, 7, 1),
    carriedItems: [],
  });
  assert.deepEqual(day1.carry.items.map((item) => item.id), ['d1-6', 'd1-7']);
  const run1 = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: '2026-12-01T12:00:00+08:00' });
  const done1 = STATE.finishRun({
    desk,
    run: run1.run,
    period: { end: '2026-12-01T12:00:00+08:00', uncovered: null },
    carry: { items: day1.carry.items, deferred: day1.carry.deferred },
  });
  assert.equal(done1.carry.count, 2);
  assert.equal(done1.carry.updatedAt, '2026-12-01T12:00:00+08:00');
  assert.deepEqual(STATE.readCarryQueue({ desk }).items.map((item) => item.id), ['d1-6', 'd1-7']);

  // Day 4, after a gap: the persisted queue joins new items; one item is consumed and one rolls over.
  const persisted1 = STATE.readCarryQueue({ desk });
  const day4 = MARKET.planDailySelection({
    newItems: items('d4', 4, 10, 4),
    carriedItems: persisted1.items,
  });
  assert.deepEqual(day4.selected.map((item) => item.id), ['d4-1', 'd4-2', 'd4-3', 'd4-4', 'd1-6']);
  assert.deepEqual(day4.carry.items.map((item) => item.id), ['d1-7']);
  assert.deepEqual(day4.carry.incoming, { merged: 2, selected: 1 });
  const run4 = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: '2026-12-04T12:00:00+08:00' });
  STATE.finishRun({
    desk,
    run: run4.run,
    period: { end: '2026-12-04T12:00:00+08:00', uncovered: null },
    carry: { items: day4.carry.items, deferred: day4.carry.deferred },
  });
  assert.deepEqual(STATE.readCarryQueue({ desk }).items.map((item) => item.id), ['d1-7']);

  // Day 7, after another gap: the remaining carried item is outranked but still carried, not dropped.
  const persisted2 = STATE.readCarryQueue({ desk });
  assert.deepEqual(persisted2.items.map((item) => item.id), ['d1-7']);
  const day7 = MARKET.planDailySelection({
    newItems: items('d7', 9, 30, 7),
    carriedItems: persisted2.items,
  });
  assert.equal(day7.selected.length, 5);
  assert.ok(
    day7.carry.items.some((item) => item.id === 'd1-7'),
    'the carried item remains in the outgoing queue until consumed',
  );
  assert.equal(day7.carry.incoming.selected, 0);
  const run7 = STATE.beginRun({ desk, cadence: 'daily', owner: 'reader', now: '2026-12-07T12:00:00+08:00' });
  STATE.finishRun({
    desk,
    run: run7.run,
    period: { end: '2026-12-07T12:00:00+08:00', uncovered: null },
    carry: { items: day7.carry.items, deferred: day7.carry.deferred },
  });
  const persisted3 = STATE.readCarryQueue({ desk });
  assert.ok(persisted3.items.some((item) => item.id === 'd1-7'), 'the item persisted across the gap');

  // Day 10: a quiet day for new items consumes the carried item from the persisted queue.
  const day10 = MARKET.planDailySelection({ newItems: [], carriedItems: persisted3.items });
  assert.ok(day10.selected.some((item) => item.id === 'd1-7'), 'the carried item is finally consumed');
  assert.equal(day10.carry.incoming.merged, persisted3.items.length);
  assert.equal(day10.carry.incoming.selected, persisted3.items.length);
});
