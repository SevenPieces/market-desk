/**
 * inc6 / T-24 (R-037) — durable behavioural contract for
 * `scripts/lib/yearly.mjs`, the yearly artifact content of design FR-15 read
 * against FR-27, 9.10 and the 9.9 spine, plus the yearly renderer path of
 * `scripts/lib/render.mjs` and the shared static gate.
 *
 * `buildYearlyArtifact(input)` returns a plain frozen object
 * `{ cadence: 'yearly', date, timeZone, year, sections, records, corrections,
 *    frameworkVersion }` whose `sections` keys are exactly the four yearly
 * required sections of `scripts/lib/contract.mjs`
 * (`REQUIRED_SECTIONS.yearly`), in that order:
 *   Framework diff; Annual calibration review; Spine unchanged; Letter to self.
 *
 * CONTRACT (named exports, plain functions/objects, no classes)
 *
 *   buildYearlyArtifact({
 *     date, timeZone, year: { start, end }, recordedAt,
 *     framework: {
 *       previous: { version, entries: [{ id, mechanism, connection }] },
 *       current:  { version, entries: [{ id, mechanism, connection }] },
 *       whatChanged,
 *     },
 *     calibration: {
 *       systemExpectations: [{ id, proposition, basis, asOf, recorded,
 *                              expected, outcome }],
 *       readerClaims: [{ id, proposition, confidence, basis?, asOf?,
 *                        recorded?, outcome }],
 *     },
 *     letter: { text, nextYearFocus },
 *     corrections?
 *   }) -> { cadence: 'yearly', date, timeZone, year, sections, records,
 *           corrections, frameworkVersion }
 *
 *     - Framework diff: `{ fromVersion, toVersion, added, removed, changed,
 *       unchanged, counts }`, computed against the previous year's framework.
 *       Entries are matched by `id`: `added` and `removed` carry the entry,
 *       `changed` carries `{ id, mechanism, before, after }`, and `unchanged`
 *       is the list of unchanged ids. `counts` has added, removed, changed and
 *       unchanged counts.
 *     - Annual calibration review: `{ year, systemExpectations, readerClaims,
 *       statement }`.
 *       `systemExpectations` is `{ count, matchedCount, entries }` with each
 *       entry `{ id, holder: 'system', proposition, basis, asOf, recorded,
 *       expected, outcome, matched, scored: false }`; `matched` is whether the
 *       outcome equals the expectation. `readerClaims` is `{ count,
 *       matchedCount, entries }` with each entry `{ id, holder: 'reader',
 *       proposition, confidence, outcome, matched, scored: true }`;
 *       `matched` is whether the claim's outcome was true. The statement names
 *       both populations and their outcomes.
 *     - Spine unchanged: `{ unchanged: true, closed: true, count: 12,
 *       mechanisms, statement }` where `mechanisms` is the twelve 9.9
 *       mechanisms in order and the statement says the spine is unchanged.
 *     - Letter to self: `{ to: 'self', writtenBy: 'reader', text,
 *       nextYearFocus }`, setting the next year's focus.
 *
 * `frameworkVersion` is `{ version, previousVersion, whatChanged, record }` and
 * `record` is a frozen 9.10 `framework_version` record in state `written` whose
 * content states the version, the previous version, the year and what changed;
 * the same record appears in `records` so the yearly run stores it.
 *
 * `renderArtifact(artifact)` renders the yearly artifact as a dated
 * Markdown/HTML pair with header `- Cadence: yearly` and the four headings in
 * order, file names `<date>-yearly.md` / `<date>-yearly.html`. The rendered
 * Markdown passes `scripts/check-artifact.mjs`.
 *
 * The module does not exist yet, so this file is RED (missing module).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { REQUIRED_SECTIONS } from '../scripts/lib/contract.mjs';
import { getRecordKind } from '../scripts/lib/records.mjs';
import { SPINE } from '../scripts/lib/parameters.mjs';
import { renderArtifact } from '../scripts/lib/render.mjs';
import { buildYearlyArtifact } from '../scripts/lib/yearly.mjs';

const CLI_PATH = fileURLToPath(new URL('../scripts/check-artifact.mjs', import.meta.url));

const DATE = '2026-12-31';
const TIME_ZONE = 'Asia/Shanghai';
const YEAR = {
  start: '2026-01-01T00:00:00+08:00',
  end: '2026-12-31T23:59:59+08:00',
};
const YEAR_KEY = '2026';
const RECORDED_AT = '2026-12-31T20:00:00+08:00';

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function framework() {
  return {
    previous: {
      version: 'framework-2025',
      entries: [
        {
          id: 'policy-rates',
          mechanism: 'Policy rates and money',
          connection: 'The policy rate sets the risk-free rate.',
        },
        {
          id: 'inflation',
          mechanism: 'Inflation',
          connection: 'The price level changes with demand and supply.',
        },
        {
          id: 'credit',
          mechanism: 'Credit',
          connection: 'Credit conditions set default risk.',
        },
      ],
    },
    current: {
      version: 'framework-2026',
      entries: [
        {
          id: 'policy-rates',
          mechanism: 'Policy rates and money',
          connection: 'The policy rate sets the risk-free rate and liquidity conditions.',
        },
        {
          id: 'inflation',
          mechanism: 'Inflation',
          connection: 'The price level changes with demand and supply.',
        },
        {
          id: 'liquidity',
          mechanism: 'Liquidity and positioning',
          connection: 'Flows and crowding amplify price moves.',
        },
        {
          id: 'trade',
          mechanism: 'Trade and supply chains',
          connection: 'Tariffs reprice imported costs.',
        },
      ],
    },
    whatChanged:
      'I dropped the standalone credit entry and added liquidity and trade; I also widened the policy-rate connection to include liquidity.',
  };
}

function calibration() {
  return {
    systemExpectations: [
      {
        id: 'sys-1',
        proposition: 'US CPI stays above 3 per cent through the third quarter.',
        basis: 'Recorded monthly CPI observations and the scheduled release calendar.',
        asOf: '2026-01-05T09:00:00+08:00',
        recorded: '2026-01-02T09:00:00+08:00',
        expected: 'above 3 per cent',
        outcome: 'above 3 per cent',
      },
      {
        id: 'sys-2',
        proposition: 'The ECB holds its deposit rate through June.',
        basis: 'Recorded policy decisions.',
        asOf: '2026-01-05T09:00:00+08:00',
        recorded: '2026-01-02T09:00:00+08:00',
        expected: 'hold',
        outcome: 'cut',
      },
    ],
    readerClaims: [
      {
        id: 'claim-1',
        state: 'settled',
        settled: true,
        settledAt: '2026-11-15T09:00:00+08:00',
        proposition: 'The S&P 500 ends 2026 above 5000.',
        confidence: 0.7,
        basis: 'Earnings growth and a stable policy rate.',
        asOf: '2026-01-10T09:00:00+08:00',
        recorded: '2026-01-10T09:00:00+08:00',
        outcome: true,
      },
      {
        id: 'claim-2',
        state: 'settled',
        settled: true,
        settledAt: '2026-12-01T09:00:00+08:00',
        proposition: 'Brent ends 2026 below 70 dollars.',
        confidence: 0.6,
        basis: 'Rising non-OPEC supply.',
        asOf: '2026-02-10T09:00:00+08:00',
        recorded: '2026-02-10T09:00:00+08:00',
        outcome: false,
      },
    ],
  };
}

function letter() {
  return {
    text: 'Dear self, this year taught me that I reach for a single cause too quickly. Next year I will write the channel before I write the conclusion.',
    nextYearFocus:
      'Trace how a credit impulse reaches China property prices before forming a view.',
  };
}

function yearlyInput(overrides = {}) {
  return {
    date: DATE,
    timeZone: TIME_ZONE,
    year: YEAR,
    recordedAt: RECORDED_AT,
    framework: framework(),
    calibration: calibration(),
    letter: letter(),
    corrections: [],
    ...overrides,
  };
}

function artifact(overrides = {}) {
  return buildYearlyArtifact(yearlyInput(overrides));
}

test('the yearly artifact carries exactly the four required sections in order', () => {
  const result = artifact();

  assert.equal(result.cadence, 'yearly');
  assert.deepEqual(result.year, YEAR);
  assert.deepEqual(Object.keys(result.sections), REQUIRED_SECTIONS.yearly);
  assert.deepEqual(Object.keys(result.sections), [
    'Framework diff',
    'Annual calibration review',
    'Spine unchanged',
    'Letter to self',
  ]);
});

test("the framework diff is computed against the previous year's framework", () => {
  const section = artifact().sections['Framework diff'];

  assert.equal(section.fromVersion, 'framework-2025');
  assert.equal(section.toVersion, 'framework-2026');
  assert.deepEqual(section.added.map((entry) => entry.id), ['liquidity', 'trade']);
  assert.deepEqual(section.removed.map((entry) => entry.id), ['credit']);
  assert.deepEqual(section.changed.map((entry) => entry.id), ['policy-rates']);
  assert.deepEqual(section.unchanged, ['inflation']);
  assert.deepEqual(section.counts, { added: 2, removed: 1, changed: 1, unchanged: 1 });

  const policy = section.changed[0];
  assert.equal(policy.mechanism, 'Policy rates and money');
  assert.equal(policy.before.connection, 'The policy rate sets the risk-free rate.');
  assert.equal(
    policy.after.connection,
    'The policy rate sets the risk-free rate and liquidity conditions.',
  );
});

test('the annual calibration review compares the system expectations with their outcomes', () => {
  const review = artifact().sections['Annual calibration review'];

  assert.equal(review.year, YEAR_KEY);
  assert.equal(review.systemExpectations.count, 2);
  assert.equal(review.systemExpectations.matchedCount, 1);
  assert.deepEqual(
    review.systemExpectations.entries.map((entry) => entry.id),
    ['sys-1', 'sys-2'],
  );
  const first = review.systemExpectations.entries[0];
  assert.equal(first.holder, 'system');
  assert.equal(first.matched, true);
  assert.equal(first.scored, false);
  assert.equal(first.basis, calibration().systemExpectations[0].basis);
  assert.ok(first.asOf.length > 0);
  assert.ok(first.recorded.length > 0);
  assert.equal(review.systemExpectations.entries[1].matched, false);
});

test("the annual calibration review compares the reader's claims with their outcomes", () => {
  const review = artifact().sections['Annual calibration review'];

  assert.equal(review.readerClaims.count, 2);
  assert.equal(review.readerClaims.matchedCount, 1);
  assert.deepEqual(
    review.readerClaims.entries.map((entry) => entry.id),
    ['claim-1', 'claim-2'],
  );
  const first = review.readerClaims.entries[0];
  assert.equal(first.holder, 'reader');
  assert.equal(first.scored, true);
  assert.equal(first.confidence, 0.7);
  assert.equal(first.matched, true);
  assert.equal(review.readerClaims.entries[1].matched, false);
  assert.match(review.statement, /system/i);
  assert.match(review.statement, /reader/i);
  assert.match(review.statement, /outcome/i);
});

test('the yearly artifact states that the spine is unchanged and names its twelve mechanisms', () => {
  const section = artifact().sections['Spine unchanged'];

  assert.equal(section.unchanged, true);
  assert.equal(section.closed, true);
  assert.equal(section.count, 12);
  assert.deepEqual(
    section.mechanisms,
    SPINE.map((mechanism) => mechanism.mechanism),
  );
  assert.match(section.statement, /unchanged/i);
});

test("the yearly artifact carries the reader's letter to self setting next year's focus", () => {
  const section = artifact().sections['Letter to self'];

  assert.equal(section.to, 'self');
  assert.equal(section.writtenBy, 'reader');
  assert.equal(section.text, letter().text);
  assert.equal(section.nextYearFocus, letter().nextYearFocus);
  assert.ok(section.nextYearFocus.trim().length > 0);
});

test('the yearly review records a new framework version stating what changed', () => {
  const result = artifact();
  const version = result.frameworkVersion;

  assert.equal(version.version, 'framework-2026');
  assert.equal(version.previousVersion, 'framework-2025');
  assert.equal(version.whatChanged, framework().whatChanged);
  assert.ok(version.record, 'the review carries the stored record');
  assert.equal(version.record.kind, 'framework_version');
  assert.equal(version.record.state, 'written');
  assert.equal(Object.isFrozen(version.record), true);
  assert.equal(Object.isFrozen(version.record.content), true);
  assert.equal(version.record.content.version, 'framework-2026');
  assert.equal(version.record.content.previousVersion, 'framework-2025');
  assert.equal(version.record.content.year, YEAR_KEY);
  assert.equal(version.record.content.whatChanged, framework().whatChanged);
  assert.ok(
    result.records.some((record) => record.id === version.record.id),
    'the framework version is among the artifact records the run stores',
  );
  assert.deepEqual(getRecordKind('framework_version').states, ['written']);
  assert.deepEqual(getRecordKind('framework_version').terminalStates, ['written']);
});

test('the renderer emits the yearly header, the four headings in order and the yearly file names', () => {
  const rendered = renderArtifact(artifact());

  assert.match(rendered.markdown, /^- Cadence: yearly$/m);
  assert.match(rendered.markdown, /^- Date: 2026-12-31$/m);
  assert.match(rendered.markdown, /^- Time zone: Asia\/Shanghai$/m);

  const headings = [...rendered.markdown.matchAll(/^##\s+(.+?)\s*$/gm)].map((match) => match[1]);
  assert.deepEqual(headings.slice(0, 4), REQUIRED_SECTIONS.yearly);
  for (const heading of REQUIRED_SECTIONS.yearly) {
    assert.match(rendered.html, new RegExp(`<h2>${escapeRegExp(heading)}</h2>`));
  }
  assert.deepEqual(rendered.fileNames, {
    markdown: '2026-12-31-yearly.md',
    html: '2026-12-31-yearly.html',
  });
});

test('the rendered yearly artifact passes the shared static gate', () => {
  const rendered = renderArtifact(artifact());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-yearly-'));
  const file = path.join(dir, '2026-12-31-yearly.md');
  fs.writeFileSync(file, rendered.markdown, 'utf8');
  try {
    const result = spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
    assert.equal(
      result.status,
      0,
      `the yearly artifact must pass the shared gate\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
    );
    assert.match(result.stdout, /OK/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('an expectation with no recorded outcome is not counted as matched (A-7)', () => {
  const artifact = buildYearlyArtifact({
    date: '2026-12-11',
    year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    recordedAt: '2026-12-11T09:00:00+08:00',
    letter: letter(),
    calibration: {
      systemExpectations: [
        {
          id: 'expectation-1',
          proposition: 'CPI prints at or above 3 per cent.',
          basis: 'recorded observations',
          asOf: '2026-11-01T00:00:00+08:00',
          recorded: '2026-10-30T00:00:00+08:00',
          expected: null,
          outcome: null,
        },
      ],
    },
  });
  const review = artifact.sections['Annual calibration review'];
  assert.equal(review.systemExpectations.entries[0].matched, false, 'no outcome is not a match');
  assert.equal(review.systemExpectations.matchedCount, 0);
});


test('the yearly review does not compare, match or score unresolved, voided or disputed claims (C-11)', () => {
  const readerClaims = ['open outcome', 'voided', 'disputed'].map((state) => ({
    id: `claim-${state}`,
    state,
    proposition: 'CPI prints at or above 3 per cent.',
    confidence: 0.7,
    basis: 'recorded observations',
    asOf: '2026-06-01T00:00:00+08:00',
    recorded: '2026-05-30T00:00:00+08:00',
    outcome: true,
  }));

  const artifact = buildYearlyArtifact({
    date: '2026-12-11',
    year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    recordedAt: '2026-12-11T09:00:00+08:00',
    letter: letter(),
    calibration: { readerClaims },
  });
  const review = artifact.sections['Annual calibration review'];

  for (const entry of review.readerClaims.entries) {
    assert.equal(entry.compared, false, `${entry.id} is not compared`);
    assert.equal(entry.matched, false, `${entry.id} is not matched`);
    assert.equal(entry.scored, false, `${entry.id} is not scored`);
  }
  assert.equal(review.readerClaims.matchedCount, 0);
});

test('the yearly compared count excludes claims with no outcome (C-10)', () => {
  const artifact = buildYearlyArtifact({
    date: '2026-12-11',
    year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    recordedAt: '2026-12-11T09:00:00+08:00',
    letter: letter(),
    calibration: {
      readerClaims: [
        {
          id: 'claim-compared',
          proposition: 'CPI above 3 per cent.',
          confidence: 0.7,
          basis: 'recorded observations',
          asOf: '2026-06-01T00:00:00+08:00',
          recorded: '2026-05-30T00:00:00+08:00',
          outcome: true,
        },
        {
          id: 'claim-not-compared',
          proposition: 'Payrolls below 150,000.',
          confidence: 0.6,
          basis: 'recorded observations',
          asOf: '2026-07-01T00:00:00+08:00',
          recorded: '2026-06-30T00:00:00+08:00',
          outcome: null,
        },
      ],
    },
  });
  const rendered = renderArtifact(artifact);
  const statement = rendered.markdown
    .split('\n')
    .find((line) => /annual review compares/i.test(line));
  assert.ok(statement, 'the annual review statement renders');
  assert.doesNotMatch(
    statement,
    /compares[^.]*2 reader claims with their outcomes/i,
    'the statement does not count the not-compared claim as compared',
  );
  assert.match(rendered.markdown, /Not compared/i, 'the not-compared claim is stated as such');
});


test('the yearly not-compared count is stated with correct singular/plural (NEW-38)', () => {
  const year = { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' };
  const entry = (id) => ({
    id,
    proposition: 'CPI above 3 per cent.',
    confidence: 0.7,
    basis: 'recorded observations',
    asOf: '2026-06-01T00:00:00+08:00',
    recorded: '2026-05-30T00:00:00+08:00',
    outcome: null,
  });
  const statement = (readerClaims) => {
    const rendered = renderArtifact(
      buildYearlyArtifact({
        date: '2026-12-11',
        year,
        recordedAt: '2026-12-11T09:00:00+08:00',
        letter: letter(),
        calibration: { readerClaims },
      }),
    );
    return rendered.markdown.split('\n').find((line) => /annual review/i.test(line));
  };

  const two = statement([entry('claim-a'), entry('claim-b')]);
  assert.match(two, /2 entries were not compared/i, 'two not-compared entries use the plural form');
  assert.doesNotMatch(two, /2 entrys/i, 'the plural is not "entrys"');

  const one = statement([entry('claim-a')]);
  assert.match(one, /1 entry was not compared/i, 'one not-compared entry uses the singular form');
});


test('a missing or incomplete reader letter is refused before any framework version is produced (F1)', () => {
  for (const letter of [
    null,
    undefined,
    {},
    { text: '', nextYearFocus: '' },
    { text: 'only text' },
    { text: 'text', nextYearFocus: '  ' },
  ]) {
    assert.throws(
      () => artifact({ letter }),
      TypeError,
      `letter ${JSON.stringify(letter)} is refused with a TypeError`,
    );
  }

  // A valid letter still renders.
  const valid = artifact();
  const section = valid.sections['Letter to self'];
  assert.equal(section.writtenBy, 'reader');
  assert.match(section.text, /\S/);
  assert.match(section.nextYearFocus, /\S/);
});

test('the yearly builder requires a valid recordedAt timestamp (ADV-11)', () => {
  for (const recordedAt of [undefined, null, '', 'not-a-time']) {
    assert.throws(
      () => artifact({ recordedAt }),
      (error) => {
        assert.ok(error instanceof TypeError, `recordedAt=${JSON.stringify(recordedAt)} throws a TypeError`);
        return true;
      },
    );
  }
});

test('yearly content renders in full while a 5000-char version is bounded in HTML (yearly bounded labels)', () => {
  const longWhatChanged = 'W'.repeat(200);
  const longFocus = 'F'.repeat(200);
  const longLetter = 'L'.repeat(200);
  const longVersion = 'V'.repeat(5000);
  const base = yearlyInput();
  const result = buildYearlyArtifact({
    ...base,
    framework: { ...base.framework, whatChanged: longWhatChanged, version: longVersion },
    letter: { text: longLetter, nextYearFocus: longFocus },
  });
  const rendered = renderArtifact(result);
  assert.ok(rendered.markdown.includes(longWhatChanged) || rendered.markdown.includes('W'.repeat(120)), 'the whatChanged prose renders');
  assert.ok(rendered.markdown.includes(longLetter), 'the letter text renders in full');
  assert.ok(rendered.markdown.includes(longFocus), 'the next-year focus renders in full');
  assert.ok(!rendered.html.includes('V'.repeat(64)), 'the long version is bounded in HTML');
  assert.ok(!/V{64,}/.test(rendered.markdown), 'the long version is bounded in Markdown');
});
