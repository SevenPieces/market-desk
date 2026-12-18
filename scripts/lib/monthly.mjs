/**
 * Market Desk — the monthly artifact content (design FR-13, FR-9, FR-26, FR-27,
 * 9.10).
 *
 * Pure functions over plain records. The module reads no clock, writes no file
 * and holds no mutable state. The monthly artifact content is a frozen plain
 * object `{ cadence: 'monthly', date, timeZone, month: { start, end }, sections,
 * records }` whose `sections` keys are exactly the nine monthly required
 * sections of `scripts/lib/contract.mjs` in order: the regime check; the FR-9
 * trend and expectation view; the month-over-month tape comparison; learning
 * progress; claims due next month; the FR-26 proxy table, transmission map and
 * practice-exposure figure; and the reader's model revision, stored as a 9.10
 * `model_revision` record.
 */
import { DOMAINS } from './parameters.mjs';
import { createRecord } from './records.mjs';
import { buildTrendView } from './trend.mjs';
import {
  boundedProxyProblemText,
  practiceExposure,
  proxyTable,
  transmissionMap,
  validateProxySet,
} from './proxy.mjs';
import { boundedValue, isTimestamp, toMillis } from './time.mjs';

const ZONE_OFFSET_MS = 8 * 60 * 60 * 1000;
const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** The four FR-13 regime dimensions, in order, with their input keys. */
const REGIME_DIMENSIONS = Object.freeze([
  Object.freeze({ dimension: 'Policy stance', key: 'policyStance' }),
  Object.freeze({ dimension: 'Inflation', key: 'inflation' }),
  Object.freeze({ dimension: 'Growth', key: 'growth' }),
  Object.freeze({ dimension: 'Credit', key: 'credit' }),
]);


function round(value, places = 6) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/** The declared-zone `YYYY-MM` key of an instant. */
function monthKeyOf(iso) {
  const millis = toMillis(iso);
  const shifted = new Date(millis + ZONE_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
}

function safeMonthKey(iso) {
  if (!isTimestamp(iso)) return null;
  return monthKeyOf(iso);
}

function parseMonth(month) {
  const match = MONTH_PATTERN.exec(String(month));
  if (!match) throw new TypeError(`invalid month: ${boundedValue(month)}`);
  return { year: Number(match[1]), monthIndex: Number(match[2]) };
}

function formatMonth(year, monthIndex) {
  return `${year}-${String(monthIndex).padStart(2, '0')}`;
}

function previousMonthKey(month) {
  const { year, monthIndex } = parseMonth(month);
  return monthIndex === 1 ? formatMonth(year - 1, 12) : formatMonth(year, monthIndex - 1);
}

function nextMonthKey(month) {
  const { year, monthIndex } = parseMonth(month);
  return monthIndex === 12 ? formatMonth(year + 1, 1) : formatMonth(year, monthIndex + 1);
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/** A rendered numeric figure carries its source, publication time and as-of time (FR-1). */
function requireFigureAttribution(label, value) {
  const missing = [];
  if (!(typeof value.source === 'string' && value.source.trim().length > 0)) missing.push('source');
  if (!(typeof value.publicationTime === 'string' && value.publicationTime.trim().length > 0)) {
    missing.push('publicationTime');
  }
  if (!(typeof value.asOf === 'string' && value.asOf.trim().length > 0)) missing.push('asOf');
  if (missing.length > 0) {
    throw new TypeError(`missing attribution for ${label} figure: ${missing.join(', ')}`);
  }
}

function regimeCheck({ regime, monthKey }) {
  const entries = REGIME_DIMENSIONS.map(({ dimension, key }) => {
    const value = regime !== null && typeof regime === 'object' ? regime[key] ?? {} : {};
    const current = value.current ?? null;
    const previous = value.previous ?? null;
    const change =
      Number.isFinite(current) && Number.isFinite(previous) ? round(current - previous) : null;
    if (Number.isFinite(current) || Number.isFinite(previous)) {
      requireFigureAttribution(`regime ${dimension}`, value);
    }
    return Object.freeze({
      dimension,
      current,
      previous,
      change,
      source: value.source ?? null,
      publicationTime: value.publicationTime ?? null,
      asOf: value.asOf ?? null,
    });
  });
  return Object.freeze({
    month: monthKey,
    previousMonth: previousMonthKey(monthKey),
    entries: Object.freeze(entries),
  });
}

function trendSection({ trend, monthKey }) {
  const input = trend !== null && typeof trend === 'object' ? trend : {};
  const month = input.month ?? monthKey;
  const views = buildTrendView({
    month,
    domains: input.domains ?? DOMAINS,
    items: input.items ?? [],
    history: input.history ?? [],
    decisions: input.decisions ?? [],
    expectations: input.expectations ?? [],
  });
  // A trend figure is only rendered with its real source, publication time and
  // as-of time; the builder does not invent provenance or a fake as-of (FR-1,
  // B-5). Without complete attribution the view marks its figures unavailable.
  const attribution =
    hasText(input.source) && hasText(input.publicationTime) && hasText(input.asOf)
      ? Object.freeze({
          source: input.source,
          publicationTime: input.publicationTime,
          asOf: input.asOf,
        })
      : null;
  return Object.freeze({
    ...views,
    views: Object.freeze(views.views.map((view) => Object.freeze({ ...view, attribution }))),
  });
}

function monthOverMonth({ tape, monthKey }) {
  const input = tape !== null && typeof tape === 'object' ? tape : {};
  const current = Array.isArray(input.current) ? input.current : [];
  const previous = Array.isArray(input.previous) ? input.previous : [];
  const previousByInstrument = new Map(
    previous
      .filter((row) => row !== null && typeof row === 'object')
      .map((row) => [row.instrument, row.value]),
  );
  const rows = current.map((row) => {
    const previousValue = previousByInstrument.has(row.instrument)
      ? previousByInstrument.get(row.instrument)
      : null;
    let change = null;
    let direction = null;
    if (Number.isFinite(row.value) && Number.isFinite(previousValue)) {
      change = round(row.value - previousValue);
      direction = change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
    }
    if (Number.isFinite(row.value) || Number.isFinite(previousValue)) {
      requireFigureAttribution(`month-over-month ${boundedValue(row.instrument)}`, row);
    }
    return Object.freeze({
      instrument: row.instrument,
      previousValue,
      currentValue: row.value ?? null,
      change,
      direction,
      driver: row.driver ?? null,
      source: row.source ?? null,
      publicationTime: row.publicationTime ?? null,
      asOf: row.asOf ?? null,
    });
  });
  const drivers = [...new Set(rows.map((row) => row.driver).filter((driver) => driver !== null))];
  return Object.freeze({
    month: monthKey,
    previousMonth: previousMonthKey(monthKey),
    rows: Object.freeze(rows),
    drivers: Object.freeze(drivers),
  });
}

/** Exception-safe numeric key for learning-order sorting/comparison. */
function safeOrderNumber(value) {
  try {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  } catch {
    return null;
  }
}

function compareOrders(a, b) {
  const left = safeOrderNumber(a);
  const right = safeOrderNumber(b);
  if (left === null || right === null) return 0;
  return left - right;
}

function learningProgress({ learning }) {
  const input = learning !== null && typeof learning === 'object' ? learning : {};
  const concepts = Array.isArray(input.concepts) ? input.concepts : [];
  const retries = Array.isArray(input.retries) ? input.retries : [];
  const deferred = Array.isArray(input.deferred) ? input.deferred : [];
  const demonstrated = concepts
    .filter((concept) => concept !== null && typeof concept === 'object' && concept.state === 'demonstrated')
    .map((concept) => concept.order)
    .sort(compareOrders);
  const openRetries = retries
    .filter((retry) => retry !== null && typeof retry === 'object' && retry.state !== 'closed')
    .map((retry) => retry.conceptOrder)
    .sort(compareOrders);
  const reoffers = new Map(
    deferred
      .filter((entry) => entry !== null && typeof entry === 'object')
      .map((entry) => [entry.order, entry.reason ?? '']),
  );
  for (const concept of concepts) {
    if (
      concept !== null &&
      typeof concept === 'object' &&
      concept.state === 'deferred' &&
      !reoffers.has(concept.order)
    ) {
      reoffers.set(concept.order, '');
    }
  }
  const deferredReoffers = [...reoffers.entries()]
    .sort((a, b) => compareOrders(a[0], b[0]))
    .map(([order, reason]) => Object.freeze({ order, reason }));
  return Object.freeze({
    demonstrated: Object.freeze(demonstrated),
    openRetries: Object.freeze(openRetries),
    deferredReoffers: Object.freeze(deferredReoffers),
  });
}

function claimsDueNextMonth({ claims, monthKey }) {
  const nextKey = nextMonthKey(monthKey);
  // Only claims that are still unresolved can fall due; a settled, voided,
  // superseded or disputed claim that resolves next month is already resolved
  // (FR-13).
  const resolvedStates = new Set(['settled', 'voided', 'superseded', 'disputed']);
  const entries = (Array.isArray(claims) ? claims : [])
    .filter(
      (claim) =>
        claim !== null &&
        typeof claim === 'object' &&
        !resolvedStates.has(claim.state) &&
        claim.resolved !== true &&
        safeMonthKey(claim.resolutionTime) === nextKey,
    )
    .map((claim) =>
      Object.freeze({
        claimId: claim.id,
        proposition: claim.proposition ?? null,
        resolutionTime: claim.resolutionTime,
        settlingSource: claim.settlingSource ?? null,
      }),
    );
  return Object.freeze({ count: entries.length, entries: Object.freeze(entries) });
}

function modelRevisionSection({ modelRevision, monthKey }) {
  // Never write the reader's words: the model revision must carry non-empty
  // reader-written text, and the builder refuses before creating any record
  // (F1 guard).
  if (
    modelRevision === null ||
    typeof modelRevision !== 'object' ||
    typeof modelRevision.text !== 'string' ||
    modelRevision.text.trim().length === 0
  ) {
    throw new TypeError('monthly model revision requires non-empty reader-written text');
  }
  if (!isTimestamp(modelRevision.asOf)) {
    throw new TypeError('monthly model revision requires a valid asOf timestamp');
  }
  if (!isTimestamp(modelRevision.recordedAt)) {
    throw new TypeError('monthly model revision requires a valid recordedAt timestamp');
  }
  const input = modelRevision;
  const record = createRecord({
    kind: 'model_revision',
    now: input.recordedAt,
    content: {
      month: monthKey,
      writtenBy: 'reader',
      text: input.text,
      asOf: input.asOf,
      recordedAt: input.recordedAt,
    },
  });
  return Object.freeze({
    text: input.text,
    writtenBy: 'reader',
    month: monthKey,
    asOf: input.asOf,
    recordedAt: input.recordedAt,
    record,
  });
}

/**
 * The monthly artifact content of FR-13: exactly the nine required monthly
 * sections in order, with the reader-written model revision also returned in
 * `records` so the run stores it as a 9.10 record.
 */
export function buildMonthlyArtifact(options = {}) {
  const {
    date,
    timeZone = 'Asia/Shanghai',
    month,
    regime,
    trend,
    tape,
    learning,
    claims,
    proxy,
    practice,
    modelRevision,
    corrections,
  } = options;
  // A caller-supplied top-level recordedAt, if present, must be a valid instant.
  if (
    options !== null &&
    typeof options === 'object' &&
    Object.prototype.hasOwnProperty.call(options, 'recordedAt') &&
    !isTimestamp(options.recordedAt)
  ) {
    throw new TypeError('monthly artifact recordedAt must be a valid timestamp');
  }
  const monthValue = month !== null && typeof month === 'object' ? Object.freeze({ ...month }) : month;
  const monthKey = monthKeyOf(month?.start);
  // The monthly artifact always carries the FR-26 proxy table and transmission
  // map, so a valid confirmed five-to-seven public-index set is required; an
  // absent, empty or malformed set is refused (B-14).
  if (proxy === null || proxy === undefined || typeof proxy !== 'object' || !Array.isArray(proxy.indices)) {
    throw new TypeError(
      'invalid proxy set: a confirmed set of five to seven public indices is required (FR-26)',
    );
  }
  const indices = proxy.indices;
  const moves = Array.isArray(proxy.moves) ? proxy.moves : [];
  const validation = validateProxySet({ indices });
  if (!validation.valid) {
    throw new TypeError(
      `invalid proxy set: ${boundedProxyProblemText(validation.problems, validation.totalProblems)}`,
    );
  }
  const revision = modelRevisionSection({ modelRevision, monthKey });

  const sections = Object.freeze({
    'Regime check': regimeCheck({ regime, monthKey }),
    'Trend and expectation view': trendSection({ trend, monthKey }),
    'Month-over-month comparison': monthOverMonth({ tape, monthKey }),
    'Learning progress': learningProgress({ learning }),
    'Claims due next month': claimsDueNextMonth({ claims, monthKey }),
    'Proxy table': proxyTable({ indices, month: monthKey, moves }),
    'Transmission map': transmissionMap({ indices }),
    'Practice exposure': practiceExposure(practice ?? {}),
    'Model revision': revision,
  });

  return Object.freeze({
    cadence: 'monthly',
    date,
    timeZone,
    month: monthValue,
    sections,
    records: Object.freeze([revision.record]),
    corrections: Object.freeze([...(Array.isArray(corrections) ? corrections : [])]),
  });
}
