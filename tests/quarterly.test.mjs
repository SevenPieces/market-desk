/**
 * inc4 / T-18 (R-036) — durable behavioural contract for
 * `scripts/lib/quarterly.mjs`, the quarterly artifact content of design FR-14,
 * read against `reference/output-contract.md` and A.5.
 *
 * The module is a set of pure functions over plain records. It reads no clock,
 * writes no file and holds no mutable state. The quarterly artifact content is
 * a plain object { cadence: 'quarterly', quarter: { start, end }, sections },
 * whose `sections` keys are exactly the quarterly required sections of
 * `scripts/lib/contract.mjs` (`REQUIRED_SECTIONS.quarterly`), in that order.
 * A missing module fails at import (RED) until T-18 implements it; these
 * assertions are not to be weakened.
 *
 * CONTRACT (named exports, plain functions/objects, no classes)
 *
 *   judgementAudit({ claims = [] }) -> {
 *     claimId, proposition, channelNamed, falsifierConsistent, adequate, paid
 *   }[]
 *     A claim carries `channel` (the channel its recorded reasoning names, or
 *     null), `falsifierConsistent` (whether its falsifier is consistent with
 *     its proposition) and `outcome` (whether the outcome paid). `adequate` is
 *     true exactly when the reasoning names a channel and the falsifier is
 *     consistent with the proposition; `paid` is the recorded outcome (FR-14).
 *     When a claim record does not carry those two fields (as an FR-21 claim
 *     does not), the audit derives them from the recorded reasoning and
 *     falsifier, so an FR-21-complete claim whose reasoning names a channel and
 *     whose falsifier is consistent audits adequate (H-17).
 *
 *   spineProgress({ concepts = [], recheckedThisQuarter = [],
 *                   retries = [] }) -> {
 *     demonstrated: number[], rechecked: number[], openRetries: number[]
 *   }
 *     `concepts` are { order, state } entries; demonstrated concepts have
 *     state 'demonstrated'. `recheckedThisQuarter` is the orders re-checked at
 *     this quarterly review. A retry is { conceptOrder, state: 'open' |
 *     'closed' }; openRetries lists the orders whose retry is not closed.
 *
 *   subscriptionReview({ subscriptions = [] }) -> {
 *     reviewed: true,
 *     entries: { name, requirement, monthlyUsd, keep }[],
 *     totalMonthlyUsd, missingRequirement: string[], ceilingStatement
 *   }
 *     Every paid subscription closes a named requirement, spend is reviewed
 *     quarterly and the working ceiling is the low tens of US dollars per
 *     month (C-10). A subscription with no named requirement is not kept and is
 *     listed in `missingRequirement`. `ceilingStatement` contains "low tens of
 *     US dollars per month".
 *
 *   expectationComparison({ expectations = [] }) -> {
 *     recorded, entries: { holder, basis, asOf, expected, outcome, matched,
 *                         scored: false }[], statement
 *   }
 *     The quarterly review compares the system's and informed expectations with
 *     their outcomes to assess the model rather than the forecaster (A.5). An
 *     entry names its holder ('informed' | 'system'), basis and as-of time;
 *     `matched` is whether the recorded outcome equals the expectation and
 *     `scored` is false because neither kind is scored. With no expectation
 *     recorded the comparison states that none was recorded.
 *
 *   buildQuarterlyArtifact({ quarter, claims = [], concepts = [],
 *     recheckedThisQuarter = [], retries = [], subscriptions = [],
 *     expectations = [] }) -> {
 *       cadence: 'quarterly', quarter, sections: {
 *         'Per-band calibration': calibrationReport,
 *         'Claims resolved in the quarter': resolvedClaims,
 *         'Judgement audit': judgementAudit,
 *         'Spine progress': spineProgress,
 *         'Subscription review': subscriptionReview,
 *         'Bias note': biasNote,
 *         'Claim record': claimCountNote,
 *         'Expectation comparison': expectationComparison
 *       }
 *     }
 *     The sections are exactly the eight quarterly required sections of the
 *     output contract, in order. Resolved claims are the claims in state
 *     'settled' whose `settledAt` lies in the quarter's [start, end], each
 *     carrying { claimId, proposition, outcome, lesson, lessonEmpty, band };
 *     an empty lesson is permitted and flagged, and the claim is still listed.
 *     The calibration and bias note come from `scripts/lib/calibration.mjs`;
 *     the claim record is the count and self-selection note of FR-14.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { REQUIRED_SECTIONS } from '../scripts/lib/contract.mjs';
import * as QUARTERLY from '../scripts/lib/quarterly.mjs';
import * as PRACTICE from '../scripts/lib/practice.mjs';

const QUARTER = Object.freeze({
  start: '2026-10-01T00:00:00+08:00',
  end: '2026-12-31T23:59:59+08:00',
});
const IN_QUARTER = '2026-11-15T09:00:00+08:00';
const IN_QUARTER_LATE = '2026-12-01T09:00:00+08:00';
const OUT_OF_QUARTER = '2026-09-30T09:00:00+08:00';

function settledClaim(overrides = {}) {
  return {
    id: 'claim-1',
    kind: 'claim',
    state: 'settled',
    proposition: 'US CPI year-over-year prints at or above 3.0 per cent for November 2026.',
    confidence: 0.7,
    outcome: true,
    direction: 'up',
    scored: true,
    channel: 'inflation',
    falsifierConsistent: true,
    lesson: 'Shelter disinflation took longer than I expected.',
    settledAt: IN_QUARTER,
    ...overrides,
  };
}

function artifact(overrides = {}) {
  return QUARTERLY.buildQuarterlyArtifact({
    quarter: QUARTER,
    claims: [],
    concepts: [],
    recheckedThisQuarter: [],
    retries: [],
    subscriptions: [],
    expectations: [],
    ...overrides,
  });
}

test('the quarterly artifact carries exactly the eight required sections in order', () => {
  const result = artifact();

  assert.equal(result.cadence, 'quarterly');
  assert.deepEqual(result.quarter, QUARTER);
  assert.deepEqual(Object.keys(result.sections), REQUIRED_SECTIONS.quarterly);
  assert.deepEqual(Object.keys(result.sections), [
    'Per-band calibration',
    'Claims resolved in the quarter',
    'Judgement audit',
    'Spine progress',
    'Subscription review',
    'Bias note',
    'Claim record',
    'Expectation comparison',
  ]);
});

test('per-band calibration covers all three bands with count, hit rate and a proper score even when thin', () => {
  const result = artifact({
    claims: [
      settledClaim({ id: 'below', confidence: 0.5, outcome: false }),
      settledClaim({ id: 'above', confidence: 0.9, outcome: true }),
    ],
  });
  const calibration = result.sections['Per-band calibration'];

  assert.equal(calibration.scoringRule, 'brier');
  assert.deepEqual(
    calibration.bands.map((band) => band.id),
    ['below_60', '60_80', 'above_80'],
  );
  const middle = calibration.bands.find((band) => band.id === '60_80');
  assert.equal(middle.count, 0);
  assert.equal(middle.hitRate, null);
  assert.equal(middle.brierScore, null);
  const below = calibration.bands.find((band) => band.id === 'below_60');
  assert.equal(below.count, 1);
  assert.equal(below.hitRate, 0);
  assert.equal(below.brierScore, 0.25);
});

test('every claim resolved in the quarter appears with its lesson', () => {
  const result = artifact({
    claims: [
      settledClaim({ id: 'claim-with-lesson', lesson: 'Shelter disinflation was slower.' }),
      settledClaim({
        id: 'claim-empty-lesson',
        lesson: '',
        outcome: false,
        confidence: 0.6,
        settledAt: IN_QUARTER_LATE,
      }),
      settledClaim({ id: 'claim-outside', lesson: 'Outside the quarter.', settledAt: OUT_OF_QUARTER }),
    ],
  });
  const resolved = result.sections['Claims resolved in the quarter'];

  assert.equal(resolved.length, 2);
  assert.deepEqual(
    resolved.map((entry) => entry.claimId),
    ['claim-with-lesson', 'claim-empty-lesson'],
  );
  const withLesson = resolved.find((entry) => entry.claimId === 'claim-with-lesson');
  assert.equal(withLesson.lesson, 'Shelter disinflation was slower.');
  assert.equal(withLesson.lessonEmpty, false);
  assert.equal(withLesson.band, '60_80');

  const empty = resolved.find((entry) => entry.claimId === 'claim-empty-lesson');
  assert.equal(empty.lesson, '');
  assert.equal(empty.lessonEmpty, true);
  assert.equal(empty.outcome, false);
});

test('the judgement audit marks adequacy as a consistent falsifier plus a named channel and records whether the outcome paid', () => {
  const result = artifact({
    claims: [
      settledClaim({ id: 'adequate', channel: 'inflation', falsifierConsistent: true, outcome: true }),
      settledClaim({ id: 'no-channel', channel: null, falsifierConsistent: true }),
      settledClaim({ id: 'inconsistent', channel: 'credit', falsifierConsistent: false }),
      settledClaim({ id: 'did-not-pay', channel: 'policy rates', falsifierConsistent: true, outcome: false }),
    ],
  });
  const audit = Object.fromEntries(
    result.sections['Judgement audit'].map((entry) => [entry.claimId, entry]),
  );

  assert.equal(audit.adequate.adequate, true);
  assert.equal(audit.adequate.channelNamed, true);
  assert.equal(audit.adequate.falsifierConsistent, true);
  assert.equal(audit.adequate.paid, true);

  assert.equal(audit['no-channel'].adequate, false);
  assert.equal(audit['no-channel'].channelNamed, false);
  assert.equal(audit.inconsistent.adequate, false);
  assert.equal(audit.inconsistent.falsifierConsistent, false);
  assert.equal(audit['did-not-pay'].adequate, true);
  assert.equal(audit['did-not-pay'].paid, false);
});

test('an FR-21-complete claim derives a named channel and a consistent falsifier from its record (H-17)', () => {
  const accepted = PRACTICE.assessClaim({
    id: 'claim-derived',
    proposition: 'US CPI year-over-year prints at or above 3.0 per cent for November 2026.',
    settlingSource: { name: 'US Bureau of Labor Statistics', consultable: true },
    resolutionTime: IN_QUARTER,
    confidence: 0.7,
    reasoning:
      'Inflation is the channel: shelter costs keep CPI above 3 per cent even as energy base effects fade.',
    falsifier:
      'A CPI print below 3.0 per cent for November 2026 would show the inflation channel absent.',
    now: IN_QUARTER,
  }).claim;
  assert.equal(accepted.kind, 'claim');
  assert.equal(accepted.channel, undefined, 'the raw FR-21 claim carries no explicit channel field');

  const settled = PRACTICE.settleClaim({
    claim: accepted,
    now: IN_QUARTER_LATE,
    reading: { status: 'published', outcome: true, value: '3.1 per cent' },
  }).claim;
  assert.equal(settled.state, 'settled');

  const audit = QUARTERLY.judgementAudit({ claims: [settled] })[0];
  assert.equal(audit.claimId, 'claim-derived');
  assert.equal(audit.channelNamed, true, 'the reasoning names a channel');
  assert.equal(audit.falsifierConsistent, true, 'the falsifier is consistent with the proposition');
  assert.equal(audit.adequate, true, 'an FR-21-complete claim audits adequate');
  assert.equal(audit.paid, true);

  // A claim whose reasoning names no channel is not adequate.
  const vague = PRACTICE.assessClaim({
    id: 'claim-vague',
    proposition: 'Something moves by the end of the month.',
    settlingSource: { name: 'US Bureau of Labor Statistics', consultable: true },
    resolutionTime: IN_QUARTER,
    confidence: 0.6,
    reasoning: 'Things moved for reasons that remain unclear.',
    falsifier: 'Nothing would change the view.',
    now: IN_QUARTER,
  }).claim;
  const vagueAudit = QUARTERLY.judgementAudit({ claims: [vague] })[0];
  assert.equal(vagueAudit.channelNamed, false);
  assert.equal(vagueAudit.adequate, false);
});

test('spine progress lists demonstrated concepts, this quarter re-checks and open retries', () => {
  const result = artifact({
    concepts: [
      { order: 1, state: 'demonstrated' },
      { order: 2, state: 'demonstrated' },
      { order: 3, state: 'admitted' },
      { order: 4, state: 'deferred' },
    ],
    recheckedThisQuarter: [1],
    retries: [
      { conceptOrder: 3, state: 'open' },
      { conceptOrder: 2, state: 'closed' },
    ],
  });
  const progress = result.sections['Spine progress'];

  assert.deepEqual(progress.demonstrated, [1, 2]);
  assert.deepEqual(progress.rechecked, [1]);
  assert.deepEqual(progress.openRetries, [3]);
});

test('the subscription review maps every subscription to a named requirement and states the ceiling', () => {
  const result = artifact({
    subscriptions: [
      {
        name: 'Consensus provider',
        requirement: 'R-031 base-rate consensus',
        monthlyUsd: 9,
      },
      { name: 'China macro history', requirement: '', monthlyUsd: 12 },
    ],
  });
  const review = result.sections['Subscription review'];

  assert.equal(review.reviewed, true);
  assert.equal(review.entries.length, 2);
  assert.equal(review.entries[0].keep, true);
  assert.equal(review.entries[0].requirement, 'R-031 base-rate consensus');
  assert.equal(review.entries[1].keep, false);
  assert.deepEqual(review.missingRequirement, ['China macro history']);
  assert.equal(review.totalMonthlyUsd, 21);
  assert.match(review.ceilingStatement, /low tens of US dollars per month/i);
});

test('the bias note states that the sample is too small below ten resolved claims', () => {
  const result = artifact({
    claims: [
      settledClaim({ id: 'a' }),
      settledClaim({ id: 'b' }),
      settledClaim({ id: 'c' }),
    ],
  });
  const note = result.sections['Bias note'];

  assert.equal(note.reported, false);
  assert.equal(note.tooSmall, true);
  assert.equal(note.sampleSize, 3);
  assert.match(note.statement, /sample is too small/i);
});

test('the quarterly artifact reports the bias note at ten resolved claims', () => {
  const claims = Array.from({ length: 10 }, (_, index) => settledClaim({ id: `claim-${index}` }));
  const note = artifact({ claims }).sections['Bias note'];

  assert.equal(note.reported, true);
  assert.equal(note.tooSmall, false);
  assert.equal(note.sampleSize, 10);
});

test('the quarterly artifact notes how many claims were recorded and that they were self-selected', () => {
  const result = artifact({
    claims: [
      settledClaim({ id: 'a' }),
      settledClaim({ id: 'b' }),
      settledClaim({ id: 'draft', state: 'draft', scored: false }),
    ],
  });
  const record = result.sections['Claim record'];

  assert.equal(record.recorded, 3);
  assert.equal(record.accepted, 2);
  assert.equal(record.selfSelected, true);
});

test('the expectation comparison covers informed and system expectations with their outcomes', () => {
  const result = artifact({
    expectations: [
      {
        holder: 'informed',
        basis: 'Published consensus forecast',
        asOf: '2026-11-01T09:00:00+08:00',
        expected: '3.0 per cent',
        outcome: '3.1 per cent',
      },
      {
        holder: 'system',
        basis: 'Recorded observations and the release calendar',
        asOf: '2026-11-05T09:00:00+08:00',
        expected: '3.1 per cent',
        outcome: '3.1 per cent',
      },
    ],
  });
  const comparison = result.sections['Expectation comparison'];

  assert.equal(comparison.recorded, 2);
  assert.deepEqual(
    comparison.entries.map((entry) => entry.holder),
    ['informed', 'system'],
  );
  assert.equal(comparison.entries[0].matched, false);
  assert.equal(comparison.entries[1].matched, true);
  for (const entry of comparison.entries) {
    assert.ok(entry.basis.length > 0);
    assert.ok(entry.asOf.length > 0);
    assert.equal(entry.scored, false);
  }
});

test('the expectation comparison states when none was recorded', () => {
  const comparison = artifact().sections['Expectation comparison'];

  assert.equal(comparison.recorded, 0);
  assert.deepEqual(comparison.entries, []);
  assert.match(comparison.statement, /none (was )?recorded/i);
});


test('an expectation with no recorded outcome is not matched (A-7)', () => {
  const comparison = QUARTERLY.expectationComparison({
    expectations: [
      {
        holder: 'informed',
        basis: 'published consensus',
        asOf: IN_QUARTER,
        recordedAt: IN_QUARTER,
        expected: null,
        outcome: null,
      },
    ],
  });
  assert.equal(comparison.entries[0].matched, false, 'null === null is not a match');
});

test('the judgement audit treats a numeric contradiction as a consistent falsifier (A-22)', () => {
  const makeClaim = (overrides) =>
    PRACTICE.settleClaim({
      claim: PRACTICE.assessClaim({
        id: overrides.id,
        proposition: overrides.proposition,
        settlingSource: { name: 'US Bureau of Labor Statistics', consultable: true },
        resolutionTime: IN_QUARTER,
        confidence: 0.7,
        reasoning: overrides.reasoning,
        falsifier: overrides.falsifier,
        now: IN_QUARTER,
      }).claim,
      now: IN_QUARTER_LATE,
      reading: { status: 'published', outcome: true, value: '2.4 per cent' },
    }).claim;

  const numeric = makeClaim({
    id: 'claim-numeric',
    proposition: 'US CPI prints below 3.0 per cent in February',
    reasoning: 'Inflation is the channel: shelter costs push CPI below 3 per cent.',
    falsifier: '3.1',
  });
  const numericAudit = QUARTERLY.judgementAudit({ claims: [numeric] })[0];
  assert.equal(numericAudit.channelNamed, true);
  assert.equal(numericAudit.falsifierConsistent, true, 'a different figure refutes the proposition');
  assert.equal(numericAudit.adequate, true);

  const subjectOnly = makeClaim({
    id: 'claim-subject',
    proposition: 'The Fed will cut in March',
    reasoning: 'Policy rates are the channel: a cut lowers the front end.',
    falsifier: 'The Fed',
  });
  const subjectAudit = QUARTERLY.judgementAudit({ claims: [subjectOnly] })[0];
  assert.equal(subjectAudit.falsifierConsistent, false, 'naming only the subject does not refute the proposition');
  assert.equal(subjectAudit.adequate, false);
});


test('a falsifier that restates the proposition is not consistent (NEW-33)', () => {
  const base = {
    kind: 'claim',
    state: 'settled',
    reasoning: 'Inflation is the channel: shelter costs transmit into the print.',
    outcome: true,
  };
  const restatements = [
    {
      id: 'restate-plain',
      proposition: 'US CPI at or above 3.0 pct in November 2026',
      falsifier: 'US CPI at or above 3.0 pct in November 2026',
    },
    {
      id: 'restate-above',
      proposition: 'US CPI is above 3.0 pct in November 2026',
      falsifier: 'US CPI is above 3.0 pct in November 2026',
    },
    {
      id: 'restate-below',
      proposition: 'US CPI is below 3.0 pct in November 2026',
      falsifier: 'US CPI is below 3.0 pct in November 2026',
    },
    {
      id: 'restate-not',
      proposition: 'US CPI is not above 3.0 pct in November 2026',
      falsifier: 'US CPI is not above 3.0 pct in November 2026',
    },
  ];

  for (const audit of QUARTERLY.judgementAudit({ claims: restatements.map((claim) => ({ ...base, ...claim })) })) {
    assert.equal(audit.falsifierConsistent, false, `${audit.claimId} restates the proposition`);
    assert.equal(audit.adequate, false, `${audit.claimId} is not adequate`);
  }

  const different = {
    ...base,
    id: 'different-figure',
    proposition: 'US CPI prints below 3.0 per cent in February',
    falsifier: '3.1',
  };
  const [audit] = QUARTERLY.judgementAudit({ claims: [different] });
  assert.equal(audit.falsifierConsistent, true, 'a genuinely different figure refutes the proposition');
  assert.equal(audit.adequate, true);
});


test('a same-side weaker figure is not a consistent falsifier, while an opposite condition is (B-10)', () => {
  const audit = (proposition, falsifier) =>
    QUARTERLY.judgementAudit({
      claims: [
        {
          id: 'claim-b10',
          kind: 'claim',
          state: 'settled',
          proposition,
          falsifier,
          reasoning: 'Inflation is the channel: shelter costs transmit into the print.',
          outcome: true,
        },
      ],
    })[0];

  assert.equal(
    audit('US CPI prints below 3.0 per cent', 'CPI below 3.1').falsifierConsistent,
    false,
    'a weaker same-side figure cannot refute the proposition',
  );
  assert.equal(
    audit('US CPI prints above 3.0 per cent', 'CPI above 2.9').falsifierConsistent,
    false,
    'a weaker same-side figure cannot refute an above proposition',
  );
  assert.equal(
    audit('US CPI prints below 3.0 per cent', 'CPI above 3.1').falsifierConsistent,
    true,
    'the opposite side refutes the proposition',
  );
  assert.equal(
    audit('US CPI prints below 3.0 per cent', 'A CPI print at or above 3.1').falsifierConsistent,
    true,
    'a conditional opposite statement refutes the proposition',
  );
});


test('a falsifier about a different subject is not consistent even with a different figure (C-7)', () => {
  const audit = (proposition, falsifier) =>
    QUARTERLY.judgementAudit({
      claims: [
        {
          id: 'claim-c7',
          kind: 'claim',
          state: 'settled',
          proposition,
          falsifier,
          reasoning: 'Inflation is the channel: shelter costs transmit into the print.',
          outcome: true,
        },
      ],
    })[0];

  assert.equal(
    audit('US CPI prints below 3.0 per cent', 'The ECB cuts by 0.5').falsifierConsistent,
    false,
    'an unrelated subject with a different figure cannot refute the proposition',
  );
  assert.equal(
    audit('US CPI prints below 3.0 per cent', 'US CPI prints at or above 3.1 per cent').falsifierConsistent,
    true,
    'a shared-subject different figure is a consistent falsifier',
  );
});


test('a shared unit token is not a shared subject for falsifier consistency (C-7 edge)', () => {
  const audit = (proposition, falsifier) =>
    QUARTERLY.judgementAudit({
      claims: [
        {
          id: 'claim-c7-edge',
          kind: 'claim',
          state: 'settled',
          proposition,
          falsifier,
          reasoning: 'Inflation is the channel: shelter costs transmit into the print.',
          outcome: true,
        },
      ],
    })[0];

  assert.equal(
    audit('US CPI above 3.0 pct', 'The Fed will cut to 2.9 pct.').falsifierConsistent,
    false,
    'the shared "pct" unit is not a shared subject',
  );
  assert.equal(
    audit('US CPI above 3.0 pct', 'US CPI prints above 3.1 pct').falsifierConsistent,
    false,
    'a same-side stronger figure does not contradict the proposition (D-8 ruling)',
  );
});


test('a falsifier is consistent only when it would contradict the proposition (D-8)', () => {
  const audit = (proposition, falsifier) =>
    QUARTERLY.judgementAudit({
      claims: [
        {
          id: 'claim-d8',
          kind: 'claim',
          state: 'settled',
          proposition,
          falsifier,
          reasoning: 'Inflation is the channel: shelter costs transmit into the print.',
          outcome: true,
        },
      ],
    })[0].falsifierConsistent;

  // Unit parity: a bare figure with units classifies like the same figure alone.
  const withUnits = audit('US CPI prints below 3.0 per cent', '3.1 per cent');
  const withoutUnits = audit('US CPI prints below 3.0 per cent', '3.1');
  assert.equal(withUnits, withoutUnits, 'a bare figure with units classifies like the bare figure');
  assert.equal(withUnits, true, 'a figure on the opposite side contradicts the proposition');

  // Same-side figures do not contradict the proposition, stronger or weaker.
  assert.equal(
    audit('US CPI prints above 3.0 per cent', 'CPI above 3.5'),
    false,
    'a stronger same-side figure does not contradict the proposition',
  );
  assert.equal(
    audit('US CPI prints below 3.0 per cent', 'CPI below 3.1'),
    false,
    'a weaker same-side figure does not contradict the proposition',
  );

  // The opposite side (and a contradictory condition) is consistent.
  assert.equal(
    audit('US CPI prints below 3.0 per cent', 'CPI above 3.0'),
    true,
    'the opposite side contradicts the proposition',
  );
  assert.equal(
    audit('US CPI prints below 3.0 per cent', 'A CPI print at or above 3.1'),
    true,
    'a contradictory conditional statement is consistent',
  );
});


test('a bare "at" threshold and an exact-value proposition are handled as contradictions (E-2)', () => {
  const audit = (proposition, falsifier) =>
    QUARTERLY.judgementAudit({
      claims: [
        {
          id: 'claim-e2',
          kind: 'claim',
          state: 'settled',
          proposition,
          falsifier,
          reasoning: 'Inflation is the channel: shelter costs transmit into the print.',
          outcome: true,
        },
      ],
    })[0].falsifierConsistent;

  assert.equal(audit('CPI below 3.0', 'CPI at 3.0'), true, 'a bare "at 3.0" is not below 3.0 and refutes it');
  assert.equal(
    audit('CPI will be 3.0', 'CPI above 3.1'),
    true,
    'a different outcome refutes an exact-value proposition',
  );
  assert.equal(audit('CPI below 3.0', 'CPI at or above 3.0'), true, 'the directional control stays consistent');
  assert.equal(
    audit('US CPI prints below 3.0 per cent', '3.1 per cent'),
    true,
    'the unit-figure control stays consistent',
  );
});


test('an exact-value instrument claim uses the threshold figure, not the index-name digits (F-1)', () => {
  const audit = (proposition, falsifier) =>
    QUARTERLY.judgementAudit({
      claims: [
        {
          id: 'claim-f1',
          kind: 'claim',
          state: 'settled',
          proposition,
          falsifier,
          reasoning: 'Asset prices are the channel: the discount rate reprices the index.',
          outcome: true,
        },
      ],
    })[0].falsifierConsistent;

  assert.equal(
    audit('The S&P 500 closed at 5123.45', 'The S&P 500 closed below 5100'),
    true,
    'the S&P 500 exact-value threshold is 5123.45, not the index-name 500',
  );
  assert.equal(
    audit('Nasdaq 100 closed at 18000', 'Nasdaq 100 closed below 17900'),
    true,
    'the Nasdaq 100 exact-value threshold is 18000, not the index-name 100',
  );
  assert.equal(
    audit('Nikkei 225 closed at 39100', 'Nikkei 225 closed below 39000'),
    true,
    'the Nikkei 225 exact-value threshold is 39100, not the index-name 225',
  );
  assert.equal(
    audit('The CPI closed at 3.0', 'The CPI closed below 2.9'),
    true,
    'the no-index-number control stays consistent',
  );

  // Same-side and opposite controls are unchanged.
  assert.equal(
    audit('The S&P 500 closed above 5100', 'The S&P 500 closed below 5000'),
    true,
    'the opposite-side control stays consistent',
  );
  assert.equal(
    audit('CPI below 3.0', 'CPI below 3.1'),
    false,
    'the same-side weaker control stays inconsistent',
  );
});


test('a time or date after "at" is not the claim threshold for falsifier consistency (G-2)', () => {
  const audit = (proposition, falsifier) =>
    QUARTERLY.judgementAudit({
      claims: [
        {
          id: 'claim-g2',
          kind: 'claim',
          state: 'settled',
          proposition,
          falsifier,
          reasoning: 'Policy rates are the channel: a cut lowers the front end.',
          outcome: true,
        },
      ],
    })[0].falsifierConsistent;

  assert.equal(
    audit('The Fed will cut at 14:00 to 3.0', 'The Fed will cut above 3.1'),
    true,
    'the 14:00 clock time is not the claim threshold; 3.0 is',
  );
  assert.equal(
    audit('The Fed will cut at 2pm to 3.0', 'The Fed will cut above 3.1'),
    true,
    'the "2pm" time form does not become the threshold',
  );
  assert.equal(
    audit('The Fed will cut at the March meeting to 3.0', 'The Fed will cut above 3.1'),
    true,
    'the March-meeting control stays consistent',
  );
  assert.equal(
    audit('The CPI closed at 3.0', 'The CPI closed below 2.9'),
    true,
    'the CPI exact-value control is unchanged',
  );
});

test('quarterly expectations treat empty or whitespace outcomes as not compared (ADV27-1)', () => {
  const asOf = '2026-11-15T09:00:00+08:00';
  const recorded = '2026-11-10T09:00:00+08:00';
  const build = (fields) =>
    QUARTERLY.buildQuarterlyArtifact({
      quarter: QUARTER,
      expectations: [
        { holder: 'informed', basis: 'consensus', asOf, recorded, ...fields },
      ],
    }).sections['Expectation comparison'].entries[0];

  for (const [label, fields, expectedCompared, expectedMatched] of [
    ['empty outcome no expected', { outcome: '' }, false, false],
    ['empty outcome with expected paid', { expected: 'paid', outcome: '' }, false, false],
    ['whitespace outcome with expected paid', { expected: 'paid', outcome: '   ' }, false, false],
    ['matched string', { expected: 'paid', outcome: 'paid' }, true, true],
    ['null outcome', { expected: 'paid', outcome: null }, false, false],
  ]) {
    const entry = build(fields);
    assert.equal(entry.compared, expectedCompared, `${label}: compared ${expectedCompared}`);
    assert.equal(entry.matched, expectedMatched, `${label}: matched ${expectedMatched}`);
  }
});
