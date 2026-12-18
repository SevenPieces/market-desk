/**
 * Market Desk — the monthly trend and expectation view (design FR-9, 9.8, A.3,
 * A.4, A.5).
 *
 * The module is a set of pure functions over plain records. It reads no clock,
 * writes no file and holds no mutable state. Every fixed set below is the one
 * the design fixes: the three regime labels and four home currency areas of
 * 9.8, the A.4 series per domain, the A.3 base-rate minima (twenty-four monthly
 * observations over ten years) and the A.5 expectations.
 *
 * A regime label is assigned per series from recorded policy-rate decisions of
 * the series' home currency area; Hong Kong series take the China label and
 * commodity series take the USD label. A raise is tightening, a cut easing and
 * a hold neutral; a month without a decision inherits the previous month's
 * label; guidance language is never used.
 */
import { BASE_RATE, DOMAINS } from './parameters.mjs';
import { boundedValue, safeText } from './time.mjs';


function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

/** The three regime labels, in 9.8 prose order. */
export const REGIME_LABELS = Object.freeze(['easing', 'neutral', 'tightening']);

/** The four home currency areas of 9.8. */
export const REGIME_AREAS = Object.freeze(['USD', 'EUR', 'CNY', 'JPY']);

/** The A.4 market series per market domain, in A.4 order. */
export const SERIES_BY_DOMAIN = deepFreeze({
  global_markets: [
    'S&P 500',
    'Nasdaq 100',
    'STOXX 600',
    'Nikkei 225',
    'US 10-year yield',
    'US dollar index',
    'Brent',
    'gold',
    'copper',
    'German 10-year yield',
    'USD/JPY',
  ],
  china_markets: [
    'CSI 300',
    'Shanghai Composite',
    'Shenzhen Component',
    'Hang Seng',
    'China 10-year yield',
    'USD/CNH',
  ],
});

/**
 * The 9.8 home currency area of each series: USD series use the Fed funds
 * target, EUR the ECB deposit rate, CNY the PBoC seven-day reverse repo and JPY
 * the BoJ policy rate. Commodity series use USD, Hong Kong series take the
 * China label, and a cross-currency series takes its non-USD leg.
 */
const AREA_BY_SERIES = deepFreeze({
  'S&P 500': 'USD',
  'Nasdaq 100': 'USD',
  'STOXX 600': 'EUR',
  'Nikkei 225': 'JPY',
  'US 10-year yield': 'USD',
  'US dollar index': 'USD',
  Brent: 'USD',
  gold: 'USD',
  copper: 'USD',
  'German 10-year yield': 'EUR',
  'USD/JPY': 'JPY',
  'CSI 300': 'CNY',
  'Shanghai Composite': 'CNY',
  'Shenzhen Component': 'CNY',
  'Hang Seng': 'CNY',
  'China 10-year yield': 'CNY',
  'USD/CNH': 'CNY',
  'Fed funds target upper bound': 'USD',
  'ECB deposit rate': 'EUR',
  'PBoC seven-day reverse repo': 'CNY',
  'BoJ policy rate': 'JPY',
});

/** A recognised decision action and its regime label. */
const ACTION_LABEL = deepFreeze({ raise: 'tightening', cut: 'easing', hold: 'neutral' });

const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

function round(value, places = 6) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/** Exception-safe text coercion for a month value. */
function monthText(value) {
  if (typeof value === 'string') return value;
  try {
    return String(value);
  } catch {
    throw new TypeError(`invalid month: ${boundedValue(value)}`);
  }
}

function parseMonth(month) {
  let text;
  try {
    text = monthText(month);
  } catch {
    throw new TypeError(`invalid month: ${boundedValue(month)}`);
  }
  const match = MONTH_PATTERN.exec(text);
  if (!match) throw new TypeError(`invalid month: ${boundedValue(month)}`);
  return { year: Number(match[1]), monthIndex: Number(match[2]) };
}

function formatMonth(year, monthIndex) {
  return `${year}-${String(monthIndex).padStart(2, '0')}`;
}

/** The `YYYY-MM` month before `month`. */
function previousMonth(month) {
  const { year, monthIndex } = parseMonth(month);
  return monthIndex === 1 ? formatMonth(year - 1, 12) : formatMonth(year, monthIndex - 1);
}

/** The `YYYY-MM` month `count` months before `month`. */
function monthsBefore(month, count) {
  const { year, monthIndex } = parseMonth(month);
  const absolute = year * 12 + (monthIndex - 1) - count;
  return formatMonth(Math.floor(absolute / 12), (absolute % 12) + 1);
}

/**
 * The home currency area of one series. An unknown series throws rather than
 * silently taking a default label.
 */
export function regimeAreaForSeries(series) {
  if (typeof series !== 'string' || !Object.prototype.hasOwnProperty.call(AREA_BY_SERIES, series)) {
    throw new TypeError(`unknown series: ${boundedValue(series)}`);
  }
  return AREA_BY_SERIES[series];
}

/**
 * The area of a market series or of a non-market count series (design D-2): a
 * count series is named by its domain label and takes the governing currency
 * area, CNY for China macro and policy and USD for the other non-market
 * domains.
 */
function areaForTrendSeries(series) {
  if (typeof series === 'string' && Object.prototype.hasOwnProperty.call(AREA_BY_SERIES, series)) {
    return regimeAreaForSeries(series);
  }
  const domain = typeof series === 'string' ? DOMAINS.find((entry) => entry.label === series) : undefined;
  if (domain !== undefined && domain.market !== true) {
    return domain.id === 'china_macro_and_policy' ? 'CNY' : 'USD';
  }
  throw new TypeError(`unknown series: ${boundedValue(series)}`);
}

function recognisedDecisions(decisions, area) {
  return (Array.isArray(decisions) ? decisions : []).filter(
    (decision) =>
      decision !== null &&
      typeof decision === 'object' &&
      decision.area === area &&
      typeof decision.action === 'string' &&
      Object.prototype.hasOwnProperty.call(ACTION_LABEL, decision.action),
    // Tightening if the rate was raised, easing if cut, neutral otherwise
    // (design 9.8): every recorded policy-rate decision, including a hold,
    // assigns its label. Guidance text is never used for a direction, but a
    // hold that carries guidance is still a decision — it makes the month
    // neutral rather than letting the month inherit an earlier label.
  );
}

function latestDecisionAtOrBefore(decisions, month) {
  let latest = null;
  for (const decision of decisions) {
    if (typeof decision.month !== 'string' || decision.month > month) continue;
    if (latest === null || decision.month >= latest.month) latest = decision;
  }
  return latest;
}

function labelForMonth(decisions, month) {
  const latest = latestDecisionAtOrBefore(decisions, month);
  return latest === null ? 'neutral' : ACTION_LABEL[latest.action];
}

/**
 * The regime label of one home currency area for one `YYYY-MM` month: the
 * latest recorded decision at or before the month sets it, a month without a
 * decision inherits the previous month's label, and guidance never changes it.
 */
export function regimeLabel({ decisions = [], area, month } = {}) {
  if (!REGIME_AREAS.includes(area)) throw new TypeError(`unknown area: ${boundedValue(area)}`);
  const monthKey = monthText(month);
  parseMonth(monthKey);
  const recognised = recognisedDecisions(decisions, area);
  const own = [...recognised].filter((decision) => decision.month === monthKey).pop() ?? null;
  const label = own === null ? labelForMonth(recognised, monthKey) : ACTION_LABEL[own.action];
  const previousLabel = labelForMonth(recognised, previousMonth(monthKey));
  return Object.freeze({
    area,
    month: monthKey,
    label,
    previousLabel,
    shifted: own !== null && label !== previousLabel,
    inherited: own === null,
    decision: own === null ? null : Object.freeze({ ...own }),
  });
}

/** The regime label for one series, resolving the series' home currency area. */
export function regimeLabelForSeries({ decisions = [], series, month } = {}) {
  const resolved = regimeLabel({ decisions, area: regimeAreaForSeries(series), month });
  return Object.freeze({ series, ...resolved });
}

function historyByMonth(history, series) {
  const values = new Map();
  for (const entry of Array.isArray(history) ? history : []) {
    if (
      entry !== null &&
      typeof entry === 'object' &&
      entry.series === series &&
      typeof entry.month === 'string'
    ) {
      values.set(entry.month, entry.value);
    }
  }
  return values;
}

function directionOf(change) {
  if (change > 0) return 'up';
  if (change < 0) return 'down';
  return 'flat';
}

/**
 * The latest completed month's change for one series: value(M) minus
 * value(M-1), with a direction of up, down or flat, or null when no previous
 * month is recorded.
 */
export function monthlyDirection({ history = [], series, month } = {}) {
  const monthKey = monthText(month);
  const values = historyByMonth(history, series);
  const previousMonthKey = previousMonth(monthKey);
  const value = values.has(monthKey) ? values.get(monthKey) : null;
  const previousValue = values.has(previousMonthKey) ? values.get(previousMonthKey) : null;
  let change = null;
  let direction = null;
  if (Number.isFinite(value) && Number.isFinite(previousValue)) {
    change = round(value - previousValue);
    direction = directionOf(change);
  }
  return Object.freeze({
    series,
    month: monthKey,
    value,
    previousMonth: previousMonthKey,
    previousValue,
    change,
    direction,
  });
}

function baseRateStatement({
  label,
  computable,
  observations,
  sameDirectionCount,
  direction,
  value,
  previousValue,
}) {
  if (computable) {
    const share = round(sameDirectionCount / observations);
    return `Under the ${label} label, ${sameDirectionCount} of ${observations} monthly observations moved ${direction} over the preceding ten years: a base rate of ${share}.`;
  }
  if (observations < BASE_RATE.monthlyObservations) {
    return `The base rate cannot be computed: ${observations} monthly observations under the ${label} label are below the ${BASE_RATE.monthlyObservations} required.`;
  }
  // The count is sufficient, so the cause is which side of the monthly
  // comparison lacks a value: the current month's move is flat, the previous
  // month has no recorded value, or the current month has none. State the true
  // cause and never claim the (sufficient) observation count is below 24.
  let cause;
  if (direction === 'flat') {
    cause = 'the current month has no observed direction (its move is flat)';
  } else if (Number.isFinite(value) && !Number.isFinite(previousValue)) {
    cause = 'the previous month has no recorded value, so no change can be computed';
  } else {
    cause = 'the current month has no recorded value, so it has no observed direction';
  }
  return `The base rate cannot be computed: ${cause}; ${observations} monthly observations under the ${label} label are recorded.`;
}

/**
 * The base rate of FR-9 and A.3: the one-month same-direction frequency under
 * the month's regime label over the preceding ten years, computable only with
 * at least twenty-four same-label observations. Event frequency over every
 * observed month in the window, either label, is always carried as a labelled
 * supplement and never as a probability.
 */
export function baseRate({ history = [], decisions = [], series, month } = {}) {
  const monthKey = monthText(month);
  const area = areaForTrendSeries(series);
  const resolved = regimeLabel({ decisions, area, month: monthKey });
  const { label } = resolved;
  const values = historyByMonth(history, series);
  const recognised = recognisedDecisions(decisions, area);
  const observed = monthlyDirection({ history, series, month: monthKey });
  const observedDirection = observed.direction;

  let observations = 0;
  let sameDirectionCount = 0;
  let totalObserved = 0;
  let eventSameDirectionCount = 0;

  for (let offset = 1; offset <= BASE_RATE.years * 12; offset += 1) {
    const windowMonth = monthsBefore(monthKey, offset);
    const priorMonth = previousMonth(windowMonth);
    const value = values.get(windowMonth);
    const priorValue = values.get(priorMonth);
    if (!Number.isFinite(value) || !Number.isFinite(priorValue)) continue;
    const direction = directionOf(round(value - priorValue));
    if (direction === 'flat') continue;
    totalObserved += 1;
    if (direction === observedDirection) eventSameDirectionCount += 1;
    if (labelForMonth(recognised, windowMonth) !== label) continue;
    observations += 1;
    if (direction === observedDirection) sameDirectionCount += 1;
  }

  const observedMove = observedDirection === 'up' || observedDirection === 'down';
  const computable = observedMove && observations >= BASE_RATE.monthlyObservations;
  return Object.freeze({
    series,
    month: monthKey,
    label,
    horizonMonths: 1,
    windowYears: BASE_RATE.years,
    computable,
    observations,
    sameDirectionCount,
    value: computable ? round(sameDirectionCount / observations) : null,
    eventFrequency: Object.freeze({
      labelled: true,
      totalObserved,
      sameDirectionCount: eventSameDirectionCount,
      value: totalObserved === 0 ? null : round(eventSameDirectionCount / totalObserved),
    }),
    statement: baseRateStatement({
      label,
      computable,
      observations,
      sameDirectionCount,
      direction: observedDirection,
      value: observed.value,
      previousValue: observed.previousValue,
    }),
  });
}

/**
 * The monthly count of items that cleared the bar in each of the seven
 * domains for one month. Nothing is invented: an empty domain counts zero.
 */
export function countBarClearingItems({ items = [], month, domains = DOMAINS } = {}) {
  const monthKey = monthText(month);
  const source = Array.isArray(items) ? items : [];
  const list = Array.isArray(domains) ? domains : DOMAINS;
  return Object.freeze(
    list.map((domain) => {
      const normalised = normaliseTrendDomain(domain);
      const count = source.filter(
        (item) =>
          item !== null &&
          typeof item === 'object' &&
          item.domain === normalised.label &&
          item.month === monthKey &&
          item.clearedBar === true,
      ).length;
      return Object.freeze({
        domainId: normalised.id,
        domain: normalised.label,
        market: normalised.market,
        count,
      });
    }),
  );
}

function countForDomain({ items, month, domains, domainId }) {
  return countBarClearingItems({ items, month, domains }).find(
    (entry) => entry.domainId === domainId,
  );
}

function expectationEntries({ expectations, domainLabel }) {
  return (Array.isArray(expectations) ? expectations : [])
    .filter(
      (expectation) =>
        expectation !== null &&
        typeof expectation === 'object' &&
        expectation.domain === domainLabel,
    )
    .map((expectation) => {
      const rawExpected = expectation.expected ?? expectation.expectation ?? null;
      const expectedValue =
        typeof rawExpected === 'string' && rawExpected.trim().length > 0 ? rawExpected : null;
      return Object.freeze({
        holder: expectation.holder ?? null,
        basis: expectation.basis ?? '',
        asOf: expectation.asOf ?? '',
        recordedAt: expectation.recordedAt ?? expectation.recorded ?? null,
        expected: expectedValue,
        expectation: expectedValue,
        scored: false,
      });
    });
}

function expectationSection(entries) {
  return Object.freeze({
    recorded: entries.length,
    entries: Object.freeze(entries),
    statement:
      entries.length === 0
        ? 'None was available for this domain.'
        : `${entries.length} recorded for this domain under A.5.`,
  });
}

/** Normalize one caller domain safely; uncoercible fields become bounded errors. */
function normaliseTrendDomain(domain) {
  let id;
  let label;
  let market;
  try {
    id = domain?.id;
    label = domain?.label;
    market = domain?.market;
  } catch {
    throw new TypeError('invalid trend domain: [unprintable]');
  }
  if (typeof id !== 'string' || typeof label !== 'string') {
    throw new TypeError(`invalid trend domain: ${boundedValue(id ?? label)}`);
  }
  return { id, label, market: market === true };
}

function marketView({ domain, month, history, decisions, expectations }) {
  const domainId = domain.id;
  const domainLabel = safeText(domain.label);
  const seriesForDomain = Object.prototype.hasOwnProperty.call(SERIES_BY_DOMAIN, domainId)
    ? SERIES_BY_DOMAIN[domainId]
    : null;
  if (!Array.isArray(seriesForDomain)) {
    throw new TypeError(`unknown trend domain: ${boundedValue(domainId)}`);
  }
  const entries = seriesForDomain.map((series) => {
    const label = regimeLabelForSeries({ decisions, series, month });
    const direction = monthlyDirection({ history, series, month });
    const rate = baseRate({ history, decisions, series, month });
    return Object.freeze({
      series,
      kind: 'market',
      direction: direction.direction,
      area: label.area,
      regimeLabel: label.label,
      previousLabel: label.previousLabel,
      shifted: label.shifted,
      baseRate: rate,
    });
  });
  return {
    domain: domainLabel,
    domainId,
    market: true,
    series: Object.freeze(entries),
    uncertainty: `The ${safeText(domainLabel)} reading is uncertain because a monthly direction is one observation and the recorded label may not capture the full stance.`,
    whatWouldChangeIt: `A completed month whose direction contradicts this one, or a recorded policy-rate decision that changes the home-area label, would change this reading.`,
    expectations: expectationSection(expectationEntries({ expectations, domainLabel })),
  };
}

function nonMarketView({ domain, month, items, domains, history, decisions, expectations }) {
  const domainId = domain.id;
  const domainLabel = safeText(domain.label);
  const count = countForDomain({ items, month, domains, domainId });
  const prior = countForDomain({ items, month: previousMonth(month), domains, domainId });
  const anyRecorded = (Array.isArray(items) ? items : []).some(
    (item) => item !== null && typeof item === 'object' && (item.month === month || item.month === previousMonth(month)),
  );
  let direction = null;
  if (anyRecorded) {
    if (count.count > prior.count) direction = 'up';
    else if (count.count < prior.count) direction = 'down';
    else direction = 'flat';
  }
  const area = domainId === 'china_macro_and_policy' ? 'CNY' : 'USD';
  const label = regimeLabel({ decisions, area, month });
  const rate = baseRate({ history, decisions, series: domainLabel, month });
  return {
    domain: domainLabel,
    domainId,
    market: false,
    series: Object.freeze([
      Object.freeze({
        series: domainLabel,
        kind: 'item_count',
        count: count.count,
        direction,
        area,
        regimeLabel: label.label,
        previousLabel: label.previousLabel,
        shifted: label.shifted,
        baseRate: rate,
      }),
    ]),
    uncertainty: `The count of items clearing the bar in ${safeText(domainLabel)} depends on the bar applied and on coverage; a quiet month is not evidence that nothing happened.`,
    whatWouldChangeIt: `A month with a different count of bar-clearing items, or a recorded policy-rate decision that changes the ${area} label, would change this reading.`,
    expectations: expectationSection(expectationEntries({ expectations, domainLabel })),
  };
}

/**
 * The FR-9 trend and expectation view: one view per covered domain in 9.8
 * order, a market domain's A.4 series or a non-market domain's monthly
 * bar-clearing count, with the regime label and base rate of each series, the
 * domain's uncertainty and the observation that would change it, and the A.5
 * expectations that name their holder, basis and as-of time or state that none
 * was available.
 */
export function buildTrendView({
  month,
  domains = DOMAINS,
  items = [],
  history = [],
  decisions = [],
  expectations = [],
} = {}) {
  const monthKey = monthText(month);
  parseMonth(monthKey);
  const coveredRaw = Array.isArray(domains) ? domains : DOMAINS;
  const covered = coveredRaw.map((domain) => normaliseTrendDomain(domain));
  const views = covered.map((domain) => {
    const view = domain.market === true
      ? marketView({ domain, month: monthKey, history, decisions, expectations })
      : nonMarketView({
          domain,
          month: monthKey,
          items,
          domains: covered,
          history,
          decisions,
          expectations,
        });
    return deepFreeze(view);
  });
  return deepFreeze({ month: monthKey, views });
}
