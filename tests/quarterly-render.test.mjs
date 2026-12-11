/**
 * inc6 / F-C11-1 repair — the quarterly renderer path of `scripts/lib/render.mjs`
 * and the quarterly cadence binding of the shared static gate.
 *
 * Finding F-C11-1 (Medium): the artifact's docs (README, SKILL, output-contract)
 * claim quarterly artifacts, but `renderArtifact` throws for the quarterly
 * cadence (render.mjs:1287-1291) and `scripts/check-artifact.mjs` binds only the
 * daily, monthly, weekly and yearly cadences (check-artifact.mjs:20-26), so the
 * artifact cannot produce the quarterly artifact its docs claim.
 *
 * CONTRACT (frozen: design FR-14 and FR-28, reference/output-contract.md, RL-17)
 *
 *   `buildQuarterlyArtifact(input)` in `scripts/lib/quarterly.mjs` returns the
 *   content object `{ cadence: 'quarterly', quarter: { start, end }, sections }`
 *   whose `sections` keys are exactly `REQUIRED_SECTIONS.quarterly`, in order:
 *     Per-band calibration; Claims resolved in the quarter; Judgement audit;
 *     Spine progress; Subscription review; Bias note; Claim record;
 *     Expectation comparison.
 *
 *   The dated artifact the renderer consumes is that content object plus the
 *   same artifact envelope the other cadences carry:
 *
 *     {
 *       ...buildQuarterlyArtifact(input),
 *       date: 'YYYY-MM-DD',
 *       timeZone: 'Asia/Shanghai',
 *       generatedAt: string,
 *       corrections: string[]
 *     }
 *
 *   `renderArtifact(artifact)` renders it as a dated Markdown/HTML pair:
 *     - header `- Cadence: quarterly`, `- Date: <date>`,
 *       `- Time zone: Asia/Shanghai` and `- Correction due: none|<date>`;
 *     - the eight quarterly required headings, exactly once and in order, with
 *       the content of each section rendered (not only the heading);
 *     - a `Corrections` section only when a correction is due (the frozen
 *       contract adds it to every cadence when due);
 *     - self-contained HTML: `<!doctype html>`, inline `<style>`, no `<link>`,
 *       no `<script>`, no `@import` and no remote asset;
 *     - file names `<date>-quarterly.md` / `<date>-quarterly.html`.
 *
 *   `scripts/check-artifact.mjs` binds the quarterly cadence: `- Cadence:
 *   quarterly` is a known cadence, and for it the gate enforces exactly
 *   `REQUIRED_SECTIONS.quarterly` (present once, unrenamed).
 *
 * The quarterly branch does not exist yet (the renderer throws) and the gate
 * has no quarterly binding, so this file is RED until the repair implements
 * them. The assertions are not to be weakened.
 *
 * ---------------------------------------------------------------------------
 * inc6 / F-inc6-i-1 repair — FR-8 and A.5, the recorded time
 *
 * Every stated expectation names its holder, its basis, its as-of time AND the
 * time it was recorded, before the event it concerns (FR-8, A.5,
 * reference/output-contract.md). The quarterly artifact previously stated the
 * expectation's A.5 fields without the recorded time: it rendered the literal
 * placeholder `recorded: not recorded in the quarterly content`, and the
 * gate's `checkExpectations` only tested for the token `recorded:` and so
 * accepted it. That placeholder is not allowed.
 *
 * CONTRACT (this repair):
 *   - The input expectation record carries `recordedAt`, an ISO-8601
 *     date-time such as `2026-10-28T14:30:00+08:00`.
 *   - `expectationComparison` in `scripts/lib/quarterly.mjs` carries it
 *     through as `entry.recordedAt` (the family convention, as in
 *     `scripts/lib/trend.mjs`); it is not dropped.
 *   - `renderArtifact` emits `recorded: <ISO-8601 date-time>` on each
 *     quarterly expectation line, in the Markdown and in the HTML. The value
 *     comes from the input record; it is never a guessed or placeholder time.
 *   - `checkExpectations` in `scripts/check-artifact.mjs` is tightened for the
 *     quarterly cadence only: the `recorded:` value must be a real ISO-8601
 *     date-time. A line with no `recorded:` field keeps the existing
 *     `unlabelled-expectation` problem; a present but empty (`—`), placeholder
 *     (`not recorded`, `not recorded in the quarterly content`) or non-ISO
 *     (`last Tuesday`) value is a new problem token beginning
 *     `expectation-recorded-` (the cases accept any `expectation-recorded-…`
 *     suffix; the token carries the line number like the existing tokens).
 *   - The daily, monthly and yearly cadences are unchanged: the field must be
 *     present, and its value is not constrained (their rendered samples keep
 *     passing).
 *   - `examples/sample-quarterly.md` carries a real recorded time on each
 *     expectation line and passes the gate.
 *
 * The current quarterly branch still renders the placeholder and the gate
 * still accepts it, so the added cases are RED until this repair.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { REQUIRED_SECTIONS } from '../scripts/lib/contract.mjs';
import { renderArtifact } from '../scripts/lib/render.mjs';
import { buildQuarterlyArtifact } from '../scripts/lib/quarterly.mjs';

const CLI_PATH = fileURLToPath(new URL('../scripts/check-artifact.mjs', import.meta.url));

const DATE = '2026-12-31';
const TIME_ZONE = 'Asia/Shanghai';
const GENERATED_AT = '2026-12-31 20:00 (Asia/Shanghai)';
const QUARTER = {
  start: '2026-10-01T00:00:00+08:00',
  end: '2026-12-31T23:59:59+08:00',
};
const CORRECTION =
  'Two rows of the per-band calibration table were transposed in the previous quarterly artifact; the corrected rows appear here.';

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
    lesson: 'Shelter disinflation took longer than my reasoning allowed for.',
    settledAt: '2026-11-15T09:00:00+08:00',
    ...overrides,
  };
}

function quarterlyInput(overrides = {}) {
  return {
    quarter: QUARTER,
    claims: [
      settledClaim({ id: 'claim-1' }),
      settledClaim({
        id: 'claim-2',
        proposition: 'Brent stays below 70 dollars a barrel through November 2026.',
        confidence: 0.5,
        outcome: false,
        channel: null,
        falsifierConsistent: false,
        lesson: '',
        settledAt: '2026-12-01T09:00:00+08:00',
      }),
      settledClaim({
        id: 'claim-3',
        proposition: 'The high-yield spread widens past 500 basis points by December 2026.',
        confidence: 0.9,
        outcome: true,
        direction: 'down',
        channel: 'credit',
        lesson: 'Credit conditions tightened faster than prices fell.',
        settledAt: '2026-10-20T09:00:00+08:00',
      }),
      settledClaim({
        id: 'claim-outside',
        proposition: 'Copper closes above 4.50 dollars a pound in September 2026.',
        confidence: 0.6,
        settledAt: '2026-09-30T09:00:00+08:00',
      }),
      {
        id: 'claim-draft',
        kind: 'claim',
        state: 'draft',
        proposition: 'Gold ends the year above 3000 dollars.',
        confidence: 0.6,
        outcome: null,
        scored: false,
      },
    ],
    concepts: [
      { order: 1, state: 'demonstrated' },
      { order: 2, state: 'demonstrated' },
      { order: 3, state: 'admitted' },
    ],
    recheckedThisQuarter: [1],
    retries: [
      { conceptOrder: 3, state: 'open' },
      { conceptOrder: 2, state: 'closed' },
    ],
    subscriptions: [
      {
        name: 'Example consensus provider',
        requirement: 'R-031 base-rate consensus',
        monthlyUsd: 9,
      },
      { name: 'China macro history', requirement: '', monthlyUsd: 12 },
    ],
    expectations: [
      {
        holder: 'informed',
        basis: 'Published consensus forecast',
        asOf: '2026-11-01T09:00:00+08:00',
        recordedAt: '2026-10-28T14:30:00+08:00',
        expected: '3.0 per cent',
        outcome: '3.1 per cent',
      },
      {
        holder: 'system',
        basis: 'Recorded observations and the release schedule',
        asOf: '2026-11-05T09:00:00+08:00',
        recordedAt: '2026-11-04T18:15:00+08:00',
        expected: '3.1 per cent',
        outcome: '3.1 per cent',
      },
    ],
    ...overrides,
  };
}

/** The dated artifact the renderer consumes: the content module plus its envelope. */
function artifact({ corrections = [], ...overrides } = {}) {
  const built = buildQuarterlyArtifact(quarterlyInput(overrides));
  return Object.freeze({
    ...built,
    date: DATE,
    timeZone: TIME_ZONE,
    generatedAt: GENERATED_AT,
    corrections: Object.freeze([...corrections]),
  });
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function headingList(markdown) {
  return [...markdown.matchAll(/^##\s+(.+?)\s*$/gm)].map((match) => match[1].trim());
}

/** Section heading to its Markdown body, for the renderer's per-section content. */
function sectionBodies(markdown) {
  const bodies = new Map();
  for (const part of markdown.split(/^##\s+/m).slice(1)) {
    const [firstLine, ...rest] = part.split('\n');
    bodies.set(firstLine.trim(), rest.join('\n'));
  }
  return bodies;
}

/** An ISO-8601 date-time with an explicit zone, as the A.5 recorded time must be. */
const ISO_8601_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/** The A.5 expectation entry lines of the `Expectation comparison` section. */
function expectationLines(markdown) {
  const body = sectionBodies(markdown).get('Expectation comparison') ?? '';
  return body
    .split('\n')
    .filter((line) => /^-\s/.test(line) && /expect/i.test(line));
}

/** The `recorded:` value of one expectation line, or null when the field is absent. */
function recordedValue(line) {
  const match = line.match(/recorded:\s*([^;]*)/);
  return match ? match[1].trim() : null;
}

/** Apply `mutate` to every A.5 entry line of the comparison section, and only there. */
function mapExpectationLines(markdown, mutate) {
  let inComparison = false;
  return markdown
    .split('\n')
    .map((line) => {
      const heading = line.match(/^##\s+(.+?)\s*$/);
      if (heading) {
        inComparison = heading[1].trim() === 'Expectation comparison';
        return line;
      }
      if (inComparison && /^-\s/.test(line) && /expect/i.test(line)) return mutate(line);
      return line;
    })
    .join('\n');
}

/** Rewrite the recorded value of every A.5 entry line, leaving the rest intact. */
function setRecordedValue(markdown, value) {
  return mapExpectationLines(markdown, (line) =>
    line.replace(/recorded:\s*[^;]*/, `recorded: ${value}`),
  );
}

/** Drop the `recorded:` field from every A.5 entry line, leaving the rest intact. */
function dropRecordedValue(markdown) {
  return mapExpectationLines(markdown, (line) => line.replace(/;\s*recorded:[^;]*/, ''));
}

function runGate(markdown, fileName = '2026-12-31-quarterly.md') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-quarterly-'));
  const file = path.join(dir, fileName);
  fs.writeFileSync(file, markdown, 'utf8');
  try {
    const result = spawnSync(process.execPath, [CLI_PATH, '--check', file], {
      encoding: 'utf8',
    });
    return {
      status: result.status,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * A hand-written, conforming quarterly artifact, independent of the renderer:
 * it exists to prove that the gate itself binds the quarterly cadence.
 */
function conformingQuarterlyMarkdown({ renameBiasNote = false } = {}) {
  const biasHeading = renameBiasNote ? 'Bias' : 'Bias note';
  return `# Market Desk — Quarterly — ${DATE}

- Cadence: quarterly
- Date: ${DATE}
- Time zone: Asia/Shanghai
- Generated: ${GENERATED_AT}
- Correction due: none

Decision support only, not advice. Uncertainty is stated; conflicting reports are shown side by side.

## Per-band calibration

| Band | Count | Hit rate | Proper score |
| --- | --- | --- | --- |
| Below 60% | 1 | 0.0% | 0.250 |
| 60-80% | 1 | 100.0% | 0.090 |
| Above 80% | 1 | 100.0% | 0.010 |

## Claims resolved in the quarter

- claim-1 — US CPI prints at or above 3.0 per cent — outcome: paid — lesson: Shelter disinflation was slower than allowed for.

## Judgement audit

- claim-1 — channel named: yes; falsifier consistent: yes; adequate: yes; paid: yes.

## Spine progress

- Demonstrated concepts: 1, 2.
- Re-checked this quarter: 1.
- Open retries: 3.

## Subscription review

- Example consensus provider — requirement: R-031 base-rate consensus — monthly spend: 9 USD — keep: yes.
- Spend is reviewed quarterly against the working ceiling in the low tens of US dollars per month (C-10).

## ${biasHeading}

The sample is too small: 1 resolved claim is below the ten-claim minimum for a bias note.

## Claim record

- Recorded: 1; accepted: 1; self-selected: yes.

## Expectation comparison

- Informed expectation — holder: informed observers; basis: published consensus forecast; as of: 2026-11-01 09:00 (Asia/Shanghai); recorded: 2026-10-28T14:30:00+08:00; expected: 3.0 per cent; outcome: 3.1 per cent; matched: no; scored: no.
- System expectation — holder: the system; basis: recorded observations; as of: 2026-11-05 09:00 (Asia/Shanghai); recorded: 2026-11-04T18:15:00+08:00; expected: 3.1 per cent; outcome: 3.1 per cent; matched: yes; scored: no.
`;
}

test('the renderer emits the quarterly header, the eight required headings in order and the quarterly file names', () => {
  const rendered = renderArtifact(artifact());

  assert.match(rendered.markdown, /^- Cadence: quarterly$/m);
  assert.match(rendered.markdown, /^- Date: 2026-12-31$/m);
  assert.match(rendered.markdown, /^- Time zone: Asia\/Shanghai$/m);
  assert.match(rendered.markdown, /^- Correction due: none$/m);

  assert.deepEqual(headingList(rendered.markdown), REQUIRED_SECTIONS.quarterly);
  assert.deepEqual(headingList(rendered.markdown), [
    'Per-band calibration',
    'Claims resolved in the quarter',
    'Judgement audit',
    'Spine progress',
    'Subscription review',
    'Bias note',
    'Claim record',
    'Expectation comparison',
  ]);

  for (const heading of REQUIRED_SECTIONS.quarterly) {
    assert.match(rendered.html, new RegExp(`<h2>${escapeRegExp(heading)}</h2>`));
  }
  assert.match(rendered.html, /<title>Market Desk — Quarterly — 2026-12-31<\/title>/);

  assert.deepEqual(rendered.fileNames, {
    markdown: '2026-12-31-quarterly.md',
    html: '2026-12-31-quarterly.html',
  });
});

test('the renderer renders the content of each quarterly section', () => {
  const rendered = renderArtifact(artifact());
  const bodies = sectionBodies(rendered.markdown);

  assert.equal(bodies.size, REQUIRED_SECTIONS.quarterly.length);
  for (const heading of REQUIRED_SECTIONS.quarterly) {
    assert.ok(bodies.has(heading), `the "${heading}" section has a body`);
  }

  const calibration = bodies.get('Per-band calibration');
  assert.match(calibration, /brier/i, 'the calibration section states the proper scoring rule');
  assert.match(calibration, /below\s*60/i, 'the below-60 band appears');
  assert.match(calibration, /above\s*80/i, 'the above-80 band appears');

  const resolved = bodies.get('Claims resolved in the quarter');
  assert.match(resolved, /claim-1/);
  assert.match(resolved, /claim-2/);
  assert.doesNotMatch(resolved, /claim-outside/, 'a claim settled before the quarter is not listed');
  assert.doesNotMatch(resolved, /claim-draft/, 'a draft claim is not a claim resolved in the quarter');

  assert.match(bodies.get('Judgement audit'), /claim-1/);

  const spine = bodies.get('Spine progress');
  assert.match(spine, /demonstrated/i);
  assert.match(spine, /\b3\b/, 'the open retry on concept 3 is listed');

  const subscription = bodies.get('Subscription review');
  assert.match(subscription, /low tens of US dollars per month/i);
  assert.match(subscription, /R-031/);

  assert.match(bodies.get('Bias note'), /sample is too small/i);
  assert.match(bodies.get('Claim record'), /self[- ]?select/i);

  const comparison = bodies.get('Expectation comparison');
  assert.match(comparison, /informed/i);
  assert.match(comparison, /system/i);
  assert.match(comparison, /3\.1 per cent/);

  assert.match(rendered.html, /low tens of US dollars per month/i);
  assert.match(rendered.html, /claim-1/);
  assert.match(rendered.html, /sample is too small/i);
});

test('the rendered quarterly HTML is self-contained', () => {
  const { html } = renderArtifact(artifact());

  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<style[\s>]/i, 'CSS is inline');
  assert.doesNotMatch(html, /<link\b/i, 'no external stylesheet or preload');
  assert.doesNotMatch(html, /<script\b/i, 'no script-dependent content');
  assert.doesNotMatch(html, /@import/i, 'no CSS import');
  assert.doesNotMatch(html, /url\(\s*["']?https?:/i, 'no remote CSS asset');
  assert.doesNotMatch(html, /<img\b[^>]*\bsrc\s*=\s*["']https?:/i, 'no remote image');
});

test('the rendered quarterly artifact passes the shared static gate', () => {
  const rendered = renderArtifact(artifact());
  const result = runGate(rendered.markdown);

  assert.equal(
    result.status,
    0,
    `the quarterly artifact must pass the shared gate\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
  );
  assert.match(result.stdout, /OK /);
});

test('a due correction is carried into the quarterly artifact and the gate still accepts it', () => {
  const rendered = renderArtifact(artifact({ corrections: [CORRECTION] }));

  assert.match(rendered.markdown, /^- Correction due: 2026-12-31$/m);
  assert.deepEqual(headingList(rendered.markdown), [
    ...REQUIRED_SECTIONS.quarterly,
    'Corrections',
  ]);
  assert.match(rendered.markdown, new RegExp(escapeRegExp(CORRECTION)));
  assert.match(rendered.html, /<h2>Corrections<\/h2>/);
  assert.match(rendered.html, new RegExp(escapeRegExp(CORRECTION)));

  const result = runGate(rendered.markdown);
  assert.equal(
    result.status,
    0,
    `the quarterly artifact with a due correction must pass the shared gate\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
  );
  assert.match(result.stdout, /OK /);
});

test('the shared static gate accepts a conforming quarterly artifact', () => {
  const result = runGate(conformingQuarterlyMarkdown());

  assert.equal(
    result.status,
    0,
    `the gate must know the quarterly cadence\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
  );
  assert.match(result.stdout, /OK /);
});

test('the shared static gate enforces the quarterly required sections', () => {
  const result = runGate(conformingQuarterlyMarkdown({ renameBiasNote: true }));

  assert.equal(
    result.status,
    1,
    `a quarterly artifact that renames a required section must fail\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
  );
  assert.match(result.stdout, /required-section-missing \(Bias note\)/);
});

test('the quarterly content carries the A.5 recorded time through expectationComparison', () => {
  const comparison = buildQuarterlyArtifact(quarterlyInput()).sections['Expectation comparison'];
  const entries = comparison.entries;

  assert.equal(entries.length, 2);
  assert.deepEqual(
    entries.map((entry) => entry.recordedAt),
    ['2026-10-28T14:30:00+08:00', '2026-11-04T18:15:00+08:00'],
    'each entry keeps the recorded time of its input expectation record (A.5, FR-8)',
  );
  for (const entry of entries) {
    assert.match(entry.recordedAt, ISO_8601_DATE_TIME);
    assert.ok(
      Date.parse(entry.recordedAt) < Date.parse(entry.asOf),
      'the recorded time precedes the event the expectation concerns (A.5)',
    );
  }
});

test('the quarterly expectation lines carry the ISO-8601 recorded time from the input record', () => {
  const rendered = renderArtifact(artifact());
  const lines = expectationLines(rendered.markdown);

  assert.equal(lines.length, 2, 'both A.5 entries are rendered');

  assert.deepEqual(
    lines.map(recordedValue),
    ['2026-10-28T14:30:00+08:00', '2026-11-04T18:15:00+08:00'],
    'the rendered recorded time is the value carried through from the input record',
  );
  for (const [index, line] of lines.entries()) {
    assert.match(
      recordedValue(line),
      ISO_8601_DATE_TIME,
      `entry ${index + 1} carries a real ISO-8601 recorded time, not a placeholder`,
    );
    assert.match(line, /holder:/);
    assert.match(line, /basis:/);
    assert.match(line, /as of:/);
    assert.doesNotMatch(line, /not recorded/i);
  }
  assert.doesNotMatch(
    rendered.markdown,
    /not recorded in the quarterly content/i,
    'the previous placeholder is gone from the quarterly Markdown',
  );
  assert.match(rendered.html, /2026-10-28T14:30:00\+08:00/);
  assert.match(rendered.html, /2026-11-04T18:15:00\+08:00/);
});

test('the gate rejects a quarterly expectation line without a real ISO-8601 recorded time', () => {
  const baseline = renderArtifact(artifact()).markdown;
  const baselineResult = runGate(baseline);
  assert.equal(
    baselineResult.status,
    0,
    `the unmutated quarterly artifact passes the gate\nSTDOUT:\n${baselineResult.stdout}\nSTDERR:\n${baselineResult.stderr}`,
  );

  const cases = [
    {
      name: 'a missing recorded field',
      mutate: dropRecordedValue,
      token: /unlabelled-expectation/,
    },
    {
      name: 'the literal "not recorded"',
      mutate: (markdown) => setRecordedValue(markdown, 'not recorded'),
      token: /expectation-recorded-[\w-]+/,
    },
    {
      name: 'the previous "not recorded in the quarterly content" placeholder',
      mutate: (markdown) => setRecordedValue(markdown, 'not recorded in the quarterly content'),
      token: /expectation-recorded-[\w-]+/,
    },
    {
      name: 'an empty (em-dash) value',
      mutate: (markdown) => setRecordedValue(markdown, '—'),
      token: /expectation-recorded-[\w-]+/,
    },
    {
      name: 'a non-ISO prose value',
      mutate: (markdown) => setRecordedValue(markdown, 'last Tuesday'),
      token: /expectation-recorded-[\w-]+/,
    },
  ];

  for (const { name, mutate, token } of cases) {
    const result = runGate(mutate(baseline));
    assert.equal(
      result.status,
      1,
      `${name} must be rejected for a quarterly expectation\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
    );
    assert.match(result.stdout, /^FAIL /m, `${name}: the gate reports a failure`);
    assert.match(result.stdout, token, `${name}: the recorded-time rule is named`);
  }
});

test('the recorded-time rule is quarterly-scoped: the daily, monthly and yearly artifacts are unchanged', () => {
  for (const name of ['sample-daily.md', 'sample-monthly.md', 'sample-yearly.md']) {
    const sample = fs.readFileSync(new URL(`../examples/${name}`, import.meta.url), 'utf8');
    const result = runGate(sample, name);
    assert.equal(
      result.status,
      0,
      `${name} must keep passing\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
    );
  }

  const monthly = fs.readFileSync(
    new URL('../examples/sample-monthly.md', import.meta.url),
    'utf8',
  );
  const nonIso = monthly.replace(
    'recorded: 2026-11-30T20:00:00+08:00',
    'recorded: 2026-11-30 20:00 (Asia/Shanghai)',
  );
  assert.notEqual(nonIso, monthly, 'the monthly fixture line under test exists');
  const result = runGate(nonIso, 'sample-monthly.md');
  assert.equal(
    result.status,
    0,
    `a non-quarterly display-form recorded time keeps passing\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
  );
});

test('the shipped quarterly sample records a real ISO-8601 time on every A.5 expectation line', () => {
  const file = fileURLToPath(new URL('../examples/sample-quarterly.md', import.meta.url));
  assert.ok(fs.existsSync(file), 'examples/sample-quarterly.md must exist');
  const sample = fs.readFileSync(file, 'utf8');
  const lines = expectationLines(sample);

  assert.equal(lines.length, 2, 'the sample states both A.5 expectations');
  for (const [index, line] of lines.entries()) {
    assert.match(
      recordedValue(line),
      ISO_8601_DATE_TIME,
      `sample entry ${index + 1} records a real ISO-8601 time`,
    );
    assert.doesNotMatch(line, /not recorded/i);
  }

  const result = runGate(sample);
  assert.equal(
    result.status,
    0,
    `examples/sample-quarterly.md must pass the gate\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
  );
});


test('a not-compared expectation says so and does not carry placeholder fields (B-15)', () => {
  const content = buildQuarterlyArtifact({
    quarter: { start: '2026-10-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    expectations: [
      {
        holder: 'informed',
        basis: 'published consensus forecast',
        asOf: '2026-11-01T09:00:00+08:00',
        recordedAt: null,
        expected: null,
        outcome: null,
      },
    ],
  });
  const rendered = renderArtifact({
    ...content,
    date: '2026-12-31',
    timeZone: 'Asia/Shanghai',
    generatedAt: '2026-12-31T09:00:00+08:00',
    corrections: [],
  });
  const line = rendered.markdown
    .split('\n')
    .find((candidate) => /Informed expectation/i.test(candidate));
  assert.ok(line, 'the expectation line renders');
  assert.match(line, /not compared/i, 'an expectation with no outcome is stated as not compared');
  assert.doesNotMatch(line, /matched:\s*no/i, 'it does not assert a match result');
  assert.doesNotMatch(
    line,
    /holder:\s*—|basis:\s*—|as of:\s*—|recorded:\s*—/i,
    'the line carries no placeholder required fields',
  );
  assert.equal(runGate(rendered.markdown).status, 0, 'the artifact still passes the shared gate');
});


test('the quarterly compared count excludes not-compared entries (C-10)', () => {
  const content = buildQuarterlyArtifact({
    quarter: { start: '2026-10-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    expectations: [
      {
        holder: 'informed',
        basis: 'published consensus forecast',
        asOf: '2026-11-01T09:00:00+08:00',
        recordedAt: '2026-10-28T14:30:00+08:00',
        expected: '3.0 per cent',
        outcome: '3.1 per cent',
      },
      {
        holder: 'informed',
        basis: 'published consensus forecast',
        asOf: '2026-11-05T09:00:00+08:00',
        recordedAt: '2026-11-04T18:15:00+08:00',
        expected: null,
        outcome: null,
      },
    ],
  });
  const rendered = renderArtifact({
    ...content,
    date: '2026-12-31',
    timeZone: 'Asia/Shanghai',
    generatedAt: '2026-12-31T09:00:00+08:00',
    corrections: [],
  });

  assert.match(rendered.markdown, /Entries compared: 1\b/, 'only the compared entry is counted');
  assert.doesNotMatch(rendered.markdown, /Entries compared: 2\b/);
  assert.match(rendered.markdown, /Not compared/i, 'the not-compared entry is stated');
});
