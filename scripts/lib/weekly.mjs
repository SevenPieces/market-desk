/**
 * Market Desk — the weekly artifact content (design FR-12, FR-34, 9.8, 9.10).
 *
 * Pure functions over plain records. The module reads no clock, writes no file
 * and holds no mutable state. The weekly artifact content is a frozen plain
 * object `{ cadence: 'weekly', date, timeZone, week, previousWeek, sections,
 * records, corrections }` whose `sections` keys are exactly the six weekly
 * required sections of `scripts/lib/contract.mjs` in order: every claim resolved
 * since the previous weekly; one deep treatment; the coming week's calendar of
 * the 9.8 bodies or a retrieval-failure statement; the week's explanation gaps;
 * the week-over-week comparison of the tape and its drivers; and the reader's
 * unaided written account with its score, mechanism coverage and unread items.
 */
import { CONTRACT_INSTRUMENTS, DOMAINS, PRIOR_CLOSE_ORIGINS, TAPE_INSTRUMENTS } from './parameters.mjs';
import { qualifies } from './market.mjs';
import { createRecord } from './records.mjs';
import { isRealSource } from './source.mjs';
import {
  requireReadingPriorContract,
  requireSameProviderMetadata,
  requireSeriesIdentity,
} from './tape-identity.mjs';
import { movedForChange, nativeChange } from './tape-format.mjs';
import { boundedValue, isTimestamp, toMillis } from './time.mjs';

/** The 9.8 calendar bodies whose scheduled releases and decisions the week lists, in 9.8 order. */
export const WEEKLY_CALENDAR_BODIES = Object.freeze([
  'Federal Reserve',
  'US Bureau of Labor Statistics',
  'ECB',
  'Eurostat',
  'PBoC',
  'NBS of China',
  'Bank of Japan',
]);

/** The deep treatment's required parts, in the order an absence is reported. */
const DEEP_TREATMENT_PARTS = Object.freeze([
  'mechanism',
  'origin',
  'transmission',
  'historicalParallel.period',
  'historicalParallel.source',
  'historicalParallel.description',
  'falsifier',
]);

const ZONE_OFFSET_MS = 8 * 60 * 60 * 1000;

/** The declared-zone calendar day (YYYY-MM-DD) of an instant. */
function declaredDayOf(ms) {
  return new Date(ms + ZONE_OFFSET_MS).toISOString().slice(0, 10);
}

function isValidCalendarDate(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}


function round(value, places = 6) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function text(value) {
  return typeof value === 'string' ? value : '';
}

function isObject(value) {
  return value !== null && typeof value === 'object';
}

/** Every claim resolved since the previous weekly, listed with its lesson and the empty-lesson flag. */
function claimsSection(claims) {
  const entries = (Array.isArray(claims) ? claims : [])
    .filter((claim) => isObject(claim))
    .map((claim) => {
      const lesson = text(claim.lesson);
      return Object.freeze({
        claimId: claim.id,
        proposition: claim.proposition ?? null,
        outcome: claim.outcome ?? null,
        lesson,
        lessonEmpty: lesson.trim().length === 0,
      });
    });
  return Object.freeze({ count: entries.length, entries: Object.freeze(entries) });
}

/** The deep treatment, reporting what is missing instead of throwing on an incomplete one. */
function deepTreatmentSection(deepTreatment) {
  const input = isObject(deepTreatment) ? deepTreatment : {};
  const parallel = isObject(input.historicalParallel) ? input.historicalParallel : {};
  const values = {
    mechanism: text(input.mechanism),
    origin: text(input.origin),
    transmission: text(input.transmission),
    'historicalParallel.period': text(parallel.period),
    'historicalParallel.source': text(parallel.source),
    'historicalParallel.description': text(parallel.description),
    falsifier: text(input.falsifier),
  };
  const missing = DEEP_TREATMENT_PARTS.filter((part) => values[part].trim().length === 0);
  return Object.freeze({
    mechanism: values.mechanism,
    origin: values.origin,
    transmission: values.transmission,
    historicalParallel: Object.freeze({
      period: values['historicalParallel.period'],
      source: values['historicalParallel.source'],
      description: values['historicalParallel.description'],
    }),
    falsifier: values.falsifier,
    complete: missing.length === 0,
    missing: Object.freeze(missing),
  });
}

/** The coming week's calendar: the retrieved entries, or a retrieval-failure statement keeping the section. */
function calendarSection(calendar) {
  const input = isObject(calendar) ? calendar : {};
  if (input.retrieved === true) {
    const releases = (Array.isArray(input.releases) ? input.releases : [])
      .filter((entry) => isObject(entry))
      .map((entry) =>
        Object.freeze({
          body: entry.body ?? null,
          date: entry.date ?? null,
          release: entry.release ?? null,
          impact: entry.impact ?? null,
        }),
      );
    const decisions = (Array.isArray(input.decisions) ? input.decisions : [])
      .filter((entry) => isObject(entry))
      .map((entry) =>
        Object.freeze({
          body: entry.body ?? null,
          date: entry.date ?? null,
          decision: entry.decision ?? null,
        }),
      );
    return Object.freeze({
      retrieved: true,
      releases: Object.freeze(releases),
      decisions: Object.freeze(decisions),
      statement: 'The coming week\u2019s calendar was retrieved from the 9.8 bodies.',
    });
  }
  const reason = text(input.reason) || text(input.statement);
  return Object.freeze({
    retrieved: false,
    releases: Object.freeze([]),
    decisions: Object.freeze([]),
    statement: `The coming week\u2019s calendar could not be retrieved${reason ? `: ${reason}` : '.'}`,
  });
}

/** The week-over-week tape: values, rounded changes, drivers and the instruments beyond normal range. */
function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/** A rendered numeric figure carries its source, publication time and as-of time (FR-1). */
function requireFigureAttribution(label, value) {
  const missing = [];
  if (!hasText(value.source)) missing.push('source');
  if (!hasText(value.publicationTime)) missing.push('publicationTime');
  if (!hasText(value.asOf)) missing.push('asOf');
  if (missing.length > 0) {
    throw new TypeError(`missing attribution for ${label} figure: ${missing.join(', ')}`);
  }
}

function requirePriorOrigin(value, where, field) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !PRIOR_CLOSE_ORIGINS.includes(value)) {
    throw new TypeError(
      `${where}: ${field} must be one of ${PRIOR_CLOSE_ORIGINS.join(', ')}`,
    );
  }
  return value;
}

function requireOptionalContract(value, where, field) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`${where}: ${field} must be non-empty text`);
  }
  return value;
}

function comparisonSection({ tape, week, previousWeek }) {
  const input = isObject(tape) ? tape : {};
  const current = (Array.isArray(input.current) ? input.current : []).filter((row) => isObject(row));
  const previous = Array.isArray(input.previous) ? input.previous : [];
  // The tape instrument set is closed (9.8): every current and previous row
  // names one of the twenty tape instruments, before any comparison arithmetic.
  for (const row of [...current, ...previous.filter((entry) => isObject(entry))]) {
    if (typeof row.instrument !== 'string' || !TAPE_INSTRUMENTS.includes(row.instrument)) {
      throw new TypeError(
        `weekly comparison ${boundedValue(row.instrument)}: instrument must be one of the 9.8 tape instruments`,
      );
    }
  }
  const previousByInstrument = new Map(
    previous.filter((row) => isObject(row)).map((row) => [row.instrument, row]),
  );
  const weekStartDay = declaredDayOf(toMillis(isObject(week) ? week.start : null, 'week.start'));
  const weekEndDay = declaredDayOf(toMillis(isObject(week) ? week.end : null, 'week.end'));
  const rows = current.map((row) => {
    const where = `weekly comparison ${boundedValue(row.instrument)}`;
    if (row.status === 'unavailable' || row.unavailable === true) {
      // An unavailable instrument carries no current quote, source, bar, series
      // or covered-day data: accept the row and render dashes for its cells.
      return Object.freeze({
        instrument: row.instrument,
        status: 'unavailable',
        unavailable: true,
        previousValue: null,
        currentValue: null,
        change: null,
        direction: null,
        driver: null,
        dailyChanges: Object.freeze([]),
        dailyChangeDates: Object.freeze([]),
        series: null,
        normalRange: null,
        normalRangeSource: null,
        normalRangePublicationTime: null,
        normalRangeAsOf: null,
        previousSource: null,
        previousPublicationTime: null,
        previousAsOf: null,
        previousSeries: null,
        priorClose: null,
        ambiguous: false,
        conflict: null,
        moved: false,
        source: null,
        publicationTime: null,
        asOf: null,
      });
    }
    if (!isRealSource(row.source)) {
      throw new TypeError(`${where}: source must be a real source, not a placeholder`);
    }
    if (!isTimestamp(row.publicationTime)) {
      throw new TypeError(`${where}: publicationTime must be a valid timestamp`);
    }
    if (!isTimestamp(row.asOf)) {
      throw new TypeError(`${where}: asOf must be a valid timestamp`);
    }
    const priorCloseObject =
      row.priorClose !== null && typeof row.priorClose === 'object' && !Array.isArray(row.priorClose)
        ? row.priorClose
        : null;
    const identity = requireSeriesIdentity({
      contract: row.contract,
      priorContract: priorCloseObject === null ? undefined : priorCloseObject.contract,
      hasPriorClose: priorCloseObject !== null,
      seriesRollAdjusted: row.seriesRollAdjusted,
      rollDates: row.rollDates,
      contractInstrument: CONTRACT_INSTRUMENTS.includes(row.instrument),
      where,
    });
    if (priorCloseObject !== null) {
      const rowPriorOrigin = requirePriorOrigin(
        priorCloseObject.origin,
        where,
        'priorClose.origin',
      );
      requireSameProviderMetadata({
        origin: rowPriorOrigin,
        priorSource: priorCloseObject.source,
        quoteSource: row.source,
        where,
      });
    }
    const previousRow = previousByInstrument.get(row.instrument);
    const previousValue = previousRow === undefined ? null : (previousRow.value ?? null);
    if (Number.isFinite(previousValue)) {
      if (!isRealSource(previousRow.source)) {
        throw new TypeError(`${where}: previous source must be a real source, not a placeholder`);
      }
      if (!isTimestamp(previousRow.publicationTime)) {
        throw new TypeError(`${where}: previous publicationTime must be a valid timestamp`);
      }
      if (!isTimestamp(previousRow.asOf)) {
        throw new TypeError(`${where}: previous asOf must be a valid timestamp`);
      }
      if (
        typeof previousRow.series !== 'string' ||
        previousRow.series.trim().length === 0 ||
        previousRow.series !== row.series
      ) {
        throw new TypeError(`${where}: previous series must equal the current series`);
      }
      if (identity.contract !== undefined) {
        const previousContract = requireOptionalContract(
          previousRow.contract,
          where,
          'previous.contract',
        );
        if (previousContract === undefined) {
          throw new TypeError(
            `${where}: contract roll guard requires previous.contract equal to the current contract ${boundedValue(identity.contract)}`,
          );
        }
        if (previousContract !== identity.contract) {
          throw new TypeError(
            `${where}: contract roll between previous week contract ${boundedValue(previousContract)} and current contract ${boundedValue(identity.contract)} is not like-for-like`,
          );
        }
      } else if (
        CONTRACT_INSTRUMENTS.includes(row.instrument) &&
        previousRow.contract !== undefined
      ) {
        requireOptionalContract(previousRow.contract, where, 'previous.contract');
        throw new TypeError(
          `${where}: contract roll guard refuses a previous contract alongside a documented roll-adjusted series`,
        );
      }
    }
    const currentValue = row.value ?? null;
    let change = null;
    if (Number.isFinite(currentValue) && Number.isFinite(previousValue)) {
      change = round(currentValue - previousValue);
    }
    const direction = change === null ? null : change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
    const rawRange = row.normalRange;
    const hasFigure = Number.isFinite(currentValue) || Number.isFinite(rawRange);
    let ambiguous = false;
    if (row.ambiguous !== undefined) {
      if (typeof row.ambiguous !== 'boolean') {
        throw new TypeError(
          `weekly comparison ${boundedValue(row.instrument)}: ambiguous must be a boolean`,
        );
      }
      ambiguous = row.ambiguous;
    }
    let dailyChanges = [];
    if (hasFigure) {
      // The moved test applies the 9.8 daily normal range to each covered day's
      // close-to-close change; the week-over-week change is context only (FR-12,
      // FR-2, 9.8, A.3).
      // A present array of finite numbers; an empty array is valid (a holiday
      // week gives moved:false).
      if (
        !Array.isArray(row.dailyChanges) ||
        row.dailyChanges.some((value) => typeof value !== 'number' || !Number.isFinite(value))
      ) {
        throw new TypeError(
          `weekly comparison ${boundedValue(row.instrument)}: dailyChanges must be an array of finite numbers`,
        );
      }
      if (typeof row.series !== 'string' || row.series.trim().length === 0) {
        throw new TypeError(`weekly comparison ${boundedValue(row.instrument)}: series must be non-empty text`);
      }
      if (typeof rawRange !== 'number' || !Number.isFinite(rawRange)) {
        throw new TypeError(`weekly comparison ${boundedValue(row.instrument)}: normalRange must be a finite number`);
      }
      if (!isRealSource(row.normalRangeSource)) {
        throw new TypeError(
          `weekly comparison ${boundedValue(row.instrument)}: normalRangeSource must be a real source, not a placeholder`,
        );
      }
      if (!isTimestamp(row.normalRangeAsOf)) {
        throw new TypeError(
          `weekly comparison ${boundedValue(row.instrument)}: normalRangeAsOf must be a valid timestamp`,
        );
      }
      if (!isTimestamp(row.normalRangePublicationTime)) {
        throw new TypeError(
          `weekly comparison ${boundedValue(row.instrument)}: normalRangePublicationTime must be a valid timestamp`,
        );
      }
      dailyChanges = row.dailyChanges;
    } else if (row.dailyChanges !== undefined) {
      if (
        !Array.isArray(row.dailyChanges) ||
        row.dailyChanges.some((value) => typeof value !== 'number' || !Number.isFinite(value))
      ) {
        throw new TypeError(
          `weekly comparison ${boundedValue(row.instrument)}: dailyChanges must be an array of finite numbers`,
        );
      }
      dailyChanges = row.dailyChanges;
    }
    // Covered-day dates: one declared calendar day per daily change, in order,
    // each a real day inside the covered week and not repeated (ADV-9).
    if (!Array.isArray(row.dailyChangeDates)) {
      throw new TypeError(`${where}: dailyChangeDates must be an array of declared days`);
    }
    if (row.dailyChangeDates.length !== dailyChanges.length) {
      throw new TypeError(`${where}: dailyChangeDates must match dailyChanges in length`);
    }
    const seenDays = new Set();
    for (const entry of row.dailyChangeDates) {
      if (typeof entry !== 'string' || entry.trim().length === 0) {
        throw new TypeError(`${where}: dailyChangeDates entries must be declared days`);
      }
      const textValue = entry.trim();
      let day;
      if (/^\d{4}-\d{2}-\d{2}$/.test(textValue)) {
        if (!isValidCalendarDate(textValue)) {
          throw new TypeError(`${where}: dailyChangeDates entry is not a real calendar day`);
        }
        day = textValue;
      } else {
        let millis;
        try {
          millis = toMillis(textValue, 'dailyChangeDates');
        } catch {
          throw new TypeError(
            `${where}: dailyChangeDates entry must be a declared day or ISO timestamp`,
          );
        }
        day = declaredDayOf(millis);
      }
      if (day < weekStartDay || day > weekEndDay) {
        throw new TypeError(`${where}: dailyChangeDates day must fall within the covered week`);
      }
      if (seenDays.has(day)) {
        throw new TypeError(`${where}: dailyChangeDates must not repeat a day`);
      }
      seenDays.add(day);
    }
    const normalRange = typeof rawRange === 'number' && Number.isFinite(rawRange) ? rawRange : null;
    let priorCloseValue = null;
    let conflict = null;
    if (row.conflict !== undefined && row.conflict !== null) {
      if (typeof row.conflict !== 'object' || Array.isArray(row.conflict)) {
        throw new TypeError(`${where}: conflict must be an object`);
      }
      if (typeof row.conflict.ambiguous !== 'boolean') {
        throw new TypeError(`${where}: conflict.ambiguous must be a boolean`);
      }
      if (!Array.isArray(row.conflict.readings) || row.conflict.readings.length === 0) {
        throw new TypeError(`${where}: conflict.readings must be a non-empty array`);
      }
      const readings = row.conflict.readings.map((reading, index) => {
        const field = `conflict.readings[${index}]`;
        if (reading === null || typeof reading !== 'object') {
          throw new TypeError(`${where}: ${field} must be an object`);
        }
        if (typeof reading.value !== 'number' || !Number.isFinite(reading.value)) {
          throw new TypeError(`${where}: ${field}.value must be a finite number`);
        }
        if (!isRealSource(reading.source)) {
          throw new TypeError(`${where}: ${field}.source must be a real source, not a placeholder`);
        }
        if (!isTimestamp(reading.publicationTime)) {
          throw new TypeError(`${where}: ${field}.publicationTime must be a valid timestamp`);
        }
        if (!isTimestamp(reading.asOf)) {
          throw new TypeError(`${where}: ${field}.asOf must be a valid timestamp`);
        }
        let priorClose = null;
        if (reading.priorClose !== undefined && reading.priorClose !== null) {
          if (typeof reading.priorClose !== 'object' || Array.isArray(reading.priorClose)) {
            throw new TypeError(`${where}: ${field}.priorClose must be an object`);
          }
          if (
            typeof reading.priorClose.value !== 'number' ||
            !Number.isFinite(reading.priorClose.value)
          ) {
            throw new TypeError(`${where}: ${field}.priorClose.value must be a finite number`);
          }
          if (!isRealSource(reading.priorClose.source)) {
            throw new TypeError(
              `${where}: ${field}.priorClose.source must be a real source, not a placeholder`,
            );
          }
          if (!isTimestamp(reading.priorClose.publicationTime)) {
            throw new TypeError(
              `${where}: ${field}.priorClose.publicationTime must be a valid timestamp`,
            );
          }
          if (!isTimestamp(reading.priorClose.asOf)) {
            throw new TypeError(`${where}: ${field}.priorClose.asOf must be a valid timestamp`);
          }
          const priorOrigin = requirePriorOrigin(
            reading.priorClose.origin,
            where,
            `${field}.priorClose.origin`,
          );
          const priorContract = requireOptionalContract(
            reading.priorClose.contract,
            where,
            `${field}.priorClose.contract`,
          );
          requireSameProviderMetadata({
            origin: priorOrigin,
            priorSource: reading.priorClose.source,
            quoteSource: reading.source,
            where,
            field: `${field}.priorClose.source`,
          });
          requireReadingPriorContract({
            rowContract: identity.contract,
            priorContract,
            where,
            field: `${field}.priorClose.contract`,
          });
          priorClose = {
            value: reading.priorClose.value,
            source: reading.priorClose.source,
            publicationTime: reading.priorClose.publicationTime,
            asOf: reading.priorClose.asOf,
            ...(priorOrigin === undefined ? {} : { origin: priorOrigin }),
            ...(priorContract === undefined ? {} : { contract: priorContract }),
          };
        }
        return {
          value: reading.value,
          source: reading.source,
          publicationTime: reading.publicationTime,
          asOf: reading.asOf,
          ...(priorClose === null ? {} : { priorClose }),
        };
      });
      const priorClose = row.priorClose;
      if (priorClose === null || typeof priorClose !== 'object' || Array.isArray(priorClose)) {
        throw new TypeError(
          `${where}: priorClose must be the daily priorClose object (value, series, source, publicationTime, asOf)`,
        );
      }
      if (typeof priorClose.value !== 'number' || !Number.isFinite(priorClose.value)) {
        throw new TypeError(`${where}: priorClose.value must be a finite number`);
      }
      if (typeof priorClose.series !== 'string' || priorClose.series.trim().length === 0) {
        throw new TypeError(`${where}: priorClose.series must be non-empty text`);
      }
      if (typeof row.series !== 'string' || priorClose.series !== row.series) {
        throw new TypeError(`${where}: priorClose.series must equal the current series`);
      }
      if (!isRealSource(priorClose.source)) {
        throw new TypeError(`${where}: priorClose.source must be a real source, not a placeholder`);
      }
      if (!isTimestamp(priorClose.publicationTime)) {
        throw new TypeError(`${where}: priorClose.publicationTime must be a valid timestamp`);
      }
      if (!isTimestamp(priorClose.asOf)) {
        throw new TypeError(`${where}: priorClose.asOf must be a valid timestamp`);
      }
      const priorOrigin = requirePriorOrigin(priorClose.origin, where, 'priorClose.origin');
      requireSameProviderMetadata({
        origin: priorOrigin,
        priorSource: priorClose.source,
        quoteSource: row.source,
        where,
      });
      const priorContract = requireOptionalContract(
        priorClose.contract,
        where,
        'priorClose.contract',
      );
      const dailyPriorClose = priorClose.value;
      priorCloseValue = Object.freeze({
        value: priorClose.value,
        series: priorClose.series,
        source: priorClose.source,
        publicationTime: priorClose.publicationTime,
        asOf: priorClose.asOf,
        ...(priorOrigin === undefined ? {} : { origin: priorOrigin }),
        ...(priorContract === undefined ? {} : { contract: priorContract }),
      });
      if (!Number.isFinite(currentValue) || normalRange === null) {
        throw new TypeError(
          `${where}: conflict requires a finite current value and a normal range`,
        );
      }
      const movedFor = (value, ownPriorClose) => {
        const priorValue = ownPriorClose === null ? dailyPriorClose : ownPriorClose.value;
        return movedForChange(nativeChange(row.instrument, value, priorValue), normalRange);
      };
      const primaryMoved = movedFor(currentValue, null);
      const material = readings.some(
        (reading) => movedFor(reading.value, reading.priorClose ?? null) !== primaryMoved,
      );
      if (material && row.conflict.ambiguous !== true) {
        throw new TypeError(
          `${where}: a conflicting reading that changes qualification must be marked ambiguous`,
        );
      }
      if (!material && row.conflict.ambiguous === true) {
        throw new TypeError(
          `${where}: a conflict that does not change qualification must not be marked ambiguous`,
        );
      }
      if (row.ambiguous !== undefined && row.ambiguous !== material) {
        throw new TypeError(`${where}: ambiguous must equal the conflict materiality`);
      }
      ambiguous = material;
      conflict = { ambiguous: row.conflict.ambiguous, readings };
    } else if (row.ambiguous === true) {
      throw new TypeError(
        `${where}: ambiguous must not be true without a material conflict`,
      );
    }
    const moved =
      !ambiguous &&
      normalRange !== null &&
      dailyChanges.some((dailyChange) => qualifies(dailyChange, normalRange));
    if (Number.isFinite(currentValue) || Number.isFinite(previousValue)) {
      requireFigureAttribution(`week-over-week ${boundedValue(row.instrument)}`, row);
    }
    return Object.freeze({
      instrument: row.instrument,
      unavailable: false,
      previousValue,
      currentValue,
      change,
      direction,
      driver: row.driver ?? null,
      dailyChanges: Object.freeze([...dailyChanges]),
      dailyChangeDates: Object.freeze([...row.dailyChangeDates]),
      series: typeof row.series === 'string' ? row.series : null,
      normalRange,
      normalRangeSource: typeof row.normalRangeSource === 'string' ? row.normalRangeSource : null,
      normalRangePublicationTime:
        typeof row.normalRangePublicationTime === 'string' ? row.normalRangePublicationTime : null,
      normalRangeAsOf: typeof row.normalRangeAsOf === 'string' ? row.normalRangeAsOf : null,
      previousSource:
        typeof previousRow?.source === 'string' ? previousRow.source : null,
      previousPublicationTime:
        typeof previousRow?.publicationTime === 'string' ? previousRow.publicationTime : null,
      previousAsOf: typeof previousRow?.asOf === 'string' ? previousRow.asOf : null,
      previousSeries: typeof previousRow?.series === 'string' ? previousRow.series : null,
      priorClose: priorCloseValue,
      ambiguous,
      conflict,
      moved,
      ...(identity.contract === undefined ? {} : { contract: identity.contract }),
      ...(identity.seriesRollAdjusted === true
        ? { seriesRollAdjusted: true, rollDates: identity.rollDates }
        : {}),
      source: row.source ?? null,
      publicationTime: row.publicationTime ?? null,
      asOf: row.asOf ?? null,
    });
  });
  const drivers = [...new Set(rows.map((row) => row.driver).filter((driver) => driver !== null))];
  const heldOut = rows.filter((row) => row.ambiguous).map((row) => row.instrument);
  const moved = rows
    .filter((row) => row.moved && !row.ambiguous)
    .map((row) => row.instrument);
  return Object.freeze({
    week,
    previousWeek,
    rows: Object.freeze(rows),
    drivers: Object.freeze(drivers),
    heldOut: Object.freeze(heldOut),
    moved: Object.freeze(moved),
    movedCount: moved.length,
  });
}

/** The distinct tape instruments the account explains, with the first mechanism it names for each. */
function accountedInstruments(account) {
  const addressed = [];
  const mechanisms = new Map();
  const explanations = Array.isArray(account.explanations) ? account.explanations : [];
  for (const entry of explanations) {
    if (!isObject(entry) || !TAPE_INSTRUMENTS.includes(entry.instrument)) continue;
    const mechanism = text(entry.mechanism);
    if (!mechanisms.has(entry.instrument)) {
      addressed.push(entry.instrument);
      mechanisms.set(entry.instrument, mechanism);
    } else if (
      mechanisms.get(entry.instrument).trim().length === 0 &&
      mechanism.trim().length > 0
    ) {
      mechanisms.set(entry.instrument, mechanism);
    }
  }
  return { addressed, mechanisms };
}

/**
 * The explanation gaps: the week's recorded gaps as supplied, plus one derived
 * missing-link entry and a frozen 9.10 `gap_record` for every addressed tape
 * instrument whose mechanism the account leaves unstated. The supplied gaps are
 * already recorded and are not recorded again.
 */
function explanationGaps({ gaps, addressed, mechanisms, recordedAt }) {
  const entries = (Array.isArray(gaps) ? gaps : [])
    .filter((gap) => isObject(gap))
    .map((gap) =>
      Object.freeze({
        kind: gap.kind ?? 'explanation_gap',
        itemId: gap.itemId ?? null,
        linkId: gap.linkId ?? null,
        quote: gap.quote ?? null,
        missing: gap.missing ?? 'link',
      }),
    );
  const records = [];
  const derived = [];
  for (const instrument of addressed) {
    if (mechanisms.get(instrument).trim().length > 0) continue;
    const record = createRecord({
      kind: 'gap_record',
      now: recordedAt,
      content: { instrument, missing: 'link', source: 'unaided account' },
    });
    const entry = Object.freeze({
      itemId: null,
      instrument,
      linkId: null,
      quote: null,
      missing: 'link',
      source: 'unaided account',
      record,
    });
    records.push(record);
    derived.push(entry);
    entries.push(entry);
  }
  return {
    section: Object.freeze({ count: entries.length, entries: Object.freeze(entries) }),
    records: Object.freeze(records),
    derived: Object.freeze(derived),
  };
}

/** The mechanism coverage of the clearing non-market domains, in 9.8 domain order. */
function mechanismCoverage({ items, account }) {
  const input = Array.isArray(items) ? items.filter((item) => isObject(item)) : [];
  const named = new Map();
  const mechanismEntries = Array.isArray(account.domainMechanisms)
    ? account.domainMechanisms
    : [];
  for (const entry of mechanismEntries) {
    if (!isObject(entry)) continue;
    const mechanism = text(entry.mechanism);
    if (!named.has(entry.itemId)) {
      named.set(entry.itemId, mechanism);
    } else if (named.get(entry.itemId).trim().length === 0 && mechanism.trim().length > 0) {
      named.set(entry.itemId, mechanism);
    }
  }
  const domains = [];
  for (const domain of DOMAINS) {
    if (domain.market) continue;
    const domainItems = input.filter((item) => item.domain === domain.id);
    if (domainItems.length === 0) continue;
    const covered = domainItems.find((item) => (named.get(item.id) ?? '').trim().length > 0);
    if (covered === undefined) {
      domains.push(Object.freeze({ domain: domain.id, itemId: null, mechanism: null }));
    } else {
      domains.push(
        Object.freeze({
          domain: domain.id,
          itemId: covered.id,
          mechanism: named.get(covered.id),
        }),
      );
    }
  }
  const missingDomains = domains.filter((entry) => entry.itemId === null).map((entry) => entry.domain);
  return Object.freeze({
    complete: missingDomains.length === 0,
    domains: Object.freeze(domains),
    missingDomains: Object.freeze(missingDomains),
  });
}

/** The reader's unaided account: addressed versus moved, score, coverage, unread bars and gaps. */
function accountSection({ account, addressed, comparison, items, derivedGaps }) {
  const addressedMoved = addressed.filter((instrument) =>
    comparison.moved.includes(instrument),
  ).length;
  const score = comparison.movedCount === 0 ? null : addressedMoved / comparison.movedCount;
  const scoreStatement =
    comparison.movedCount === 0
      ? 'No tape instrument moved beyond its normal range in the covered week, so no unaided-account score is due.'
      : `The account addressed ${addressedMoved} of the ${comparison.movedCount} tape instruments that moved beyond their normal range; score ${score}.`;
  const unreadBarItems = (Array.isArray(items) ? items : [])
    .filter((item) => isObject(item) && item.state === 'unread')
    .map((item) =>
      Object.freeze({ itemId: item.id, headline: item.headline ?? null, domain: item.domain ?? null }),
    );
  return Object.freeze({
    writtenWithoutArtifacts: true,
    addressed: Object.freeze([...addressed]),
    moved: comparison.moved,
    addressedMoved,
    movedCount: comparison.movedCount,
    score,
    scoreStatement,
    mechanismCoverage: mechanismCoverage({ items, account }),
    unreadBarItems: Object.freeze(unreadBarItems),
    gaps: derivedGaps,
    whatWouldChangeMyMind: text(account.whatWouldChangeMyMind),
  });
}

/**
 * The weekly artifact content of FR-12: exactly the six required weekly sections
 * in order, with any missing link recorded as a 9.10 `gap_record` returned in
 * `records` so the run stores it. The reader's unaided account must be written
 * without reference to the week's artifacts, so an account that does not say so
 * is refused.
 */
export function buildWeeklyArtifact({
  date,
  timeZone = 'Asia/Shanghai',
  week,
  previousWeek,
  recordedAt,
  claims = [],
  deepTreatment,
  calendar,
  gaps = [],
  items = [],
  tape,
  account,
  corrections,
} = {}) {
  if (!isObject(account) || account.writtenWithoutArtifacts !== true) {
    throw new TypeError(
      "the reader's unaided account must be written without reference to the week's artifacts",
    );
  }
  // The reader's statement of what would change their mind is required; the
  // account may address no instruments (explanations/domainMechanisms empty).
  if (
    typeof account.whatWouldChangeMyMind !== 'string' ||
    account.whatWouldChangeMyMind.trim().length === 0
  ) {
    throw new TypeError(
      "the reader's unaided account requires a non-empty what-would-change-my-mind statement",
    );
  }
  const weekValue = isObject(week) ? Object.freeze({ ...week }) : week;
  const previousWeekValue = isObject(previousWeek) ? Object.freeze({ ...previousWeek }) : previousWeek;
  const comparison = comparisonSection({ tape, week: weekValue, previousWeek: previousWeekValue });
  const { addressed, mechanisms } = accountedInstruments(account);
  const gapResult = explanationGaps({ gaps, addressed, mechanisms, recordedAt });
  const sections = Object.freeze({
    'Claims resolved since the previous weekly': claimsSection(claims),
    'Deep treatment': deepTreatmentSection(deepTreatment),
    "Coming week's calendar": calendarSection(calendar),
    'Explanation gaps': gapResult.section,
    'Week-over-week comparison': comparison,
    "Reader's unaided account": accountSection({
      account,
      addressed,
      comparison,
      items,
      derivedGaps: gapResult.derived,
    }),
  });
  return Object.freeze({
    cadence: 'weekly',
    date,
    timeZone,
    week: weekValue,
    previousWeek: previousWeekValue,
    sections,
    records: gapResult.records,
    corrections: Object.freeze([...(Array.isArray(corrections) ? corrections : [])]),
  });
}
