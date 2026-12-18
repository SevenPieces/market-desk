/**
 * Market Desk — the proxy exposure layer (design FR-26, 9.8, 9.9).
 *
 * The module is a set of pure functions over plain records. It reads no clock,
 * writes no file and holds no mutable state. It fixes the first-run proposal of
 * five to seven public indices spanning global and China markets, the
 * reader-confirmed or adjusted set and its monthly review, the transmission of
 * every 9.8 spine mechanism into every proxy index, the monthly proxy table and
 * the practice-exposure figure. Exposure is the markets the set covers, never
 * the reader's holdings, and practice exposure is never money.
 */
import { SPINE } from './parameters.mjs';
import { boundedValue, safeText } from './time.mjs';

/** Bound an index name embedded in a builder-generated sentence (120 + run collapse). */
function boundedIndexName(value) {
  const text = safeText(value ?? '');
  if (text.length <= 120) return text;
  const collapsed = text.replace(/(.)\1{31,}/g, (match, ch) => `${ch.repeat(16)}...`);
  return collapsed.length <= 120 ? collapsed : `${collapsed.slice(0, 120)}...`;
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

/** The five-to-seven index bound of FR-26. */
export const PROXY_SET_MIN = 5;
export const PROXY_SET_MAX = 7;
export const PROXY_SET_SIZE = Object.freeze({ min: PROXY_SET_MIN, max: PROXY_SET_MAX });

/** The two markets the proxy set must span. */
export const PROXY_MARKETS = Object.freeze(['global', 'china']);

/**
 * The first-run proposal of FR-26: six public indices, four global and two
 * Greater China, in a fixed order.
 */
export const PROPOSED_INDICES = deepFreeze([
  { name: 'S&P 500', market: 'global', kind: 'public_index' },
  { name: 'Nasdaq 100', market: 'global', kind: 'public_index' },
  { name: 'STOXX 600', market: 'global', kind: 'public_index' },
  { name: 'Nikkei 225', market: 'global', kind: 'public_index' },
  { name: 'CSI 300', market: 'china', kind: 'public_index' },
  { name: 'Hang Seng', market: 'china', kind: 'public_index' },
]);

/**
 * How each spine mechanism reaches a proxy index. The composed transmission
 * statement names both the mechanism and the index, so every one of the
 * `12 * indices.length` explanations is distinct and non-empty.
 */
const TRANSMISSION_CHANNELS = deepFreeze({
  'Policy rates and money':
    'the discount rate applied to its future cash flows and the liquidity available to trade it',
  Inflation: 'the future path of real cash flows and the discount rate that prices it',
  Growth: 'future revenue and earnings through the activity cycle it tracks',
  Credit: 'the financing cost and default risk carried by its constituents',
  Currency: "the translation of its local-currency earnings into the reader's reference currency",
  'Asset prices': 'the repricing of future cash flows against the risk-adjusted discount rate',
  'Fiscal policy': 'the demand, taxation and government-issuance channel it faces',
  'Trade and supply chains':
    'the cost and availability of the goods and inputs its constituents move',
  'Earnings and valuation':
    'the earnings revisions and equity-risk-premium repricing of its constituents',
  'China credit and property':
    'the credit impulse, property and local-government-finance channel it carries',
  'Liquidity and positioning': 'the flows, leverage and crowding that amplify its moves',
  'Commodity supply shocks':
    'the input-cost and inventory channel that reaches its constituents',
});

/** A bounded, structure-safe rendering of a rejected name for an error message. */
function displayName(value) {
  let raw;
  try {
    raw = String(value ?? '');
  } catch {
    return '[unprintable]';
  }
  const text = raw
    .replace(/[\r\n\t]/g, ' ')
    .replace(/[<>\[\]!|]/g, '?')
    .trim();
  return text.length < 40 ? text : `[value of ${text.length} chars]`;
}

const PROXY_PROBLEM_LIMIT = 3;

/** Cap a problem list and bound its joined text for safe error output. */
function capProblems(problems) {
  const capped = problems.slice(0, PROXY_PROBLEM_LIMIT);
  if (problems.length > capped.length) {
    capped.push(`(and ${problems.length - capped.length} more)`);
  }
  return capped;
}

/** Bound joined problem text so no error message can exceed the safe limit. */
export function boundedProxyProblemText(
  problems,
  totalProblems = Array.isArray(problems) ? problems.length : 0,
) {
  const safeItem = (item) => {
    try {
      return boundedValue(item, 120);
    } catch {
      return '[unprintable]';
    }
  };
  let totalText;
  try {
    totalText =
      typeof totalProblems === 'number' && Number.isFinite(totalProblems)
        ? String(totalProblems)
        : boundedValue(totalProblems, 40);
  } catch {
    totalText = '[unprintable]';
  }
  const shown = (Array.isArray(problems) ? problems : []).map(safeItem).join('; ');
  if (shown.length <= 240) return shown;
  const suffix = ` (${totalText} problems total)`;
  const room = Math.max(0, 240 - suffix.length - 3);
  let result = `${shown.slice(0, room)}...${suffix}`;
  if (result.length > 240) result = `${result.slice(0, 237)}...`;
  return result;
}

function assess(indices) {
  const list = Array.isArray(indices) ? indices : [];
  const problems = [];
  let totalProblems = 0;
  const addProblem = (text, count = 1) => {
    problems.push(text);
    totalProblems += count;
  };
  if (list.length < PROXY_SET_MIN || list.length > PROXY_SET_MAX) {
    addProblem(`size-out-of-range (${list.length}; expected five to seven)`);
  }
  const names = list.map((index) => index?.name);
  const validNames = names
    .filter((name) => typeof name === 'string' && name.trim().length > 0)
    .map((name) => name.trim());
  if (new Set(validNames).size !== validNames.length) addProblem('duplicate-index');
  for (const index of list) {
    if (index === null || typeof index !== 'object') {
      addProblem('invalid-index-record');
      continue;
    }
    if (typeof index.name !== 'string' || index.name.trim().length === 0) {
      addProblem('missing-index-name');
      continue;
    }
    // A table header is data-derived from this name; a pipe, a line break or a
    // control character would break the Markdown table or forge structure.
    const issueNames = [];
    if (/[|<>\[\]!\r\n\t\u0000-\u001f]/.test(index.name)) {
      issueNames.push('invalid-index-name');
    }
    if (!PROXY_MARKETS.includes(index.market)) {
      issueNames.push('unknown-market');
    }
    if (index.kind !== 'public_index') {
      issueNames.push('not-a-public-index');
    }
    if (issueNames.length > 0) {
      addProblem(
        `${issueNames.join('; ')} (${displayName(index.name)})`,
        issueNames.length,
      );
    }
  }
  const spansGlobal = list.some((index) => index?.market === 'global');
  const spansChina = list.some((index) => index?.market === 'china');
  if (!spansGlobal) addProblem('no-global-market');
  if (!spansChina) addProblem('no-china-market');
  const uniqueProblems = [...new Set(problems)];
  const capped = capProblems(uniqueProblems);
  return {
    valid: totalProblems === 0,
    size: list.length,
    spansGlobal,
    spansChina,
    problems: capped,
    totalProblems,
  };
}

/**
 * Validate a proxy set (FR-26): valid exactly at five to seven unique public
 * indices that span both global and China markets. The indices are public
 * proxies, not necessarily the 9.8 tape instruments; a public index outside the
 * tape (for example FTSE 100 or ChiNext) is accepted.
 */
export function validateProxySet({ indices } = {}) {
  const result = assess(indices);
  return Object.freeze({
    valid: result.valid,
    size: result.size,
    spansGlobal: result.spansGlobal,
    spansChina: result.spansChina,
    problems: Object.freeze(result.problems),
    totalProblems: result.totalProblems,
  });
}

function requireValid(indices) {
  const result = assess(indices);
  if (!result.valid) {
    throw new TypeError(
      `invalid proxy set: ${boundedProxyProblemText(result.problems, result.totalProblems)}`,
    );
  }
  return result;
}

/** The first run's proposal: five to seven public indices spanning both markets. */
export function proposeProxySet() {
  const indices = PROPOSED_INDICES;
  const { size, spansGlobal, spansChina } = requireValid(indices);
  return Object.freeze({
    proposed: true,
    indices,
    size,
    spansGlobal,
    spansChina,
    statement:
      'The first run proposes five to seven public indices spanning global and China markets as a proxy for exposure; the reader confirms or adjusts the set.',
  });
}

/**
 * The reader confirms the proposal unchanged, or replaces it with an adjusted
 * set of the same five-to-seven bound. An invalid set throws.
 */
export function confirmProxySet({ proposed, adjustment = null } = {}) {
  const adjusted = adjustment !== null && adjustment !== undefined;
  const indices = adjusted ? adjustment : proposed?.indices ?? [];
  const result = requireValid(indices);
  const frozen = Object.freeze([...indices]);
  return Object.freeze({
    confirmed: true,
    adjusted,
    indices: frozen,
    size: result.size,
    spansGlobal: result.spansGlobal,
    spansChina: result.spansChina,
    statement: adjusted
      ? 'The reader confirmed an adjusted proxy set; the set is reviewed monthly.'
      : 'The reader confirmed the proposed proxy set; the set is reviewed monthly.',
  });
}

/**
 * The monthly review: the reader confirms or adjusts the set, which is reviewed
 * every month.
 */
export function reviewProxySet({ indices, month, adjustment = null } = {}) {
  const adjusted = adjustment !== null && adjustment !== undefined;
  const reviewed = adjusted ? adjustment : indices ?? [];
  const result = requireValid(reviewed);
  const frozen = Object.freeze([...reviewed]);
  return Object.freeze({
    reviewed: true,
    month,
    adjusted,
    indices: frozen,
    size: result.size,
    spansGlobal: result.spansGlobal,
    spansChina: result.spansChina,
    statement: adjusted
      ? 'The reader adjusted the proxy set at the monthly review; the set is reviewed every month.'
      : 'The reader confirmed the proxy set at the monthly review; the set is reviewed monthly.',
  });
}

/**
 * The transmission map of FR-26: for every 9.8 spine mechanism, in 9.9 order,
 * one explanation of how it transmits into every proxy index, in index order.
 */
export function transmissionMap({ indices } = {}) {
  const list = Array.isArray(indices) ? indices : [];
  const mechanisms = SPINE.map((entry) => {
    const channel = TRANSMISSION_CHANNELS[entry.mechanism] ?? 'its own transmission channel';
    const transmissions = list.map((index) =>
      Object.freeze({
        index: index.name,
        mechanism: entry.mechanism,
        transmission: `${entry.mechanism} transmits into ${boundedIndexName(index.name)} through ${channel}.`,
      }),
    );
    return Object.freeze({
      order: entry.order,
      mechanism: entry.mechanism,
      statement: entry.statement,
      transmissions: Object.freeze(transmissions),
    });
  });
  const count = mechanisms.reduce((total, entry) => total + entry.transmissions.length, 0);
  return Object.freeze({
    complete: list.length > 0,
    count,
    mechanisms: Object.freeze(mechanisms),
  });
}

/**
 * The monthly proxy table: one row per index stating what moved, the spine
 * mechanism that drove it and how it transmitted into that index. An index with
 * no recorded move says so and carries null driver and transmission rather than
 * an invented move.
 */
export function proxyTable({ indices, month, moves = [] } = {}) {
  const list = Array.isArray(indices) ? indices : [];
  const recorded = new Map(
    (Array.isArray(moves) ? moves : [])
      .filter((move) => move !== null && typeof move === 'object' && typeof move.index === 'string')
      .map((move) => [move.index, move]),
  );
  const rows = list.map((index) => {
    const move = recorded.get(index.name);
    if (move === undefined) {
      return Object.freeze({
        index: index.name,
        whatMoved: `${boundedIndexName(index.name)} had no qualifying move recorded this month.`,
        driver: null,
        transmission: null,
      });
    }
    return Object.freeze({
      index: index.name,
      whatMoved:
        typeof move.whatMoved === 'string' && move.whatMoved.trim().length > 0
          ? move.whatMoved
          : `${boundedIndexName(index.name)} had a recorded move this month.`,
      driver: move.driver ?? null,
      transmission: move.transmission ?? null,
    });
  });
  return Object.freeze({ month, count: rows.length, rows: Object.freeze(rows) });
}

/**
 * The practice-exposure figure of FR-26: explained items read plus
 * explanations attempted, never money. The distinct tape instruments among the
 * explained items are carried as a component.
 */
export function practiceExposure({ items = [], attempts = [] } = {}) {
  const list = Array.isArray(items) ? items : [];
  const tried = Array.isArray(attempts) ? attempts : [];
  const explained = list.filter(
    (item) => item !== null && typeof item === 'object' && item.state === 'explained',
  );
  const explainedItemsRead = explained.length;
  const explanationsAttempted = tried.length;
  const exposure = explainedItemsRead + explanationsAttempted;
  const instruments = new Set(
    explained
      .map((item) => item.tapeInstrument)
      .filter((instrument) => typeof instrument === 'string' && instrument.trim().length > 0),
  );
  return Object.freeze({
    explainedItemsRead,
    explanationsAttempted,
    exposure,
    tapeInstrumentsExplained: instruments.size,
    money: false,
    statement: `Practice exposure is ${explainedItemsRead} explained items read plus ${explanationsAttempted} explanations attempted, for an exposure of ${exposure}; it is never measured by money.`,
  });
}
