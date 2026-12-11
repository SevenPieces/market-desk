/**
 * Market Desk — the catch-up clock (design FR-33, FR-34, 9.5, 9.6, A.8).
 *
 * Pure date arithmetic only. The module reads no ambient clock and holds no
 * scheduler, timer or watcher: every function takes `now` (an ISO-8601 string)
 * from its caller, and the declared zone Asia/Shanghai is applied as the fixed
 * +08:00 offset the design fixes. Calendar arithmetic in that zone clamps the
 * day to the target month's last day instead of overflowing.
 */
import { CATCH_UP_CAPS } from './parameters.mjs';

const ZONE_OFFSET_MS = 8 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The five cadences, in the fixed daily-to-yearly order. */
export const CADENCES = Object.freeze(['daily', 'weekly', 'monthly', 'quarterly', 'yearly']);

function toMillis(value, label) {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new TypeError(`invalid ${label} timestamp: ${String(value)}`);
  return ms;
}

function iso(ms) {
  return new Date(ms).toISOString();
}

function zonedDate(ms) {
  return new Date(ms + ZONE_OFFSET_MS);
}

function zonedDayKey(ms) {
  const d = zonedDate(ms);
  return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
}

function zonedMonthKey(ms) {
  const d = zonedDate(ms);
  return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}`;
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
      throw new TypeError(`unknown cadence: ${String(cadence)}`);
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
 * `now`, or from first use on a first run.
 */
export function runPeriod({ cadence, now, marker }) {
  const end = iso(toMillis(now, 'now'));
  if (marker === null || marker === undefined) {
    return {
      cadence,
      start: end,
      end,
      nominalStart: end,
      capped: false,
      uncovered: null,
      firstRun: true,
    };
  }
  return { cadence, ...capWindow(cadence, marker, now), firstRun: false };
}

function isCadence(cadence) {
  if (!CADENCES.includes(cadence)) throw new TypeError(`unknown cadence: ${String(cadence)}`);
}

/** Whether a cadence is due: it has not completed in its current period. */
export function isDue(cadence, marker, now) {
  isCadence(cadence);
  if (marker === null || marker === undefined) return true;

  const markerMs = toMillis(marker, 'marker');
  const nowMs = toMillis(now, 'now');
  if (nowMs < markerMs) return false;

  switch (cadence) {
    case 'daily':
      return zonedDayKey(markerMs) !== zonedDayKey(nowMs);
    case 'weekly':
      return nowMs - markerMs >= 7 * DAY_MS;
    case 'monthly':
      return zonedMonthKey(markerMs) !== zonedMonthKey(nowMs);
    case 'quarterly':
      return nowMs - markerMs >= 13 * 7 * DAY_MS;
    case 'yearly':
      return addCalendarMonths(markerMs, 12) <= nowMs;
    default:
      return false;
  }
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
export function advanceCompletionMarker({ cadence, period }) {
  return {
    cadence,
    marker: period.end,
    uncovered: period.uncovered ?? null,
  };
}
