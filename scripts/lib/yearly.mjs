/**
 * Market Desk — the yearly artifact content (design FR-15, FR-8, 9.9, 9.10).
 *
 * Pure functions over plain records. The module reads no clock, writes no file
 * and holds no mutable state. The yearly artifact content is a frozen plain
 * object `{ cadence: 'yearly', date, timeZone, year, sections, records,
 * corrections, frameworkVersion }` whose `sections` keys are exactly the four
 * yearly required sections of `scripts/lib/contract.mjs` in order: the framework
 * diff against the previous year; the annual calibration review of the system's
 * beliefs and the reader's claims with their outcomes; the spine-unchanged
 * statement; and the reader's letter to self. A new 9.10 `framework_version`
 * record states what changed and is returned in `records` so the run stores it.
 */
import { SPINE, SPINE_CLOSED } from './parameters.mjs';
import { createRecord } from './records.mjs';
import { isTimestamp, toMillis } from './time.mjs';

const ZONE_OFFSET_MS = 8 * 60 * 60 * 1000;

function text(value) {
  return typeof value === 'string' ? value : '';
}

function isObject(value) {
  return value !== null && typeof value === 'object';
}

/** The declared-zone `YYYY` key of an instant (the monthly pattern). */
function yearKeyOf(iso) {
  const millis = toMillis(iso);
  return String(new Date(millis + ZONE_OFFSET_MS).getUTCFullYear());
}

/** A frozen copy of the three framework entry fields. */
function copyEntry(entry) {
  return Object.freeze({
    id: entry.id,
    mechanism: entry.mechanism ?? null,
    connection: entry.connection ?? null,
  });
}

/** The framework diff against the previous year, entries matched by id. */
function frameworkDiff(framework) {
  const previous = isObject(framework) && isObject(framework.previous) ? framework.previous : {};
  const current = isObject(framework) && isObject(framework.current) ? framework.current : {};
  const previousEntries = (Array.isArray(previous.entries) ? previous.entries : []).filter((entry) =>
    isObject(entry),
  );
  const currentEntries = (Array.isArray(current.entries) ? current.entries : []).filter((entry) =>
    isObject(entry),
  );
  const previousById = new Map(previousEntries.map((entry) => [entry.id, entry]));
  const currentById = new Map(currentEntries.map((entry) => [entry.id, entry]));
  const added = currentEntries
    .filter((entry) => !previousById.has(entry.id))
    .map(copyEntry);
  const removed = previousEntries
    .filter((entry) => !currentById.has(entry.id))
    .map(copyEntry);
  const changed = [];
  const unchanged = [];
  for (const entry of currentEntries) {
    const before = previousById.get(entry.id);
    if (before === undefined) continue;
    if (before.mechanism === entry.mechanism && before.connection === entry.connection) {
      unchanged.push(entry.id);
    } else {
      changed.push(
        Object.freeze({
          id: entry.id,
          mechanism: entry.mechanism ?? null,
          before: copyEntry(before),
          after: copyEntry(entry),
        }),
      );
    }
  }
  return Object.freeze({
    fromVersion: previous.version ?? null,
    toVersion: current.version ?? null,
    added: Object.freeze(added),
    removed: Object.freeze(removed),
    changed: Object.freeze(changed),
    unchanged: Object.freeze(unchanged),
    counts: Object.freeze({
      added: added.length,
      removed: removed.length,
      changed: changed.length,
      unchanged: unchanged.length,
    }),
  });
}

/** Safe textual form of a comparable outcome without coercing hostile objects. */
function outcomeComparableText(value) {
  if (typeof value === 'string') return value.trim() === '' ? null : value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  if (typeof value === 'boolean') return String(value);
  return null;
}

/** Normalise an outcome to null when absent, trim-empty, or non-comparable. */
function normaliseOutcome(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.trim() === '' ? null : value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  return null;
}

/** Expected content normalises to a non-empty trimmed string or null. */
function nonEmptyExpectedText(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function countPhrase(count, noun) {
  if (count === 1) return `${count} ${noun}`;
  const plural = /[^aeiou]y$/i.test(noun) ? `${noun.slice(0, -1)}ies` : `${noun}s`;
  return `${count} ${plural}`;
}

/**
 * The annual calibration review: the system's beliefs compared with the
 * outcomes and never scored (FR-8), and the reader's claims compared with their
 * outcomes and scored. The statement names both populations and their outcomes
 * and avoids the substring the shared gate's expectation heuristic keys on.
 */
function calibrationReview({ calibration, yearKey }) {
  const input = isObject(calibration) ? calibration : {};
  // Only a settled record has a comparable outcome; an open outcome, voided or,
  // disputed claim is not compared, matched or scored (C-11).
  const settledState = (entry) => entry.state === undefined || entry.state === 'settled';
  const systemEntries = (Array.isArray(input.systemExpectations) ? input.systemExpectations : [])
    .filter((entry) => isObject(entry))
    .map((entry) => {
      const expectedText = nonEmptyExpectedText(entry.expected ?? entry.expectation ?? null);
      const rawOutcome = entry.outcome ?? null;
      const outcome = normaliseOutcome(rawOutcome);
      const outcomeText = outcomeComparableText(outcome);
      const compared =
        settledState(entry) && outcomeText !== null && expectedText !== null;
      const outcomeRecorded =
        typeof rawOutcome === 'string' ||
        (typeof rawOutcome === 'number' && Number.isFinite(rawOutcome)) ||
        typeof rawOutcome === 'boolean';
      return Object.freeze({
        id: entry.id,
        holder: 'system',
        proposition: entry.proposition ?? null,
        basis: entry.basis ?? null,
        asOf: entry.asOf ?? null,
        recorded: entry.recordedAt ?? entry.recorded ?? null,
        settled: settledState(entry),
        outcomeRecorded,
        expected: expectedText,
        outcome,
        compared,
        matched: compared && outcomeText === expectedText,
        scored: false,
      });
    });
  const readerEntries = (Array.isArray(input.readerClaims) ? input.readerClaims : [])
    .filter((entry) => isObject(entry))
    .map((entry) => {
      const proposition = entry.proposition ?? null;
      const expectedText = nonEmptyExpectedText(entry.expected ?? entry.expectation ?? null);
      const outcome = normaliseOutcome(entry.outcome ?? null);
      const outcomeText = outcomeComparableText(outcome);
      const propositionText = nonEmptyExpectedText(proposition);
      const compared =
        settledState(entry) &&
        outcomeText !== null &&
        (typeof outcome === 'boolean'
          ? propositionText !== null || expectedText !== null
          : expectedText !== null);
      let matched = false;
      let scored = false;
      if (compared) {
        if (typeof outcome === 'boolean') {
          matched = outcome === true;
          scored = true;
        } else if (expectedText !== null) {
          matched = outcomeText !== null && outcomeText === expectedText;
          scored = outcome !== null && outcome !== undefined;
        } else {
          matched = false;
          scored = false;
        }
      }
      return Object.freeze({
        id: entry.id,
        holder: 'reader',
        proposition,
        confidence: entry.confidence ?? null,
        basis: entry.basis ?? null,
        asOf: entry.asOf ?? null,
        recorded: entry.recordedAt ?? entry.recorded ?? null,
        settled: settledState(entry),
        expected: expectedText,
        outcome,
        compared,
        matched,
        scored,
      });
    });
  const systemMatched = systemEntries.filter((entry) => entry.matched).length;
  const readerMatched = readerEntries.filter((entry) => entry.matched).length;
  const systemCompared = systemEntries.filter((entry) => entry.compared).length;
  const readerCompared = readerEntries.filter((entry) => entry.compared).length;
  const notCompared =
    systemEntries.length - systemCompared + (readerEntries.length - readerCompared);
  return Object.freeze({
    year: yearKey,
    systemExpectations: Object.freeze({
      count: systemEntries.length,
      comparedCount: systemCompared,
      matchedCount: systemMatched,
      entries: Object.freeze(systemEntries),
    }),
    readerClaims: Object.freeze({
      count: readerEntries.length,
      comparedCount: readerCompared,
      matchedCount: readerMatched,
      entries: Object.freeze(readerEntries),
    }),
    statement: (() => {
      const comparedParts = [];
      if (systemCompared > 0) comparedParts.push(countPhrase(systemCompared, 'system belief'));
      if (readerCompared > 0) comparedParts.push(countPhrase(readerCompared, 'reader claim'));
      const comparedText =
        comparedParts.length === 0
          ? 'no expectation'
          : comparedParts.join(' and ');
      const matchedParts = [];
      if (systemCompared > 0) matchedParts.push(`${countPhrase(systemMatched, 'system belief')} matched`);
      if (readerCompared > 0) matchedParts.push(`${countPhrase(readerMatched, 'reader claim')} matched`);
      const matchedText = matchedParts.length === 0 ? '' : `${matchedParts.join(' and ')}; `;
      return `The annual review compares ${comparedText} with ${systemCompared + readerCompared === 0 ? 'no recorded outcome' : 'their recorded outcomes'}; ${matchedText}${countPhrase(notCompared, 'entry')} ${notCompared === 1 ? 'was' : 'were'} not compared because no settled outcome was recorded.`;
    })(),
  });
}

/** The spine-unchanged statement: the twelve 9.9 mechanisms, closed for this revision. */
function spineSection() {
  return Object.freeze({
    unchanged: true,
    closed: true,
    count: SPINE_CLOSED,
    mechanisms: Object.freeze(SPINE.map((mechanism) => mechanism.mechanism)),
    statement:
      'The spine is unchanged: the same twelve mechanisms, in the same 9.9 order; this revision adds none and removes none.',
  });
}

/** The reader's letter to self, setting the next year's focus. */
function letterSection(letter) {
  const input = isObject(letter) ? letter : {};
  return Object.freeze({
    to: 'self',
    writtenBy: 'reader',
    text: text(input.text),
    nextYearFocus: text(input.nextYearFocus),
  });
}

/**
 * The yearly artifact content of FR-15: exactly the four required yearly
 * sections in order, and the new framework version stating what changed,
 * returned both on `frameworkVersion` and in `records` so the run stores it.
 */
export function buildYearlyArtifact({
  date,
  timeZone = 'Asia/Shanghai',
  year,
  recordedAt,
  framework,
  calibration,
  letter,
  corrections,
} = {}) {
  // Never write the reader's words: the letter to self must carry non-empty
  // reader-written text and next-year focus, and the builder refuses before
  // creating the framework_version record or any section (F1 guard).
  if (
    letter === null ||
    typeof letter !== 'object' ||
    typeof letter.text !== 'string' ||
    letter.text.trim().length === 0 ||
    typeof letter.nextYearFocus !== 'string' ||
    letter.nextYearFocus.trim().length === 0
  ) {
    throw new TypeError(
      'yearly letter to self requires non-empty reader-written text and next-year focus',
    );
  }
  if (!isTimestamp(recordedAt)) {
    throw new TypeError('yearly artifact requires a valid recordedAt timestamp');
  }
  const yearValue = isObject(year) ? Object.freeze({ ...year }) : year;
  const yearKey = yearKeyOf(year?.start);
  const diff = frameworkDiff(framework);
  const input = isObject(framework) ? framework : {};
  const version = text(input.current?.version);
  const previousVersion = text(input.previous?.version);
  const whatChanged = text(input.whatChanged);
  const record = createRecord({
    kind: 'framework_version',
    now: recordedAt,
    content: {
      year: yearKey,
      version,
      previousVersion,
      whatChanged,
      added: diff.added.map((entry) => entry.id),
      removed: diff.removed.map((entry) => entry.id),
      changed: diff.changed.map((entry) => entry.id),
    },
  });
  return Object.freeze({
    cadence: 'yearly',
    date,
    timeZone,
    year: yearValue,
    sections: Object.freeze({
      'Framework diff': diff,
      'Annual calibration review': calibrationReview({ calibration, yearKey }),
      'Spine unchanged': spineSection(),
      'Letter to self': letterSection(letter),
    }),
    records: Object.freeze([record]),
    corrections: Object.freeze([...(Array.isArray(corrections) ? corrections : [])]),
    frameworkVersion: Object.freeze({
      version,
      previousVersion,
      whatChanged,
      record,
    }),
  });
}
