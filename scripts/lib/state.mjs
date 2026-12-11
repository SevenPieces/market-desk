/**
 * Market Desk — the durable local record store and its run lock (design
 * NFR-11, NFR-12, NFR-13, 9.5, 9.10, A.8).
 *
 * Records live in one records directory outside the skill tree, resolved from
 * the environment or the home directory so replacing the skill files finds the
 * same archive. Every write stays inside the records directory the caller
 * passes. Serialization is a single lock file: a second record-modifying run
 * while one is active is refused, never interleaved. Retention is indefinite
 * and no automatic deletion path exists; this module exports no delete, prune,
 * purge or sweep operation.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

/** The environment variable that overrides the records directory. */
export const RECORDS_DIR_ENV = 'MARKET_DESK_RECORDS_DIR';

/** Retention policy of the record store. */
export const RETENTION = Object.freeze({
  indefinite: true,
  automaticDeletion: false,
  requiresExplicitReaderAction: true,
});

const CADENCE_KEYS = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'];

/**
 * Resolve the records directory. The environment override wins; otherwise the
 * directory is `<homedir>/.market-desk`. The skill install directory and the
 * current working directory are never consulted, so a replaced skill finds the
 * same records.
 */
export function resolveRecordsDir({ env = process.env, homedir = os.homedir() } = {}) {
  const override = env?.[RECORDS_DIR_ENV];
  if (typeof override === 'string' && override.trim().length > 0) {
    return path.resolve(override);
  }
  return path.join(homedir, '.market-desk');
}

/**
 * Open the desk: create the records root once and return its fixed paths. A
 * second open of the same directory creates no second archive.
 */
export function openDesk({ recordsDir, env = process.env, homedir = os.homedir() } = {}) {
  const root = path.resolve(recordsDir ?? resolveRecordsDir({ env, homedir }));
  const existed = fs.existsSync(root);

  fs.mkdirSync(root, { recursive: true });

  const paths = {
    records: path.join(root, 'records'),
    archive: path.join(root, 'archive'),
    markers: path.join(root, 'completion-markers.json'),
    lock: path.join(root, 'run.lock'),
    runState: path.join(root, 'run-state.json'),
  };

  fs.mkdirSync(paths.records, { recursive: true });
  fs.mkdirSync(paths.archive, { recursive: true });

  return { recordsDir: root, paths, created: !existed };
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, value) {
  const temp = `${file}.tmp-${process.pid}-${randomUUID()}`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temp, file);
}

/** Acquire the run lock. A lock already held is refused, not waited on. */
export function acquireLock({ desk, owner, now } = {}) {
  const lockPath = desk.paths.lock;
  let handle;
  try {
    handle = fs.openSync(lockPath, 'wx');
  } catch (error) {
    if (error && error.code === 'EEXIST') {
      return { acquired: false, reason: `lock already held: ${lockPath}` };
    }
    return { acquired: false, reason: `lock could not be created: ${String(error)}` };
  }

  try {
    fs.writeFileSync(handle, `${JSON.stringify({ owner, now, pid: process.pid })}\n`, 'utf8');
  } finally {
    fs.closeSync(handle);
  }
  return { acquired: true, owner, lockPath };
}

/** Release the run lock. */
export function releaseLock({ desk } = {}) {
  const lockPath = desk.paths.lock;
  if (!fs.existsSync(lockPath)) return { released: false, reason: 'no lock held' };
  fs.unlinkSync(lockPath);
  return { released: true };
}

/**
 * Begin a record-modifying run. The lock is taken for the whole run; a second
 * run while one is active is refused with no interleaved write. When the
 * persisted state for the run's cadence is a failed run, the run carries
 * `retryingFailedRun: true` and the failure point as `resumeFrom`; otherwise
 * it is an ordinary run with `retryingFailedRun: false` and `resumeFrom: null`.
 */
export function beginRun({ desk, cadence, owner, now } = {}) {
  const lock = acquireLock({ desk, owner, now });
  if (!lock.acquired) return { acquired: false, reason: lock.reason };

  const failed = readRunState({ desk })[cadence] ?? null;
  const retryingFailedRun = failed?.status === 'failed';

  return {
    acquired: true,
    run: {
      id: `run-${randomUUID()}`,
      cadence,
      owner,
      startedAt: now,
      retryingFailedRun,
      resumeFrom: retryingFailedRun ? (failed.resumeFrom ?? null) : null,
    },
    lock,
  };
}

/**
 * Read the persisted last-run state per cadence: null when no run is marked,
 * otherwise the failed-run entry `{ status, runId, cadence, reason, startedAt,
 * resumeFrom }`. The state survives a freshly opened desk for the same records
 * directory.
 */
export function readRunState({ desk } = {}) {
  const stored = readJson(desk.paths.runState, {});
  const state = {};
  for (const cadence of CADENCE_KEYS) {
    state[cadence] = stored?.[cadence] ?? null;
  }
  return state;
}

/**
 * Clear a failed-run mark for one cadence once a later run of that cadence
 * completes: the recorded failure is the last-run state only until the retry
 * supersedes it. The other cadences are preserved.
 */
function clearFailedRunState(desk, cadence) {
  const stored = readJson(desk.paths.runState, null);
  if (!stored || stored[cadence]?.status !== 'failed') return;
  const next = { ...stored };
  delete next[cadence];
  writeJsonAtomic(desk.paths.runState, next);
}

/** Read all five completion markers; unset markers are null. */
export function readCompletionMarkers({ desk } = {}) {
  const stored = readJson(desk.paths.markers, {});
  const markers = {};
  for (const cadence of CADENCE_KEYS) {
    markers[cadence] = stored?.[cadence] ?? null;
  }
  return markers;
}

/** Write one completion marker, preserving the other four. */
export function writeCompletionMarker({ desk, cadence, marker } = {}) {
  const stored = readJson(desk.paths.markers, {});
  const next = { ...stored, [cadence]: marker };
  writeJsonAtomic(desk.paths.markers, next);
  return { cadence, marker };
}

/**
 * Complete a run: advance the completion marker to the covered end, carry the
 * uncovered period, and release the lock.
 */
export function finishRun({ desk, run, period } = {}) {
  const marker = period.end;
  writeCompletionMarker({ desk, cadence: run.cadence, marker });
  clearFailedRunState(desk, run.cadence);
  releaseLock({ desk });
  return { completed: true, marker, uncovered: period.uncovered ?? null };
}

/**
 * Mark a run failed part-way: persist the failed run for its cadence with the
 * point where it stopped, leave the completion marker unmoved, keep the records
 * written before the failure, and release the lock. The next run of that
 * cadence resumes from the failure point.
 */
export function failRun({ desk, run, reason, stoppedAt } = {}) {
  const stored = readJson(desk.paths.runState, {});
  const next = {
    ...stored,
    [run.cadence]: {
      status: 'failed',
      runId: run.id,
      cadence: run.cadence,
      reason,
      startedAt: run.startedAt,
      resumeFrom: stoppedAt,
    },
  };
  writeJsonAtomic(desk.paths.runState, next);
  releaseLock({ desk });
  return {
    failed: true,
    run: run.id,
    cadence: run.cadence,
    reason,
    resumeFrom: stoppedAt,
    markerUnmoved: true,
    retryAt: 'next_cadence',
  };
}

/**
 * Abort a run: leave the completion marker unmoved and earlier records intact;
 * only the lock is released.
 */
export function abortRun({ desk, run } = {}) {
  releaseLock({ desk });
  return { aborted: true, run: run.id };
}

function recordsLogPath(desk) {
  return path.join(desk.paths.records, 'records.jsonl');
}

/** Append one record to the record log. Records are append-only. */
export function writeRecord({ desk, record } = {}) {
  const id = record.id ?? `record-${randomUUID()}`;
  const entry = { id, kind: record.kind, content: record.content };
  const file = recordsLogPath(desk);
  fs.appendFileSync(file, `${JSON.stringify(entry)}\n`, 'utf8');
  return { id, path: file };
}

/** Read every persisted record. */
export function readRecords({ desk } = {}) {
  const file = recordsLogPath(desk);
  let content;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }

  return content
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));
}
