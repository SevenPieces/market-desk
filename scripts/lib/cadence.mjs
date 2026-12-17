/**
 * Market Desk — the catch-up clock (design FR-33, FR-34, 9.5, 9.6, A.8).
 *
 * Due-ness and the run period are calendar-unit based, per the operator
 * ruling: a cadence is due when the calendar day, ISO week (Monday-start),
 * calendar month, calendar quarter or calendar year containing `now`, in the
 * declared zone Asia/Shanghai, has no completed run. A first run covers from
 * the start of the current unit to `now`, capped like any other run.
 *
 * Pure date arithmetic only. The module reads no ambient clock and holds no
 * scheduler, timer or watcher: every function takes `now` (an ISO-8601 string)
 * from its caller, and the declared zone Asia/Shanghai is applied as the fixed
 * +08:00 offset the design fixes. Calendar arithmetic in that zone clamps the
 * day to the target month's last day instead of overflowing.
 */
import { CATCH_UP_CAPS } from './parameters.mjs';
import { toMillis } from './time.mjs';

const ZONE_OFFSET_MS = 8 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The five cadences, in the fixed daily-to-yearly order. */
export const CADENCES = Object.freeze(['daily', 'weekly', 'monthly', 'quarterly', 'yearly']);


function iso(ms) {
  return new Date(ms).toISOString();
}

/** A bounded, exception-safe rendering of a caller value for error messages. */
function boundedValue(value, limit = 40) {
  let text;
  if (typeof value === 'string') text = value;
  else {
    try {
      text = JSON.stringify(value);
    } catch {
      text = undefined;
    }
    if (text === undefined) {
      try {
        text = String(value);
      } catch {
        text = '[unprintable]';
      }
    }
  }
  return text.length <= limit ? text : `${text.slice(0, limit)}...`;
}

function zonedDate(ms) {
  return new Date(ms + ZONE_OFFSET_MS);
}

function fromZoned(year, month, day, hours, minutes, seconds, millis) {
  return Date.UTC(year, month, day, hours, minutes, seconds, millis) - ZONE_OFFSET_MS;
}

function addCalendarMonths(ms, months) {
  const d = zonedDate(ms);
  const targetIndex = d.getUTCMonth() + months;
  const targetYear = d.getUTCFullYear() + Math.floor(targetIndex / 12);
  const targetMonth = ((targetIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const day = Math.min(d.getUTCDate(), lastDay);
  return fromZoned(
    targetYear,
    targetMonth,
    day,
    d.getUTCHours(),
    d.getUTCMinutes(),
    d.getUTCSeconds(),
    d.getUTCMilliseconds(),
  );
}

/**
 * The start of the calendar unit containing `ms`, in the declared zone: the
 * day's 00:00, the ISO week's Monday 00:00, the month's 1st 00:00, the
 * quarter's first day 00:00 (1 January, 1 April, 1 July or 1 October), or the
 * year's 1 January 00:00.
 */
function unitStart(cadence, ms) {
  const d = zonedDate(ms);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  switch (cadence) {
    case 'daily':
      return fromZoned(year, month, day, 0, 0, 0, 0);
    case 'weekly': {
      const mondayOffset = (d.getUTCDay() + 6) % 7;
      const monday = new Date(Date.UTC(year, month, day - mondayOffset, 0, 0, 0, 0));
      return monday.getTime() - ZONE_OFFSET_MS;
    }
    case 'monthly':
      return fromZoned(year, month, 1, 0, 0, 0, 0);
    case 'quarterly':
      return fromZoned(year, Math.floor(month / 3) * 3, 1, 0, 0, 0, 0);
    case 'yearly':
      return fromZoned(year, 0, 1, 0, 0, 0, 0);
    default:
      throw new TypeError(`unknown cadence: ${boundedValue(cadence)}`);
  }
}

function cappedStart(cadence, endMs) {
  switch (cadence) {
    case 'daily':
      return endMs - CATCH_UP_CAPS.daily.count * HOUR_MS;
    case 'weekly':
      return endMs - CATCH_UP_CAPS.weekly.count * 7 * DAY_MS;
    case 'monthly':
      return addCalendarMonths(endMs, -CATCH_UP_CAPS.monthly.count);
    case 'quarterly':
      return addCalendarMonths(endMs, -3 * CATCH_UP_CAPS.quarterly.count);
    case 'yearly':
      return addCalendarMonths(endMs, -12 * CATCH_UP_CAPS.yearly.count);
    default:
      throw new TypeError(`unknown cadence: ${boundedValue(cadence)}`);
  }
}

/**
 * Truncate a run window from its start to the cadence catch-up cap, keeping the
 * most recent part. The uncovered period is the part the cap removed.
 */
export function capWindow(cadence, start, end) {
  const startMs = toMillis(start, 'start');
  const endMs = toMillis(end, 'end');
  const nominalStart = iso(startMs);
  const cappedStartMs = cappedStart(cadence, endMs);

  if (startMs < cappedStartMs) {
    const cappedIso = iso(cappedStartMs);
    return {
      start: cappedIso,
      end: iso(endMs),
      nominalStart,
      capped: true,
      uncovered: { start: nominalStart, end: cappedIso },
    };
  }

  return {
    start: nominalStart,
    end: iso(endMs),
    nominalStart,
    capped: false,
    uncovered: null,
  };
}

/**
 * The period a run covers: from the previous completion marker (capped) to
 * `now`, or from the start of the current calendar unit on a first run. A
 * retry of an interrupted run passes its recorded failure point as
 * `resumeFrom`; the period then starts there when it is later than the
 * completion marker, capped like any other run. The result shape is unchanged;
 * `firstRun` is true exactly when there is no completion marker.
 */
export function runPeriod({ cadence, now, marker, resumeFrom = null }) {
  const nowMs = toMillis(now, 'now');
  const end = iso(nowMs);
  const firstRun = marker === null || marker === undefined;
  let startMs = firstRun ? unitStart(cadence, nowMs) : toMillis(marker, 'marker');
  if (resumeFrom !== null && resumeFrom !== undefined) {
    startMs = Math.max(startMs, toMillis(resumeFrom, 'resumeFrom'));
  }
  return { cadence, ...capWindow(cadence, iso(startMs), end), firstRun };
}

function isCadence(cadence) {
  if (!CADENCES.includes(cadence)) throw new TypeError(`unknown cadence: ${boundedValue(cadence)}`);
}

/**
 * Whether a cadence is due: the calendar unit containing `now` has no
 * completed run. A null marker is always due; a marker inside the current
 * unit is not; a marker in an earlier unit is; a marker later than `now` is
 * not (a future marker never disables a cadence's completion).
 */
export function isDue(cadence, marker, now) {
  isCadence(cadence);
  if (marker === null || marker === undefined) return true;

  const markerMs = toMillis(marker, 'marker');
  const nowMs = toMillis(now, 'now');
  if (nowMs < markerMs) return false;

  return markerMs < unitStart(cadence, nowMs);
}

/** The due cadences in the fixed daily-to-yearly order. */
export function dueCadences({ now, markers = {} }) {
  const completed = markers ?? {};
  return CADENCES.filter((cadence) => isDue(cadence, completed[cadence] ?? null, now));
}

/**
 * A completing run advances the marker to the covered end, carrying the
 * uncovered period forward. A cadence with nothing to do does not call this.
 */
/** Validate a list of cadence keys; any unknown or non-string entry is refused. */
function assertCadenceList(name, list) {
  if (!Array.isArray(list)) {
    throw new TypeError(`requestedCadences requires ${name} to be an array of cadence keys`);
  }
  for (const entry of list) {
    if (typeof entry !== 'string' || !CADENCES.includes(entry)) {
      throw new TypeError(`requestedCadences requires ${name} to list cadence keys`);
    }
  }
}

/**
 * The cadences a run should take: the asked-for cadences that are due, in the
 * fixed daily→yearly order. Cadences not asked for remain due (FR-34, 9.6).
 */
export function requestedCadences(options) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('requestedCadences requires an options object with due and asked arrays');
  }
  const { due, asked } = options;
  assertCadenceList('due', due);
  assertCadenceList('asked', asked);
  const dueSet = new Set(due);
  const askedSet = new Set(asked);
  return Object.freeze(CADENCES.filter((cadence) => dueSet.has(cadence) && askedSet.has(cadence)));
}

export function advanceCompletionMarker({ cadence, period }) {
  if (!CADENCES.includes(cadence)) {
    throw new TypeError(`unknown cadence: ${boundedValue(cadence)}`);
  }
  return {
    cadence,
    marker: period.end,
    uncovered: period.uncovered ?? null,
  };
}
