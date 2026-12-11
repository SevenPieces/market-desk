/**
 * inc4 / T-17 (R-044, R-045, R-046) — durable behavioural contract for
 * `scripts/lib/calibration.mjs`, the per-band calibration report of design
 * FR-23 and A.3/A.8, and the bias note of FR-14.
 *
 * The module is a set of pure functions over plain claim records. It reads no
 * clock, writes no file and holds no mutable state. A claim record used here is
 * { id, kind: 'claim', state, confidence, outcome, direction, scored, lesson }:
 * `confidence` is the stated probability recorded at claim time (FR-21),
 * `outcome` is the boolean recorded at settlement (FR-23), `direction` is
 * 'up' | 'down' | null, and `scored` is false for a draft, a superseded claim,
 * an open outcome, a voided claim, a disputed claim or an unscored reasoning
 * entry. A missing module fails at import (RED) until T-17 implements it; these
 * assertions are not to be weakened.
 *
 * CONTRACT (named exports, plain functions/objects, no classes)
 *
 *   CALIBRATION_BANDS : frozen array of the three 9.8 bands in order, each
 *     { id, label, lower, upper, lowerInclusive, upperInclusive }:
 *       { id: 'below_60', label: 'Below 60%', lower: 0, upper: 0.6,
 *         upperInclusive: false }
 *       { id: '60_80', label: '60-80%', lower: 0.6, upper: 0.8,
 *         lowerInclusive: true, upperInclusive: true }
 *       { id: 'above_80', label: 'Above 80%', lower: 0.8, upper: 1,
 *         lowerInclusive: false }
 *
 *   bandFor(confidence) -> 'below_60' | '60_80' | 'above_80'
 *     0.6 lies in 60-80 and 0.8 lies in 60-80; only a value above 0.8 is
 *     above-80.
 *
 *   brierScore({ confidence, outcome }) -> (confidence - (outcome ? 1 : 0)) ** 2
 *     The Brier score is the primary proper score (9.8, A.3); the logarithmic
 *     score is optional and no other scoring rule is used.
 *
 *   calibrationReport({ claims }) -> {
 *     scoringRule: 'brier',
 *     bands: { id, label, count, hits, hitRate, brierScore, meanConfidence }[],
 *     totalResolved,
 *     excluded: { drafts, superseded, openOutcomes, voided, disputed,
 *                 unscored, active }
 *   }
 *     Every one of the three bands appears, in 9.8 order, even when it holds
 *     no claims. A band with count 0 has hits 0 and null hitRate, brierScore and
 *     meanConfidence; a band with any claims has a numeric hit rate and a mean
 *     Brier score. A claim is included only when it is settled, not
 *     `scored: false`, has a finite confidence and a boolean outcome; a
 *     superseded claim, a draft, an open outcome, a voided claim, a disputed
 *     claim, an unscored reasoning entry and an unresolved active claim are
 *     excluded and counted in `excluded`. Each included claim is scored
 *     separately, including two contradictory claims on the same subject.
 *
 *   biasNote({ claims }) -> {
 *     reported, sampleSize, tooSmall, overconfidence, oneSidedness, statement
 *   }
 *     The bias note is reported only with at least ten resolved claims; below
 *     the minimum it states that the sample is too small (FR-14, A.3).
 *     Overconfidence is an above-80 band hit rate below 70 per cent (0.7);
 *     one-sidedness is every resolved claim in the quarter sharing a direction.
 *     `statement` is a sentence: it contains "sample is too small" when the
 *     note is not reported, "overconfidence" when overconfidence is flagged and
 *     "one-sided" when one-sidedness is flagged.
 *
 *   claimCountNote({ claims }) -> { recorded, accepted, selfSelected }
 *     The number of claim records, how many were accepted (not drafts), and the
 *     fact that the reader self-selected them (FR-14).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import * as CALIBRATION from '../scripts/lib/calibration.mjs';

function claim({
  id = 'claim-1',
  kind = 'claim',
  state = 'settled',
  confidence = 0.7,
  outcome = true,
  direction = 'up',
  scored = true,
  lesson = '',
} = {}) {
  return { id, kind, state, confidence, outcome, direction, scored, lesson };
}

function many(count, overrides = {}) {
  return Array.from({ length: count }, (_, index) =>
    claim({ id: `claim-${index + 1}`, ...overrides }),
  );
}

test('the three confidence bands are the 9.8 bands in order', () => {
  assert.deepEqual(
    CALIBRATION.CALIBRATION_BANDS.map((band) => [band.id, band.label]),
    [
      ['below_60', 'Below 60%'],
      ['60_80', '60-80%'],
      ['above_80', 'Above 80%'],
    ],
  );
});

test('band boundaries are below 60, 60 to 80 inclusive, and above 80', () => {
  assert.equal(CALIBRATION.bandFor(0.59), 'below_60');
  assert.equal(CALIBRATION.bandFor(0.6), '60_80');
  assert.equal(CALIBRATION.bandFor(0.7), '60_80');
  assert.equal(CALIBRATION.bandFor(0.8), '60_80');
  assert.equal(CALIBRATION.bandFor(0.81), 'above_80');
  assert.equal(CALIBRATION.bandFor(0.95), 'above_80');
});

test('the Brier score is the squared error of the stated probability', () => {
  assert.equal(CALIBRATION.brierScore({ confidence: 0.7, outcome: true }), 0.09);
  assert.equal(CALIBRATION.brierScore({ confidence: 0.7, outcome: false }), 0.49);
  assert.equal(CALIBRATION.brierScore({ confidence: 0.95, outcome: true }), 0.0025);
  assert.equal(CALIBRATION.brierScore({ confidence: 0.6, outcome: false }), 0.36);
});

test("a claim's outcome is recorded at settlement and enters calibration", () => {
  const report = CALIBRATION.calibrationReport({
    claims: [claim({ id: 'claim-settled', confidence: 0.7, outcome: true })],
  });

  assert.equal(report.scoringRule, 'brier');
  assert.equal(report.totalResolved, 1);
  const band = report.bands.find((entry) => entry.id === '60_80');
  assert.equal(band.count, 1);
  assert.equal(band.hits, 1);
  assert.equal(band.hitRate, 1);
  assert.equal(band.brierScore, 0.09);
});

test('unresolved, void, disputed, draft, superseded and unscored records are excluded', () => {
  const report = CALIBRATION.calibrationReport({
    claims: [
      claim({ id: 'included' }),
      claim({ id: 'draft', state: 'draft', scored: false }),
      claim({ id: 'superseded', state: 'superseded', scored: false }),
      claim({ id: 'open', state: 'open_outcome', scored: false }),
      claim({ id: 'voided', state: 'voided', scored: false }),
      claim({ id: 'disputed', state: 'disputed', scored: false }),
      claim({ id: 'active', state: 'active' }),
      claim({ id: 'entry', kind: 'reasoning_entry', state: 'recorded', scored: false }),
    ],
  });

  assert.equal(report.totalResolved, 1);
  assert.deepEqual(report.excluded, {
    drafts: 1,
    superseded: 1,
    openOutcomes: 1,
    voided: 1,
    disputed: 1,
    unscored: 1,
    active: 1,
  });
  const total = report.bands.reduce((sum, band) => sum + band.count, 0);
  assert.equal(total, 1);
});

test('all three bands appear with count, hit rate and Brier score even when a band is thin', () => {
  const report = CALIBRATION.calibrationReport({
    claims: [
      claim({ id: 'below', confidence: 0.5, outcome: false }),
      claim({ id: 'above', confidence: 0.9, outcome: true }),
    ],
  });

  assert.equal(report.bands.length, 3);
  const [below, middle, above] = report.bands;
  assert.deepEqual(
    report.bands.map((band) => band.id),
    ['below_60', '60_80', 'above_80'],
  );

  assert.equal(below.count, 1);
  assert.equal(below.hitRate, 0);
  assert.equal(below.brierScore, 0.25);

  assert.equal(middle.count, 0);
  assert.equal(middle.hits, 0);
  assert.equal(middle.hitRate, null);
  assert.equal(middle.brierScore, null);
  assert.equal(middle.meanConfidence, null);

  assert.equal(above.count, 1);
  assert.equal(above.hitRate, 1);
  assert.equal(above.brierScore, 0.01);
});

test('the hit rate is the share of resolved claims that paid', () => {
  const report = CALIBRATION.calibrationReport({
    claims: [
      claim({ id: 'hit', confidence: 0.7, outcome: true }),
      claim({ id: 'miss', confidence: 0.6, outcome: false }),
    ],
  });

  const band = report.bands.find((entry) => entry.id === '60_80');
  assert.equal(band.count, 2);
  assert.equal(band.hits, 1);
  assert.equal(band.hitRate, 0.5);
  assert.equal(band.brierScore, 0.225);
});

test('a superseded claim is excluded, so only the latest version is scored', () => {
  const report = CALIBRATION.calibrationReport({
    claims: [
      claim({ id: 'original', state: 'superseded', scored: false }),
      claim({ id: 'latest', confidence: 0.8, outcome: true }),
    ],
  });

  assert.equal(report.totalResolved, 1);
  assert.equal(report.excluded.superseded, 1);
  assert.equal(report.bands.find((band) => band.id === '60_80').count, 1);
});

test('contradictory claims are scored separately', () => {
  const report = CALIBRATION.calibrationReport({
    claims: [
      claim({ id: 'up', confidence: 0.7, outcome: true, direction: 'up' }),
      claim({ id: 'down', confidence: 0.7, outcome: false, direction: 'down' }),
    ],
  });

  const band = report.bands.find((entry) => entry.id === '60_80');
  assert.equal(report.totalResolved, 2);
  assert.equal(band.count, 2);
  assert.equal(band.hits, 1);
});

test('the bias note is not reported below ten resolved claims', () => {
  const note = CALIBRATION.biasNote({ claims: many(9) });

  assert.equal(note.reported, false);
  assert.equal(note.tooSmall, true);
  assert.equal(note.sampleSize, 9);
  assert.match(note.statement, /sample is too small/i);
});

test('the bias note is reported at ten resolved claims', () => {
  const note = CALIBRATION.biasNote({ claims: many(10) });

  assert.equal(note.reported, true);
  assert.equal(note.tooSmall, false);
  assert.equal(note.sampleSize, 10);
  assert.doesNotMatch(note.statement, /sample is too small/i);
});

test('overconfidence is an above-80 band hit rate below 70 per cent', () => {
  const overconfident = CALIBRATION.biasNote({
    claims: [
      ...many(4, { confidence: 0.9 }).map((entry, index) => ({
        ...entry,
        id: `above-${index}`,
        outcome: index < 2,
      })),
      ...many(6, { confidence: 0.7 }).map((entry, index) => ({ ...entry, id: `mid-${index}` })),
    ],
  });

  assert.equal(overconfident.reported, true);
  assert.equal(overconfident.overconfidence, true);
  assert.match(overconfident.statement, /overconfidence/i);

  const calibrated = CALIBRATION.biasNote({
    claims: [
      ...many(4, { confidence: 0.9 }).map((entry, index) => ({
        ...entry,
        id: `above-${index}`,
        outcome: index < 3,
      })),
      ...many(6, { confidence: 0.7 }).map((entry, index) => ({ ...entry, id: `mid-${index}` })),
    ],
  });

  assert.equal(calibrated.reported, true);
  assert.equal(calibrated.overconfidence, false);
});

test('one-sidedness is every claim in the quarter sharing a direction', () => {
  const oneSided = CALIBRATION.biasNote({ claims: many(10, { direction: 'up' }) });
  assert.equal(oneSided.oneSidedness, true);
  assert.match(oneSided.statement, /one[- ]sided/i);

  const mixed = CALIBRATION.biasNote({
    claims: many(10).map((entry, index) => ({
      ...entry,
      direction: index === 0 ? 'down' : 'up',
    })),
  });
  assert.equal(mixed.oneSidedness, false);
});

test('the claim count note records the count and self-selection', () => {
  const note = CALIBRATION.claimCountNote({
    claims: [
      claim({ id: 'a' }),
      claim({ id: 'b' }),
      claim({ id: 'draft', state: 'draft', scored: false }),
    ],
  });

  assert.equal(note.recorded, 3);
  assert.equal(note.accepted, 2);
  assert.equal(note.selfSelected, true);
});

test('an unscored reasoning entry is never counted in calibration', () => {
  const report = CALIBRATION.calibrationReport({
    claims: [
      claim({ id: 'entry', kind: 'reasoning_entry', state: 'recorded', scored: false }),
    ],
  });

  assert.equal(report.totalResolved, 0);
  assert.equal(report.excluded.unscored, 1);
  assert.equal(
    report.bands.reduce((sum, band) => sum + band.count, 0),
    0,
  );
});


test('the claim count note excludes unscored reasoning entries (A-8)', () => {
  const note = CALIBRATION.claimCountNote({
    claims: [
      { id: 'entry-1', kind: 'reasoning_entry', state: 'recorded', scored: false },
      { id: 'claim-1', kind: 'claim', state: 'active', scored: true },
    ],
  });
  assert.equal(note.recorded, 1, 'only the claim is recorded as a claim (B-9)');
  assert.equal(note.accepted, 1, 'only the claim counts as an accepted claim');
});


test('claimCountNote counts claim records only, with drafts recorded but not accepted (B-9)', () => {
  const note = CALIBRATION.claimCountNote({
    claims: [
      { id: 'claim-active', kind: 'claim', state: 'active', scored: true },
      { id: 'claim-draft', kind: 'claim', state: 'draft', scored: false },
      { id: 'entry-1', kind: 'reasoning_entry', state: 'recorded', scored: false },
    ],
  });
  assert.equal(note.recorded, 2, 'the reasoning entry is not a claim');
  assert.equal(note.accepted, 1, 'the draft is not an accepted claim');
});
