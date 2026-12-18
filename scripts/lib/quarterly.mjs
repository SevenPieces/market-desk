/**
 * Market Desk — the quarterly artifact content (design FR-14, A.5, C-10).
 *
 * Pure functions over plain records. The module reads no clock, writes no file
 * and holds no mutable state. The quarterly artifact content is a plain object
 * `{ cadence: 'quarterly', quarter: { start, end }, sections }` whose `sections`
 * keys are exactly the quarterly required sections of `scripts/lib/contract.mjs`
 * in order: per-band calibration; claims resolved in the quarter; the judgement
 * audit; spine progress; the C-10 subscription review; the bias note; the claim
 * record; and the A.5 expectation comparison.
 */
import {
  bandFor,
  biasNote,
  calibrationReport,
  claimCountNote,
} from './calibration.mjs';
import { toMillis } from './time.mjs';

/**
 * The reasoning cues that name a channel or transmission path (FR-14). The
 * audit can only read the recorded words, so a causal/transmission cue in the
 * reasoning is what "names a channel" means for a recorded claim.
 */
/** Exception-safe text for audit analysis; uncoercible values read as empty. */
function analysisText(value) {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  try {
    return String(value);
  } catch {
    return '';
  }
}

const CHANNEL_CUES =
  /\b(?:because|since|through|via|transmit(?:s|ted|ting|smission)?|channel(?:s|led|ing)?|mechanism(?:s)?|lead(?:s|ing)?\s+to|driv(?:e|es|en|ing)|push(?:es|ed|ing)?|feed(?:s|ing)?|caus(?:e|es|ed|ing)|reflect(?:s|ed|ing)?|pressur(?:e|es|ed|ing)?|reduc(?:e|es|ed|ing)|rais(?:e|es|ed|ing)|lift(?:s|ed|ing)?|weigh(?:s|ed|ing)?|keep(?:s|ing)?|forc(?:e|es|ed|ing)|send(?:s|ing)?)\b/i;

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'nor', 'for', 'with', 'from', 'that',
  'this', 'these', 'those', 'will', 'would', 'shall', 'should', 'could', 'can',
  'may', 'might', 'must', 'above', 'below', 'than', 'then', 'when', 'where',
  'which', 'who', 'whom', 'whose', 'what', 'why', 'how', 'into', 'over',
  'under', 'between', 'have', 'has', 'had', 'are', 'was', 'were', 'be', 'been',
  'being', 'not', 'no', 'its', 'it', 'is', 'as', 'at', 'by', 'in', 'on', 'of',
  'to', 'if', 'so', 'such', 'also', 'more', 'most', 'less', 'least', 'likely',
  'show', 'shows', 'shown', 'state', 'states', 'say', 'says', 'print', 'prints',
  'figure', 'figures', 'value', 'values', 'number', 'would',
]);

/** The significant tokens of a phrase: words and figures, stop words removed. */
function keyTokens(text) {
  const matches = analysisText(text).toLowerCase().match(/[a-z]+|\d+(?:[.,]\d+)?/g) ?? [];
  return new Set(
    matches.filter((token) => (/^\d/.test(token) ? true : token.length > 2 && !STOP_WORDS.has(token))),
  );
}

/** Whether a reasoning states a causal channel or transmission path. */
function derivesChannelNamed(reasoning) {
  return typeof reasoning === 'string' && CHANNEL_CUES.test(reasoning);
}

/**
 * The figure a phrase is actually comparing: the number just after its
 * comparator ("below 3.0"), else its last figure. Index names in the 9.8 tape
 * (S&P 500, Nasdaq 100, Nikkei 225, CSI 300, STOXX 600) carry numbers that are
 * not the threshold (F-1).
 */
function thresholdFigure(text) {
  const value = analysisText(text);
  // Times and dates are not claim levels: a "cut at 14:00 to 3.0" claims 3.0,
  // not 14 (G-2). Mask them to equal-length spaces so indexes stay aligned.
  const masked = value
    .replace(/\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?(?:Z|[+-]\d{2}:?\d{2})?\b/g, (match) =>
      ' '.repeat(match.length),
    )
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, (match) => ' '.repeat(match.length))
    .replace(/\b\d{1,2}\s*(?:am|pm)\b/gi, (match) => ' '.repeat(match.length));
  const figures = [...masked.matchAll(/-?\d+(?:[.,]\d+)?/g)].map((match) => ({
    value: Number(match[0].replace(',', '.')),
    index: match.index ?? 0,
  }));
  if (figures.length === 0) return null;
  const comparator = /\b(?:below|under|less\s+than|at\s+or\s+below|above|over|more\s+than|at\s+or\s+above|at|exactly|equal(?:s|\s+to)?)\b/i.exec(
    masked,
  );
  if (comparator !== null) {
    const after = figures.find((figure) => figure.index >= (comparator.index ?? 0) + comparator[0].length);
    if (after !== undefined) return after.value;
  }
  return figures[figures.length - 1].value;
}

/** The numeric figures in a phrase, normalized for comparison. */
function figuresIn(text) {
  return new Set(
    (analysisText(text).match(/-?\d+(?:[.,]\d+)?/g) ?? []).map((figure) =>
      figure.replace(',', '.'),
    ),
  );
}

/** The comparison side a phrase states, when it names one. */
function comparatorIn(text) {
  const value = analysisText(text);
  if (/\b(?:below|under|less\s+than|at\s+or\s+below)\b/i.test(value)) return 'below';
  if (/\b(?:above|over|more\s+than|at\s+or\s+above)\b/i.test(value)) return 'above';
  if (/\b(?:at|exactly|equal(?:s|\s+to)?)\b/i.test(value)) return 'exact';
  return null;
}

const CONTRAST_CUES = Object.freeze([
  'not', 'no', 'never', 'instead', 'rather', 'below', 'above', 'under', 'over',
  'lower', 'higher', 'absent', 'fails', 'fails to', 'contradicts', 'wrong',
]);

/**
 * Whether a falsifier is consistent with the proposition: it shares the
 * proposition's subject and states a genuinely different expected figure or
 * condition, so it can actually refute the proposition. "below 3.0" against a
 * falsifier of "3.1" is consistent (a different expected figure); "Fed" against
 * "The Fed will cut" is not (no different condition).
 */
function derivesFalsifierConsistent(proposition, falsifier) {
  if (typeof falsifier !== 'string' || falsifier.trim().length === 0) return false;
  const propositionTokens = keyTokens(proposition);
  const falsifierTokens = keyTokens(falsifier);
  // A unit token is not a subject: "pct"/"percent"/"bp" shared across an
  // unrelated falsifier must not make it look like the same subject (C-7 edge).
  const unitTokens = new Set(['pct', 'percent', 'per', 'cent', 'bp', 'bps', 'point', 'points']);
  const shared = [...falsifierTokens].filter(
    (token) => propositionTokens.has(token) && !unitTokens.has(token),
  );

  const propositionFigures = figuresIn(proposition);
  const falsifierFigures = figuresIn(falsifier);
  const propositionFigure = thresholdFigure(proposition);
  const falsifierFigure = thresholdFigure(falsifier);
  const differentFigure =
    propositionFigures.size > 0 &&
    falsifierFigures.size > 0 &&
    [...falsifierFigures].some((figure) => !propositionFigures.has(figure));
  // A same-side figure cannot refute: "below 3.1" does not falsify "below 3.0",
  // and "above 2.9" does not falsify "above 3.0" (B-10). A different figure is
  // a refutation only when the falsifier states the opposite side or no side.
  let propositionSide = comparatorIn(proposition);
  let falsifierSide = comparatorIn(falsifier);
  // An explicit figure with no directional word states an exact value; a bare
  // figure falsifier ("3.1", "3.1 per cent") is exact too (E-2).
  const allNumericOrUnit = [...falsifierTokens].every(
    (token) => /^\d/.test(token) || unitTokens.has(token),
  );
  if (propositionSide === null && propositionFigure !== null) propositionSide = 'exact';
  if (falsifierSide === null && falsifierFigure !== null && allNumericOrUnit) {
    falsifierSide = 'exact';
  }
  const sameSide =
    propositionSide !== null &&
    falsifierSide !== null &&
    propositionSide !== 'exact' &&
    falsifierSide !== 'exact' &&
    propositionSide === falsifierSide;
  const oppositeSide =
    propositionSide !== null &&
    falsifierSide !== null &&
    propositionSide !== 'exact' &&
    falsifierSide !== 'exact' &&
    propositionSide !== falsifierSide;
  // A different figure refutes only on the proposition's subject: a falsifier
  // about another subject with any different number is not consistent (C-7). A
  // bare figure (no subject words) is the proposition's own subject.
  // Consistency means contradiction: if the falsifier were true it would
  // contradict the proposition. Same-side figures (weaker or stronger) do not
  // contradict; an opposite side does; an exact "at X" contradicts a strict
  // directional claim when X fails it, and a directional falsifier contradicts
  // an exact-value proposition when it excludes the stated value (E-2). A
  // falsifier about another subject is never consistent (B-10/C-7/D-8).
  const numeric = propositionFigure !== null && falsifierFigure !== null;
  if (differentFigure) {
    if (!allNumericOrUnit && shared.length === 0) return false;
    if (falsifierSide === 'exact' && numeric) {
      if (propositionSide === 'exact') return falsifierFigure !== propositionFigure;
      if (propositionSide === 'below') return falsifierFigure >= propositionFigure;
      if (propositionSide === 'above') return falsifierFigure <= propositionFigure;
    }
    if (falsifierSide !== null && propositionSide === 'exact' && numeric) {
      return falsifierSide === 'above'
        ? falsifierFigure > propositionFigure
        : falsifierFigure < propositionFigure;
    }
    if (falsifierSide !== null) return oppositeSide;
    if (propositionSide === 'below' && numeric) return falsifierFigure > propositionFigure;
    if (propositionSide === 'above' && numeric) return falsifierFigure < propositionFigure;
    return allNumericOrUnit || shared.length > 0;
  }
  // Same figure: an exact "at X" can still contradict a strict inequality.
  if (falsifierSide === 'exact' && numeric && propositionSide === 'below') {
    return falsifierFigure >= propositionFigure;
  }
  if (falsifierSide === 'exact' && numeric && propositionSide === 'above') {
    return falsifierFigure <= propositionFigure;
  }
  if (sameSide) return false;

  const extra = [...falsifierTokens].filter(
    (token) => !propositionTokens.has(token) && !/^\d/.test(token),
  );
  // A contrast cue counts only when the falsifier introduces it, and only as a
  // whole word: a restatement that copies the proposition's own "above" is not
  // a falsifier at all (NEW-33/B-10).
  const propositionCues = new Set(
    CONTRAST_CUES.filter((cue) =>
      new RegExp(`\\b${cue.replace(/\s+/g, '\\s+')}\\b`, 'i').test(analysisText(proposition)),
    ),
  );
  const newContrastCue = CONTRAST_CUES.some(
    (cue) =>
      !propositionCues.has(cue) &&
      new RegExp(`\\b${cue.replace(/\s+/g, '\\s+')}\\b`, 'i').test(analysisText(falsifier)),
  );
  return shared.length > 0 && (extra.length > 0 || oppositeSide || newContrastCue);
}

/**
 * The judgement audit of FR-14: adequate when the recorded reasoning names a
 * channel and states a falsifier consistent with the proposition, and whether
 * the outcome paid. An explicit `channel` / `falsifierConsistent` on the record
 * wins; when they are absent (the FR-21 six-field claim carries neither), the
 * audit derives them from the recorded reasoning and falsifier.
 */
export function judgementAudit({ claims = [] } = {}) {
  return Object.freeze(
    claims.map((claim) => {
      const explicitChannel =
        claim.channel !== undefined &&
        claim.channel !== null &&
        analysisText(claim.channel).trim().length > 0;
      const channelNamed =
        claim.channel === undefined ? derivesChannelNamed(claim.reasoning) : explicitChannel;
      const falsifierConsistent =
        claim.falsifierConsistent === undefined
          ? derivesFalsifierConsistent(claim.proposition, claim.falsifier)
          : claim.falsifierConsistent === true;
      return Object.freeze({
        claimId: claim.id,
        proposition: claim.proposition ?? null,
        channelNamed,
        falsifierConsistent,
        adequate: channelNamed && falsifierConsistent,
        paid: claim.outcome === true,
      });
    }),
  );
}

/**
 * Spine progress of FR-14: which concepts are demonstrated, which were
 * re-checked this quarter and which retries remain open.
 */
export function spineProgress({ concepts = [], recheckedThisQuarter = [], retries = [] } = {}) {
  const demonstrated = concepts
    .filter((concept) => concept.state === 'demonstrated')
    .map((concept) => concept.order)
    .sort((a, b) => a - b);
  const rechecked = [...recheckedThisQuarter].sort((a, b) => a - b);
  const openRetries = retries
    .filter((retry) => retry.state !== 'closed')
    .map((retry) => retry.conceptOrder)
    .sort((a, b) => a - b);
  return Object.freeze({
    demonstrated: Object.freeze(demonstrated),
    rechecked: Object.freeze(rechecked),
    openRetries: Object.freeze(openRetries),
  });
}

/**
 * The C-10 subscription review: each subscription closes a named requirement,
 * spend is reviewed quarterly against the working ceiling in the low tens of US
 * dollars per month, and a subscription with no named requirement is not kept.
 */
export function subscriptionReview({ subscriptions = [] } = {}) {
  const entries = subscriptions.map((subscription) => {
    const requirement =
      typeof subscription.requirement === 'string' ? subscription.requirement.trim() : '';
    return Object.freeze({
      name: subscription.name ?? null,
      requirement,
      monthlyUsd: subscription.monthlyUsd ?? 0,
      keep: requirement.length > 0,
    });
  });
  let totalMonthlyUsd = 0;
  for (const entry of entries) {
    let amount;
    try {
      amount = Number(entry.monthlyUsd);
    } catch {
      throw new TypeError('subscription monthlyUsd must be a finite number');
    }
    if (!Number.isFinite(amount)) {
      throw new TypeError('subscription monthlyUsd must be a finite number');
    }
    totalMonthlyUsd += amount;
  }
  const missingRequirement = entries
    .filter((entry) => !entry.keep)
    .map((entry) => entry.name);
  return Object.freeze({
    reviewed: true,
    entries: Object.freeze(entries),
    totalMonthlyUsd,
    missingRequirement: Object.freeze(missingRequirement),
    ceilingStatement:
      'Spend is reviewed quarterly against the working ceiling in the low tens of US dollars per month (C-10).',
  });
}

/**
 * The A.5 expectation comparison: informed and system expectations are compared
 * with their outcomes to assess the model rather than the forecaster, and
 * neither kind is scored.
 */
/** Safe textual form of a comparable outcome without coercing hostile objects. */
function outcomeComparableText(value) {
  if (typeof value === 'string') return value.trim() === '' ? null : value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  if (typeof value === 'boolean') return String(value);
  return null;
}

/** Normalise an outcome to null when absent, trim-empty, or non-comparable. */
function normaliseExpectationOutcome(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.trim() === '' ? null : value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  return null;
}

/** Expected content normalises to a non-empty trimmed string or null. */
function expectedComparableText(value) {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

export function expectationComparison({ expectations = [] } = {}) {
  const entries = expectations.map((expectation) => {
    const outcome = normaliseExpectationOutcome(expectation.outcome ?? null);
    const rawExpected = expectation.expected ?? expectation.expectation ?? null;
    const expectedText = expectedComparableText(rawExpected);
    const outcomeText = outcomeComparableText(outcome);
    // An absent outcome or expected content is not a comparison at all.
    const compared = outcomeText !== null && expectedText !== null;
    return Object.freeze({
      holder: expectation.holder,
      basis: expectation.basis ?? '',
      asOf: expectation.asOf ?? '',
      recordedAt: expectation.recordedAt ?? expectation.recorded ?? null,
      expected: expectedText,
      outcome,
      compared,
      matched: compared && outcomeText === expectedText,
      scored: false,
    });
  });
  const comparedCount = entries.filter((entry) => entry.compared).length;
  const notComparedCount = entries.length - comparedCount;
  return Object.freeze({
    recorded: entries.length,
    comparedCount,
    notComparedCount,
    entries: Object.freeze(entries),
    statement:
      entries.length === 0
        ? 'None was recorded for the quarter, so there is no expectation to compare.'
        : `The comparison assesses the model rather than the forecaster across ${comparedCount} compared expectations (A.5); ${notComparedCount} ${notComparedCount === 1 ? 'entry was' : 'entries were'} not compared because no outcome was recorded.`,
  });
}

/** The claims resolved in the quarter, with the lesson and its flag (FR-14, FR-25). */
function resolvedClaims({ claims, quarter }) {
  const start = toMillis(quarter.start, 'quarter start');
  const end = toMillis(quarter.end, 'quarter end');
  return Object.freeze(
    claims
      .filter(
        (claim) =>
          claim.state === 'settled' &&
          claim.settledAt !== undefined &&
          claim.settledAt !== null &&
          toMillis(claim.settledAt, 'settlement') >= start &&
          toMillis(claim.settledAt, 'settlement') <= end,
      )
      .map((claim) => {
        const lesson = typeof claim.lesson === 'string' ? claim.lesson : '';
        return Object.freeze({
          claimId: claim.id,
          proposition: claim.proposition ?? null,
          outcome: claim.outcome === true,
          lesson,
          lessonEmpty: lesson.trim().length === 0,
          band: bandFor(claim.confidence),
        });
      }),
  );
}

/**
 * The quarterly artifact content of FR-14: exactly the eight required quarterly
 * sections of the output contract, in order.
 */
export function buildQuarterlyArtifact({
  quarter,
  claims = [],
  concepts = [],
  recheckedThisQuarter = [],
  retries = [],
  subscriptions = [],
  expectations = [],
} = {}) {
  return Object.freeze({
    cadence: 'quarterly',
    quarter,
    sections: Object.freeze({
      'Per-band calibration': calibrationReport({ claims }),
      'Claims resolved in the quarter': resolvedClaims({ claims, quarter }),
      'Judgement audit': judgementAudit({ claims }),
      'Spine progress': spineProgress({ concepts, recheckedThisQuarter, retries }),
      'Subscription review': subscriptionReview({ subscriptions }),
      'Bias note': biasNote({ claims }),
      'Claim record': claimCountNote({ claims }),
      'Expectation comparison': expectationComparison({ expectations }),
    }),
  });
}
