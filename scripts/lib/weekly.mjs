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
import { DOMAINS, TAPE_INSTRUMENTS } from './parameters.mjs';
import { qualifies } from './market.mjs';
import { createRecord } from './records.mjs';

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

function comparisonSection({ tape, week, previousWeek }) {
  const input = isObject(tape) ? tape : {};
  const current = (Array.isArray(input.current) ? input.current : []).filter((row) => isObject(row));
  const previous = Array.isArray(input.previous) ? input.previous : [];
  const previousByInstrument = new Map(
    previous.filter((row) => isObject(row)).map((row) => [row.instrument, row.value]),
  );
  const rows = current.map((row) => {
    const previousValue = previousByInstrument.has(row.instrument)
      ? previousByInstrument.get(row.instrument)
      : null;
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
      if (typeof row.normalRangeSource !== 'string' || row.normalRangeSource.trim().length === 0) {
        throw new TypeError(
          `weekly comparison ${boundedValue(row.instrument)}: normalRangeSource must be non-empty text`,
        );
      }
      if (typeof row.normalRangeAsOf !== 'string' || row.normalRangeAsOf.trim().length === 0) {
        throw new TypeError(
          `weekly comparison ${boundedValue(row.instrument)}: normalRangeAsOf must be non-empty text`,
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
    const normalRange = typeof rawRange === 'number' && Number.isFinite(rawRange) ? rawRange : null;
    const moved =
      !ambiguous &&
      normalRange !== null &&
      dailyChanges.some((dailyChange) => qualifies(dailyChange, normalRange));
    if (Number.isFinite(currentValue) || Number.isFinite(previousValue)) {
      requireFigureAttribution(`week-over-week ${boundedValue(row.instrument)}`, row);
    }
    return Object.freeze({
      instrument: row.instrument,
      previousValue,
      currentValue,
      change,
      direction,
      driver: row.driver ?? null,
      dailyChanges: Object.freeze([...dailyChanges]),
      series: typeof row.series === 'string' ? row.series : null,
      normalRange,
      normalRangeSource: typeof row.normalRangeSource === 'string' ? row.normalRangeSource : null,
      normalRangeAsOf: typeof row.normalRangeAsOf === 'string' ? row.normalRangeAsOf : null,
      ambiguous,
      moved,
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
  // The account must carry reader-written content: a what-would-change-your-mind
  // statement, explanations or domain mechanisms. An empty account does not
  // complete; the block path handles a missing/declined account (ADV-1).
  const hasReaderContent =
    (typeof account.whatWouldChangeMyMind === 'string' &&
      account.whatWouldChangeMyMind.trim().length > 0) ||
    (Array.isArray(account.explanations) && account.explanations.length > 0) ||
    (Array.isArray(account.domainMechanisms) && account.domainMechanisms.length > 0);
  if (!hasReaderContent) {
    throw new TypeError(
      "the reader's unaided account requires non-empty reader-written content (what would change your mind, explanations or domain mechanisms)",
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
