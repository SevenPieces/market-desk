/**
 * Market Desk — the durable local record store and its run lock (design
 * NFR-11, NFR-12, NFR-13, 9.5, 9.10, A.8).
 *
 * Records live in one records directory outside the skill tree, resolved from
 * the environment or the home directory so replacing the skill files finds the
 * same archive. Every write stays inside the records directory the caller
 * passes. Serialization is a single lock file: a second record-modifying run
 * while one is active is refused, never interleaved, and each lock carries the
 * owning run's token so a run can release only its own lock. A lock whose owner
 * process is no longer running is recovered as a failed run instead of
 * bricking the desk. Persisted state that cannot be read is surfaced as a
 * visible state-corruption error naming the file, never silently reset.
 * Retention is indefinite and no automatic deletion path exists; this module
 * exports no prune, purge or sweep operation.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { boundedValue, isTimestamp, toMillis } from './time.mjs';
/** Validate a cadence key without coercing hostile objects. */
function cadenceKey(value, where) {
  if (typeof value !== 'string' || !CADENCE_KEYS.includes(value)) {
    throw new TypeError(`${where}: invalid cadence ${boundedValue(value)}`);
  }
  return value;
}

/** Read a run's cadence safely, mapping getter/throwing values to bounded TypeErrors. */
function runCadenceKey(run, where) {
  if (!isPlainObject(run)) {
    throw new TypeError(`${where}: invalid run`);
  }
  let value;
  try {
    value = run.cadence;
  } catch {
    throw new TypeError(`${where}: invalid run cadence [unprintable]`);
  }
  if (typeof value !== 'string' || !CADENCE_KEYS.includes(value)) {
    throw new TypeError(`${where}: invalid run cadence ${boundedValue(value)}`);
  }
  return value;
}

/** Describe a caught lock-write error without echoing its message payload. */
function lockErrorReason(error) {
  let code;
  try {
    code = error !== null && typeof error === 'object' ? error.code : undefined;
  } catch {
    code = undefined;
  }
  return typeof code === 'string'
    ? `lock could not be created (${boundedValue(code)})`
    : 'lock could not be created';
}


/** A valid owner label: non-empty trimmed string of bounded length. */
function isValidOwner(owner) {
  return typeof owner === 'string' && owner.trim().length > 0 && owner.length <= 120;
}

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
 * A persisted state file exists but cannot be read as the state it claims to
 * be. The message names the file so the failure is diagnosable from the output
 * alone; the corruption is surfaced, never silently replaced by an empty state.
 */
export class StateCorruptionError extends Error {
  constructor(file, detail, cause) {
    const collapseRuns = (value) =>
      value.replace(/([\s\S])\1{63,}/g, (run, ch) => `${ch.repeat(8)}...[${run.length} chars]`);
    let pathLabel = diagnosticPath(file);
    const leadingSpaceRun = pathLabel.match(/^ +/);
    if (leadingSpaceRun !== null && leadingSpaceRun[0].length >= 63) {
      const originalCount = originalLeadingSpaceCharCount(file, leadingSpaceRun[0].length);
      pathLabel = `${' '.repeat(8)}...[${originalCount} chars]${pathLabel.slice(leadingSpaceRun[0].length)}`;
    }
    pathLabel = collapseRuns(pathLabel);
    const messageDetail = detail ? diagnosticDetail(detail) : '';
    const separator = messageDetail && !pathLabel.endsWith(' ') ? ' ' : '';
    let message = `corrupt persisted state: ${pathLabel}${messageDetail ? `${separator}(${messageDetail})` : ''}`;
    message = collapseRuns(message);
    if (message.length > 300) message = `${message.slice(0, 297)}...`;
    super(message);
    this.name = 'StateCorruptionError';
    this.code = 'STATE_CORRUPTION';
    this.file = file;
    if (cause !== undefined) this.cause = cause;
  }
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  let proto;
  try {
    proto = Object.getPrototypeOf(value);
  } catch {
    return false;
  }
  return proto === Object.prototype || proto === null;
}

/** Bounded diagnostic path: keep normal short paths; ellipsize long names/runs. */
function sanitizeLineTerminators(value) {
  return value.replace(/\r\n?|\n|\u2028|\u2029/g, ' ');
}

function diagnosticPath(file) {
  if (typeof file !== 'string') return '[unprintable]';
  const text = sanitizeLineTerminators(file);
  const trimmed = text.replace(/[\\/]+$/, '');
  const lastSlash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  const base = lastSlash >= 0 ? trimmed.slice(lastSlash + 1) : trimmed;
  const ellipsize = (value) => `${value.slice(0, 40)}...${value.slice(-40)}`;
  const hasLongRun = (value) => /([\s\S])\1{63,}/.test(value);
  if (base.length === 0) {
    if (text.length > 160 || hasLongRun(text)) {
      let bounded = boundedValue(text, 120);
      if (hasLongRun(bounded)) bounded = ellipsize(bounded);
      return `…/${bounded}`;
    }
    return text;
  }
  let display;
  if (base.length > 120) {
    display = `…/${ellipsize(base)}`;
  } else if (text.length > 160) {
    display = `…/${base}`;
  } else {
    display = text;
  }
  if (hasLongRun(display)) {
    if (base.length > 80 || hasLongRun(base)) {
      display = `…/${ellipsize(base)}`;
    } else {
      display = `…/${base || boundedValue(text, 40)}`;
    }
  }
  return display;
}

/** Count original leading characters whose sanitized form is the leading space run. */
function originalLeadingSpaceCharCount(file, sanitizedRunLength) {
  if (typeof file !== 'string' || sanitizedRunLength <= 0) return sanitizedRunLength;
  const tokens = file.match(/\r\n?|\n|\u2028|\u2029|[^\r\n\u2028\u2029]/g) ?? [];
  let count = 0;
  let spaces = 0;
  for (const token of tokens) {
    if (spaces >= sanitizedRunLength) break;
    const isSpaceToken =
      token === ' ' ||
      token === '\r\n' ||
      token === '\r' ||
      token === '\n' ||
      token === '\u2028' ||
      token === '\u2029';
    if (!isSpaceToken) break;
    count += token.length;
    spaces += 1;
  }
  return count > 0 ? count : sanitizedRunLength;
}

/** Bound a diagnostic detail so no state error message can grow unbounded. */
function diagnosticDetail(detail) {
  if (typeof detail !== 'string') return '[unprintable]';
  if (detail.length === 0) return '';
  const clean = sanitizeLineTerminators(detail);
  if (detail.length > 120 || /([\s\S])\1{63,}/.test(clean)) {
    return `[value of ${detail.length} chars]`;
  }
  return clean;
}

/** A bounded rendering of an offending value: never echo unbounded content. */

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
    carryQueue: path.join(root, 'carry-queue.json'),
  };

  fs.mkdirSync(paths.records, { recursive: true });
  fs.mkdirSync(paths.archive, { recursive: true });

  return { recordsDir: root, paths, created: !existed };
}

/**
 * Read one persisted JSON state file. A missing file is the documented empty
 * state; anything else — an unreadable file or text that is not JSON — is a
 * visible state-corruption error naming the file.
 */
function readJson(file, fallback) {
  let content;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return fallback;
    throw new StateCorruptionError(file, `could not be read (${boundedValue(error?.code ?? 'error', 30)})`, error);
  }
  try {
    return JSON.parse(content);
  } catch (error) {
    throw new StateCorruptionError(file, 'not valid JSON', error);
  }
}

function assertStateObject(file, value, label) {
  if (!isPlainObject(value)) {
    throw new StateCorruptionError(file, `${label} is not a JSON object`);
  }
  return value;
}

function writeJsonAtomic(file, value) {
  const temp = `${file}.tmp-${process.pid}-${randomUUID()}`;
  let serialized;
  try {
    serialized = JSON.stringify(value, null, 2);
  } catch {
    throw new TypeError('state could not be serialized: invalid or unprintable value');
  }
  if (typeof serialized !== 'string') {
    throw new TypeError('state could not be serialized: invalid or unprintable value');
  }
  fs.writeFileSync(temp, `${serialized}\n`, 'utf8');
  fs.renameSync(temp, file);
}

/** The daily carry queue is capped at five items per run (FR-11). */
const CARRY_QUEUE_CAP = 5;

/** A missing carry-queue file is the documented empty state. */
const CARRY_QUEUE_MISSING = Symbol('carry-queue-missing');

function carryQueuePath(desk, where) {
  if (desk === null || typeof desk !== 'object') {
    throw new TypeError(`${where}: invalid desk`);
  }
  let file;
  try {
    file = desk.paths?.carryQueue;
  } catch {
    throw new TypeError(`${where}: invalid desk`);
  }
  if (typeof file !== 'string' || file.length === 0) {
    throw new TypeError(`${where}: invalid desk`);
  }
  return file;
}

function emptyCarryQueueState() {
  return Object.freeze({ items: Object.freeze([]), deferred: 0, updatedAt: null });
}

/** Validate the persisted carry-queue shape; any violation names the file. */
function validateCarryQueueShape(file, stored) {
  if (!isPlainObject(stored)) {
    throw new StateCorruptionError(file, 'carry queue is not a JSON object');
  }
  let items;
  let deferred;
  let updatedAt;
  try {
    items = stored.items;
    deferred = stored.deferred;
    updatedAt = stored.updatedAt;
  } catch {
    throw new StateCorruptionError(file, 'carry queue fields are unreadable');
  }
  if (!Array.isArray(items) || items.length > CARRY_QUEUE_CAP) {
    throw new StateCorruptionError(file, 'invalid carry queue items');
  }
  for (let index = 0; index < items.length; index += 1) {
    let item;
    try {
      item = items[index];
    } catch {
      throw new StateCorruptionError(file, `invalid carry queue item ${index}`);
    }
    if (!isPlainObject(item)) {
      throw new StateCorruptionError(file, `invalid carry queue item ${index}`);
    }
  }
  if (!Number.isInteger(deferred) || deferred < 0) {
    throw new StateCorruptionError(file, 'invalid carry queue deferred count');
  }
  if (updatedAt !== null && !isTimestamp(updatedAt)) {
    throw new StateCorruptionError(file, 'invalid carry queue updatedAt');
  }
  return { items, deferred, updatedAt };
}

/** Validate caller-supplied carry items and deferred count with bounded errors. */
function validateCarryInputs(items, deferred, where) {
  if (!Array.isArray(items)) {
    throw new TypeError(`${where}: carry items must be an array`);
  }
  if (items.length > CARRY_QUEUE_CAP) {
    throw new TypeError(`${where}: daily carry queue is capped at five, saw ${items.length} items`);
  }
  const validated = [];
  for (let index = 0; index < items.length; index += 1) {
    let item;
    try {
      item = items[index];
    } catch {
      throw new TypeError(`${where}: carry item ${index} is unreadable`);
    }
    if (!isPlainObject(item)) {
      throw new TypeError(`${where}: carry item ${index} must be a plain object`);
    }
    validated.push(item);
  }
  if (!Number.isInteger(deferred) || deferred < 0) {
    throw new TypeError(
      `${where}: carry deferred count must be a non-negative integer, saw ${boundedValue(deferred)}`,
    );
  }
  return { items: validated, deferred };
}

/**
 * Read the persisted daily carry queue (K2, FR-11). A missing file is the
 * empty state; a corrupt or invalid file is a visible state-corruption error
 * naming `carry-queue.json`, never silently reset. The returned state and its
 * item array are frozen.
 */
export function readCarryQueue({ desk } = {}) {
  const file = carryQueuePath(desk, 'readCarryQueue');
  const stored = readJson(file, CARRY_QUEUE_MISSING);
  if (stored === CARRY_QUEUE_MISSING) return emptyCarryQueueState();
  const { items, deferred, updatedAt } = validateCarryQueueShape(file, stored);
  return Object.freeze({
    items: Object.freeze(items.map((item) => Object.freeze(item))),
    deferred,
    updatedAt,
  });
}

/**
 * Persist the daily carry queue atomically (K2, FR-11): `updatedAt` is the
 * caller's instant rendered in the declared +08:00 zone, at most five plain
 * item objects are kept, and the deferred overflow count is a non-negative
 * integer. A corrupt existing queue is surfaced rather than silently reset.
 */
export function writeCarryQueue({ desk, items, deferred = 0, now } = {}) {
  const file = carryQueuePath(desk, 'writeCarryQueue');
  if (!isTimestamp(now)) {
    throw new TypeError('writeCarryQueue: invalid now');
  }
  const validated = validateCarryInputs(items, deferred, 'writeCarryQueue');
  const existing = readJson(file, CARRY_QUEUE_MISSING);
  if (existing !== CARRY_QUEUE_MISSING) {
    validateCarryQueueShape(file, existing);
  }
  const updatedAt = declaredZoneTimestamp(now);
  writeJsonAtomic(file, {
    updatedAt,
    items: validated.items,
    deferred: validated.deferred,
  });
  return Object.freeze({
    items: Object.freeze([...validated.items]),
    count: validated.items.length,
    deferred: validated.deferred,
    updatedAt,
  });
}

/** The lock file's recorded owner, or null when it cannot be read as one. */
function readLockRecord(lockPath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Whether a recorded owner pid is a live process. A pid that is missing or
 * malformed proves nothing, so the lock is stale; EPERM means the process
 * exists but belongs to another user, so the lock is live.
 */
function ownerIsAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

/**
 * Acquire the run lock. A lock already held is refused, not waited on. The
 * lock records the owning run's token so release is provable, and it is
 * published atomically (written in full, then created only if absent) so a
 * concurrent reader never sees a half-written lock it could mistake for stale.
 */
export function acquireLock({ desk, owner, now, cadence = null, runId = null } = {}) {
  if (!isTimestamp(now)) {
    throw new TypeError('acquireLock: invalid now');
  }
  if (!isValidOwner(owner)) {
    throw new TypeError('acquireLock: invalid owner');
  }
  if (cadence !== null && cadence !== undefined) {
    if (typeof cadence !== 'string' || !CADENCE_KEYS.includes(cadence)) {
      throw new TypeError('acquireLock: invalid cadence');
    }
  }
  if (
    runId !== null &&
    runId !== undefined &&
    (typeof runId !== 'string' || runId.trim().length === 0)
  ) {
    throw new TypeError('acquireLock: invalid runId');
  }
  const lockPath = desk.paths.lock;
  const token = randomUUID();
  const temp = `${lockPath}.tmp-${process.pid}-${randomUUID()}`;

  try {
    fs.writeFileSync(
      temp,
      `${JSON.stringify({ owner, cadence, runId, token, now, pid: process.pid })}\n`,
      'utf8',
    );
  } catch (error) {
    return { acquired: false, reason: lockErrorReason(error) };
  }

  try {
    fs.copyFileSync(temp, lockPath, fs.constants.COPYFILE_EXCL);
  } catch (error) {
    try {
      fs.unlinkSync(temp);
    } catch {
      /* the temporary file is only scratch */
    }
    if (error && error.code === 'EEXIST') {
      return { acquired: false, reason: `lock already held: ${lockPath}` };
    }
    return { acquired: false, reason: lockErrorReason(error) };
  }

  try {
    fs.unlinkSync(temp);
  } catch {
    /* the temporary file is only scratch */
  }
  return { acquired: true, owner, lockPath, token };
}

/**
 * Release the run lock. Only the run that owns the lock can release it: the
 * caller proves ownership with the per-run token, or by passing the run the
 * lock was taken for (its token, or its run id when the lock records one). An
 * owner label alone is proof only for a lock taken without a run identity; a
 * lock held by a run cannot be released by naming its owner. An anonymous
 * release, or one made with another run's token, leaves the lock in place.
 */
export function releaseLock({ desk, run, token, owner } = {}) {
  if (run !== null && run !== undefined && !isPlainObject(run)) {
    throw new TypeError('releaseLock: invalid run');
  }
  const lockPath = desk.paths.lock;
  if (!fs.existsSync(lockPath)) return { released: false, reason: 'no lock held' };

  const held = readLockRecord(lockPath);
  validateLockRecord(lockPath, held);
  let offeredToken = token ?? null;
  let runId;
  try {
    if (offeredToken === null) offeredToken = run?.token ?? null;
    runId = run?.id;
  } catch {
    return { released: false, reason: 'lock ownership could not be checked' };
  }

  let owned = false;
  if (offeredToken !== null) {
    owned = held !== null && held.token === offeredToken;
  } else if (held !== null && runId !== null && runId !== undefined && held.runId === runId) {
    owned = true;
  } else if (
    held !== null &&
    owner !== undefined &&
    held.cadence == null &&
    held.runId == null &&
    held.owner === owner
  ) {
    owned = true;
  }

  if (!owned) return { released: false, reason: `lock not owned by this run: ${lockPath}` };

  fs.unlinkSync(lockPath);
  return { released: true };
}

/**
 * Recover a lock left behind by a run that is no longer running. The crashed
 * run is recorded as failed in the persisted run state with the latest known
 * resume point, the completion marker is left unmoved, and the stale lock is
 * removed so the next run can acquire it. A lock whose owner is alive is not
 * recovered.
 */
/** Validate a lock record before recovery uses its fields. */
function validateLockRecord(lockPath, held) {
  if (!isPlainObject(held)) {
    throw new StateCorruptionError(lockPath, 'invalid lock record');
  }
  const pid = held.pid;
  if (pid !== undefined && pid !== null && (!Number.isInteger(pid) || pid <= 0)) {
    throw new StateCorruptionError(lockPath, 'invalid lock pid');
  }
  const now = held.now;
  if (now !== undefined && now !== null && !isTimestamp(now)) {
    throw new StateCorruptionError(lockPath, 'invalid lock now');
  }
  for (const field of ['owner', 'token', 'runId']) {
    const value = held[field];
    if (
      value !== undefined &&
      value !== null &&
      (typeof value !== 'string' || value.trim().length === 0)
    ) {
      throw new StateCorruptionError(lockPath, `invalid lock ${field}`);
    }
  }
  const cadence = held.cadence;
  if (
    cadence !== undefined &&
    cadence !== null &&
    (typeof cadence !== 'string' || !CADENCE_KEYS.includes(cadence))
  ) {
    throw new StateCorruptionError(lockPath, 'invalid lock cadence');
  }
}

function recoverStaleLock({ desk, cadence } = {}) {
  const lockPath = desk.paths.lock;
  if (!fs.existsSync(lockPath)) return { recovered: false };

  const held = readLockRecord(lockPath);
  validateLockRecord(lockPath, held);
  if (held && ownerIsAlive(held.pid)) {
    return { recovered: false, reason: `lock already held: ${lockPath}` };
  }

  const crashedCadence = CADENCE_KEYS.includes(held?.cadence) ? held.cadence : cadence;

  // A run that advanced its completion marker before it was killed had already
  // completed: only the lock release was lost, so clean the lock up without
  // recording a failed run or a resume point.
  const lockStartedAt = isTimestamp(held?.now) ? held.now : null;
  if (lockStartedAt !== null) {
    const marker = readCompletionMarkers({ desk })[crashedCadence];
    if (marker !== null && toMillis(marker) >= toMillis(lockStartedAt, 'marker')) {
      // Validate persisted run-state before treating a completed lock as a
      // clean cleanup: corrupt run-state must surface, not be left behind.
      validateRunStateStored(desk.paths.runState, assertStateObject(
        desk.paths.runState,
        readJson(desk.paths.runState, {}),
        'run state',
      ));
      try {
        fs.unlinkSync(lockPath);
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
      return { recovered: true, completed: true, cadence: crashedCadence };
    }
  }

  const file = desk.paths.runState;
  const stored = assertStateObject(file, readJson(file, {}), 'run state');
  validateRunStateStored(file, stored);
  const previous = isPlainObject(stored[crashedCadence]) ? stored[crashedCadence] : null;
  const resumeFrom = previous?.resumeFrom ?? lockStartedAt;

  writeJsonAtomic(file, {
    ...stored,
    [crashedCadence]: {
      status: 'failed',
      runId: previous?.runId ?? held?.runId ?? null,
      cadence: crashedCadence,
      reason: `stale run lock recovered: owner pid ${held?.pid === undefined || held?.pid === null ? 'unknown' : String(held.pid)} is not running`,
      startedAt: previous?.startedAt ?? lockStartedAt,
      resumeFrom,
    },
  });

  try {
    fs.unlinkSync(lockPath);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  return { recovered: true, cadence: crashedCadence, resumeFrom };
}

/**
 * Require the run to own the live lock when a lock file exists. Corrupt lock
 * files surface as bounded StateCorruptionError; a run that does not own the
 * lock (token/id mismatch or cadence mismatch) is refused with a bounded
 * TypeError and nothing is written or released. No lock file (the run already
 * released it, e.g. after blockCadence) keeps the pre-existing behaviour.
 */
function assertRunOwnsLiveLock(desk, run, cadence, where, { requireTokenWhenNoLock = false } = {}) {
  const lockPath = desk.paths.lock;
  if (!fs.existsSync(lockPath)) {
    if (requireTokenWhenNoLock) {
      let token;
      try {
        token = run.token;
      } catch {
        throw new TypeError(`${where}: invalid run`);
      }
      if (typeof token !== 'string' || token.trim().length === 0) {
        throw new TypeError(`${where}: invalid run`);
      }
    }
    return;
  }
  const held = readLockRecord(lockPath);
  validateLockRecord(lockPath, held);
  let token;
  try {
    token = run.token;
  } catch {
    throw new TypeError(`${where}: invalid run`);
  }
  const owned =
    typeof token === 'string' && token.trim().length > 0 && held.token === token;
  if (
    !owned ||
    (held.cadence !== null && held.cadence !== undefined && held.cadence !== cadence)
  ) {
    throw new TypeError(`${where}: run does not own the lock`);
  }
}

/**
 * Begin a record-modifying run. The lock is taken for the whole run; a second
 * run while one is active is refused with no interleaved write. A lock left by
 * a run whose owner is no longer running is recovered first: the crashed run
 * is marked failed and the retry proceeds from its recorded resume point. When
 * the persisted state for the run's cadence is a failed run, the returned run
 * carries `retryingFailedRun: true` and the failure point as `resumeFrom`;
 * otherwise it is an ordinary run with `retryingFailedRun: false` and
 * `resumeFrom: null`. The run carries its lock `token`, which is the proof
 * needed to release the lock later.
 */
export function beginRun({ desk, cadence, owner, now } = {}) {
  if (!isTimestamp(now)) {
    throw new TypeError('beginRun: invalid now');
  }
  if (!isValidOwner(owner)) {
    throw new TypeError('beginRun: invalid owner');
  }
  const cadenceValue = cadenceKey(cadence, 'beginRun');
  const id = `run-${randomUUID()}`;
  let lock = acquireLock({ desk, owner, now, cadence: cadenceValue, runId: id });
  if (!lock.acquired) {
    const recovery = recoverStaleLock({ desk, cadence: cadenceValue });
    if (!recovery.recovered) return { acquired: false, reason: recovery.reason ?? lock.reason };
    lock = acquireLock({ desk, owner, now, cadence: cadenceValue, runId: id });
    if (!lock.acquired) return { acquired: false, reason: lock.reason };
  }

  const failed = (() => {
    try {
      return readRunState({ desk })[cadenceValue] ?? null;
    } catch (error) {
      // Surface the corruption without leaving the freshly taken lock held by
      // this (still live) process, which would otherwise block every retry.
      releaseLock({ desk, token: lock.token });
      throw error;
    }
  })();
  const retryingFailedRun = failed?.status === 'failed';

  return {
    acquired: true,
    run: {
      id,
      cadence: cadenceValue,
      owner,
      startedAt: now,
      retryingFailedRun,
      resumeFrom: retryingFailedRun ? (failed.resumeFrom ?? null) : null,
      token: lock.token,
    },
    lock,
  };
}

/**
 * Read the persisted last-run state per cadence: null when no run is marked,
 * otherwise the failed-run entry `{ status, runId, cadence, reason, startedAt,
 * resumeFrom }`. The state survives a freshly opened desk for the same records
 * directory. A state file that is not readable JSON is a visible
 * state-corruption error, never silently read as empty.
 */
/** Validate stored run-state entries and their timestamp fields. */
function validateRunStateStored(file, stored) {
  for (const cadence of CADENCE_KEYS) {
    const entry = stored[cadence] ?? null;
    if (entry !== null && !isPlainObject(entry)) {
      throw new StateCorruptionError(file, `invalid run-state entry for ${cadence}`);
    }
    if (entry === null) continue;
    for (const field of ['startedAt', 'resumeFrom']) {
      const value = entry[field];
      if (value !== undefined && value !== null && !isTimestamp(value)) {
        throw new StateCorruptionError(file, `invalid run-state ${field} for ${cadence}`);
      }
    }
    if (
      entry.runId !== undefined &&
      entry.runId !== null &&
      (typeof entry.runId !== 'string' || entry.runId.trim().length === 0)
    ) {
      throw new StateCorruptionError(file, `invalid run-state runId for ${cadence}`);
    }
    if (
      entry.status !== undefined &&
      entry.status !== null &&
      entry.status !== 'failed'
    ) {
      throw new StateCorruptionError(file, `invalid run-state status for ${cadence}`);
    }
    if (
      entry.cadence !== undefined &&
      entry.cadence !== null &&
      (typeof entry.cadence !== 'string' || !CADENCE_KEYS.includes(entry.cadence))
    ) {
      throw new StateCorruptionError(file, `invalid run-state cadence for ${cadence}`);
    }
    if (
      entry.reason !== undefined &&
      entry.reason !== null &&
      typeof entry.reason !== 'string'
    ) {
      throw new StateCorruptionError(file, `invalid run-state reason for ${cadence}`);
    }
  }
}

export function readRunState({ desk } = {}) {
  const file = desk.paths.runState;
  const stored = assertStateObject(file, readJson(file, {}), 'run state');
  validateRunStateStored(file, stored);
  const state = {};
  for (const cadence of CADENCE_KEYS) {
    state[cadence] = stored[cadence] ?? null;
  }
  return state;
}

/**
 * Clear a failed-run mark for one cadence once a later run of that cadence
 * completes: the recorded failure is the last-run state only until the retry
 * supersedes it. The other cadences are preserved.
 */
function clearFailedRunState(desk, cadence) {
  const file = desk.paths.runState;
  const stored = assertStateObject(file, readJson(file, {}), 'run state');
  validateRunStateStored(file, stored);
  if (stored[cadence]?.status !== 'failed') return;
  const next = { ...stored };
  delete next[cadence];
  writeJsonAtomic(file, next);
}

/**
 * Read all five completion markers; unset markers are null. A marker file that
 * is not readable JSON, or a marker that is not a timestamp, is a visible
 * state-corruption error naming the file.
 */
export function readCompletionMarkers({ desk } = {}) {
  const file = desk.paths.markers;
  const stored = assertStateObject(file, readJson(file, {}), 'completion markers');
  const markers = {};
  for (const cadence of CADENCE_KEYS) {
    const value = stored[cadence] ?? null;
    if (value !== null && !isTimestamp(value)) {
      throw new StateCorruptionError(
        file,
        `invalid completion marker for ${cadence}: ${boundedValue(value)}`,
      );
    }
    markers[cadence] = value;
  }
  return markers;
}

/**
 * Read the stated uncovered periods per cadence persisted with the completion
 * markers: the part of a capped run's window the cap removed, or null when no
 * gap was recorded. A persisted window that is not an object with two
 * parseable timestamps in order is a visible state-corruption error naming the
 * markers file, never returned silently.
 */
export function readUncoveredPeriods({ desk } = {}) {
  const file = desk.paths.markers;
  const stored = assertStateObject(file, readJson(file, {}), 'completion markers');
  const persisted = isPlainObject(stored.uncovered) ? stored.uncovered : {};
  const uncovered = {};
  for (const cadence of CADENCE_KEYS) {
    const value = persisted[cadence];
    // A per-cadence history list is the persisted shape; a legacy single
    // window object still reads as a one-entry history (G1).
    const entries = value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];
    const valid = [];
    for (const entry of entries) {
      if (
        !isPlainObject(entry) ||
        !isTimestamp(entry.start) ||
        !isTimestamp(entry.end) ||
        toMillis(entry.start) > toMillis(entry.end)
      ) {
        throw new StateCorruptionError(file, `invalid uncovered period for ${cadence}`);
      }
      valid.push(entry);
    }
    uncovered[cadence] = valid;
  }
  return uncovered;
}

/**
 * Write one completion marker, preserving the other four. When `uncovered` is
 * supplied, the cadence's stated uncovered period is persisted alongside the
 * markers (null clears it); the marker values themselves are unchanged.
 */
/** Validate persisted completion markers and uncovered periods before rewriting. */
function validateStoredCompletionState(file, stored) {
  for (const cadence of CADENCE_KEYS) {
    const value = stored[cadence] ?? null;
    if (value !== null && !isTimestamp(value)) {
      throw new StateCorruptionError(
        file,
        `invalid completion marker for ${cadence}: ${boundedValue(value)}`,
      );
    }
  }
  if (
    stored.uncovered !== undefined &&
    stored.uncovered !== null &&
    !isPlainObject(stored.uncovered)
  ) {
    throw new StateCorruptionError(file, 'uncovered periods is not a JSON object');
  }
  const persisted = isPlainObject(stored.uncovered) ? stored.uncovered : {};
  for (const cadence of CADENCE_KEYS) {
    const value = persisted[cadence];
    const entries = value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];
    for (const entry of entries) {
      if (
        !isPlainObject(entry) ||
        !isTimestamp(entry.start) ||
        !isTimestamp(entry.end) ||
        toMillis(entry.start) > toMillis(entry.end)
      ) {
        throw new StateCorruptionError(file, `invalid uncovered period for ${cadence}`);
      }
    }
  }
}

export function writeCompletionMarker({ desk, cadence, marker, uncovered } = {}) {
  const cadenceValue = cadenceKey(cadence, 'writeCompletionMarker');
  if (!isTimestamp(marker)) {
    throw new TypeError('writeCompletionMarker: invalid marker');
  }
  if (uncovered !== undefined && uncovered !== null && !validUncoveredWindow(uncovered)) {
    throw new TypeError('writeCompletionMarker: invalid uncovered period');
  }
  const file = desk.paths.markers;
  const stored = assertStateObject(file, readJson(file, {}), 'completion markers');
  validateStoredCompletionState(file, stored);
  // The declared zone is Asia/Shanghai: persisted markers keep the correct
  // instant in +08:00 rather than the UTC `Z` form (A.8, parameters.md).
  const persistedMarker = declaredZoneTimestamp(marker);
  const next = { ...stored, [cadenceValue]: persistedMarker };

  if (uncovered !== undefined) {
    const periods = isPlainObject(stored.uncovered) ? { ...stored.uncovered } : {};
    if (uncovered === null) {
      // A non-capped run never deletes a cadence's prior stated gap; only a
      // new capped run supersedes its own cadence's entry (G1).
    } else {
      const existingValue = periods[cadenceValue];
      const existing =
        existingValue === undefined || existingValue === null
          ? []
          : Array.isArray(existingValue)
            ? existingValue
            : [existingValue];
      const entry = declaredZonePeriod(uncovered);
      const superseded = existing.some(
        (prior) =>
          isPlainObject(prior) &&
          prior.start === entry.start &&
          prior.end === entry.end,
      );
      periods[cadenceValue] = superseded ? existing : [...existing, entry];
    }
    if (Object.keys(periods).length > 0) next.uncovered = periods;
    else delete next.uncovered;
  }

  writeJsonAtomic(file, next);
  return { cadence: cadenceValue, marker: persistedMarker };
}

/**
 * Complete a run: advance the completion marker to the covered end, persist
 * the uncovered period as a stated gap (a `gap_record` in the record log and a
 * period alongside the markers) so it survives the run, and release the lock.
 * The marker still advances only on completion.
 */
export function finishRun({ desk, run, period, carry } = {}) {
  if (!isPlainObject(period)) {
    throw new TypeError('finishRun: invalid period');
  }
  const cadenceValue = runCadenceKey(run, 'finishRun');
  let periodStart;
  let periodEnd;
  let periodUncovered;
  try {
    periodStart = period.start;
    periodEnd = period.end;
    periodUncovered = period.uncovered;
  } catch {
    throw new TypeError('finishRun: invalid period [unprintable]');
  }
  if (periodStart !== undefined && periodStart !== null && !isTimestamp(periodStart)) {
    throw new TypeError('finishRun: invalid period');
  }
  if (!isTimestamp(periodEnd)) {
    throw new TypeError('finishRun: invalid period');
  }
  if (
    periodStart !== undefined &&
    periodStart !== null &&
    toMillis(periodStart) > toMillis(periodEnd)
  ) {
    throw new TypeError('finishRun: invalid period');
  }
  let uncovered = null;
  if (periodUncovered !== null && periodUncovered !== undefined) {
    if (!validUncoveredWindow(periodUncovered)) {
      throw new TypeError('finishRun: invalid uncovered period');
    }
    uncovered = declaredZonePeriod(periodUncovered);
  }
  // The optional daily carry queue (K2): only the daily cadence persists it,
  // and its shape is validated before any state write.
  const carryProvided = carry !== undefined && carry !== null;
  let finishCarry = null;
  if (carryProvided) {
    if (cadenceValue !== 'daily') {
      throw new TypeError(
        `finishRun: carry is only persisted for the daily cadence, saw ${boundedValue(cadenceValue)}`,
      );
    }
    if (!isPlainObject(carry)) {
      throw new TypeError('finishRun: invalid carry');
    }
    let carryItems;
    let carryDeferred;
    try {
      carryItems = carry.items;
      carryDeferred = carry.deferred;
    } catch {
      throw new TypeError('finishRun: invalid carry [unprintable]');
    }
    finishCarry = validateCarryInputs(carryItems, carryDeferred, 'finishRun');
    try {
      JSON.stringify({ updatedAt: declaredZoneTimestamp(periodEnd), ...finishCarry });
    } catch {
      throw new TypeError('finishRun: carry queue could not be serialized');
    }
  }
  let runToken;
  try {
    runToken = run.token;
  } catch {
    throw new TypeError('finishRun: invalid run');
  }
  if (
    runToken !== undefined &&
    runToken !== null &&
    (typeof runToken !== 'string' || runToken.trim().length === 0)
  ) {
    throw new TypeError('finishRun: invalid run');
  }
  assertRunOwnsLiveLock(desk, run, cadenceValue, 'finishRun', {
    requireTokenWhenNoLock: true,
  });
  // Validate any persisted run-state before marker/gap writes or release: a
  // corrupt state file must surface untouched rather than be half-rewritten.
  {
    const runStateFile = desk.paths.runState;
    const storedRunState = assertStateObject(runStateFile, readJson(runStateFile, {}), 'run state');
    validateRunStateStored(runStateFile, storedRunState);
  }
  {
    const markersFile = desk.paths.markers;
    const storedMarkers = assertStateObject(markersFile, readJson(markersFile, {}), 'completion markers');
    validateStoredCompletionState(markersFile, storedMarkers);
  }
  if (finishCarry) {
    // A corrupt persisted queue must surface untouched rather than be reset.
    const carryFile = carryQueuePath(desk, 'finishRun');
    const existingCarry = readJson(carryFile, CARRY_QUEUE_MISSING);
    if (existingCarry !== CARRY_QUEUE_MISSING) {
      validateCarryQueueShape(carryFile, existingCarry);
    }
  }
  let existingRecords;
  try {
    existingRecords = readRecords({ desk });
  } catch (error) {
    throw new StateCorruptionError(recordsLogPath(desk), 'invalid record log', error);
  }
  const marker = declaredZoneTimestamp(periodEnd);
  let carrySummary = null;
  try {
    if (uncovered) {
      writeRecord({
        desk,
        record: {
          kind: 'gap_record',
          state: 'open',
          cadence: cadenceValue,
          marker,
          uncovered,
          createdAt: marker,
        },
      });
    }
    // Completing the cadence closes any open missing-reader-input gap for it:
    // the reader supplied the text, so a closed gap record is appended
    // (ADV2-5). A later decline opens a new gap.
    const closedGapIds = new Set(
      existingRecords
        .filter((record) => record.kind === 'gap_record' && typeof record.closes === 'string')
        .map((record) => record.closes),
    );
    const openMissingGaps = existingRecords.filter(
      (record) =>
        record.kind === 'gap_record' &&
        record.state === 'open' &&
        record.gap === 'missing_reader_input' &&
        record.cadence === cadenceValue &&
        !closedGapIds.has(record.id),
    );
    for (const gap of openMissingGaps) {
      writeRecord({
        desk,
        record: {
          kind: 'gap_record',
          state: 'closed',
          closes: gap.id,
          closedBy: 'explanation',
          cadence: cadenceValue,
          missing: gap.missing,
          closedAt: marker,
          createdAt: marker,
        },
      });
    }
    writeCompletionMarker({
      desk,
      cadence: cadenceValue,
      marker,
      uncovered,
    });
    if (finishCarry) {
      carrySummary = writeCarryQueue({
        desk,
        items: finishCarry.items,
        deferred: finishCarry.deferred,
        now: marker,
      });
    }
    clearFailedRunState(desk, cadenceValue);
  } finally {
    releaseLock({ desk, run });
  }
  // The persisted forms are in the declared zone; the API return keeps the
  // caller's covered period unchanged.
  return {
    completed: true,
    marker: periodEnd,
    uncovered: periodUncovered ?? null,
    ...(carrySummary === null ? {} : { carry: carrySummary }),
  };
}

/**
 * Mark a run failed part-way: persist the failed run for its cadence with the
 * point where it stopped, leave the completion marker unmoved, keep the records
 * written before the failure, and release the lock. The next run of that
 * cadence resumes from the failure point.
 */
export function failRun({ desk, run, reason, stoppedAt } = {}) {
  const cadenceValue = runCadenceKey(run, 'failRun');
  let startedAt;
  try {
    startedAt = run.startedAt;
  } catch {
    throw new TypeError('failRun: invalid run');
  }
  if (!isTimestamp(startedAt)) {
    throw new TypeError('failRun: invalid run');
  }
  if (!isTimestamp(stoppedAt)) {
    throw new TypeError('failRun: invalid stoppedAt');
  }
  if (toMillis(stoppedAt) < toMillis(startedAt)) {
    throw new TypeError('failRun: invalid stoppedAt');
  }
  let runId;
  try {
    runId = run.id;
  } catch {
    throw new TypeError('failRun: invalid run');
  }
  if (typeof runId !== 'string' || runId.trim().length === 0) {
    throw new TypeError('failRun: invalid run');
  }
  if (typeof reason !== 'string') {
    throw new TypeError('failRun: invalid reason');
  }
  assertRunOwnsLiveLock(desk, run, cadenceValue, 'failRun');
  const file = desk.paths.runState;
  try {
    const stored = assertStateObject(file, readJson(file, {}), 'run state');
    validateRunStateStored(file, stored);
    writeJsonAtomic(file, {
      ...stored,
      [cadenceValue]: {
        status: 'failed',
        runId,
        cadence: cadenceValue,
        reason,
        startedAt,
        resumeFrom: stoppedAt,
      },
    });
  } catch (error) {
    if (error instanceof StateCorruptionError) throw error;
    throw new TypeError('failRun could not persist failed run state: invalid or unprintable value');
  } finally {
    releaseLock({ desk, run });
  }
  return {
    failed: true,
    run: runId,
    cadence: cadenceValue,
    reason,
    resumeFrom: stoppedAt,
    markerUnmoved: true,
    retryAt: 'next_cadence',
  };
}

/**
 * Abort a run: leave the completion marker unmoved and earlier records intact;
 * only the run's own lock is released.
 */
export function abortRun({ desk, run } = {}) {
  if (!isPlainObject(run)) {
    throw new TypeError('abortRun: invalid run');
  }
  releaseLock({ desk, run });
  let runId;
  try {
    runId = run.id;
  } catch {
    throw new TypeError('abortRun: invalid run id [unprintable]');
  }
  return { aborted: true, run: runId };
}

/** Render one instant in the declared zone (+08:00) rather than UTC `Z`. */
function declaredZoneTimestamp(value) {
  const text = String(value ?? '');
  // An instant already written in the declared zone keeps its exact
  // representation (no millisecond field is invented).
  if (text.endsWith('+08:00')) return text;
  const millis = toMillis(value, 'timestamp');
  const shifted = new Date(millis + 8 * 60 * 60 * 1000).toISOString();
  return `${shifted.slice(0, -1)}+08:00`;
}

/** A valid ordered uncovered window: plain object with valid timestamps start <= end. */
function validUncoveredWindow(value) {
  let start;
  let end;
  try {
    if (!isPlainObject(value)) return false;
    start = value.start;
    end = value.end;
  } catch {
    return false;
  }
  if (!isTimestamp(start) || !isTimestamp(end)) return false;
  try {
    return toMillis(start) <= toMillis(end);
  } catch {
    return false;
  }
}

function declaredZonePeriod(uncovered) {
  if (!isPlainObject(uncovered)) return uncovered;
  try {
    const start = uncovered.start;
    const end = uncovered.end;
    return {
      ...uncovered,
      start: isTimestamp(start) ? declaredZoneTimestamp(start) : start,
      end: isTimestamp(end) ? declaredZoneTimestamp(end) : end,
    };
  } catch {
    throw new TypeError('invalid uncovered period');
  }
}

function recordsLogPath(desk) {
  return path.join(desk.paths.records, 'records.jsonl');
}

/**
 * Append one record to the record log. Records are append-only and the whole
 * record is persisted — no field is silently dropped — so a claim keeps its
 * state, creation time and FR-21 fields across a round trip. A record must be
 * a JSON object; an id is generated when the record does not carry one.
 */
// A frozen pendingAdmission value object keeps its identity across a record
// write/read round trip in this process (the persisted JSON is unchanged).
const pendingAdmissionIdentity = new Map();

function pendingAdmissionKey(value) {
  if (!isPlainObject(value)) return null;
  return JSON.stringify([value.conceptOrder, value.at]);
}

const RECORD_TIMESTAMP_FIELDS = Object.freeze([
  'createdAt',
  'recordedAt',
  'publishedAt',
  'publicationTime',
  'asOf',
  'recorded',
  'fetchedAt',
  'retrievedAt',
  'resolvedAt',
  'resolutionTime',
  'at',
  'marker',
  'startedAt',
  'stoppedAt',
  'openedAt',
  'updatedAt',
  'dueAt',
  'lastChangedAt',
  'settledAt',
  'disputedAt',
  'voidedAt',
  'supersededAt',
  'closedAt',
  'pendingAdmissionAt',
  'periodStart',
  'periodEnd',
  'windowStart',
  'windowEnd',
]);

const RECORD_WINDOW_FIELDS = Object.freeze(['period', 'uncovered', 'window']);

const EVIDENCE_TIMESTAMP_FIELDS = Object.freeze([
  'publishedAt',
  'publicationTime',
  'asOf',
  'recordedAt',
  'fetchedAt',
  'retrievedAt',
]);

/** Validate one evidence object's declared timestamp fields. */
function validateEvidenceObject(evidence) {
  for (const field of EVIDENCE_TIMESTAMP_FIELDS) {
    const value = evidence[field];
    if (value !== undefined && value !== null && !isTimestamp(value)) {
      throw new TypeError('writeRecord: invalid record');
    }
  }
}

/** Evidence is null/undefined, a plain object, or an array of plain objects. */
function validateEvidenceShape(evidence) {
  if (evidence === undefined || evidence === null) return;
  if (Array.isArray(evidence)) {
    for (const entry of evidence) {
      if (!isPlainObject(entry)) {
        throw new TypeError('writeRecord: invalid record');
      }
      validateEvidenceObject(entry);
    }
    return;
  }
  if (!isPlainObject(evidence)) {
    throw new TypeError('writeRecord: invalid record');
  }
  validateEvidenceObject(evidence);
}

/** Validate an amendments array's schema timestamps and nested settlements. */
function validateAmendmentsShape(amendments) {
  if (amendments === undefined || amendments === null) return;
  if (!Array.isArray(amendments)) {
    throw new TypeError('writeRecord: invalid record');
  }
  for (const amendment of amendments) {
    if (!isPlainObject(amendment)) {
      throw new TypeError('writeRecord: invalid record');
    }
    if (
      amendment.recordedAt !== undefined &&
      amendment.recordedAt !== null &&
      !isTimestamp(amendment.recordedAt)
    ) {
      throw new TypeError('writeRecord: invalid record');
    }
    const original = amendment.originalSettlement;
    if (original !== undefined && original !== null) {
      if (!isPlainObject(original)) {
        throw new TypeError('writeRecord: invalid record');
      }
      if (!isTimestamp(original.settledAt)) {
        throw new TypeError('writeRecord: invalid record');
      }
      if (Object.prototype.hasOwnProperty.call(original, 'evidence')) {
        validateEvidenceShape(original.evidence);
      }
    }
  }
}

/** Validate expectation corrections when present: null/undefined or array of plain objects. */
function validateCorrectionsShape(corrections) {
  if (corrections === undefined || corrections === null) return;
  if (!Array.isArray(corrections)) {
    throw new TypeError('writeRecord: invalid record');
  }
  for (const entry of corrections) {
    if (!isPlainObject(entry)) {
      throw new TypeError('writeRecord: invalid record');
    }
    for (const field of ['createdAt', 'recordedAt']) {
      if (
        Object.prototype.hasOwnProperty.call(entry, field) &&
        entry[field] !== undefined &&
        entry[field] !== null &&
        !isTimestamp(entry[field])
      ) {
        throw new TypeError('writeRecord: invalid record');
      }
    }
  }
}

/** Expectation recorded time: recorded or recordedAt, at least one valid; any present must be valid. */
function validExpectationRecorded(source) {
  let any = false;
  for (const field of ['recorded', 'recordedAt']) {
    if (!Object.prototype.hasOwnProperty.call(source, field)) continue;
    const value = source[field];
    if (value === undefined || value === null) continue;
    any = true;
    if (!isTimestamp(value)) return false;
  }
  return any;
}

/** Validate optional expectation expected/expectation content when present/non-null. */
function validateOptionalExpectationExpected(source) {
  for (const field of ['expected', 'expectation']) {
    if (!Object.prototype.hasOwnProperty.call(source, field)) continue;
    const value = source[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new TypeError('writeRecord: invalid record');
    }
  }
}

/** Validate holder/basis when present on a direct top-level expectation. */
function validateOptionalExpectationText(source) {
  for (const field of ['holder', 'basis']) {
    if (!Object.prototype.hasOwnProperty.call(source, field)) continue;
    const value = source[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new TypeError('writeRecord: invalid record');
    }
  }
}

/** Validate timestamp-bearing fields and nested window objects without echoing payloads. */
function validateRecordTimestamps(record) {
  for (const field of RECORD_TIMESTAMP_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(record, field)) continue;
    const value = record[field];
    if (value === undefined || value === null) continue;
    if (!isTimestamp(value)) {
      throw new TypeError('writeRecord: invalid record');
    }
  }
  for (const field of RECORD_WINDOW_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(record, field)) continue;
    const value = record[field];
    if (value === undefined || value === null) continue;
    if (!validUncoveredWindow(value)) {
      throw new TypeError('writeRecord: invalid record');
    }
  }
  if (Object.prototype.hasOwnProperty.call(record, 'pendingAdmission')) {
    const pending = record.pendingAdmission;
    if (pending !== undefined && pending !== null) {
      if (!isPlainObject(pending)) {
        throw new TypeError('writeRecord: invalid record');
      }
      const at = pending.at;
      if (!isTimestamp(at)) {
        throw new TypeError('writeRecord: invalid record');
      }
      if (
        !Number.isInteger(pending.conceptOrder) ||
        pending.conceptOrder < 1 ||
        pending.conceptOrder > 12
      ) {
        throw new TypeError('writeRecord: invalid record');
      }
    }
  }
  // Schema-defined nested timestamp fields (settlement, amendments, evidence,
  // and model_revision content). Free-form content/evidence fields stay as-is.
  if (Object.prototype.hasOwnProperty.call(record, 'settlement')) {
    const settlement = record.settlement;
    if (settlement !== undefined && settlement !== null) {
      if (!isPlainObject(settlement)) {
        throw new TypeError('writeRecord: invalid record');
      }
      if (!isTimestamp(settlement.settledAt)) {
        throw new TypeError('writeRecord: invalid record');
      }
      if (Object.prototype.hasOwnProperty.call(settlement, 'evidence')) {
        validateEvidenceShape(settlement.evidence);
      }
    }
  }
  if (Object.prototype.hasOwnProperty.call(record, 'amendments')) {
    validateAmendmentsShape(record.amendments);
  }
  if (Object.prototype.hasOwnProperty.call(record, 'evidence')) {
    validateEvidenceShape(record.evidence);
  }
  const recordKind = record.kind;
  if (recordKind === 'expectation') {
    const hasContent = Object.prototype.hasOwnProperty.call(record, 'content');
    validateOptionalExpectationText(record);
    validateOptionalExpectationExpected(record);
    if (!hasContent) {
      if (
        typeof record.holder !== 'string' ||
        record.holder.trim().length === 0 ||
        typeof record.basis !== 'string' ||
        record.basis.trim().length === 0 ||
        !isTimestamp(record.asOf) ||
        !validExpectationRecorded(record)
      ) {
        throw new TypeError('writeRecord: invalid record');
      }
      if (
        !Object.prototype.hasOwnProperty.call(record, 'evidence') ||
        record.evidence === undefined ||
        record.evidence === null
      ) {
        throw new TypeError('writeRecord: invalid record');
      }
    }
    if (Object.prototype.hasOwnProperty.call(record, 'corrections')) {
      validateCorrectionsShape(record.corrections);
    }
  }
  if (recordKind === 'model_revision') {
    const modelRevisionContent = record.content;
    if (
      !isPlainObject(modelRevisionContent) ||
      !isTimestamp(modelRevisionContent.asOf) ||
      !isTimestamp(modelRevisionContent.recordedAt)
    ) {
      throw new TypeError('writeRecord: invalid record');
    }
  }
  if (Object.prototype.hasOwnProperty.call(record, 'content')) {
    const content = record.content;
    if (recordKind === 'expectation' && !isPlainObject(content)) {
      throw new TypeError('writeRecord: invalid record');
    }
    if (content !== undefined && content !== null) {
      if (!isPlainObject(content)) {
        throw new TypeError('writeRecord: invalid record');
      }
      if (recordKind === 'expectation') {
        if (
          typeof content.holder !== 'string' ||
          content.holder.trim().length === 0 ||
          typeof content.basis !== 'string' ||
          content.basis.trim().length === 0 ||
          !isTimestamp(content.asOf) ||
          !validExpectationRecorded(content) ||
          !Object.prototype.hasOwnProperty.call(content, 'evidence') ||
          content.evidence === undefined ||
          content.evidence === null
        ) {
          throw new TypeError('writeRecord: invalid record');
        }
        for (const field of ['asOf', 'recorded', 'createdAt', 'recordedAt', 'publishedAt', 'publicationTime', 'updatedAt', 'settledAt', 'resolvedAt', 'dueAt', 'fetchedAt', 'retrievedAt']) {
          if (
            Object.prototype.hasOwnProperty.call(content, field) &&
            content[field] !== undefined &&
            content[field] !== null &&
            !isTimestamp(content[field])
          ) {
            throw new TypeError('writeRecord: invalid record');
          }
        }
        if (Object.prototype.hasOwnProperty.call(content, 'evidence')) {
          validateEvidenceShape(content.evidence);
        }
        if (Object.prototype.hasOwnProperty.call(content, 'amendments')) {
          validateAmendmentsShape(content.amendments);
        }
        if (Object.prototype.hasOwnProperty.call(content, 'corrections')) {
          validateCorrectionsShape(content.corrections);
        }
        validateOptionalExpectationExpected(content);
      }
      if (Object.prototype.hasOwnProperty.call(content, 'pendingAdmission')) {
        const pending = content.pendingAdmission;
        if (pending !== undefined && pending !== null) {
          if (!isPlainObject(pending)) {
            throw new TypeError('writeRecord: invalid record');
          }
          if (
            !isTimestamp(pending.at) ||
            !Number.isInteger(pending.conceptOrder) ||
            pending.conceptOrder < 1 ||
            pending.conceptOrder > 12
          ) {
            throw new TypeError('writeRecord: invalid record');
          }
        }
      }
    }
  }
}

export function writeRecord({ desk, record } = {}) {
  if (!isPlainObject(record)) throw new TypeError('record must be a JSON object');
  try {
    validateRecordTimestamps(record);
  } catch (error) {
    if (error instanceof TypeError && error.message === 'writeRecord: invalid record') {
      throw error;
    }
    throw new TypeError('writeRecord: invalid record');
  }
  let id;
  let entry;
  let line;
  try {
    id = record.id ?? `record-${randomUUID()}`;
    entry = { ...record, id };
    if (isPlainObject(entry.pendingAdmission) && Object.isFrozen(entry.pendingAdmission)) {
      pendingAdmissionIdentity.set(pendingAdmissionKey(entry.pendingAdmission), entry.pendingAdmission);
    }
    line = JSON.stringify(entry);
  } catch {
    throw new TypeError('record could not be written: invalid or unprintable content');
  }
  if (typeof line !== 'string') {
    throw new TypeError('record could not be written: invalid or unprintable content');
  }
  const file = recordsLogPath(desk);
  try {
    fs.appendFileSync(file, `${line}\n`, 'utf8');
  } catch (error) {
    throw new TypeError(`record could not be written: ${lockErrorReason(error)}`);
  }
  return { id, path: file };
}

const READER_INPUT_BY_CADENCE = Object.freeze({
  weekly: 'reader account',
  monthly: 'model revision',
  yearly: 'letter to self',
});

/**
 * Block a cadence whose required reader-written input is missing or declined
 * (design 9.7, FR-12/13/15): never write the reader's words, never advance the
 * completion marker, never create the reader-authored record. An open gap
 * record records the missing input; the cadence remains due until the reader
 * supplies the text. When a run is supplied, its lock is released.
 */
export function blockCadence({ desk, run = null, cadence, now, reason = null } = {}) {
  if (
    typeof cadence !== 'string' ||
    !Object.prototype.hasOwnProperty.call(READER_INPUT_BY_CADENCE, cadence)
  ) {
    throw new TypeError(
      `blocked cadence must be weekly, monthly or yearly, saw ${boundedValue(cadence)}`,
    );
  }
  if (
    reason !== null &&
    reason !== undefined &&
    (typeof reason !== 'string' || reason.length > 120)
  ) {
    throw new TypeError('blockCadence: invalid reason');
  }
  if (run === null || run === undefined) {
    throw new TypeError('blockCadence requires a started run');
  }
  if (!isPlainObject(run)) {
    throw new TypeError(`blocked run must be the ${cadence} run`);
  }
  let runCadence;
  try {
    runCadence = run.cadence;
  } catch {
    throw new TypeError(`blocked run must be the ${cadence} run`);
  }
  if (runCadence !== cadence) {
    throw new TypeError(`blocked run must be the ${cadence} run`);
  }
  if (!isTimestamp(now)) {
    throw new TypeError('blockCadence requires a valid now timestamp');
  }
  // The supplied run must own the live lock before a gap is written: a
  // fabricated or stale run cannot block a cadence or disturb the lock.
  let runToken;
  let runId;
  try {
    runToken = run.token;
    runId = run.id;
  } catch {
    throw new TypeError('blockCadence: invalid run');
  }
  const heldLockPath = desk.paths.lock;
  let heldLock = null;
  if (fs.existsSync(heldLockPath)) {
    heldLock = readLockRecord(heldLockPath);
    validateLockRecord(heldLockPath, heldLock);
  }
  let ownsLock = false;
  try {
    if (heldLock !== null && heldLock.cadence === cadence) {
      if (runToken !== undefined && runToken !== null) {
        ownsLock = typeof runToken === 'string' && runToken.trim().length > 0 && heldLock.token === runToken;
      } else if (runId !== null && runId !== undefined) {
        ownsLock = typeof runId === 'string' && runId.trim().length > 0 && heldLock.runId === runId;
      }
    }
  } catch {
    ownsLock = false;
  }
  if (!ownsLock) {
    throw new TypeError('blockCadence requires the live run lock owned by the supplied run');
  }
  const missing = READER_INPUT_BY_CADENCE[cadence];
  const path = recordsLogPath(desk);
  const fields = {
    kind: 'gap_record',
    state: 'open',
    gap: 'missing_reader_input',
    cadence,
    missing,
    reason: reason ?? null,
    createdAt: declaredZoneTimestamp(now),
    claim: false,
    scored: false,
  };
  // Idempotent: an existing open missing_reader_input gap for the same cadence
  // is returned without writing a duplicate (ADV-11). A gap that a later
  // record closes (`record.closes === gap.id`) counts as closed even though the
  // appended log keeps the original open record (ADV2-5).
  const records = readRecords({ desk });
  const closedGapIds = new Set(
    records
      .filter((record) => record.kind === 'gap_record' && typeof record.closes === 'string')
      .map((record) => record.closes),
  );
  const existing = [...records]
    .reverse()
    .find(
      (record) =>
        record.kind === 'gap_record' &&
        record.state === 'open' &&
        record.gap === 'missing_reader_input' &&
        record.cadence === cadence &&
        !closedGapIds.has(record.id),
    );
  let record;
  let written;
  if (existing !== undefined) {
    written = false;
    record = Object.freeze({ ...existing, path });
  } else {
    const result = writeRecord({ desk, record: fields });
    written = true;
    record = Object.freeze({ ...fields, id: result.id, path: result.path });
  }
  // Fail closed: released is true only when the lock was actually released by
  // this run's token/identity; a mismatched run leaves the lock held.
  const outcome = releaseLock({ desk, run });
  const released = outcome?.released === true;
  return Object.freeze({
    blocked: true,
    cadence,
    missing,
    record,
    released,
    written,
  });
}

/**
 * Read every persisted record. A record log that cannot be read, a line that
 * is not valid JSON, or a line that is not a JSON object is a visible error
 * naming records/records.jsonl and the line number so the corrupt file is
 * diagnosable from the output alone. The error never repeats the line's text,
 * which may carry record content, and never includes the parser's own message.
 */
export function readRecords({ desk } = {}) {
  const file = recordsLogPath(desk);
  const diagnostic = diagnosticPath(file);
  let content;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw new Error(
      `${diagnostic} could not be read (${boundedValue(error?.code ?? 'error', 30)})`,
      { cause: error },
    );
  }

  const records = [];
  const lines = content.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim().length === 0) continue;
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      throw new SyntaxError(`${diagnostic} line ${index + 1} is not a JSON object record`);
    }
    if (!isPlainObject(parsed)) {
      throw new SyntaxError(`${diagnostic} line ${index + 1} is not a JSON object record`);
    }
    if (isPlainObject(parsed.pendingAdmission)) {
      const key = pendingAdmissionKey(parsed.pendingAdmission);
      if (pendingAdmissionIdentity.has(key)) {
        parsed.pendingAdmission = pendingAdmissionIdentity.get(key);
      }
    }
    records.push(parsed);
  }
  return records;
}
