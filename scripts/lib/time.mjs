/**
 * Market Desk — the one timestamp parser (design C-12, A.8, NFR-7).
 *
 * Every caller timestamp in the desk is read here. One declared zone,
 * Asia/Shanghai, is fixed as the +08:00 offset: an ISO-8601 date or date-time
 * without an explicit offset is interpreted in that zone, and an explicit `Z`
 * or +-offset is honoured. The module never consults the host time zone, so the
 * same input yields the same instant under any `TZ`. Anything that is not a
 * string or not ISO-8601 is a descriptive TypeError instead of a silent date.
 *
 * Pure arithmetic: no I/O, no ambient clock.
 */

const ZONE_OFFSET_MS = 8 * 60 * 60 * 1000;

/**
 * ISO-8601 date or date-time: `YYYY-MM-DD`, optionally with `THH:MM`, seconds
 * and a fraction, and an optional `Z` or +-HH:MM / +-HHMM offset. A space in
 * place of the `T` is accepted for caller convenience.
 */
const ISO_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(?:([Zz])|([+-])(\d{2}):?(\d{2})?)?$/;

function fractionToMillis(fraction) {
  if (!fraction) return 0;
  return Number(fraction.padEnd(3, '0').slice(0, 3));
}

/**
 * A bounded, exception-safe rendering of a caller value for error messages:
 * short text is shown exactly; an over-limit value is reduced to
 * `[value of N chars]` so no payload prefix (secret/canary) is ever echoed;
 * objects are JSON-stringified safely (`{}` for plain objects), throwing
 * getters/toString/toJSON become `[unprintable]`.
 */
/** Exception-safe text coercion for caller values: uncoercible values become [unprintable]. */
export function safeText(value) {
  try {
    return String(value);
  } catch {
    return '[unprintable]';
  }
}

export function boundedValue(value, limit = 40) {
  let text;
  if (typeof value === 'string') text = value;
  else {
    let serialized;
    try {
      serialized = JSON.stringify(value);
    } catch {
      return '[unprintable]';
    }
    if (serialized !== undefined) {
      text = serialized;
    } else {
      try {
        text = String(value);
      } catch {
        return '[unprintable]';
      }
    }
  }
  return text.length <= limit ? text : `[value of ${text.length} chars]`;
}

function describe(value, limit = 40) {
  return boundedValue(value, limit);
}

function invalid(label, value) {
  const subject = label ? `${boundedValue(label)} timestamp` : 'timestamp';
  return new TypeError(`invalid ${subject}: ${describe(value)}`);
}

/**
 * Parse one ISO-8601 timestamp to epoch milliseconds. An offset-less value is
 * in Asia/Shanghai (+08:00); an explicit `Z` or +-offset is honoured. A
 * non-string, a non-ISO string, an impossible calendar value or an
 * out-of-range time/offset throws a TypeError naming the field.
 */
export function toMillis(value, label = '') {
  if (typeof value !== 'string') throw invalid(label, value);

  const text = value.trim();
  const match = ISO_PATTERN.exec(text);
  if (!match) throw invalid(label, value);

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4] ?? 0);
  const minute = Number(match[5] ?? 0);
  const second = Number(match[6] ?? 0);
  const millis = fractionToMillis(match[7]);

  // Reject impossible calendar values (2026-02-30, 25:00, ...) rather than
  // letting Date.UTC roll them over into a different instant.
  const utc = Date.UTC(year, month - 1, day, hour, minute, second, millis);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute ||
    check.getUTCSeconds() !== second ||
    check.getUTCMilliseconds() !== millis
  ) {
    throw invalid(label, value);
  }

  let offsetMs = ZONE_OFFSET_MS;
  if (match[8]) {
    offsetMs = 0;
  } else if (match[9]) {
    const offsetHours = Number(match[10]);
    const offsetMinutes = Number(match[11] ?? 0);
    if (offsetHours > 23 || offsetMinutes > 59) throw invalid(label, value);
    const sign = match[9] === '-' ? -1 : 1;
    offsetMs = sign * (offsetHours * 60 + offsetMinutes) * 60 * 1000;
  }

  return utc - offsetMs;
}

/** `parseTimestamp` is the descriptive alias of `toMillis`. */
export const parseTimestamp = toMillis;

/** Whether a value is one strict ISO-8601 timestamp. Never throws. */
export function isTimestamp(value) {
  try {
    toMillis(value);
    return true;
  } catch {
    return false;
  }
}
