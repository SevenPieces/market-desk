/**
 * inc2 / T-10 (run-level; design FR-11, FR-28, FR-30, FR-31, FR-40, FR-6,
 * FR-8, NFR-5, S-1..S-3) — durable contract for the shared static validator
 * CLI `scripts/check-artifact.mjs`.
 *
 * CONTRACT
 *   `node scripts/check-artifact.mjs --check <file...>` reads each Markdown
 *   artifact, applies the static artifact contract below, prints one line per
 *   file (`OK <path>` or `FAIL <path>: <rule>[...]`) and exits 0 when every
 *   file conforms and 1 when any file fails. A usage error is a refusal
 *   (exit 2), never a pass.
 *
 *   The daily artifact form the validator enforces:
 *   1. Header lines: `- Cadence: daily`, `- Date: YYYY-MM-DD`,
 *      `- Time zone: Asia/Shanghai`, `- Correction due: none|<date>`.
 *   2. The required section headings of the cadence are present exactly once
 *      and not renamed. For daily they are exactly:
 *        Market summary; Selected items; Due retries and rehearsal prompts;
 *        Claims settled since the previous run; Claim invitation.
 *      A `Corrections` section is also required, non-empty, whenever
 *      `- Correction due:` is not `none`.
 *   3. Every figures table row that carries a numeric Value (and whose Status
 *      is not `unavailable`) fills its Source, Published and As of cells. A
 *      numeric value with an empty or em-dash attribution cell is a bare
 *      figure.
 *   4. No recommendation or imperative action phrase: `recommend`,
 *      `recommendation`, `buy`, `sell`, `go long`, `go short`, `you should`,
 *      `increase your position`, `reduce your position`.
 *   5. Every line containing `expect` carries one of the four expectation
 *      labels (Fact, Informed expectation, System expectation, Reader
 *      expectation) and the fields `holder:`, `basis:`, `as of:` and
 *      `recorded:`.
 *   6. Every blank-line-delimited block containing `unconfirmed`,
 *      `developing` or `reportedly` carries a label (`Unconfirmed` or
 *      `Developing`), an `http(s)://` source link, and no settled-fact
 *      phrasing (`has been confirmed`, `is confirmed`, `confirmed that`,
 *      `settled fact`, `settled that`).
 *   7. A quiet day (`Cleared the bar: 0` or `no item cleared the bar`) carries
 *      no lowered-bar phrase (`bar was lowered`, `lowered the bar`,
 *      `threshold was lowered`) and no carried-forward item
 *      (`Carried forward`, `carried over`, `carry-forward`).
 *
 * The CLI does not exist yet, so this file is RED (missing file).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { tapeMarkdownRows, TAPE_MARKDOWN_HEADER } from './helpers/tape-fixture.mjs';
import { renderArtifact } from '../scripts/lib/render.mjs';
import { tapeSummaryRows } from './helpers/tape-fixture.mjs';

const CLI_PATH = fileURLToPath(new URL('../scripts/check-artifact.mjs', import.meta.url));

const DATE = '2026-12-09';

function dailySample({ correctionDue = false } = {}) {
  return `# Market Desk — Daily — ${DATE}

- Cadence: daily
- Date: ${DATE}
- Time zone: Asia/Shanghai
- Generated: ${DATE} 20:00 (Asia/Shanghai)
- Correction due: ${correctionDue ? DATE : 'none'}

Decision support only, not advice. Uncertainty is stated; conflicting reports are shown side by side.

## Market summary

Cleared the bar: 6.

${TAPE_MARKDOWN_HEADER}
${'|---'.repeat(10)}|
${tapeMarkdownRows({
  date: DATE,
  overrides: {
    'S&P 500': { status: 'open', value: 5123.45, publishedDisplay: `${DATE} 15:00`, asOfDisplay: `${DATE} 15:00` },
    'Nikkei 225': {
      status: 'closed',
      value: 39100.50,
      publishedDisplay: `${DATE} 14:00`,
      asOfDisplay: `${DATE} 15:00`,
    },
    copper: { status: 'unavailable', value: '—', source: '—', publishedDisplay: '—', asOfDisplay: '—' },
  },
}).join('\n')}

## Selected items

The daily artifact is not trimmed to meet a reading-time target.

### 1. Example headline — New

- Domain: Global markets
- Mark: New
- Source: Example Wire — https://example.com/a
- Published: ${DATE} 14:00 (Asia/Shanghai)
- As of: ${DATE} 14:30 (Asia/Shanghai)
- What changed: The index rose.
- Channel: Asset prices.
- Reacting actors: Investors.
- Affected: Exporters and importers.
- Context (derived): S&P 500 5123.45; 60-day range 100–300, position 25% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).
- Explanation: withheld until attempted

| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |
|---|---|---|---|---|
| S&P 500 | 5123.45 | Example Market Data | ${DATE} 15:00 | ${DATE} 15:00 |

### 2. Follow-up headline — Follow-up to item 1

- Domain: Corporate and earnings
- Mark: Follow-up
- Follows up: item 1
- Source: Example Wire — https://example.com/b
- Published: ${DATE} 15:00 (Asia/Shanghai)
- As of: ${DATE} 15:00 (Asia/Shanghai)
- What changed: Earnings guidance rose.
- Channel: Earnings and valuation.
- Reacting actors: Analysts.
- Affected: Shareholders.
- Context (derived): EPS guidance 4.2; 60-day range 2–6, position 50% — Example Wire, as of 2026-12-09 15:00 (published 2026-12-09 15:00).
- Explanation: withheld until attempted

### 3. Developing: Example merger — New

- Domain: Corporate and earnings
- Mark: New
- Status: Developing
- Source: Example Wire — https://example.com/c
- Published: ${DATE} 16:00 (Asia/Shanghai)
- As of: ${DATE} 16:00 (Asia/Shanghai)
- What changed: The companies are reportedly in talks.
- Channel: Earnings and valuation.
- Reacting actors: Investors.
- Affected: Shareholders.
- Context (derived): S&P 500 5123.45; last changed 2026-11-07 — Example Wire, as of 2026-12-09 16:00 (published 2026-12-09 16:00).
- Explanation: withheld until attempted

- Informed expectation — holder: informed observers; basis: published consensus; as of: ${DATE} 12:00 (Asia/Shanghai); recorded: ${DATE} 09:00 (Asia/Shanghai); expected: the policy rate is unchanged; scored: no.
- System expectation — holder: the system; basis: recorded observations; as of: ${DATE} 12:00 (Asia/Shanghai); recorded: ${DATE} 09:00 (Asia/Shanghai); expected: the policy rate is unchanged; scored: no.

## Due retries and rehearsal prompts

- Retry: policy rates and money, due ${DATE}.
- Rehearsal: none due.

## Claims settled since the previous run

- Claim: example claim, settled, lesson recorded.

## Claim invitation

The reader may record about one or two claims this week, chosen by the reader; the system does not press for more.
${correctionDue ? `\n## Corrections\n\n- Correction: an earlier figure was wrong; corrected figure is 5123.45.\n` : ''}`;
}

function runCheck(markdown) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-check-'));
  const file = path.join(dir, 'artifact.md');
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

function assertAccepted(result, label) {
  assert.equal(
    result.status,
    0,
    `${label}: expected exit 0, got ${result.status}\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
  );
  assert.match(result.stdout, /OK/);
}

function assertRejected(result, label) {
  assert.equal(
    result.status,
    1,
    `${label}: expected exit 1, got ${result.status}\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
  );
  assert.match(result.stdout, /FAIL/);
}

test('the shared static validator CLI exists', () => {
  assert.ok(fs.existsSync(CLI_PATH), 'scripts/check-artifact.mjs must exist');
});

test('the validator accepts a conforming daily sample', () => {
  assertAccepted(runCheck(dailySample()), 'conforming daily');
});

test('the validator accepts a conforming daily sample with a due correction', () => {
  assertAccepted(runCheck(dailySample({ correctionDue: true })), 'conforming daily with correction');
});

test('the validator accepts a daily artifact carrying a Retry filter line in the due retries section (H2)', () => {
  const withNote = dailySample().replace(
    '- Rehearsal: none due.',
    '- Rehearsal: none due.\n\nRetry filter: 2 queued retry record(s) for unadmitted concepts are not due (FR-17: a retry exists only for an admitted concept; FR-20 prior-knowledge retries are exempt)',
  );
  assert.ok(withNote.includes('Retry filter:'), 'the sample carries the filter line');
  assertAccepted(runCheck(withNote), 'daily with a Retry filter note');
});

test('the validator rejects a bare figure', () => {
  const bare = dailySample().replace(
    /^\| S&P 500 \| open \| 5123\.45 \|.*$/m,
    '| S&P 500 | open | 5123.45 | — | — | — | — | — | — |',
  );
  assertRejected(runCheck(bare), 'bare figure');
});

test('the validator rejects an omitted required section', () => {
  const omitted = dailySample().replace(/## Claim invitation[\s\S]*$/, '');
  assertRejected(runCheck(omitted), 'omitted Claim invitation');
});

test('the validator rejects a renamed required section', () => {
  const renamed = dailySample().replace('## Claim invitation', '## Invitation to claim');
  assertRejected(runCheck(renamed), 'renamed Claim invitation');
});

test('the validator rejects a recommendation or imperative action phrase', () => {
  const recommending = `${dailySample()}\nRecommendation: buy the index now.\n`;
  assertRejected(runCheck(recommending), 'recommendation phrase');
});

test('the validator rejects an unlabelled expectation', () => {
  // B-2: a direct expectation statement (an "expect(s/ed)" construction or a
  // label-only "System expectation:" line) is an unlabelled expectation; only
  // incidental prose such as "unexpected"/"expectations" passes. This is a
  // recorded precision/recall heuristic, not a complete FR-8 enforcement.
  assertRejected(
    runCheck(`${dailySample()}\nInvestors expect a rate cut next week.\n`),
    'a direct expectation statement fails',
  );
  assertRejected(
    runCheck(`${dailySample()}\nThe desk forecasts a rate cut next week.\n`),
    'an unlabelled desk forecast fails',
  );
  assertAccepted(
    runCheck(
      `${dailySample()}\n- System expectation — holder: the system; basis: recorded observations; as of: 2026-12-09 12:00 (Asia/Shanghai); recorded: 2026-12-09 09:00 (Asia/Shanghai); expected: the policy rate is unchanged; scored: no.\n`,
    ),
    'a labelled expectation line passes',
  );
});

test('the validator rejects an unlabelled unconfirmed report', () => {
  const unlabelled = `${dailySample()}\nReportedly, the merger will close tomorrow.\n`;
  assertRejected(runCheck(unlabelled), 'unlabelled unconfirmed report');
});

test('the validator rejects a quiet day with a lowered bar', () => {
  const quiet = `${dailySample().replace('Cleared the bar: 6.', 'Cleared the bar: 0.')}\nThe bar was lowered to include a small move.\n`;
  assertRejected(runCheck(quiet), 'quiet day with lowered bar');
});

test('the validator rejects a quiet day with a carried-forward item', () => {
  const quiet = `${dailySample().replace('Cleared the bar: 6.', 'Cleared the bar: 0.')}\n- Carried forward: 2 items from the previous run.\n`;
  assertRejected(runCheck(quiet), 'quiet day with carried-forward item');
});

test('the validator rejects a missing corrections section when a correction is due', () => {
  const missing = dailySample({ correctionDue: true }).replace(/## Corrections[\s\S]*$/, '');
  assertRejected(runCheck(missing), 'missing corrections section');
});


test('the validator rejects an extra top-level heading an item could forge (H-11)', () => {
  const forged = `${dailySample()}\n## Forged section\n\nForged body.\n`;
  const result = runCheck(forged);
  assertRejected(result, 'an extra top-level heading');
  assert.match(result.stdout, /unexpected-section/, 'the problem names the unexpected section');
});

test('the six shipped example artifacts still pass the validator', () => {
  const examplesDir = fileURLToPath(new URL('../examples/', import.meta.url));
  const files = [
    'sample-bilingual.md',
    'sample-daily.md',
    'sample-monthly.md',
    'sample-quarterly.md',
    'sample-weekly.md',
    'sample-yearly.md',
  ].map((name) => path.join(examplesDir, name));
  const result = spawnSync(process.execPath, [CLI_PATH, '--check', ...files], {
    encoding: 'utf8',
  });
  assert.equal(
    result.status,
    0,
    `the shipped examples must pass: ${result.stdout}${result.stderr}`,
  );
  assert.equal((result.stdout.match(/^OK /gm) ?? []).length, 6);
});

test('a sell-off description and a negated carry-forward sentence are not false positives (H-21)', () => {
  const sellOff = `${dailySample()}\nThe session's sell-off was orderly and reversed by the close.\n`;
  assertAccepted(runCheck(sellOff), 'sell-off is a market description, not a recommendation');

  const quiet = `${dailySample().replace('Cleared the bar: 6.', 'Cleared the bar: 0.')}\nNo item was carried forward.\n`;
  assertAccepted(runCheck(quiet), 'a negated carry-forward statement is not a carried item');

  // The true advice and the true carried item still fail.
  assertRejected(
    runCheck(`${dailySample()}\nRecommendation: buy the index now.\n`),
    'a real recommendation still fails',
  );
  assertRejected(
    runCheck(
      `${dailySample().replace('Cleared the bar: 6.', 'Cleared the bar: 0.')}\n- Carried forward: 2 items from the previous run.\n`,
    ),
    'a real carried item still fails',
  );
});

test('an expectation recorded after its as-of time is rejected (H-23)', () => {
  const example = fs.readFileSync(
    fileURLToPath(new URL('../examples/sample-quarterly.md', import.meta.url)),
    'utf8',
  );
  const line = example
    .split('\n')
    .find((candidate) => /recorded:/i.test(candidate) && /as of:/i.test(candidate));
  assert.ok(line, 'the quarterly example carries an expectation with recorded and as-of times');

  const asOf = line.match(/as of:\s*([0-9T:.+\-]+)/)[1];
  const recorded = line.match(/recorded:\s*([0-9T:.+\-]+)/)[1];
  assert.ok(Date.parse(recorded) <= Date.parse(asOf), 'the shipped example records before the event');

  // Before (as shipped) and equal pass.
  assertAccepted(runCheck(example), 'recorded before the event passes');
  const equal = example.replace(line, line.replace(/recorded:\s*[^;]+/, `recorded: ${asOf}`));
  assertAccepted(runCheck(equal), 'recorded equal to the as-of time passes');

  // Recorded after the event is rejected.
  const after = new Date(Date.parse(asOf) + 86_400_000).toISOString();
  const late = example.replace(line, line.replace(/recorded:\s*[^;]+/, `recorded: ${after}`));
  const rejected = runCheck(late);
  assertRejected(rejected, 'recorded after the event');
  assert.match(rejected.stdout, /expectation-recorded-after-event/);
});


test('spaced "sell off" and a post-positive "carried forward: none" are not false positives (NEW-29)', () => {
  assertAccepted(
    runCheck(`${dailySample()}\nStocks sell off into the close.\n`),
    'the spaced verb phrase "sell off" is descriptive',
  );
  assertRejected(
    runCheck(`${dailySample()}\nSell the position now.\n`),
    'an imperative "Sell" still fails',
  );

  const quietBase = dailySample().replace('Cleared the bar: 6.', 'Cleared the bar: 0.');
  assertAccepted(
    runCheck(`${quietBase}\nCarried forward: none.\n`),
    'a post-positive "carried forward: none" is a negation',
  );
  assertRejected(
    runCheck(`${quietBase}\nTwo items were carried forward.\n`),
    'an affirmative carried-forward item still fails',
  );
});


test('the validator rejects a numeric figure table with missing or blank attribution (A-2)', () => {
  const noColumns = `${dailySample()}\n| Instrument | Previous | Current | Change |\n|---|---|---|---|\n| S&P 500 | 98 | 100 | 2 |\n`;
  assertRejected(runCheck(noColumns), 'a numeric comparison table with no attribution columns');

  const blankColumns = `${dailySample()}\n| Instrument | Previous | Current | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|---|\n| S&P 500 | 98 | 100 | 2 | — | — | — |\n`;
  assertRejected(runCheck(blankColumns), 'a numeric comparison table with blank attribution cells');

  const attributed = `${dailySample()}\n| Instrument | Previous | Current | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|---|\n| S&P 500 | 98 | 100 | 2 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |\n`;
  assertAccepted(runCheck(attributed), 'a numeric comparison table with attribution');
});

test('the six shipped example artifacts still pass the attribution gate (A-2)', () => {
  const examplesDir = fileURLToPath(new URL('../examples/', import.meta.url));
  const files = [
    'sample-bilingual.md',
    'sample-daily.md',
    'sample-monthly.md',
    'sample-quarterly.md',
    'sample-weekly.md',
    'sample-yearly.md',
  ].map((name) => path.join(examplesDir, name));
  const result = spawnSync(process.execPath, [CLI_PATH, '--check', ...files], { encoding: 'utf8' });
  assert.equal(result.status, 0, `the updated examples must pass: ${result.stdout}${result.stderr}`);
  assert.equal((result.stdout.match(/^OK /gm) ?? []).length, 6);
});

test('an escaped pipe cannot hide a bare figure from the attribution check (A-3)', () => {
  const header = '| Figure | Value | Unit | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|';
  const bare = `${dailySample()}\n${header}\n| CPI | 2.4 | percent \\| core \\| headline \\| trimmed | — | — | — |\n`;
  const rejected = runCheck(bare);
  assertRejected(rejected, 'an escaped-pipe unit with a bare figure');
  assert.match(rejected.stdout, /bare-figure/, 'the problem names the bare figure');

  const attributed = `${dailySample()}\n${header}\n| CPI | 2.4 | percent \\| core | Example Statistics Office | 2026-12-09 07:00 | 2026-12-09 07:00 |\n`;
  assertAccepted(runCheck(attributed), 'a valid escaped-pipe row with attribution');
});


test('the header Date is read only from the header block and must be a real date (A-11)', () => {
  const withoutHeaderDate = dailySample()
    .split('\n')
    .filter((line) => !line.startsWith('- Date:'))
    .join('\n');
  const smuggled = `${withoutHeaderDate}\n## Claim invitation\n\n- Date: ${DATE}\n`;
  assertRejected(runCheck(smuggled), 'a header Date supplied only from a section body');

  const impossible = dailySample().replace(`- Date: ${DATE}`, '- Date: 2026-13-99');
  assertRejected(runCheck(impossible), 'an impossible header date');
});

test('ordinary recommendation phrasings are refused while a market description passes (A-12)', () => {
  assertRejected(
    runCheck(`${dailySample()}\nInvestors should buy the dip.\n`),
    'recommendation with "should buy"',
  );
  assertRejected(
    runCheck(`${dailySample()}\nIt is a good time to buy stocks.\n`),
    'recommendation with "a good time to buy"',
  );
  assertAccepted(
    runCheck(`${dailySample()}\nStocks sell off into the close.\n`),
    'a descriptive market move',
  );
});

test('an unlabelled forecast and an expectation with no values are refused (A-13)', () => {
  assertRejected(
    runCheck(`${dailySample()}\nThe desk forecasts a 25bp cut.\n`),
    'an unlabelled forecast',
  );
  assertRejected(
    runCheck(
      `${dailySample()}\n- Informed expectation — holder: —; basis: —; as of: —; recorded: —; scored: no.\n`,
    ),
    'an expectation whose fields are all blank',
  );

  const examplesDir = fileURLToPath(new URL('../examples/', import.meta.url));
  const files = [
    'sample-bilingual.md',
    'sample-daily.md',
    'sample-monthly.md',
    'sample-quarterly.md',
    'sample-weekly.md',
    'sample-yearly.md',
  ].map((name) => path.join(examplesDir, name));
  const result = spawnSync(process.execPath, [CLI_PATH, '--check', ...files], { encoding: 'utf8' });
  assert.equal(result.status, 0, `the examples must still pass: ${result.stdout}${result.stderr}`);
});


test('ordinary prose with "unexpected"/"expectations" passes, while a direct expectation statement fails (NEW-35, B-2)', () => {
  assertAccepted(
    runCheck(`${dailySample()}\nAn unexpected rise in jobless claims.\n`),
    'an "unexpected" market description',
  );
  assertAccepted(
    runCheck(`${dailySample()}\nMarket expectations rose.\n`),
    'an "expectations" market description',
  );
  assertRejected(
    runCheck(`${dailySample()}\nInvestors expect a cut.\n`),
    'a direct expectation statement (B-2 supersedes the earlier prose reading)',
  );

  assertRejected(
    runCheck(`${dailySample()}\nThe desk forecasts a cut.\n`),
    'an unlabelled desk forecast',
  );
  assertAccepted(
    runCheck(
      `${dailySample()}\n- System expectation — holder: the system; basis: recorded observations; as of: 2026-12-09 12:00 (Asia/Shanghai); recorded: 2026-12-09 09:00 (Asia/Shanghai); expected: the policy rate is unchanged; scored: no.\n`,
    ),
    'a labelled expectation line',
  );
});

test('placeholder holders are unlabelled expectations (NEW-36)', () => {
  const line = (holder) =>
    `- Informed expectation — holder: ${holder}; basis: published consensus; as of: 2026-12-09 12:00 (Asia/Shanghai); recorded: 2026-12-09 09:00 (Asia/Shanghai); expected: the policy rate is unchanged; scored: no.`;

  for (const holder of ['none', 'n/a', 'unknown', 'TBD', '—']) {
    assertRejected(
      runCheck(`${dailySample()}\n${line(holder)}\n`),
      `the placeholder holder "${holder}"`,
    );
  }
  assertAccepted(
    runCheck(`${dailySample()}\n${line('informed observers')}\n`),
    'a real holder',
  );
});

test('a table whose header, separator and rows disagree on column count is rejected (fixture consistency)', () => {
  const rowMismatch = `${dailySample()}\n| Word | Note | Extra |\n|---|---|---|\n| alpha | beta | gamma | delta |\n`;
  assertRejected(runCheck(rowMismatch), 'a data row with more cells than the header');

  const separatorMismatch = `${dailySample()}\n| Word | Note | Extra |\n|---|---|\n| alpha | beta | gamma |\n`;
  assertRejected(runCheck(separatorMismatch), 'a separator with fewer cells than the header');

  const examplesDir = fileURLToPath(new URL('../examples/', import.meta.url));
  const files = [
    'sample-bilingual.md',
    'sample-daily.md',
    'sample-monthly.md',
    'sample-quarterly.md',
    'sample-weekly.md',
    'sample-yearly.md',
  ].map((name) => path.join(examplesDir, name));
  const result = spawnSync(process.execPath, [CLI_PATH, '--check', ...files], { encoding: 'utf8' });
  assert.equal(result.status, 0, `the six examples must pass the column check: ${result.stdout}${result.stderr}`);
});


test('direct expectation statements are unlabelled expectations (B-2)', () => {
  for (const statement of [
    'The system expects a 25bp cut in March.',
    'The reader expects a cut in March.',
    'Inflation is expected to fall to 2 percent.',
    'Investors expect a rate cut next week.',
    'System expectation: 25bp cut in March.',
  ]) {
    assertRejected(runCheck(`${dailySample()}\n${statement}\n`), `unlabelled expectation: ${statement}`);
  }

  assertAccepted(
    runCheck(`${dailySample()}\nAn unexpected rise in jobless claims.\n`),
    'incidental "unexpected" prose still passes',
  );
  assertAccepted(
    runCheck(`${dailySample()}\nMarket expectations rose.\n`),
    'incidental "expectations" prose still passes',
  );
  assertAccepted(
    runCheck(
      `${dailySample()}\n- System expectation — holder: the system; basis: recorded observations; as of: 2026-12-09 12:00 (Asia/Shanghai); recorded: 2026-12-09 09:00 (Asia/Shanghai); expected: the policy rate is unchanged; scored: no.\n`,
    ),
    'a labelled expectation line passes',
  );
});

test('a numeric figure table with unrecognised headers is attribution-checked (B-5)', () => {
  const measureTable = `${dailySample()}\n| Measure | Latest |\n|---|---|\n| CPI | 2.4 |\n`;
  assertRejected(runCheck(measureTable), 'a numeric Measure/Latest table without attribution');
});

test('the daily structure check covers removals, renames, item headings and carry phrasings (B-6)', () => {
  const sample = dailySample();

  const noMarketTable = sample
    .split('\n')
    .filter((line) => !line.trim().startsWith('|'))
    .join('\n');
  assertRejected(runCheck(noMarketTable), 'a daily with no market-summary tape table');

  assertRejected(
    runCheck(sample.replace('| Instrument | Status |', '| Asset | Status |')),
    'a renamed tape header',
  );

  assertRejected(
    runCheck(sample.replace(/^### \d+\./gm, '### Item')),
    'item headings that are not the numeric item form',
  );

  assertRejected(
    runCheck(`${sample}\nThe carry queue holds 7 items, deferred beyond the cap.\n`),
    'a carry queue above the cap phrased without the shipped sentence',
  );

  assertAccepted(runCheck(sample), 'the valid daily sample still passes');

  const supplementary = `${sample}\n| Instrument | Status |\n|---|---|\n| S&P 500 | open |\n`;
  assertAccepted(
    runCheck(supplementary),
    'a supplementary Instrument/Status table does not break the tape check',
  );
});

test('common recommendation phrasings are refused while a market description passes (B-11)', () => {
  for (const statement of [
    'One should consider buying the dip.',
    'The prudent move is to buy stocks.',
    'It makes sense to sell your holdings here.',
  ]) {
    assertRejected(runCheck(`${dailySample()}\n${statement}\n`), `advice phrasing: ${statement}`);
  }
  assertAccepted(
    runCheck(`${dailySample()}\nStocks sell off into the close.\n`),
    'a descriptive market move still passes',
  );
});

test('placeholder holders include not-recorded forms and entities (B-12)', () => {
  const line = (holder) =>
    `- Informed expectation — holder: ${holder}; basis: published consensus; as of: 2026-12-09 12:00 (Asia/Shanghai); recorded: 2026-12-09 09:00 (Asia/Shanghai); expected: the policy rate is unchanged; scored: no.`;

  for (const holder of ['not recorded', 'no view', 'nil', '&mdash;']) {
    assertRejected(runCheck(`${dailySample()}\n${line(holder)}\n`), `the placeholder holder "${holder}"`);
  }
  assertAccepted(
    runCheck(`${dailySample()}\n${line('informed observers')}\n`),
    'a real holder passes',
  );
});

test('an impossible Correction due date is refused (B-13)', () => {
  const sample = dailySample({ correctionDue: true }).replace(
    `- Correction due: ${DATE}`,
    '- Correction due: 2026-13-99',
  );
  assertRejected(runCheck(sample), 'an impossible Correction due date');
});


test('"not compared" does not exempt an unlabelled expectation, only the renderer line is skipped (C-3)', () => {
  assertRejected(
    runCheck(`${dailySample()}\nThe system expects a 25bp cut; this is not compared to consensus.\n`),
    'an expectation statement mentioning "not compared"',
  );
  assertRejected(
    runCheck(`${dailySample()}\nSystem expectation: 25bp cut, not compared.\n`),
    'a label-only expectation mentioning "not compared"',
  );
  assertRejected(
    runCheck(
      `${dailySample()}\n- Informed expectation — holder: —; basis: —; as of: —; recorded: —; not compared.\n`,
    ),
    'a placeholder expectation with "not compared" appended',
  );
  assertAccepted(
    runCheck(
      `${dailySample()}\n- Not compared — Reader expectation: no recorded outcome or complete attribution, so no match is stated.\n`,
    ),
    'the exact renderer not-compared line is skipped',
  );
});

test('natural expectation statements outside the subject allowlist are refused (C-4)', () => {
  for (const statement of [
    'Economists expect a 25bp cut in March.',
    'The market expects a cut in March.',
    'Consensus expects a cut in March.',
    'A cut is expected by the system.',
  ]) {
    assertRejected(runCheck(`${dailySample()}\n${statement}\n`), `unlabelled expectation: ${statement}`);
  }
});

test('an out-of-range numeric entity in an expectation field fails closed (C-5)', () => {
  const line = `- Informed expectation — holder: &#1114112;; basis: published consensus; as of: 2026-12-09 12:00 (Asia/Shanghai); recorded: 2026-12-09 09:00 (Asia/Shanghai); scored: no.`;
  const result = runCheck(`${dailySample()}\n${line}\n`);
  assert.equal(result.status, 1, 'the invalid reference is a gate failure');
  assert.match(result.stdout, /FAIL/, 'the gate prints a FAIL line instead of crashing');
});

test('descriptive "add to positions" passes while natural suggestions are refused (C-6)', () => {
  assertAccepted(
    runCheck(`${dailySample()}\nHedge funds add to positions in tech.\n`),
    'descriptive position flows',
  );
  for (const statement of [
    'Consider buying the dip.',
    'It would be wise to sell.',
    'The prudent move would be to buy.',
  ]) {
    assertRejected(runCheck(`${dailySample()}\n${statement}\n`), `advice phrasing: ${statement}`);
  }
});

test('figure-table detection covers Metric headers and does not over-reject derived tables (C-8)', () => {
  const metric = `${dailySample()}\n| Metric | Latest |\n|---|---|\n| CPI | 2.4 |\n`;
  assertRejected(runCheck(metric), 'a numeric Metric/Latest figure table without attribution');

  const derived = `${dailySample()}\n| Note | Value |\n|---|---|\n| derived statistic | 2.4 |\n`;
  assertAccepted(runCheck(derived), 'a derived-statistics table is not over-rejected');
});

test('an all-dash open tape row is refused and a valid tape row passes (C-9)', () => {
  const sample = dailySample();
  const allDash = sample
    .split('\n')
    .map((line) => {
      const cells = line.split('|');
      if (cells.length === 12 && cells[2].trim() === 'open') {
        return `| ${cells[1].trim()} | open | — | — | — | — | — | — | — | — |`;
      }
      return line;
    })
    .join('\n');
  assertRejected(runCheck(allDash), 'an open tape row with no value or attribution');
  assertAccepted(runCheck(sample), 'the valid tape row still passes');
});


test('a derived Statistic/Value table is not flagged while a quoted Figure/Value table still is (D-2)', () => {
  const derived = `${dailySample()}\n| Statistic | Value |\n|---|---|\n| Brier | 0.12 |\n`;
  assertAccepted(runCheck(derived), 'a derived Brier statistic table');

  const quoted = `${dailySample()}\n| Figure | Value |\n|---|---|\n| CPI | 2.4 |\n`;
  assertRejected(runCheck(quoted), 'a quoted figure table without attribution');
});

test('an unavailable tape row may not carry a value or attribution (D-3)', () => {
  const sample = dailySample();
  const withValue = sample.replace(
    '| copper | unavailable | — | — | — | — | — | — | — | — |',
    '| copper | unavailable | 4.2 | — | — | — | — | Example | 2026-12-09 15:00 | 2026-12-09 15:00 |',
  );
  assert.notEqual(withValue, sample, 'the fixture replaced the unavailable row');
  assertRejected(runCheck(withValue), 'an unavailable row with a value and attribution');
  assertAccepted(runCheck(sample), 'a proper unavailable row still passes');
});

test('present-progressive expectation statements are unlabelled expectations (D-4)', () => {
  for (const statement of [
    'Economists are expecting a 25bp cut in March.',
    'Analysts are predicting a cut.',
    'The market is expecting a cut.',
  ]) {
    assertRejected(runCheck(`${dailySample()}\n${statement}\n`), `unlabelled expectation: ${statement}`);
  }
  assertAccepted(
    runCheck(
      `${dailySample()}\n- System expectation — holder: the system; basis: recorded observations; as of: 2026-12-09 12:00 (Asia/Shanghai); recorded: 2026-12-09 09:00 (Asia/Shanghai); expected: 25bp cut; scored: no.\n`,
    ),
    'a labelled expectation passes',
  );
});

test('non-financial "add" phrases pass while a natural suggestion is refused (D-5)', () => {
  assertAccepted(
    runCheck(`${dailySample()}\nConsider adding a source to the earlier item.\n`),
    'non-financial "consider adding"',
  );
  assertAccepted(
    runCheck(`${dailySample()}\nIt makes sense to add a caveat.\n`),
    'non-financial "makes sense to add"',
  );
  assertRejected(
    runCheck(`${dailySample()}\nIt may be worth buying the dip.\n`),
    'a natural buying suggestion',
  );
  assertAccepted(
    runCheck(`${dailySample()}\nHedge funds add to positions in tech.\n`),
    'descriptive fund flows',
  );
});

test('an expectation whose expected value is a placeholder is refused (D-6)', () => {
  const line = (expected) =>
    `- System expectation — holder: the system; basis: recorded observations; as of: 2026-12-09 12:00 (Asia/Shanghai); recorded: 2026-12-09 09:00 (Asia/Shanghai); expected: ${expected}; scored: no.`;
  assertRejected(runCheck(`${dailySample()}\n${line('—')}\n`), 'an expectation with expected: —');
  assertAccepted(
    runCheck(`${dailySample()}\n${line('a 25bp cut in March')}\n`),
    'an expectation with a real expected value',
  );
});


test('financial "add" advice fails while non-financial "consider buying" passes (E-1)', () => {
  for (const statement of [
    'It makes sense to add to positions.',
    'It may be worth adding to positions.',
    'Consider buying the dip.',
    'Consider adding to your portfolio.',
  ]) {
    assertRejected(runCheck(`${dailySample()}\n${statement}\n`), `advice phrasing: ${statement}`);
  }

  for (const statement of [
    'The company may consider buying a licence.',
    'Consider buying a licence for the platform.',
    'Hedge funds add to positions in tech.',
  ]) {
    assertAccepted(runCheck(`${dailySample()}\n${statement}\n`), `descriptive/non-financial phrasing: ${statement}`);
  }
});

test('quoted Rate/Result Value tables need attribution while derived statistics are exempt (E-3)', () => {
  const rate = `${dailySample()}\n| Rate | Value |\n|---|---|\n| Fed funds target | 4.50 |\n`;
  assertRejected(runCheck(rate), 'a quoted Rate/Value table without attribution');

  const result = `${dailySample()}\n| Result | Value |\n|---|---|\n| CPI print | 3.1 |\n`;
  assertRejected(runCheck(result), 'a quoted Result/Value table without attribution');

  const derived = `${dailySample()}\n| Statistic | Value |\n|---|---|\n| Brier score | 0.12 |\n`;
  assertAccepted(runCheck(derived), 'a genuine derived Brier statistic table');

  const metric = `${dailySample()}\n| Metric | Value |\n|---|---|\n| CPI | 2.4 |\n`;
  assertRejected(runCheck(metric), 'a quoted Metric/Value table without attribution');
});

test('an A.5 expectation line with no expected content is refused (E-4)', () => {
  const metadataOnly =
    '- System expectation — holder: the system; basis: recorded observations; as of: 2026-12-09 12:00 (Asia/Shanghai); recorded: 2026-12-09 09:00 (Asia/Shanghai); scored: no.';
  assertRejected(runCheck(`${dailySample()}\n${metadataOnly}\n`), 'an A.5 line with no expected content');

  const withExpected =
    '- System expectation — holder: the system; basis: recorded observations; as of: 2026-12-09 12:00 (Asia/Shanghai); recorded: 2026-12-09 09:00 (Asia/Shanghai); expected: a 25bp cut in March; scored: no.';
  assertAccepted(runCheck(`${dailySample()}\n${withExpected}\n`), 'an A.5 line with a real expected value');
});


test('non-financial "makes sense to buy/sell" and "worth selling" pass while financial ones fail (F-2)', () => {
  for (const statement of [
    'It makes sense to buy a licence.',
    'It makes sense to sell the division.',
    'It may be worth selling the old equipment.',
  ]) {
    assertAccepted(runCheck(`${dailySample()}\n${statement}\n`), `non-financial phrasing: ${statement}`);
  }

  for (const statement of [
    'It makes sense to buy stocks.',
    'It may be worth selling holdings.',
    'It makes sense to add to positions.',
  ]) {
    assertRejected(runCheck(`${dailySample()}\n${statement}\n`), `financial advice phrasing: ${statement}`);
  }
});

test('derived Statistic/Value tables with Log loss or Accuracy pass; a quoted market one fails (F-3)', () => {
  const logLoss = `${dailySample()}\n| Statistic | Value |\n|---|---|\n| Log loss | 0.34 |\n`;
  assertAccepted(runCheck(logLoss), 'a derived Log loss statistic table');

  const accuracy = `${dailySample()}\n| Statistic | Value |\n|---|---|\n| Accuracy | 0.78 |\n`;
  assertAccepted(runCheck(accuracy), 'a derived Accuracy statistic table');

  const brier = `${dailySample()}\n| Statistic | Value |\n|---|---|\n| Brier score | 0.12 |\n`;
  assertAccepted(runCheck(brier), 'a derived Brier score table');

  const quoted = `${dailySample()}\n| Statistic | Value |\n|---|---|\n| S&P 500 | 5123.45 |\n`;
  assertRejected(runCheck(quoted), 'a quoted market statistic without attribution');
});


test('company/adjective financial objects are advice while corporate divisions and licence objects pass (G-1)', () => {
  for (const statement of [
    'It makes sense to buy Apple shares.',
    'Consider buying tech stocks.',
    'It makes sense to add to positions.',
  ]) {
    assertRejected(runCheck(`${dailySample()}\n${statement}\n`), `financial advice phrasing: ${statement}`);
  }

  for (const statement of [
    'It makes sense to buy the oil division.',
    'It makes sense to sell the position.',
    'It makes sense to buy a licence.',
    'Hedge funds add to positions in tech.',
  ]) {
    assertAccepted(runCheck(`${dailySample()}\n${statement}\n`), `corporate/descriptive phrasing: ${statement}`);
  }
});

test('derived Sharpe/Volatility and Result/Value tables pass while quoted market tables fail (G-3)', () => {
  const sharpe = `${dailySample()}\n| Statistic | Value |\n|---|---|\n| Sharpe ratio | 0.82 |\n`;
  assertAccepted(runCheck(sharpe), 'a derived Sharpe-ratio statistic table');

  const volatility = `${dailySample()}\n| Statistic | Value |\n|---|---|\n| Volatility | 12% |\n`;
  assertAccepted(runCheck(volatility), 'a derived volatility statistic table');

  const resultBrier = `${dailySample()}\n| Result | Value |\n|---|---|\n| Brier | 0.12 |\n`;
  assertAccepted(runCheck(resultBrier), 'a derived Result/Value Brier table');

  const quotedStatistic = `${dailySample()}\n| Statistic | Value |\n|---|---|\n| S&P 500 | 5123.45 |\n`;
  assertRejected(runCheck(quotedStatistic), 'a quoted market Statistic/Value table without attribution');

  const quotedRate = `${dailySample()}\n| Rate | Value |\n|---|---|\n| Fed funds target | 4.50 |\n`;
  assertRejected(runCheck(quotedRate), 'a quoted Rate/Value table without attribution');
});

test('add-to financial-object variants are advice while licence/division controls pass (NEW-39)', () => {
  for (const statement of [
    'It might be worth adding to my holdings.',
    'It makes sense to add to our portfolio.',
    'It may be worth adding to the portfolio.',
    'It makes sense to add to my positions.',
    'It makes sense to add to your positions.',
  ]) {
    assertRejected(runCheck(`${dailySample()}\n${statement}\n`), `financial add advice: ${statement}`);
  }

  for (const statement of [
    'It makes sense to buy a licence.',
    'It makes sense to buy the oil division.',
  ]) {
    assertAccepted(runCheck(`${dailySample()}\n${statement}\n`), `non-financial control: ${statement}`);
  }
});


test('the gate rejects a carry overflow statement that contradicts the count/cap (F3)', () => {
  const overCap = `${dailySample()}\nCarry queue: 6 item(s) carried from this run (cap five); nothing was deferred.\n`;
  assertRejected(runCheck(overCap), 'a carry count of 6 contradicting the cap of five');

  const belowCapDeferred = `${dailySample()}\nCarry queue: 2 item(s) carried from this run (cap five); 2 item(s) were deferred to a later run.\n`;
  assertRejected(
    runCheck(belowCapDeferred),
    'a deferred claim while the carry queue is below its cap of five',
  );

  const consistentZero = `${dailySample()}\nCarry queue: 5 item(s) carried from this run (cap five); nothing was deferred.\n`;
  assertAccepted(runCheck(consistentZero), 'five carried with nothing deferred is consistent');

  const consistentDeferred = `${dailySample()}\nCarry queue: 5 item(s) carried from this run (cap five); 2 item(s) were deferred to a later run.\n`;
  assertAccepted(runCheck(consistentDeferred), 'five carried with two deferred is consistent');

  const rendered = renderArtifact({
    cadence: 'daily',
    date: DATE,
    timeZone: 'Asia/Shanghai',
    generatedAt: `${DATE} 20:00 (Asia/Shanghai)`,
    marketSummary: tapeSummaryRows(),
    clearedBarCount: 2,
    items: [],
    carry: { count: 5, items: ['a', 'b', 'c', 'd', 'e'], deferred: 2 },
    retries: [],
    rehearsals: [],
    claimsSettled: [],
    claimInvitation: 'About one or two claims a week, chosen by the reader.',
    corrections: null,
  });
  assertAccepted(runCheck(rendered.markdown), 'a rendered artifact with 2 deferred items passes the gate');
});

test('the gate requires a stated coverage gap when the run is capped (F4)', () => {
  const gap = { start: '2026-12-11T17:05:00+08:00', end: '2026-12-13T18:30:00+08:00' };
  const rendered = renderArtifact({
    cadence: 'daily',
    date: DATE,
    timeZone: 'Asia/Shanghai',
    generatedAt: `${DATE} 20:00 (Asia/Shanghai)`,
    marketSummary: tapeSummaryRows(),
    clearedBarCount: 1,
    items: [],
    carry: { count: 0, items: [], deferred: 0 },
    retries: [],
    rehearsals: [],
    claimsSettled: [],
    claimInvitation: 'About one or two claims a week, chosen by the reader.',
    corrections: null,
    coverageGap: gap,
    uncovered: gap,
  });
  assertAccepted(runCheck(rendered.markdown), 'the capped daily with its stated coverage gap');

  const lines = rendered.markdown.split('\n');
  const gapLineAt = lines.findIndex((line) => /coverage|uncovered/i.test(line));
  assert.ok(gapLineAt >= 0, 'the rendered capped daily carries a coverage-gap statement');
  const stripped = lines.map((line, index) =>
    index === gapLineAt
      ? line.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?\+08:00/g, '—')
      : line,
  ).join('\n');
  assertRejected(runCheck(stripped), 'a capped daily whose coverage-gap statement omits its instants');

  assertAccepted(runCheck(dailySample()), 'a non-capped daily passes without a coverage gap');
});


test('the daily gate requires the tape reference-context columns (D7)', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const headerAt = lines.findIndex((line) => /^\| Instrument \| Status \| Value \| Change \(derived\)/.test(line));
  assert.ok(headerAt >= 0, 'the sample carries the new tape header');
  const headerCells = lines[headerAt]
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
  const keep = ['Instrument', 'Status', 'Value', 'Source', 'Published (Asia/Shanghai)', 'As of (Asia/Shanghai)'];
  const oldHeader = `| ${keep.join(' | ')} |`;
  const oldRows = [];
  for (let index = headerAt + 2; index < lines.length && lines[index].startsWith('|'); index += 1) {
    const cells = lines[index]
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    const byName = Object.fromEntries(headerCells.map((heading, position) => [heading, cells[position]]));
    oldRows.push(`| ${keep.map((heading) => byName[heading] ?? '—').join(' | ')} |`);
  }
  const oldSample = [
    ...lines.slice(0, headerAt),
    oldHeader,
    `|${'---|'.repeat(keep.length)}`,
    ...oldRows,
    ...lines.slice(headerAt + 2 + oldRows.length),
  ].join('\n');
  assert.notEqual(oldSample, sample, 'the old-header fixture was built');
  const result = runCheck(oldSample);
  assert.equal(result.status, 1, 'the old six-column tape header fails the gate');
  assert.match(result.stdout, /daily-tape-context/);
});

test('the daily gate requires a Context (derived) line on every selected item (D7)', () => {
  const sample = dailySample();
  const without = sample.replace(/^- Context \(derived\):.*\n/m, '');
  assert.notEqual(without, sample, 'one Context line was removed');
  const result = runCheck(without);
  assert.equal(result.status, 1, 'a selected item without its Context line fails the gate');
  assert.match(result.stdout, /daily-item-context/);
  assertAccepted(runCheck(sample), 'the sample with context passes');
});

test('the daily gate rejects a malformed conflict statement and accepts a stated conflict (D6)', () => {
  const sample = dailySample();
  const insertInSummary = (extra) => sample.replace('\n## Selected items', `\n${extra}\n\n## Selected items`);

  for (const line of [
    '- Conflict: S&P 500 has conflicting quotes.',
    '- Conflict: S&P 500 primary 200 vs 150.',
  ]) {
    const result = runCheck(insertInSummary(line));
    assert.equal(result.status, 1, `a malformed conflict line fails the gate: ${line}`);
    assert.match(result.stdout, /daily-conflict/);
  }

  const stated =
    '- Conflict: S&P 500 — primary 200 (Example Market Data, as of 2026-12-09T15:00:00+08:00) vs 150 (Other Wire, as of 2026-12-09T15:00:00+08:00); marked ambiguous and held out from selection until resolved.';
  assertAccepted(runCheck(insertInSummary(stated)), 'a fully stated conflict line passes');
});


test('the daily gate requires a valid timestamp shape for tape attribution cells (D7)', () => {
  const sample = dailySample();
  const spLine = sample.split('\n').find((line) => line.startsWith('| S&P 500 |'));
  assert.ok(spLine, 'the S&P 500 tape row renders');
  const cells = spLine.split('|').slice(1, -1);
  const replaceCell = (index, value) => {
    const next = [...cells];
    next[index] = ` ${value} `;
    return sample.replace(spLine, `|${next.join('|')}|`);
  };
  // Columns: 0 Instrument, 1 Status, 2 Value, 3 Change, 4 Prior close,
  // 5 Ratio, 6 Bar, 7 Source, 8 Published, 9 As of.
  for (const [label, index] of [
    ['published', 8],
    ['as of', 9],
  ]) {
    for (const bad of ['not-a-time', 'x'.repeat(5000)]) {
      const result = runCheck(replaceCell(index, bad));
      assert.equal(result.status, 1, `${label} garbage fails the gate`);
      assert.match(
        result.stdout,
        new RegExp(`daily-tape-attribution \\(${label}\\)`),
        `the gate names daily-tape-attribution (${label})`,
      );
    }
  }
  assertAccepted(runCheck(replaceCell(8, '2026-12-09 15:00')), 'a display-form published cell passes');
  assertAccepted(runCheck(replaceCell(9, '2026-12-09T15:00:00+08:00')), 'an ISO as-of cell passes');
});

test('item-level corroboration does not trip the market-data conflict rule (D6)', () => {
  const sample = dailySample();
  const withItem = sample.replace(
    '- Source: Example Wire — https://example.com/a\n',
    '- Source: Example Wire — https://example.com/a\n- Corroboration: Wire Two — https://e.com/b\n',
  );
  assert.notEqual(withItem, sample, 'the item corroboration line was inserted');
  const passed = runCheck(withItem);
  assertAccepted(passed, 'an item-level Corroboration line passes the gate');
  assert.doesNotMatch(passed.stdout, /daily-conflict/, 'item corroboration does not trip daily-conflict');

  const insertSummary = (extra) =>
    sample.replace('\n## Selected items', `\n${extra}\n\n## Selected items`);

  const badCorroboration = runCheck(
    insertSummary('- Corroboration: S&P 500 — 150 (Other Wire, as of 2026-12-09T15:00:00+08:00).'),
  );
  assert.equal(badCorroboration.status, 1, 'a market-data Corroboration missing its sentence fails');
  assert.match(badCorroboration.stdout, /daily-conflict/);

  const statedCorroboration = runCheck(
    insertSummary(
      '- Corroboration: S&P 500 — 150 (Other Wire, as of 2026-12-09T15:00:00+08:00); the other reading does not change qualification.',
    ),
  );
  assertAccepted(statedCorroboration, 'a stated market-data Corroboration line passes');
});

test('the daily gate rejects calendar-invalid timestamps, weak context and bogus conflicts (ADV-6, ADV-7, ADV-8)', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const headerLine = lines.find((line) => line.startsWith('| Instrument | Status | Value |'));
  const headers = headerLine
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
  const at = {
    status: headers.indexOf('Status'),
    change: headers.indexOf('Change (derived)'),
    prior: headers.findIndex((heading) => heading.startsWith('Prior close')),
    ratio: headers.findIndex((heading) => heading.startsWith('Normal-range ratio')),
    bar: headers.findIndex((heading) => heading.startsWith('Normal-range bar')),
    source: headers.indexOf('Source'),
    published: headers.indexOf('Published (Asia/Shanghai)'),
    asOf: headers.indexOf('As of (Asia/Shanghai)'),
  };
  const mutateRow = (instrument, mutate) => {
    const line = lines.find((candidate) => candidate.startsWith(`| ${instrument} |`));
    assert.ok(line, `${instrument} row found`);
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    mutate(cells);
    return sample.replace(line, `| ${cells.join(' | ')} |`);
  };

  // Calendar-invalid tape timestamps fail; valid ones pass (sample itself).
  for (const [bad, index, label] of [
    ['2026-02-30 09:00', at.published, 'published'],
    ['2026-13-01', at.asOf, 'as of'],
  ]) {
    const result = runCheck(mutateRow('S&P 500', (cells) => { cells[index] = bad; }));
    assert.equal(result.status, 1, `tape ${label} ${bad} fails the gate`);
    assert.match(result.stdout, new RegExp(`daily-tape-attribution \\(${label}\\)`));
  }

  // Calendar-invalid item timestamp fails.
  const badItem = sample.replace(
    `- Published: ${DATE} 14:00 (Asia/Shanghai)`,
    '- Published: 2026-02-30 09:00 (Asia/Shanghai)',
  );
  assert.notEqual(badItem, sample);
  const itemResult = runCheck(badItem);
  assert.equal(itemResult.status, 1, 'a calendar-invalid item timestamp fails the gate');
  assert.match(itemResult.stdout, /daily-item-timestamp/);

  // Blank change and blank ratio/moved cells fail daily-tape-context.
  for (const [label, index, value] of [
    ['blank change', at.change, ''],
    ['blank ratio/moved', at.ratio, '—'],
  ]) {
    const result = runCheck(mutateRow('S&P 500', (cells) => { cells[index] = value; }));
    assert.equal(result.status, 1, `${label} fails the gate`);
    assert.match(result.stdout, /daily-tape-context/);
  }

  // Prior and bar cells missing published/as of fail daily-tape-context.
  for (const [label, index, value] of [
    ['prior without published/as of', at.prior, '5100 — Example Market Data'],
    ['bar without published/as of', at.bar, '20 — Example Market Data S&P 500 daily closes — Example Market Data'],
  ]) {
    const result = runCheck(mutateRow('S&P 500', (cells) => { cells[index] = value; }));
    assert.equal(result.status, 1, `${label} fails the gate`);
    assert.match(result.stdout, /daily-tape-context/);
  }

  // An unavailable row carrying numeric context instead of dashes fails.
  const numericContext = mutateRow('copper', (cells) => {
    cells[at.change] = '9';
    cells[at.prior] = '9 — X, published 2026-12-09 14:00, as of 2026-12-09 15:00';
    cells[at.ratio] = '9 — moved';
    cells[at.bar] = '9 — X — Y, published 2026-12-09 14:00, as of 2026-12-09 15:00';
  });
  const unavailableResult = runCheck(numericContext);
  assert.equal(unavailableResult.status, 1, 'an unavailable row with numeric context fails the gate');
  assert.match(unavailableResult.stdout, /daily-tape-context/);

  // A minimal Context line lacking level/position/source/published fails.
  const minimalContext = sample.replace(
    /^- Context \(derived\):.*$/m,
    '- Context (derived): something — whatever, as of 2026-12-09 15:00.',
  );
  assert.notEqual(minimalContext, sample);
  const contextResult = runCheck(minimalContext);
  assert.equal(contextResult.status, 1, 'a minimal Context line fails the gate');
  assert.match(contextResult.stdout, /daily-item-context/);

  // A bogus-instrument Conflict line fails; a tape-instrument one passes.
  const insertInSummary = (extra) => sample.replace('\n## Selected items', `\n${extra}\n\n## Selected items`);
  const bogus = runCheck(
    insertInSummary(
      '- Conflict: Bogus Index — 1 (X, as of 2026-12-09T15:00:00+08:00) vs 2 (Y, as of 2026-12-09T15:00:00+08:00); marked ambiguous and held out from selection until resolved.',
    ),
  );
  assert.equal(bogus.status, 1, 'a conflict line for a non-tape instrument fails');
  assert.match(bogus.stdout, /daily-conflict/);

  const tapeConflict = runCheck(
    insertInSummary(
      '- Conflict: S&P 500 — primary 5123.45 (Example Market Data, as of 2026-12-09T15:00:00+08:00) vs 5000 (Other Wire, as of 2026-12-09T15:00:00+08:00); marked ambiguous and held out from selection until resolved.',
    ),
  );
  assertAccepted(tapeConflict, 'a conflict line for a tape instrument passes');

  assertAccepted(runCheck(sample), 'the valid daily sample passes');
});

test('the daily gate accepts +08 and lowercase-z timestamps and semicolon Context labels, but rejects bad offsets (ADV2-7)', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const headerLine = lines.find((line) => line.startsWith('| Instrument | Status | Value |'));
  const headers = headerLine.split('|').slice(1, -1).map((cell) => cell.trim());
  const publishedAt = headers.indexOf('Published (Asia/Shanghai)');
  const asOfAt = headers.indexOf('As of (Asia/Shanghai)');
  const spLine = lines.find((line) => line.startsWith('| S&P 500 |'));
  const replaceCell = (index, value) => {
    const cells = spLine.split('|').slice(1, -1).map((cell) => cell.trim());
    cells[index] = value;
    return sample.replace(spLine, `| ${cells.join(' | ')} |`);
  };
  assertAccepted(runCheck(replaceCell(publishedAt, '2026-12-09T09:00:00+08')), '+08 offset passes');
  assertAccepted(runCheck(replaceCell(asOfAt, '2026-12-09T09:00:00z')), 'lowercase z passes');
  const badOffset = runCheck(replaceCell(publishedAt, '2026-12-09 09:00+99:99'));
  assert.equal(badOffset.status, 1, 'an invalid +99:99 offset fails');
  assert.match(badOffset.stdout, /daily-tape-attribution/);

  const semicolonContext = sample.replace(
    /^- Context \(derived\):.*$/m,
    '- Context (derived): US; cash 4.50; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).',
  );
  assert.notEqual(semicolonContext, sample);
  assertAccepted(runCheck(semicolonContext), 'a Context label containing a semicolon passes');
});

test('the daily gate rejects a blank prior source and a dash ratio on a nonzero range (ADV2-8)', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const headerLine = lines.find((line) => line.startsWith('| Instrument | Status | Value |'));
  const headers = headerLine.split('|').slice(1, -1).map((cell) => cell.trim());
  const priorAt = headers.findIndex((heading) => heading.startsWith('Prior close'));
  const ratioAt = headers.findIndex((heading) => heading.startsWith('Normal-range ratio'));
  const spLine = lines.find((line) => line.startsWith('| S&P 500 |'));
  const replaceCell = (index, value) => {
    const cells = spLine.split('|').slice(1, -1).map((cell) => cell.trim());
    cells[index] = value;
    return sample.replace(spLine, `| ${cells.join(' | ')} |`);
  };
  const blankSource = runCheck(
    replaceCell(priorAt, '5100 — , published 2026-12-09 14:00, as of 2026-12-09 15:00'),
  );
  assert.equal(blankSource.status, 1, 'a blank prior source fails');
  assert.match(blankSource.stdout, /daily-tape-context/);

  const dashRatio = runCheck(replaceCell(ratioAt, '— — not moved'));
  assert.equal(dashRatio.status, 1, 'a dash ratio with not moved on a nonzero range fails');
  assert.match(dashRatio.stdout, /daily-tape-context/);

  assertAccepted(runCheck(sample), 'the valid daily sample passes');
});

test('the daily gate accepts sources containing commas and parentheses (ADV2-7 follow-up)', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const headerLine = lines.find((line) => line.startsWith('| Instrument | Status | Value |'));
  const headers = headerLine.split('|').slice(1, -1).map((cell) => cell.trim());
  const priorAt = headers.findIndex((heading) => heading.startsWith('Prior close'));
  const barAt = headers.findIndex((heading) => heading.startsWith('Normal-range bar'));
  const sourceAt = headers.indexOf('Source');
  const spLine = lines.find((line) => line.startsWith('| S&P 500 |'));
  const replaceCell = (index, value) => {
    const cells = spLine.split('|').slice(1, -1).map((cell) => cell.trim());
    cells[index] = value;
    return sample.replace(spLine, `| ${cells.join(' | ')} |`);
  };
  assertAccepted(
    runCheck(replaceCell(priorAt, '5100 — Example Market Data, Inc., published 2026-12-09 14:00, as of 2026-12-09 15:00')),
    'a comma prior source passes',
  );
  assertAccepted(
    runCheck(replaceCell(barAt, '2 — Example Market Data, Inc. — Example Market Data (research), published 2026-12-09 14:00, as of 2026-12-09 15:00')),
    'a comma/parenthesis bar source passes',
  );
  assertAccepted(runCheck(replaceCell(sourceAt, 'Example Market Data, Inc.')), 'a comma quote source passes');
  const contextSource = sample.replace(
    /^- Context \(derived\): .*$/m,
    '- Context (derived): S&P 500 5123.45; 60-day range 100–300, position 25% — Synthetic Fed statement, 2026-12-10, as of 2026-12-09 15:00 (published 2026-12-09 15:00).',
  );
  assertAccepted(runCheck(contextSource), 'a comma context source passes');
});

test('the daily gate parses a 100k-char prior cell quickly and refuses it', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const headerLine = lines.find((line) => line.startsWith('| Instrument | Status | Value |'));
  const headers = headerLine.split('|').slice(1, -1).map((cell) => cell.trim());
  const priorAt = headers.findIndex((heading) => heading.startsWith('Prior close'));
  const spLine = lines.find((line) => line.startsWith('| S&P 500 |'));
  const hostile = 'a — ' + 'b, '.repeat(25000);
  const cells = spLine.split('|').slice(1, -1).map((cell) => cell.trim());
  cells[priorAt] = hostile;
  const hostileSample = sample.replace(spLine, `| ${cells.join(' | ')} |`);
  const started = Date.now();
  const result = runCheck(hostileSample);
  const elapsed = Date.now() - started;
  assert.equal(result.status, 1, 'the 100k-char malformed prior cell fails the gate');
  assert.ok(elapsed < 1000, `the gate returns quickly on a 100k-cell (took ${elapsed}ms)`);
  assertAccepted(runCheck(sample), 'a valid prior cell still parses');
});

test('the daily gate accepts em-dash Context labels and sources, and stays linear on long lines (em-dash contexts)', () => {
  const sample = dailySample();
  const contextPattern = /^- Context \(derived\):.*$/m;
  const withContext = (line) => sample.replace(contextPattern, line);

  assertAccepted(
    runCheck(
      withContext(
        '- Context (derived): US — cash 4.50; 60-day range 100–300, position 25% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).',
      ),
    ),
    'a range-form label with an em dash passes',
  );
  assertAccepted(
    runCheck(
      withContext(
        '- Context (derived): Fed holds rates — signals cuts 4.50; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).',
      ),
    ),
    'a last-changed label with an em dash passes',
  );
  assertAccepted(
    runCheck(
      withContext(
        '- Context (derived): S&P 500 5123.45; 60-day range 100–300, position 25% — Synthetic desk note, 2026-12-10 — revised, as of 2026-12-09 15:00 (published 2026-12-09 15:00).',
      ),
    ),
    'a source containing an em dash and a comma passes',
  );

  const malformed = runCheck(withContext('- Context (derived): something — whatever, as of 2026-12-09 15:00.'));
  assert.equal(malformed.status, 1, 'a malformed Context line still fails');
  assert.match(malformed.stdout, /daily-item-context/);

  const longLine = '- Context (derived): ' + 'a — '.repeat(25000) + 'b, as of x';
  const started = Date.now();
  const longResult = runCheck(withContext(longLine));
  const elapsed = Date.now() - started;
  assert.equal(longResult.status, 1, 'a 100k-char malformed Context line fails');
  assert.ok(elapsed < 1000, `the gate stays linear on a 100k Context line (took ${elapsed}ms)`);
});

test('the daily gate rejects placeholder sources, nonnumeric context values, impossible dates and level-less labels (ADV3-5)', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const header = lines.find((line) => line.startsWith('| Instrument | Status | Value |')).split('|').slice(1, -1).map((c) => c.trim());
  const spLine = lines.find((line) => line.startsWith('| S&P 500 |'));
  const col = (prefix) => header.findIndex((h) => h.startsWith(prefix));
  const cell = (index, value) => {
    const cells = spLine.split('|').slice(1, -1).map((c) => c.trim());
    cells[index] = value;
    return sample.replace(spLine, `| ${cells.join(' | ')} |`);
  };
  const priorAt = col('Prior close');
  const barAt = col('Normal-range bar');
  const ratioAt = col('Normal-range ratio');
  const contextLine = /^- Context \(derived\):.*$/m;
  const withContext = (line) => sample.replace(contextLine, line);
  const badContexts = [
    ['last changed impossible date', '- Context (derived): S&P 500 5123.45; last changed 2026-02-30 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['nonnumeric range', '- Context (derived): S&P 500 5123.45; 60-day range abc–def, position 25% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['no level', '- Context (derived): S&P 500; 60-day range 4900–5200, position 74.5% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['placeholder source', '- Context (derived): S&P 500 5123.45; 60-day range 4900–5200, position 74.5% — —, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
  ];
  for (const [label, line] of badContexts) {
    const result = runCheck(withContext(line));
    assert.equal(result.status, 1, `${label}: fails the gate`);
    assert.match(result.stdout, /daily-item-context/, `${label}: reports daily-item-context`);
  }
  assertAccepted(
    runCheck(cell(priorAt, '5100 — Example Market Data, published 2026-12-09 14:00, as of 2026-12-09 15:00')),
    'a valid prior cell passes',
  );
  const badCells = [
    ['placeholder prior source', priorAt, '5100 — —, published 2026-12-09 14:00, as of 2026-12-09 15:00'],
    ['nonnumeric prior value', priorAt, 'abc — Example Market Data, published 2026-12-09 14:00, as of 2026-12-09 15:00'],
    ['placeholder bar source', barAt, '20 — Example Market Data S&P 500 daily closes — —, published 2026-12-09 14:00, as of 2026-12-09 15:00'],
    ['nonnumeric bar range', barAt, 'abc — Example Market Data S&P 500 daily closes — Example Market Data, published 2026-12-09 14:00, as of 2026-12-09 15:00'],
    ['wrong ratio with not moved on a nonzero range', ratioAt, '999 — not moved'],
  ];
  for (const [label, index, value] of badCells) {
    const result = runCheck(cell(index, value));
    assert.equal(result.status, 1, `${label}: fails the gate`);
    assert.match(result.stdout, /daily-tape-context|daily-tape-attribution/, `${label}: reports a tape rule`);
  }
  assertAccepted(runCheck(sample), 'the valid daily sample passes');
});

test('the daily gate accepts policy-rate level strings and an S&P 5000 range label, while still rejecting true malformed contexts (ADV4-2)', () => {
  const sample = dailySample();
  const contextLine = /^- Context \(derived\):.*$/m;
  const withContext = (line) => sample.replace(contextLine, line);
  const accepted = [
    ['per cent level', '- Context (derived): Fed funds target upper bound 4.50 per cent; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['percent sign level', '- Context (derived): Fed funds target upper bound 4.50%; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['S&P 5000 range label', '- Context (derived): S&P 5000; 60-day range 4900–5200, position 74.5% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
  ];
  for (const [label, line] of accepted) {
    assertAccepted(runCheck(withContext(line)), `a valid context passes: ${label}`);
  }
  const rejected = [
    ['no level', '- Context (derived): S&P 500; 60-day range 4900–5200, position 74.5% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['range nonnumeric', '- Context (derived): S&P 500 5123.45; 60-day range abc–def, position 25% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['placeholder source', '- Context (derived): S&P 500 5123.45; 60-day range 4900–5200, position 74.5% — —, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['impossible date', '- Context (derived): S&P 500 5123.45; last changed 2026-02-30 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
  ];
  for (const [label, line] of rejected) {
    const result = runCheck(withContext(line));
    assert.equal(result.status, 1, `a malformed context still fails: ${label}`);
    assert.match(result.stdout, /daily-item-context/);
  }
});

test('the daily gate rejects a multi-reading Conflict line with a reading attribution removed (daily-conflict)', () => {
  const sample = dailySample();
  const insert = (line) => sample.replace('\n## Selected items', `\n${line}\n\n## Selected items`);
  const valid =
    '- Conflict: S&P 500 — primary 5123.45 (Example Market Data, as of 2026-12-09T15:00:00+08:00) vs 5150 (Other Wire, as of 2026-12-09T15:00:00+08:00) vs 5140 (Third Source, as of 2026-12-09T15:00:00+08:00); marked ambiguous and held out from selection until resolved.';
  assertAccepted(runCheck(insert(valid)), 'a valid multi-reading Conflict line passes');

  const missingReadingAttribution =
    '- Conflict: S&P 500 — primary 5123.45 (Example Market Data, as of 2026-12-09T15:00:00+08:00) vs 5150 (Other Wire, as of 2026-12-09T15:00:00+08:00) vs 5140; marked ambiguous and held out from selection until resolved.';
  const missing = runCheck(insert(missingReadingAttribution));
  assert.equal(missing.status, 1, 'a reading without attribution fails the daily gate');
  assert.match(missing.stdout, /daily-conflict/);

  const missingPrimaryAttribution =
    '- Conflict: S&P 500 — primary 5123.45 vs 5150 (Other Wire, as of 2026-12-09T15:00:00+08:00); marked ambiguous and held out from selection until resolved.';
  const missingPrimary = runCheck(insert(missingPrimaryAttribution));
  assert.equal(missingPrimary.status, 1, 'a primary without attribution fails the daily gate');
  assert.match(missingPrimary.stdout, /daily-conflict/);
});

test('daily Corroboration lines validate their reading attribution (ADV5-1)', () => {
  const sample = dailySample();
  const insert = (line) => sample.replace('\n## Selected items', `\n${line}\n\n## Selected items`);
  const valid =
    '- Corroboration: S&P 500 — 5110 (Other Wire, as of 2026-12-09T16:00:00+08:00); the other reading does not change qualification.';
  assertAccepted(runCheck(insert(valid)), 'a valid daily Corroboration line passes');
  assertAccepted(
    runCheck(
      insert(
        '- Corroboration: S&P 500 — 5110 (Other vs Wire; Inc., as of 2026-12-09T16:00:00+08:00); the other reading does not change qualification.',
      ),
    ),
    'a Corroboration line with vs/semicolon sources passes',
  );
  for (const [label, line] of [
    ['placeholder source', '- Corroboration: S&P 500 — 5110 (—, as of 2026-12-09T16:00:00+08:00); the other reading does not change qualification.'],
    ['nonnumeric value', '- Corroboration: S&P 500 — abc (Other Wire, as of 2026-12-09T16:00:00+08:00); the other reading does not change qualification.'],
    ['bad as-of', '- Corroboration: S&P 500 — 5110 (Other Wire, as of banana); the other reading does not change qualification.'],
    ['missing attribution', '- Corroboration: S&P 500 — 5110; the other reading does not change qualification.'],
  ]) {
    const result = runCheck(insert(line));
    assert.equal(result.status, 1, `${label}: fails the daily gate`);
    assert.match(result.stdout, /daily-conflict/, `${label}: daily-conflict`);
  }
});

test('the daily gate rejects placeholder sources in the tape row, item figures and item Source outlets (ADV5-2)', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const header = lines.find((line) => line.startsWith('| Instrument | Status | Value |')).split('|').slice(1, -1).map((c) => c.trim());
  const sourceAt = header.indexOf('Source');
  const spLine = lines.find((line) => line.startsWith('| S&P 500 |'));
  const setSource = (value) => {
    const cells = spLine.split('|').slice(1, -1).map((c) => c.trim());
    cells[sourceAt] = value;
    return sample.replace(spLine, `| ${cells.join(' | ')} |`);
  };
  const figureLine = lines.find((line) => line.startsWith('| S&P 500 | 5123.45 |'));
  assert.ok(figureLine, 'the figure row exists');
  for (const placeholder of ['N/A', 'none', 'unknown', 'TBD', 'no source', '—']) {
    const tape = runCheck(setSource(placeholder));
    assert.equal(tape.status, 1, `tape source ${placeholder} fails`);
    assert.match(tape.stdout, /daily-tape-attribution|source/i);
    const figure = runCheck(sample.replace(figureLine, figureLine.replace('Example Market Data', placeholder)));
    assert.equal(figure.status, 1, `figure source ${placeholder} fails`);
    assert.match(figure.stdout, /source|figure|bare-figure/i);
    const outlet = runCheck(
      sample.replace(
        '- Source: Example Wire — https://example.com/a',
        `- Source: ${placeholder} — https://example.com/a`,
      ),
    );
    assert.equal(outlet.status, 1, `item outlet ${placeholder} fails`);
    assert.match(outlet.stdout, /source|item/i);
  }
  const outletControl = runCheck(
    sample.replace(
      '- Source: Example Wire — https://example.com/a',
      '- Source: Example Wire (research) — https://example.com/a',
    ),
  );
  assertAccepted(outletControl, 'an ordinary item outlet passes');
  assertAccepted(
    runCheck(
      sample.replace(
        '- Source: Example Wire — https://example.com/a',
        '- Source: Example Wire — https://ok.example/1',
      ),
    ),
    'a plain valid outlet with a URL passes',
  );

  for (const [label, outlet] of [
    ['N/A Corp outlet', '- Source: N/A Corp — https://ok.example/1'],
    ['research outlet', '- Source: Example Wire (research) — https://ok.example/1'],
    ['no-URL outlet line', '- Source: Example Wire'],
    ['em-dash example outlet', '- Source: Example — Wire — https://ok.example/1'],
    ['US — cash outlet', '- Source: US — cash — https://ok.example/1'],
    ['N.A. Corp outlet', '- Source: N.A. Corp — https://ok.example/1'],
    ['NA Corp outlet', '- Source: NA Corp — https://ok.example/1'],
    ['lowercase na Corp outlet', '- Source: na Corp — https://ok.example/1'],
    ['NA Research outlet', '- Source: NA Research — https://ok.example/1'],
    ['NA Corp Ltd outlet', '- Source: NA Corp Ltd — https://ok.example/1'],
  ]) {
    assertAccepted(
      runCheck(sample.replace('- Source: Example Wire — https://example.com/a', outlet)),
      `${label}: passes the gate`,
    );
  }

  for (const [label, corroborationLine] of [
    ['single-segment corroboration', '- Corroboration: Second Wire — https://ok.example/2'],
    ['multi-segment corroboration', '- Corroboration: Second Wire — https://ok.example/2; Third Wire — https://ok.example/3'],
  ]) {
    const mutated = sample.replace(
      '- Source: Example Wire — https://example.com/a',
      `- Source: Example Wire — https://example.com/a\n${corroborationLine}`,
    );
    assert.notEqual(mutated, sample, `${label}: fixture mutated`);
    assertAccepted(runCheck(mutated), `${label}: passes the gate`);
  }
  assertAccepted(
    runCheck(
      sample.replace(
        '- Source: Example Wire — https://example.com/a',
        '- Source: Example — Wire — https://ok.example/1\n- Corroboration: Second Wire — https://ok.example/2; Third Wire — https://ok.example/3',
      ),
    ),
    'em-dash outlet with multi-segment corroboration passes',
  );

  // Empty outlet with the template/delimiter space(s) around the dash fails.
  for (const [label, sourceLine, corroborationLine] of [
    ['empty outlet template space', '- Source:  — https://ok.example/1', null],
    ['empty outlet multiple spaces', '- Source:   — https://ok.example/1', null],
    ['empty outlet single space', '- Source: — https://ok.example/1', null],
    ['empty outlet tab separator', '- Source:\t— https://ok.example/1', null],
    ['empty corroboration template space', null, '- Corroboration:  — https://ok.example/2'],
    ['empty corroboration multiple spaces', null, '- Corroboration:   — https://ok.example/2'],
    ['empty corroboration single space', null, '- Corroboration: — https://ok.example/2'],
    ['empty corroboration second segment', null, '- Corroboration: Example Wire — https://ok.example/1; — https://ok.example/2'],
    ['empty corroboration tab second segment', null, '- Corroboration: Second Wire — https://ok.example/2;\t— https://ok.example/3'],
    ['empty corroboration no-space second segment', null, '- Corroboration: Second Wire — https://ok.example/2;— https://ok.example/3'],
    ['empty corroboration tab n/a second segment', null, '- Corroboration: Second Wire — https://ok.example/2;\tn/a — https://ok.example/3'],
    ['empty corroboration none second segment', null, '- Corroboration: Second Wire — https://ok.example/2;none — https://ok.example/3'],
    ['empty outlet not recorded phrase', '- Source: not — recorded — https://ok.example/1', null],
    ['empty outlet no source phrase', '- Source: no — source — https://ok.example/1', null],
    ['empty outlet parenthesised not recorded', '- Source: (not — recorded) — https://ok.example/1', null],
    ['empty corroboration not recorded phrase', null, '- Corroboration: not — recorded — https://ok.example/2'],
    ['empty corroboration not;recorded phrase', null, '- Corroboration: not;recorded — https://ok.example/2'],
    ['NA placeholder outlet', '- Source: NA — https://ok.example/1', null],
    ['N.A. placeholder outlet', '- Source: N.A. — https://ok.example/1', null],
    ['NA 2 placeholder outlet', '- Source: NA 2 — https://ok.example/1', null],
    ['N.A. 2 placeholder outlet', '- Source: N.A. 2 — https://ok.example/1', null],
  ]) {
    let mutated = sample;
    if (sourceLine !== null) {
      mutated = mutated.replace('- Source: Example Wire — https://example.com/a', sourceLine);
    } else {
      mutated = mutated.replace(
        '- Source: Example Wire — https://example.com/a',
        `- Source: Example Wire — https://example.com/a\n${corroborationLine}`,
      );
    }
    assert.notEqual(mutated, sample, `${label}: fixture mutated`);
    const result = runCheck(mutated);
    assert.equal(result.status, 1, `${label}: fails the gate`);
    assert.match(result.stdout, /daily-item-source/, `${label}: reports daily-item-source`);
  }
});

test('daily Context accepts non-empty policy-rate level strings while range levels stay numeric (ADV5-3, ADV5-4)', () => {
  const sample = dailySample();
  const contextLine = /^- Context \(derived\):.*$/m;
  const withContext = (line) => sample.replace(contextLine, line);
  for (const level of ['4.50 percent', '4.50 pct', '4.50 per cent.', 'easing bias 4.50']) {
    assertAccepted(
      runCheck(
        withContext(
          `- Context (derived): Fed funds target upper bound ${level}; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).`,
        ),
      ),
      `a policy-rate level "${level}" passes`,
    );
  }
  for (const [label, line] of [
    ['placeholder level', '- Context (derived): Fed funds target upper bound N/A; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['missing level', '- Context (derived): Fed funds target upper bound; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['bare tape instrument no level', '- Context (derived): S&P 500; 60-day range 4900–5200, position 74.5% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['range nonnumeric level', '- Context (derived): S&P 500 abc; 60-day range 4900–5200, position 74.5% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
  ]) {
    const result = runCheck(withContext(line));
    assert.equal(result.status, 1, `${label}: fails the daily gate`);
    assert.match(result.stdout, /daily-item-context/);
  }
  // The context head is <label> <level>: US 10 is label "US" + numeric level 10.
  assertAccepted(
    runCheck(
      withContext(
        '- Context (derived): US 10; 60-day range 4900–5200, position 74.5% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).',
      ),
    ),
    'US 10 is accepted as label US + level 10',
  );
  assertAccepted(
    runCheck(
      withContext(
        '- Context (derived): S&P 5000; 60-day range 4900–5200, position 74.5% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).',
      ),
    ),
    'S&P 5000 is accepted as label S&P + level 5000',
  );
});

test('the daily gate rejects a non-dash source on an unavailable row and a missing item Source line (ADV6-1, ADV6-2)', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const copperLine = lines.find((line) => line.startsWith('| copper | unavailable |'));
  assert.ok(copperLine, 'the unavailable copper row exists');
  const headers = lines.find((line) => line.startsWith('| Instrument | Status | Value |')).split('|').slice(1, -1).map((c) => c.trim());
  const sourceAt = headers.indexOf('Source');
  for (const bad of ['N/A', 'Example Wire']) {
    const cells = copperLine.split('|').slice(1, -1).map((c) => c.trim());
    cells[sourceAt] = bad;
    const result = runCheck(sample.replace(copperLine, `| ${cells.join(' | ')} |`));
    assert.equal(result.status, 1, `unavailable row with source ${bad} fails`);
    assert.match(result.stdout, /daily-tape-attribution \(unavailable\)/);
  }
  assertAccepted(runCheck(sample), 'the dash-only unavailable row passes');

  const withoutSource = sample.replace('- Source: Example Wire — https://example.com/a\n', '');
  assert.notEqual(withoutSource, sample);
  const missing = runCheck(withoutSource);
  assert.equal(missing.status, 1, 'a selected item with no Source line fails');
  assert.match(missing.stdout, /daily-item-source/);
});

test('the daily gate rejects dash-glued empty outlets while valid outlets pass (ADV6-3)', () => {
  const sample = dailySample();
  const insert = (line) => sample.replace(
    '- Source: Example Wire — https://example.com/a',
    `- Source: Example Wire — https://example.com/a\n${line}`,
  );
  const sourceCases = [
    '- Source: —https://ok.example/1',
    '- Source: -https://ok.example/1',
    '- Source:—https://ok.example/1',
    '- Source: —Example Wire',
  ];
  for (const line of sourceCases) {
    const result = runCheck(sample.replace('- Source: Example Wire — https://example.com/a', line));
    assert.equal(result.status, 1, `${line}: fails the gate`);
    assert.match(result.stdout, /daily-item-source/, `${line}: daily-item-source`);
  }
  const corroborationCases = [
    '- Corroboration: —https://ok.example/2; Other Wire — https://ok.example/3',
    '- Corroboration: Other Wire — https://ok.example/2; —https://ok.example/3',
    '- Corroboration: —Example',
  ];
  for (const line of corroborationCases) {
    const result = runCheck(insert(line));
    assert.equal(result.status, 1, `${line}: fails the gate`);
    assert.match(result.stdout, /daily-item-source/, `${line}: daily-item-source`);
  }
  for (const outlet of ['N/A Corp', 'Example Wire', 'Example Wire (research)']) {
    assertAccepted(
      runCheck(
        sample.replace(
          '- Source: Example Wire — https://example.com/a',
          `- Source: ${outlet} — https://ok.example/1`,
        ),
      ),
      `${outlet}: valid outlet passes`,
    );
  }
});

test('daily Context policy-rate last-changed rejects a no-level non-tape label and a mid-level placeholder (ADV6-4)', () => {
  const sample = dailySample();
  const contextLine = /^- Context \(derived\):.*$/m;
  const withContext = (line) => sample.replace(contextLine, line);
  for (const level of [
    '4.50 per cent',
    '4.50%',
    '4.50 percent',
    '4.50 pct',
    '4.50 per cent.',
    'easing bias 4.50',
    'Fed funds 4.50 per cent',
  ]) {
    assertAccepted(
      runCheck(
        withContext(
          `- Context (derived): Fed funds target upper bound ${level}; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).`,
        ),
      ),
      `level "${level}" passes`,
    );
  }
  for (const [label, line] of [
    ['non-tape label without a level', '- Context (derived): Bank of England Bank Rate; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['placeholder in the level', '- Context (derived): Bank of England Bank Rate n/a 4.50; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['bare tape label', '- Context (derived): S&P 500; 60-day range 4900–5200, position 74.5% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
  ]) {
    const result = runCheck(withContext(line));
    assert.equal(result.status, 1, `${label}: fails the gate`);
    assert.match(result.stdout, /daily-item-context/);
  }
  assertAccepted(
    runCheck(
      withContext(
        '- Context (derived): US 10; 60-day range 4900–5200, position 74.5% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).',
      ),
    ),
    'the range US 10 label+level stays accepted',
  );
});

test('the daily gate refuses dash-leading and placeholder sources in tape, figure, prior and bar cells (ADV7-1)', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const header = lines.find((line) => line.startsWith('| Instrument | Status | Value |')).split('|').slice(1, -1).map((c) => c.trim());
  const spLine = lines.find((line) => line.startsWith('| S&P 500 |'));
  const figureLine = lines.find((line) => line.startsWith('| S&P 500 | 5123.45 |'));
  const col = (prefix) => header.findIndex((h) => h.startsWith(prefix));
  const setCell = (line, index, value) => {
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    cells[index] = value;
    return sample.replace(line, `| ${cells.join(' | ')} |`);
  };
  const sourceAt = col('Source');
  const priorAt = col('Prior close');
  const barAt = col('Normal-range bar');
  for (const bad of ['—Example', '-Example', 'N/A', 'unknown', 'no source']) {
    const current = runCheck(setCell(spLine, sourceAt, bad));
    assert.equal(current.status, 1, `current tape source ${bad} fails`);
    assert.match(current.stdout, /daily-tape-attribution|source/i);
    const prior = runCheck(setCell(spLine, priorAt, `5100 — ${bad}, published 2026-12-09 14:00, as of 2026-12-09 15:00`));
    assert.equal(prior.status, 1, `prior source ${bad} fails`);
    assert.match(prior.stdout, /daily-tape-context|daily-tape-attribution/i);
    const bar = runCheck(setCell(spLine, barAt, `2 — series — ${bad}, published 2026-12-09 14:00, as of 2026-12-09 15:00`));
    assert.equal(bar.status, 1, `bar source ${bad} fails`);
    assert.match(bar.stdout, /daily-tape-context|daily-tape-attribution/i);
    const figure = runCheck(sample.replace(figureLine, figureLine.replace('Example Market Data', bad)));
    assert.equal(figure.status, 1, `figure source ${bad} fails`);
    assert.match(figure.stdout, /source|figure|bare-figure/i);
  }
  for (const good of ['Example Market Data', 'N/A Corp', 'Example Wire (research)']) {
    assertAccepted(runCheck(setCell(spLine, sourceAt, good)), `current source "${good}" passes`);
    assertAccepted(runCheck(setCell(spLine, priorAt, `5100 — ${good}, published 2026-12-09 14:00, as of 2026-12-09 15:00`)), `prior source "${good}" passes`);
    assertAccepted(runCheck(setCell(spLine, barAt, `2 — series — ${good}, published 2026-12-09 14:00, as of 2026-12-09 15:00`)), `bar source "${good}" passes`);
    assertAccepted(runCheck(sample.replace(figureLine, figureLine.replace('Example Market Data', good))), `figure source "${good}" passes`);
  }
});

test('daily Context rejects placeholder variants, a leading-dash label and a dash inside the level (ADV7-3)', () => {
  const sample = dailySample();
  const contextLine = /^- Context \(derived\):.*$/m;
  const withContext = (line) => sample.replace(contextLine, line);
  for (const level of [
    '4.50 per cent',
    '4.50%',
    '4.50 percent',
    '4.50 pct',
    '4.50 per cent.',
    'easing bias 4.50',
    'Fed funds 4.50 per cent',
    'Fed holds rates — signals cuts 4.50',
  ]) {
    assertAccepted(
      runCheck(
        withContext(
          `- Context (derived): Fed funds target upper bound ${level}; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).`,
        ),
      ),
      `policy level "${level}" passes`,
    );
  }
  assertAccepted(
    runCheck(
      withContext(
        '- Context (derived): Bank of England 2; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).',
      ),
    ),
    'Bank of England 2 is accepted as label + level 2',
  );
  for (const [label, line] of [
    ['N.A. placeholder', '- Context (derived): Bank of England Bank Rate N.A. 4.50; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['parenthesised n/a', '- Context (derived): Bank of England Bank Rate (n/a) 4.50; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['n/a. placeholder', '- Context (derived): Bank of England Bank Rate n/a. 4.50; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['leading-dash label', '- Context (derived): — 4.50; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['dash adjacent to digit', '- Context (derived): Fed funds target upper bound 4.50 — per cent; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
    ['bare tape name', '- Context (derived): S&P 500; 60-day range 4900–5200, position 74.5% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).'],
  ]) {
    const result = runCheck(withContext(line));
    assert.equal(result.status, 1, `${label}: fails the gate`);
    assert.match(result.stdout, /daily-item-context/);
  }
});

test('daily Context refuses recorded-placeholder level phrases in policy and range heads (not recorded)', () => {
  const sample = dailySample();
  const contextLine = /^- Context \(derived\):.*$/m;
  const withContext = (line) => sample.replace(contextLine, line);
  const policyLine = (labelLevel) =>
    `- Context (derived): ${labelLevel}; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).`;
  const rangeLine = (labelLevel) =>
    `- Context (derived): ${labelLevel}; 60-day range 4900–5200, position 74.5% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).`;

  for (const [label, line] of [
    ['policy not recorded level', policyLine('Bank of England Bank Rate not recorded 4.50')],
    ['policy double-space not recorded', policyLine('Bank of England Bank Rate not  recorded 4.50')],
    ['range n/a label', rangeLine('Synthetic n/a 4.5')],
    ['range not recorded label', rangeLine('Synthetic not recorded 4.5')],
  ]) {
    assert.ok(line.startsWith('- Context (derived):'), `${label}: fixture built`);
    const result = runCheck(withContext(line));
    assert.equal(result.status, 1, `${label}: fails the gate`);
    assert.match(result.stdout, /daily-item-context/, `${label}: daily-item-context`);
  }

  for (const [label, line] of [
    ['policy Bank of England 4.75', policyLine('Bank of England Bank Rate 4.75')],
    ['policy Bank of England 2', policyLine('Bank of England 2')],
    ['range US 10', rangeLine('US 10')],
    ['range S&P 5000', rangeLine('S&P 5000')],
    ['range gold 2650', rangeLine('gold 2650')],
  ]) {
    assertAccepted(runCheck(withContext(line)), `${label}: passes the gate`);
  }
});

test('daily Context refuses punctuation-glued placeholder phrase variants in policy and range heads', () => {
  const sample = dailySample();
  const contextLine = /^- Context \(derived\):.*$/m;
  const withContext = (line) => sample.replace(contextLine, line);
  const policyLine = (labelLevel) =>
    `- Context (derived): ${labelLevel}; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).`;
  const rangeLine = (labelLevel) =>
    `- Context (derived): ${labelLevel}; 60-day range 4900–5200, position 74.5% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).`;

  for (const [label, line] of [
    ['not.recorded', policyLine('Bank of England Bank Rate not.recorded 4.50')],
    ['not,recorded', policyLine('Bank of England Bank Rate not,recorded 4.50')],
    ['not/recorded', policyLine('Bank of England Bank Rate not/recorded 4.50')],
    ['no.source', policyLine('Bank of England Bank Rate no.source 4.50')],
    ['not_recorded', policyLine('Bank of England Bank Rate not_recorded 4.50')],
    ['range not.recorded', rangeLine('Synthetic not.recorded 4.5')],
    ['range not,recorded', rangeLine('Synthetic not,recorded 4.5')],
  ]) {
    assert.ok(line.startsWith('- Context (derived):'), `${label}: fixture built`);
    const result = runCheck(withContext(line));
    assert.equal(result.status, 1, `${label}: fails the gate`);
    assert.match(result.stdout, /daily-item-context/, `${label}: daily-item-context`);
  }

  for (const [label, line] of [
    ['Bank of England Bank Rate 4.75', policyLine('Bank of England Bank Rate 4.75')],
    ['Bank of England 2', policyLine('Bank of England 2')],
    ['US 10', rangeLine('US 10')],
    ['S&P 5000', rangeLine('S&P 5000')],
    ['gold 2650', rangeLine('gold 2650')],
  ]) {
    assertAccepted(runCheck(withContext(line)), `${label}: valid head still passes`);
  }
});

test('the daily gate refuses punctuation-glued placeholder sources in tape, figure, prior, bar, outlet and range heads', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const header = lines.find((line) => line.startsWith('| Instrument | Status | Value |')).split('|').slice(1, -1).map((c) => c.trim());
  const spLine = lines.find((line) => line.startsWith('| S&P 500 |'));
  const figureLine = lines.find((line) => line.startsWith('| S&P 500 | 5123.45 |'));
  const col = (prefix) => header.findIndex((h) => h.startsWith(prefix));
  const setCell = (line, index, value) => {
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    cells[index] = value;
    return sample.replace(line, `| ${cells.join(' | ')} |`);
  };
  const sourceAt = col('Source');
  const priorAt = col('Prior close');
  const barAt = col('Normal-range bar');
  const variants = ['not.recorded', 'no.source', 'not_recorded', 'not,recorded', 'not/recorded', 'not—recorded'];
  for (const bad of variants) {
    const current = runCheck(setCell(spLine, sourceAt, bad));
    assert.equal(current.status, 1, `current tape source ${bad} fails`);
    assert.match(current.stdout, /daily-tape-attribution|source/i);
    const prior = runCheck(setCell(spLine, priorAt, `5100 — ${bad}, published 2026-12-09 14:00, as of 2026-12-09 15:00`));
    assert.equal(prior.status, 1, `prior source ${bad} fails`);
    const bar = runCheck(setCell(spLine, barAt, `2 — series — ${bad}, published 2026-12-09 14:00, as of 2026-12-09 15:00`));
    assert.equal(bar.status, 1, `bar source ${bad} fails`);
    const figure = runCheck(sample.replace(figureLine, figureLine.replace('Example Market Data', bad)));
    assert.equal(figure.status, 1, `figure source ${bad} fails`);
    const outlet = runCheck(
      sample.replace(
        '- Source: Example Wire — https://example.com/a',
        `- Source: ${bad} — https://ok.example/1`,
      ),
    );
    assert.equal(outlet.status, 1, `item outlet ${bad} fails`);
    assert.match(outlet.stdout, /daily-item-source/);
  }
  for (const good of ['N.A. Corp', 'Example Market Data', 'Example Wire (research)']) {
    assertAccepted(runCheck(setCell(spLine, sourceAt, good)), `tape source "${good}" passes`);
    assertAccepted(runCheck(sample.replace(figureLine, figureLine.replace('Example Market Data', good))), `figure source "${good}" passes`);
    assertAccepted(
      runCheck(sample.replace('- Source: Example Wire — https://example.com/a', `- Source: ${good} — https://ok.example/1`)),
      `outlet "${good}" passes`,
    );
  }
  for (const bad of ['not recorded', 'not-recorded', 'N.A.', 'N/A']) {
    assert.equal(runCheck(setCell(spLine, sourceAt, bad)).status, 1, `tape source "${bad}" still refused`);
  }
  const rangeHead = sample.replace(
    /^- Context \(derived\):.*$/m,
    '- Context (derived): Synthetic not—recorded 4.5; 60-day range 4900–5200, position 74.5% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).',
  );
  const rangeResult = runCheck(rangeHead);
  assert.equal(rangeResult.status, 1, 'range head with not—recorded fails');
  assert.match(rangeResult.stdout, /daily-item-context/);
});

test('daily Context policy head still refuses NA Corp as a level/placeholder phrase (NA head)', () => {
  const sample = dailySample();
  const line =
    '- Context (derived): Bank of England Bank Rate NA Corp 4.50; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).';
  const result = runCheck(sample.replace(/^- Context \(derived\):.*$/m, line));
  assert.equal(result.status, 1, 'a policy head with NA Corp fails the gate');
  assert.match(result.stdout, /daily-item-context/);
  const valid = runCheck(
    sample.replace(
      /^- Context \(derived\):.*$/m,
      '- Context (derived): Bank of England Bank Rate 4.50; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).',
    ),
  );
  assertAccepted(valid, 'the numeric policy head still passes');
});

test('the daily gate refuses phrase-token sources in tape and figure cells while NA-prefixed names pass (phrase sources)', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const header = lines.find((line) => line.startsWith('| Instrument | Status | Value |')).split('|').slice(1, -1).map((c) => c.trim());
  const spLine = lines.find((line) => line.startsWith('| S&P 500 |'));
  const figureLine = lines.find((line) => line.startsWith('| S&P 500 | 5123.45 |'));
  const sourceAt = header.indexOf('Source');
  const setSource = (value) => {
    const cells = spLine.split('|').slice(1, -1).map((c) => c.trim());
    cells[sourceAt] = value;
    return sample.replace(spLine, `| ${cells.join(' | ')} |`);
  };
  for (const bad of ['Wire not recorded', 'Example not recorded', 'NA Corp not recorded']) {
    const tape = runCheck(setSource(bad));
    assert.equal(tape.status, 1, `tape source ${JSON.stringify(bad)} fails`);
    assert.match(tape.stdout, /daily-tape-attribution|source/i);
    const figure = runCheck(sample.replace(figureLine, figureLine.replace('Example Market Data', bad)));
    assert.equal(figure.status, 1, `figure source ${JSON.stringify(bad)} fails`);
    assert.match(figure.stdout, /bare-figure|source|figure/i);
  }
  for (const good of ['NA École', 'NA & Co', 'NA Corp2']) {
    assertAccepted(runCheck(setSource(good)), `tape source ${JSON.stringify(good)} passes`);
    assertAccepted(runCheck(sample.replace(figureLine, figureLine.replace('Example Market Data', good))), `figure source ${JSON.stringify(good)} passes`);
  }
});

test('the daily gate does not let decoy figure-table columns hide a placeholder or blank real column (decoy columns)', () => {
  const sample = dailySample();
  const figureHeader = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  const figureSep = '|---|---|---|---|---|';
  const figureRow = '| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  const block = `${figureHeader}\n${figureSep}\n${figureRow}`;
  assert.ok(sample.includes(block), 'the figure table block exists');
  const replaceFigure = (header, row, sepCount = null) => {
    const cols = header.split('|').length - 2;
    const sep = `|${'---|'.repeat(sepCount ?? cols)}`;
    return sample.replace(block, `${header}\n${sep}\n${row}`);
  };

  // Valid table passes.
  assertAccepted(runCheck(sample), 'the valid Source/Published/As of figure table passes');

  // Decoy 'Source URL' column (valid) beside a real 'Source' column holding N/A fails.
  const decoySource = replaceFigure(
    '| Figure | Value | Source | Source URL | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| S&P 500 | 5123.45 | N/A | https://example.com/data | 2026-12-09 15:00 | 2026-12-09 15:00 |',
  );
  const decoySourceResult = runCheck(decoySource);
  assert.equal(decoySourceResult.status, 1, 'a real Source column with N/A beside a decoy Source URL fails');
  assert.match(decoySourceResult.stdout, /bare-figure/);

  // Decoy 'Published note' beside a blank real Published column fails.
  const decoyPublished = replaceFigure(
    '| Figure | Value | Source | Published note | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| S&P 500 | 5123.45 | Example Market Data | some note |  | 2026-12-09 15:00 |',
  );
  const decoyPubResult = runCheck(decoyPublished);
  assert.equal(decoyPubResult.status, 1, 'a blank real Published column fails despite a decoy note');
  assert.match(decoyPubResult.stdout, /bare-figure|attribution|published/i);

  // Decoy 'As of note' beside a blank real As of column fails.
  const decoyAsOf = replaceFigure(
    '| Figure | Value | Source | Published (Asia/Shanghai) | As of note | As of (Asia/Shanghai) |',
    '| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | some note |  |',
  );
  const decoyAsOfResult = runCheck(decoyAsOf);
  assert.equal(decoyAsOfResult.status, 1, 'a blank real As of column fails despite a decoy note');
  assert.match(decoyAsOfResult.stdout, /bare-figure|attribution|as of/i);

  // Decoy 'Status note' beside a real Source column holding N/A fails.
  const decoyStatus = replaceFigure(
    '| Figure | Value | Status note | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| S&P 500 | 5123.45 | ok | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
  );
  const decoyStatusResult = runCheck(decoyStatus);
  assert.equal(decoyStatusResult.status, 1, 'an N/A real Source column fails despite a decoy Status note');
  assert.match(decoyStatusResult.stdout, /bare-figure|source/i);
});

test('range Context heads reject punctuation-glued label tokens while valid range heads and punctuated sources pass (range heads)', () => {
  const sample = dailySample();
  const contextLine = /^- Context \(derived\):.*$/m;
  const withContext = (line) => sample.replace(contextLine, line);
  const rangeLine = (labelLevel, source = 'Example Market Data') =>
    `- Context (derived): ${labelLevel}; 60-day range 4900–5200, position 74.5% — ${source}, as of 2026-12-09 15:00 (published 2026-12-09 15:00).`;

  for (const [label, labelLevel] of [
    ['US ) cash 150', 'US ) cash 150'],
    ['US ( cash', 'US ( cash'],
    ['US . cash', 'US . cash'],
    ['US ; cash', 'US ; cash'],
  ]) {
    const result = runCheck(withContext(rangeLine(labelLevel)));
    assert.equal(result.status, 1, `range head "${label}" fails the gate`);
    assert.match(result.stdout, /daily-item-context/);
  }

  for (const [label, labelLevel] of [
    ['US 10', 'US 10'],
    ['US — cash 4.5', 'US — cash 4.5'],
    ['gold 2650', 'gold 2650'],
  ]) {
    assertAccepted(runCheck(withContext(rangeLine(labelLevel))), `range head "${label}" passes`);
  }

  for (const source of ['Desk ) — primary note', 'Example ()']) {
    assertAccepted(
      runCheck(withContext(rangeLine('US 10', source))),
      `punctuated source "${source}" is still accepted`,
    );
  }
});

test('an unavailable status column never exempts figure attribution, and refused cells still fail (figure unavailable status)', () => {
  const sample = dailySample();
  const figureHeader = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  const figureSep = '|---|---|---|---|---|';
  const figureRow = '| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  const block = `${figureHeader}\n${figureSep}\n${figureRow}`;
  assert.ok(sample.includes(block), 'the figure table block exists');
  const withTable = (header, row) => {
    const cols = header.split('|').length - 2;
    return sample.replace(block, `${header}\n|${'---|'.repeat(cols)}\n${row}`);
  };
  const statusHeaders = ['Status', 'Status note', 'Status (note)', 'Status (derived)'];
  for (const statusHeader of statusHeaders) {
    for (const source of ['N/A', 'not recorded', '']) {
      const table = withTable(
        `| Figure | ${statusHeader} | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |`,
        `| S&P 500 | unavailable | 5123.45 | ${source} | 2026-12-09 15:00 | 2026-12-09 15:00 |`,
      );
      const result = runCheck(table);
      assert.equal(result.status, 1, `${statusHeader} unavailable with Source "${source}" fails`);
      assert.match(result.stdout, /bare-figure/);
    }
    for (const statusValue of ['ok', 'closed', 'Available']) {
      const table = withTable(
        `| Figure | ${statusHeader} | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |`,
        `| S&P 500 | ${statusValue} | 5123.45 | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |`,
      );
      const result = runCheck(table);
      assert.equal(result.status, 1, `${statusHeader}=${statusValue} with N/A Source still fails`);
      assert.match(result.stdout, /bare-figure \(source\)/);
    }
  }

  const blankPublished = withTable(
    '| Figure | Status | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| S&P 500 | unavailable | 5123.45 | Example Market Data |  | 2026-12-09 15:00 |',
  );
  const pubResult = runCheck(blankPublished);
  assert.equal(pubResult.status, 1, 'a blank Published on an unavailable-row figure fails');
  assert.match(pubResult.stdout, /bare-figure/);

  const blankAsOf = withTable(
    '| Figure | Status | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| S&P 500 | unavailable | 5123.45 | Example Market Data | 2026-12-09 15:00 |  |',
  );
  const asOfResult = runCheck(blankAsOf);
  assert.equal(asOfResult.status, 1, 'a blank As of on an unavailable-row figure fails');
  assert.match(asOfResult.stdout, /bare-figure/);

  assertAccepted(runCheck(sample), 'the valid figure table (real Source/Published/As of, no status) passes');

  // Tape unavailable row: all dashes passes; a numeric value on an unavailable row still fails.
  const lines = sample.split('\n');
  const copperLine = lines.find((line) => line.startsWith('| copper | unavailable |'));
  assert.ok(copperLine, 'the unavailable tape row exists');
  assertAccepted(runCheck(sample), 'the dash-only unavailable tape row passes');
  const headers = lines.find((line) => line.startsWith('| Instrument | Status | Value |')).split('|').slice(1, -1).map((c) => c.trim());
  const valueAt = headers.indexOf('Value');
  const cells = copperLine.split('|').slice(1, -1).map((c) => c.trim());
  cells[valueAt] = '4.2';
  const numericValue = runCheck(sample.replace(copperLine, `| ${cells.join(' | ')} |`));
  assert.equal(numericValue.status, 1, 'a numeric value on an unavailable tape row fails');
  assert.match(numericValue.stdout, /daily-tape-value|unavailable/);
});

test('a tape-shaped table under an item or in Market summary still requires real figure attribution (tape-shaped tables)', () => {
  const sample = dailySample();
  const header = TAPE_MARKDOWN_HEADER;
  const sep = `|${'---|'.repeat(10)}`;
  const row = (source, published, asOf, value = '4.2') =>
    `| S&P 500 | unavailable | ${value} | — | — | — | — | ${source} | ${published} | ${asOf} |`;
  const table = (r) => `${header}\n${sep}\n${r}`;
  const underItem = (r) => sample.replace('\n### 2.', `\n${table(r)}\n### 2.`);

  for (const source of ['N/A', 'not recorded', '']) {
    const result = runCheck(underItem(row(source, '2026-12-09 15:00', '2026-12-09 15:00')));
    assert.equal(result.status, 1, `item tape-shaped table with Source "${source}" fails`);
    assert.match(result.stdout, /bare-figure \(source\)/);
  }
  const blankPublished = runCheck(underItem(row('Example Market Data', '', '2026-12-09 15:00')));
  assert.equal(blankPublished.status, 1, 'item tape-shaped table with blank Published fails');
  assert.match(blankPublished.stdout, /bare-figure/);
  const blankAsOf = runCheck(underItem(row('Example Market Data', '2026-12-09 15:00', '')));
  assert.equal(blankAsOf.status, 1, 'item tape-shaped table with blank As of fails');
  assert.match(blankAsOf.stdout, /bare-figure/);

  // The same tape-shaped table appended in Market summary fails too.
  const inSummary = sample.replace(
    '\n## Selected items',
    `\n${table(row('N/A', '2026-12-09 15:00', '2026-12-09 15:00'))}\n\n## Selected items`,
  );
  const summaryResult = runCheck(inSummary);
  assert.equal(summaryResult.status, 1, 'a tape-shaped table in Market summary with N/A source fails');
  assert.match(summaryResult.stdout, /bare-figure|daily-tape|source/i);

  // Genuine all-dash daily tape unavailable row passes; numeric-value unavailable row fails.
  assertAccepted(runCheck(sample), 'the genuine all-dash unavailable tape row passes');
  const lines = sample.split('\n');
  const copperLine = lines.find((line) => line.startsWith('| copper | unavailable |'));
  const headers = lines.find((line) => line.startsWith('| Instrument | Status | Value |')).split('|').slice(1, -1).map((c) => c.trim());
  const valueAt = headers.indexOf('Value');
  const cells = copperLine.split('|').slice(1, -1).map((c) => c.trim());
  cells[valueAt] = '4.2';
  const numeric = runCheck(sample.replace(copperLine, `| ${cells.join(' | ')} |`));
  assert.equal(numeric.status, 1, 'a numeric value unavailable tape row fails');
  assert.match(numeric.stdout, /daily-tape-value/);
});

test('figure-table note/parenthetical decoy columns never hide a missing or blank real column (figure note columns)', () => {
  const sample = dailySample();
  const figureHeader = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  const figureSep = '|---|---|---|---|---|';
  const figureRow = '| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  const block = `${figureHeader}\n${figureSep}\n${figureRow}`;
  assert.ok(sample.includes(block), 'the figure table block exists');
  const withTable = (header, row) => {
    const cols = header.split('|').length - 2;
    return sample.replace(block, `${header}\n|${'---|'.repeat(cols)}\n${row}`);
  };

  const sourceNote = withTable(
    '| Figure | Value | Source (note) | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| S&P 500 | 5123.45 | note ok | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
  );
  const sourceNoteResult = runCheck(sourceNote);
  assert.equal(sourceNoteResult.status, 1, 'Source (note) does not hide a real Source N/A');
  assert.match(sourceNoteResult.stdout, /bare-figure \(source\)/);

  const publishedNote = withTable(
    '| Figure | Value | Source | Published (note) | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| S&P 500 | 5123.45 | Example Market Data | note ok |  | 2026-12-09 15:00 |',
  );
  const publishedNoteResult = runCheck(publishedNote);
  assert.equal(publishedNoteResult.status, 1, 'Published (note) does not hide a blank real Published');
  assert.match(publishedNoteResult.stdout, /bare-figure \(published\)/);

  const asOfNote = withTable(
    '| Figure | Value | Source | Published (Asia/Shanghai) | As of (note) | As of (Asia/Shanghai) |',
    '| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | note ok |  |',
  );
  const asOfNoteResult = runCheck(asOfNote);
  assert.equal(asOfNoteResult.status, 1, 'As of (note) does not hide a blank real As of');
  assert.match(asOfNoteResult.stdout, /bare-figure \(as of\)/);

  const valueNote = withTable(
    '| Figure | Value (note) | Value | Status | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| S&P 500 | — | 4.2 | unavailable | — | — | — |',
  );
  const valueNoteResult = runCheck(valueNote);
  assert.equal(valueNoteResult.status, 1, 'Value (note) dash does not hide a real numeric Value without source');
  assert.match(valueNoteResult.stdout, /bare-figure/);

  // Both Source (Asia/Shanghai) and Source (note) columns are checked.
  const sourceChecked = withTable(
    '| Figure | Value | Source (Asia/Shanghai) | Source (note) | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| S&P 500 | 5123.45 | N/A | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |',
  );
  const sourceCheckedResult = runCheck(sourceChecked);
  assert.equal(sourceCheckedResult.status, 1, 'Source (Asia/Shanghai) N/A fails despite Source (note) valid');
  assert.match(sourceCheckedResult.stdout, /bare-figure \(source\)/);

  const sourceNoteChecked = withTable(
    '| Figure | Value | Source (Asia/Shanghai) | Source (note) | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| S&P 500 | 5123.45 | Example Market Data | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
  );
  const sourceNoteCheckedResult = runCheck(sourceNoteChecked);
  assert.equal(sourceNoteCheckedResult.status, 1, 'Source (note) N/A fails despite Source (Asia/Shanghai) valid');
  assert.match(sourceNoteCheckedResult.stdout, /bare-figure \(source\)/);

  assertAccepted(runCheck(sample), 'the valid Published (Asia/Shanghai)/As of (Asia/Shanghai) table passes');
});

test('figure-table alias columns keep the real Source/Published/As of/Value checks (figure alias columns)', () => {
  const sample = dailySample();
  const figureHeader = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  const figureSep = '|---|---|---|---|---|';
  const figureRow = '| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  const block = `${figureHeader}\n${figureSep}\n${figureRow}`;
  assert.ok(sample.includes(block), 'the figure table block exists');
  const withTable = (header, row) => {
    const cols = header.split('|').length - 2;
    return sample.replace(block, `${header}\n|${'---|'.repeat(cols)}\n${row}`);
  };

  const cases = [
    [
      'Source URL valid + Primary source N/A',
      '| Figure | Value | Source URL | Primary source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      '| S&P 500 | 5123.45 | https://ok.example/data | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
      /bare-figure \(source\)/,
    ],
    [
      'Source note valid + Primary source N/A',
      '| Figure | Value | Source note | Primary source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      '| S&P 500 | 5123.45 | note ok | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
      /bare-figure \(source\)/,
    ],
    [
      'Published note text + blank Publication date',
      '| Figure | Value | Source | Published note | Publication date | As of (Asia/Shanghai) |',
      '| S&P 500 | 5123.45 | Example Market Data | note text |  | 2026-12-09 15:00 |',
      /bare-figure \(published\)/,
    ],
    [
      'As of note text + blank Timestamp',
      '| Figure | Value | Source | Published (Asia/Shanghai) | As of note | Timestamp |',
      '| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | note text |  |',
      /bare-figure \(as of\)/,
    ],
    [
      'Value note dash + Amount 4.2 unavailable',
      '| Figure | Value note | Amount | Status | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      '| S&P 500 | — | 4.2 | unavailable | — | — | — |',
      /bare-figure/,
    ],
    [
      'Primary source only N/A',
      '| Figure | Value | Primary source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      '| S&P 500 | 5123.45 | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
      /bare-figure \(source\)/,
    ],
  ];
  for (const [label, header, row, pattern] of cases) {
    const result = runCheck(withTable(header, row));
    assert.equal(result.status, 1, `${label}: fails the gate`);
    assert.match(result.stdout, pattern, `${label}: reports the expected bare-figure rule`);
  }

  const sourceUrlOnly = withTable(
    '| Figure | Value | Source URL | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| S&P 500 | 5123.45 | https://ok.example/data | 2026-12-09 15:00 | 2026-12-09 15:00 |',
  );
  assertAccepted(runCheck(sourceUrlOnly), 'a Source URL-only valid table still passes');
});

test('every source-like, date-like and value-like figure column is validated while all-valid alias tables pass (all figure columns)', () => {
  const sample = dailySample();
  const figureHeader = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  const figureSep = '|---|---|---|---|---|';
  const figureRow = '| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  const block = `${figureHeader}\n${figureSep}\n${figureRow}`;
  assert.ok(sample.includes(block), 'the figure table block exists');
  const withTable = (header, row) => {
    const cols = header.split('|').length - 2;
    return sample.replace(block, `${header}\n|${'---|'.repeat(cols)}\n${row}`);
  };
  const failsWith = (label, header, row, pattern) => {
    const result = runCheck(withTable(header, row));
    assert.equal(result.status, 1, `${label}: fails the gate`);
    assert.match(result.stdout, pattern, `${label}: reports the expected rule`);
  };

  failsWith(
    'Source (note) valid + Primary source N/A',
    '| Figure | Value | Source (note) | Primary source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| S&P 500 | 5123.45 | note ok | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    /bare-figure \(source\)/,
  );
  failsWith(
    'exact Source valid + Primary source N/A',
    '| Figure | Value | Source | Primary source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| S&P 500 | 5123.45 | Example Market Data | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    /bare-figure \(source\)/,
  );
  failsWith(
    'exact Source valid + Source URL N/A',
    '| Figure | Value | Source | Source URL | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| S&P 500 | 5123.45 | Example Market Data | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    /bare-figure \(source\)/,
  );
  failsWith(
    'Published (note) text + Publication date blank',
    '| Figure | Value | Source | Published (note) | Publication date | As of (Asia/Shanghai) |',
    '| S&P 500 | 5123.45 | Example Market Data | note text |  | 2026-12-09 15:00 |',
    /bare-figure \(published\)/,
  );
  failsWith(
    'exact Published valid + Publication blank',
    '| Figure | Value | Source | Published | Publication | As of (Asia/Shanghai) |',
    '| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 |  | 2026-12-09 15:00 |',
    /bare-figure \(published\)/i,
  );
  failsWith(
    'As of (note) text + Timestamp blank',
    '| Figure | Value | Source | Published (Asia/Shanghai) | As of (note) | Timestamp |',
    '| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | note text |  |',
    /bare-figure \(as of\)/,
  );
  failsWith(
    'exact As of valid + Timestamp blank',
    '| Figure | Value | Source | Published (Asia/Shanghai) | As of | Timestamp |',
    '| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |  |',
    /bare-figure \(as of\)/i,
  );
  failsWith(
    'Value (note) dash + Value dash + Amount 4.2 unavailable',
    '| Figure | Value (note) | Value | Amount | Status | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| S&P 500 | — | — | 4.2 | unavailable | — | — | — |',
    /bare-figure/,
  );

  assertAccepted(
    runCheck(withTable(
      '| Figure | Value | Amount | Status | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      '| S&P 500 | 4.2 | 4.3 | ok | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    )),
    'Value + Amount both valid passes',
  );
  assertAccepted(
    runCheck(withTable(
      '| Figure | Value | Source | Source URL | Published (Asia/Shanghai) | Publication date | As of (Asia/Shanghai) | Timestamp |',
      '| S&P 500 | 5123.45 | Example Market Data | https://ok.example/data | 2026-12-09 15:00 | 2026-12-09 14:00 | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    )),
    'all-valid suffix columns pass',
  );
  assertAccepted(
    runCheck(withTable(
      '| Figure | Value | Primary source | Source URL | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      '| S&P 500 | 5123.45 | Example Market Data | https://ok.example/data | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    )),
    'all-valid alias-both tables pass',
  );
  assertAccepted(runCheck(sample), 'the standard valid table passes');
});

test('figure unavailable rows show dashes in every cell and unavailable-only tables are checked (ADV8-1)', () => {
  const sample = dailySample();
  const figureHeader = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  const block = `${figureHeader}\n|---|---|---|---|---|\n| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |`;
  assert.ok(sample.includes(block), 'the figure table block exists');
  const header7 = '| Figure | Status | Value | Unit | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  const sep7 = `|${'---|'.repeat(7)}`;
  const withTable = (header, row) => {
    const cols = header.split('|').length - 2;
    return sample.replace(block, `${header}\n|${'---|'.repeat(cols)}\n${row}`);
  };
  const validRow = '| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  // Keep the original valid figure table for the item, append a second 7-column table after it.
  const appendTable = (row) => sample.replace(block, `${block}\n\n${header7}\n${sep7}\n${row}`);

  for (const [label, row] of [
    ['unavailable with numeric value and unit and valid attribution', '| S&P 500 | unavailable | 5 | u | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['unavailable with dash value and unit but valid attribution', '| S&P 500 | unavailable | — | — | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
  ]) {
    const result = runCheck(appendTable(row));
    assert.equal(result.status, 1, `${label}: fails the gate`);
    assert.match(result.stdout, /bare-figure|unavailable/i);
  }
  assertAccepted(
    runCheck(appendTable('| S&P 500 | unavailable | — | — | — | — | — |')),
    'an unavailable row with all dashes passes',
  );
  const unavailableOnly = runCheck(
    withTable(header7, '| S&P 500 | unavailable | — | — | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'),
  );
  assert.equal(unavailableOnly.status, 1, 'an unavailable-only figure table with real attribution fails');
  assert.match(unavailableOnly.stdout, /bare-figure|unavailable/i);
  assertAccepted(
    runCheck(appendTable('| S&P 500 | ok | 5 | u | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |')),
    'an available figure row with numeric value, unit and valid attribution passes',
  );
  void validRow;
  void withTable;
});

test('figure Published and As of cells (and aliases) must be valid timestamps (ADV8-2)', () => {
  const sample = dailySample();
  const block = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  assert.ok(sample.includes(block), 'the figure block exists');
  const replaceRow = (row, header = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |') => {
    const cols = header.split('|').length - 2;
    return sample.replace(block, `${header}\n|${'---|'.repeat(cols)}\n${row}`);
  };
  for (const bad of ['banana', 'N/A', 'name']) {
    const pub = runCheck(replaceRow(`| S&P 500 | 5123.45 | Example Market Data | ${bad} | 2026-12-09 15:00 |`));
    assert.equal(pub.status, 1, `figure Published "${bad}" fails the gate`);
    assert.match(pub.stdout, /bare-figure \(published\)/);
  }
  const asOfBad = runCheck(replaceRow('| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | banana |'));
  assert.equal(asOfBad.status, 1, 'figure As of "banana" fails');
  assert.match(asOfBad.stdout, /bare-figure \(as of\)/);
  const aliasPub = runCheck(
    replaceRow(
      '| S&P 500 | 5123.45 | Example Market Data | banana | 2026-12-09 15:00 |',
      '| Figure | Value | Source | Publication date | As of (Asia/Shanghai) |',
    ),
  );
  assert.equal(aliasPub.status, 1, 'alias Publication date "banana" fails');
  const aliasTs = runCheck(
    replaceRow(
      '| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | banana |',
      '| Figure | Value | Source | Published (Asia/Shanghai) | Timestamp |',
    ),
  );
  assert.equal(aliasTs.status, 1, 'alias Timestamp "banana" fails');
  for (const good of ['2026-12-09 15:00', '2026-12-09T15:00:00+08:00', '2026-12-09T15:00:00+08', '2026-12-09T15:00:00z']) {
    assertAccepted(
      runCheck(replaceRow(`| S&P 500 | 5123.45 | Example Market Data | ${good} | ${good} |`)),
      `figure timestamps "${good}" pass`,
    );
  }
});

test('NA-variant sources and Context heads are refused while NA Corp family stays valid (ADV8-3)', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const header = lines.find((line) => line.startsWith('| Instrument | Status | Value |')).split('|').slice(1, -1).map((c) => c.trim());
  const spLine = lines.find((line) => line.startsWith('| S&P 500 |'));
  const figureLine = lines.find((line) => line.startsWith('| S&P 500 | 5123.45 |'));
  const sourceAt = header.indexOf('Source');
  const setSource = (value) => {
    const cells = spLine.split('|').slice(1, -1).map((c) => c.trim());
    cells[sourceAt] = value;
    return sample.replace(spLine, `| ${cells.join(' | ')} |`);
  };
  const contextLine = /^- Context \(derived\):.*$/m;
  const withContext = (line) => sample.replace(contextLine, line);
  for (const bad of ['Example N A', 'Example n a', 'Example n_a', 'Example n-a', 'NA2']) {
    assert.equal(runCheck(setSource(bad)).status, 1, `tape source ${JSON.stringify(bad)} fails`);
    assert.equal(runCheck(sample.replace(figureLine, figureLine.replace('Example Market Data', bad))).status, 1, `figure source ${JSON.stringify(bad)} fails`);
  }
  for (const good of ['NA Corp', 'N.A. Corp', 'N/A Corp', 'NA École', 'NA & Co', 'NA Corp2']) {
    assertAccepted(runCheck(setSource(good)), `tape source "${good}" passes`);
  }
  const rangeLine = (labelLevel) =>
    `- Context (derived): ${labelLevel}; 60-day range 4900–5200, position 74.5% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).`;
  const policyLine = (labelLevel) =>
    `- Context (derived): ${labelLevel}; last changed 2026-06-12 — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).`;
  for (const bad of ['Synthetic N A 4.5', 'Synthetic n_a 4.5', 'Synthetic n-a 4.5']) {
    const result = runCheck(withContext(rangeLine(bad)));
    assert.equal(result.status, 1, `range head "${bad}" fails`);
    assert.match(result.stdout, /daily-item-context/);
  }
  for (const bad of ['Bank of England N A 4.50', 'Bank of England n-a label 4.50', 'Bank of England n_a 4.30']) {
    const result = runCheck(withContext(policyLine(bad)));
    assert.equal(result.status, 1, `policy head "${bad}" fails`);
    assert.match(result.stdout, /daily-item-context/);
  }
  assertAccepted(
    runCheck(withContext(rangeLine('US 10-year yield 4.15'))),
    'US 10-year yield 4.15 range head passes',
  );
});

test('item outlets with a trailing placeholder phrase after an em dash fail daily-item-source (ADV8-4)', () => {
  const sample = dailySample();
  const replaceOutlet = (line) => sample.replace('- Source: Example Wire — https://example.com/a', line);
  for (const line of [
    '- Source: Example — n/a',
    '- Source: Example — not recorded',
    '- Source: Example — n/a — https://example.com/a',
  ]) {
    const result = runCheck(replaceOutlet(line));
    assert.equal(result.status, 1, `${line}: fails the gate`);
    assert.match(result.stdout, /daily-item-source/);
  }
  assertAccepted(runCheck(replaceOutlet('- Source: Example — desk note')), 'a plain em-dash outlet passes');
});

test('figure rows with a dash value still validate source and timestamps, while all-dash unavailable rows pass (ADV9-1)', () => {
  const sample = dailySample();
  const block = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  assert.ok(sample.includes(block), 'the figure block exists');
  const withTable = (header, rows) => {
    const cols = header.split('|').length - 2;
    return sample.replace(block, `${header}\n|${'---|'.repeat(cols)}\n${rows.join('\n')}`);
  };

  const dashNumericSource = runCheck(
    withTable('| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |', [
      '| S&P 500 | — | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    ]),
  );
  assert.equal(dashNumericSource.status, 1, 'dash Value with Source N/A fails');
  assert.match(dashNumericSource.stdout, /bare-figure \(source\)/);

  const dashBadPublished = runCheck(
    withTable('| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |', [
      '| S&P 500 | — | Example Market Data | banana | 2026-12-09 15:00 |',
    ]),
  );
  assert.equal(dashBadPublished.status, 1, 'dash Value with Published banana fails');
  assert.match(dashBadPublished.stdout, /bare-figure \(published\)/);

  const dashValid = runCheck(
    withTable('| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |', [
      '| S&P 500 | — | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    ]),
  );
  assertAccepted(dashValid, 'dash Value with valid attribution passes');

  const openDashBadPublished = runCheck(
    withTable(
      '| Figure | Status | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      ['| S&P 500 | open | — | Example Market Data | banana | 2026-12-09 15:00 |'],
    ),
  );
  assert.equal(openDashBadPublished.status, 1, 'Status open with dash Value and Published banana fails');
  assert.match(openDashBadPublished.stdout, /bare-figure \(published\)/);

  const unavailableDashes = runCheck(
    withTable(
      '| Figure | Status | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      ['| S&P 500 | unavailable | — | — | — | — |'],
    ),
  );
  assertAccepted(unavailableDashes, 'Status unavailable with all dashes passes');

  assertAccepted(runCheck(sample), 'the sample daily passes');

  // The daily tape rules are unchanged: dash unavailable row passes, numeric value fails.
  const lines = sample.split('\n');
  const copperLine = lines.find((line) => line.startsWith('| copper | unavailable |'));
  const headers = lines.find((line) => line.startsWith('| Instrument | Status | Value |')).split('|').slice(1, -1).map((c) => c.trim());
  const valueAt = headers.indexOf('Value');
  const cells = copperLine.split('|').slice(1, -1).map((c) => c.trim());
  cells[valueAt] = '4.2';
  const numeric = runCheck(sample.replace(copperLine, `| ${cells.join(' | ')} |`));
  assert.equal(numeric.status, 1, 'a numeric value on an unavailable tape row still fails');
  assert.match(numeric.stdout, /daily-tape-value/);
});

test('spaced-initial NA variants stay refused while the NA Corp family passes the gate (ADV9-2)', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const header = lines.find((line) => line.startsWith('| Instrument | Status | Value |')).split('|').slice(1, -1).map((c) => c.trim());
  const spLine = lines.find((line) => line.startsWith('| S&P 500 |'));
  const sourceAt = header.indexOf('Source');
  const setSource = (value) => {
    const cells = spLine.split('|').slice(1, -1).map((c) => c.trim());
    cells[sourceAt] = value;
    return sample.replace(spLine, `| ${cells.join(' | ')} |`);
  };
  for (const bad of ['N A Corp', 'Example N A']) {
    assert.equal(runCheck(setSource(bad)).status, 1, `tape source ${JSON.stringify(bad)} fails`);
  }
  for (const good of ['NA Corp', 'N.A. Corp', 'N/A Corp', 'NA École', 'NA & Co', 'NA Corp2']) {
    assertAccepted(runCheck(setSource(good)), `tape source ${JSON.stringify(good)} passes`);
  }
});

test('figure Value cells must be numeric or a dash, and unavailable rows stay all-dash (ADV10-1)', () => {
  const sample = dailySample();
  const block = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  assert.ok(sample.includes(block), 'the figure block exists');
  const withTable = (header, row) => {
    const cols = header.split('|').length - 2;
    return sample.replace(block, `${header}\n|${'---|'.repeat(cols)}\n${row}`);
  };
  const standard = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  for (const bad of ['banana', 'N/A', 'not recorded', '', '1,000', '5%']) {
    const result = runCheck(withTable(standard, `| S&P 500 | ${bad} | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |`));
    assert.equal(result.status, 1, `figure Value ${JSON.stringify(bad)} fails`);
    assert.match(result.stdout, /bare-figure \(value\)/, `figure Value ${JSON.stringify(bad)} reports bare-figure (value)`);
  }
  assertAccepted(
    runCheck(withTable(standard, '| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |')),
    'a numeric Value passes',
  );
  assertAccepted(
    runCheck(withTable(standard, '| S&P 500 | — | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |')),
    'a dash Value with valid attribution passes',
  );

  const withStatus = '| Figure | Status | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  assertAccepted(
    runCheck(withTable(withStatus, '| S&P 500 | unavailable | — | — | — | — |')),
    'an all-dash unavailable row passes',
  );
  const unavailableNumeric = runCheck(
    withTable(withStatus, '| S&P 500 | unavailable | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'),
  );
  assert.equal(unavailableNumeric.status, 1, 'Status unavailable with numeric value fails');
  assert.match(unavailableNumeric.stdout, /bare-figure|unavailable/);

  const valueAndSource = runCheck(
    withTable(standard, '| S&P 500 | banana | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |'),
  );
  assert.equal(valueAndSource.status, 1, 'Value banana + Source N/A fails');
  assert.match(valueAndSource.stdout, /bare-figure \(value\)/);
  assert.match(valueAndSource.stdout, /bare-figure \(source\)/);

  assertAccepted(runCheck(sample), 'the sample daily passes');
});

test('figure tables without a Value column fail, while valid and supplementary tables pass (ADV10-2)', () => {
  const sample = dailySample();
  const block = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  assert.ok(sample.includes(block), 'the figure block exists');
  const withTable = (header, row) => {
    const cols = header.split('|').length - 2;
    return sample.replace(block, `${header}\n|${'---|'.repeat(cols)}\n${row}`);
  };

  const noValue = runCheck(
    withTable(
      '| Figure | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      '| S&P 500 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    ),
  );
  assert.equal(noValue.status, 1, 'a figure table with no Value column fails');
  assert.match(noValue.stdout, /bare-figure \(missing-value-column\)/);

  const unitNoValue = runCheck(
    withTable(
      '| Figure | Unit | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      '| S&P 500 | points | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    ),
  );
  assert.equal(unitNoValue.status, 1, 'a figure table with Unit but no Value column fails');
  assert.match(unitNoValue.stdout, /bare-figure \(missing-value-column\)/);

  const figureOnly = runCheck(withTable('| Figure |', '| S&P 500 |'));
  assert.equal(figureOnly.status, 1, 'a Figure-only table fails');
  assert.match(figureOnly.stdout, /bare-figure|missing-value-column/);

  assertAccepted(
    runCheck(withTable(
      '| Figure | Value | Unit | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      '| S&P 500 | 5123.45 | points | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    )),
    'a valid Figure|Value|Unit table passes',
  );
  assertAccepted(runCheck(sample), 'the standard valid figure table passes');

  // A supplementary Instrument/Status table (no figure columns, no numeric) is skipped/passes.
  const supplementary = `${sample}\n| Instrument | Status |\n|---|---|\n| S&P 500 | open |\n`;
  assertAccepted(runCheck(supplementary), 'a supplementary Instrument/Status table passes');

  // Instrument/Reading numeric without attribution still fails missing-attribution-columns.
  const numericNoAttribution = `${sample}\n| Instrument | Reading |\n|---|---|\n| S&P 500 | 5123.45 |\n`;
  const numericResult = runCheck(numericNoAttribution);
  assert.equal(numericResult.status, 1, 'an unattributed numeric Instrument/Reading table fails');
  assert.match(numericResult.stdout, /missing-attribution-columns|bare-figure/);

  const sourceNA = runCheck(
    withTable(
      '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      '| S&P 500 | 5123.45 | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    ),
  );
  assert.equal(sourceNA.status, 1, 'a figure Value table with Source N/A fails');
  assert.match(sourceNA.stdout, /bare-figure \(source\)/);
});

test('figure-like tables without a Value column fail missing-value-column, while comparison tables are not figure tables (figure-like tables)', () => {
  const sample = dailySample();
  const block = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  assert.ok(sample.includes(block), 'the figure block exists');
  const withTable = (header, row) => {
    const cols = header.split('|').length - 2;
    return sample.replace(block, `${header}\n|${'---|'.repeat(cols)}\n${row}`);
  };

  const trendLike = runCheck(
    withTable(
      '| Figure | Direction | Regime label | Base rate | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      '| S&P 500 | up | neutral | 50% | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    ),
  );
  assert.equal(trendLike.status, 1, 'a Figure + Direction/Regime/Base rate table without Value fails');
  assert.match(trendLike.stdout, /bare-figure \(missing-value-column\)/);

  const comparisonLike = runCheck(
    withTable(
      '| Figure | Previous | Current | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      '| S&P 500 | 5090 | 5123.45 | 33.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    ),
  );
  assert.equal(comparisonLike.status, 1, 'a Figure + Previous/Current/Change table without Value fails');
  assert.match(comparisonLike.stdout, /bare-figure \(missing-value-column\)/);

  const bareDash = runCheck(withTable('| Figure | Direction |', '| S&P 500 | — |'));
  assert.equal(bareDash.status, 1, 'a bare Figure + Direction all-dash table fails');
  assert.match(bareDash.stdout, /missing-value-column/);
  assert.match(bareDash.stdout, /missing-attribution-columns/);

  assertAccepted(runCheck(sample), 'valid figure tables still pass');
});

test('note-first-column figure tables and non-Figure narrative tables are distinguished (note figure tables)', () => {
  const sample = dailySample();
  const block = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  assert.ok(sample.includes(block), 'the figure block exists');
  const withTable = (header, row) => {
    const cols = header.split('|').length - 2;
    return sample.replace(block, `${header}\n|${'---|'.repeat(cols)}\n${row}`);
  };
  const expectFail = (label, header, row, patterns) => {
    const result = runCheck(withTable(header, row));
    assert.equal(result.status, 1, `${label}: fails the gate`);
    for (const pattern of patterns) {
      assert.match(result.stdout, pattern, `${label}: reports ${pattern}`);
    }
  };

  expectFail(
    'Figure (note) | Source | Published | As of with N/A source',
    '| Figure (note) | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| 4.2 | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    [/bare-figure \(source\)/],
  );
  expectFail(
    'Figure (note) | Direction with N/A source and banana times',
    '| Figure (note) | Direction | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| 4.2 | up | N/A | banana | banana |',
    [/bare-figure \(source\)/, /bare-figure \(published\)/, /bare-figure \(as of\)/],
  );
  expectFail(
    'Figure (note) | Amount with N/A source',
    '| Figure (note) | Amount | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| 4.2 | N/A | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    [/bare-figure \(source\)/],
  );
  expectFail(
    'Figure (note) | Value checked for source and times',
    '| Figure (note) | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
    '| 4.2 | 4.2 | N/A | banana | banana |',
    [/bare-figure \(source\)/, /bare-figure \(published\)/, /bare-figure \(as of\)/],
  );
  for (const first of ['Series', 'Instrument', 'Dimension', 'Metric']) {
    expectFail(
      `${first} (note) first-column table with numeric and N/A`,
      `| ${first} (note) | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |`,
      '| S&P 500 | 4.2 | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
      [/bare-figure \(source\)/],
    );
  }

  // A non-numeric Series | Direction narrative table passes without attribution.
  assertAccepted(
    runCheck(`${sample}\n| Series | Direction |\n|---|---|\n| S&P 500 | up |\n`),
    'a non-numeric Series | Direction table passes',
  );
  // Value-optional comparison tables with numeric cells and no attribution still fail missing-attribution-columns.
  for (const [label, table] of [
    [
      'Dimension | Current | Previous | Change',
      '| Dimension | Current | Previous | Change |\n|---|---|---|---|\n| Policy stance | 4.5 | 4.75 | -0.25 |',
    ],
    [
      'Instrument | Previous | Current | Change',
      '| Instrument | Previous | Current | Change |\n|---|---|---|---|\n| S&P 500 | 5090 | 5123.45 | 33.45 |',
    ],
  ]) {
    const result = runCheck(`${sample}\n${table}\n`);
    assert.equal(result.status, 1, `the numeric comparison table "${label}" without attribution fails`);
    assert.match(result.stdout, /bare-figure \(missing-attribution-columns\)/);
  }
  // Comparison and trend tables with valid Source/Published/As-of still pass.
  for (const [label, table] of [
    [
      'Dimension | Current | Previous | Change with attribution',
      '| Dimension | Current | Previous | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|---|\n| Policy stance | 4.5 | 4.75 | -0.25 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    ],
    [
      'Instrument | Previous | Current | Change with attribution',
      '| Instrument | Previous | Current | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|---|\n| S&P 500 | 5090 | 5123.45 | 33.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    ],
    [
      'Series | Direction with attribution',
      '| Series | Direction | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | up | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    ],
  ]) {
    assertAccepted(runCheck(`${sample}\n${table}\n`), `the table "${label}" passes`);
  }

  assertAccepted(runCheck(sample), 'valid Figure tables pass');
});

test('figure Value accepts valid numeric forms and rejects placeholders (ADV11-1)', () => {
  const sample = dailySample();
  const block = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  const withValue = (value) =>
    sample.replace(block, `| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | ${value} | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |`);
  for (const good of ['.5', '5.', '1e3', '1e-7', '1e+21', '-2.5', '+2.5']) {
    assertAccepted(runCheck(withValue(good)), `figure Value "${good}" passes`);
  }
  for (const bad of ['1,000', '5%', 'NaN', 'Infinity', 'banana', '']) {
    const result = runCheck(withValue(bad));
    assert.equal(result.status, 1, `figure Value "${bad}" fails`);
    assert.match(result.stdout, /bare-figure \(value\)/);
  }
});

test('single keyword non-Figure columns require a Value column, while comparison/trend shapes are value-optional (ADV11-2, ADV11-3)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  for (const column of ['Current', 'Change (derived)', 'Previous', 'Base rate', 'Direction', 'Regime label']) {
    for (const value of ['5123.45', 'banana']) {
      const table = `| Instrument | ${column} | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | ${value} | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |`;
      const result = runCheck(append(table));
      assert.equal(result.status, 1, `Instrument | ${column} (${value}) without Value fails`);
      assert.match(result.stdout, /bare-figure \(missing-value-column\)/);
    }
  }
  for (const [label, table] of [
    ['Dimension | % Change', '| Dimension | % Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| Policy stance | 0.5 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['Dimension | Changes', '| Dimension | Changes | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| Policy stance | 2 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['Series | Regime', '| Series | Regime | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | neutral | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['Series | Shifted', '| Series | Shifted | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | no | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['Series | Regime | Shifted', '| Series | Regime | Shifted | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|\n| S&P 500 | neutral | no | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['Series | Regime label | Base rate', '| Series | Regime label | Base rate | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|\n| S&P 500 | neutral | 50% | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
  ]) {
    assertAccepted(runCheck(append(table)), `${label} with attribution passes`);
  }
});

test('parenthetical derived first-column tables are value-optional, while non-derived Statistic (note) needs attribution (ADV11-4)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  for (const first of ['Band (note)', 'Note (note)', 'Count (note)', 'Statistic (note)']) {
    const table = `| ${first} | Value |\n|---|---|\n| Brier score | 0.12 |`;
    assertAccepted(runCheck(append(table)), `${first} with a derived label passes without attribution`);
  }
  const nonDerived = append('| Statistic (note) | Value |\n|---|---|\n| S&P 500 | 5123.45 |');
  const nonDerivedResult = runCheck(nonDerived);
  assert.equal(nonDerivedResult.status, 1, 'Statistic (note) with a non-derived label fails');
  assert.match(nonDerivedResult.stdout, /bare-figure \(missing-attribution-columns\)/);

  for (const first of ['Band', 'Statistic']) {
    assertAccepted(
      runCheck(append(`| ${first} | Value |\n|---|---|\n| Brier score | 0.12 |`)),
      `exact ${first} with a derived label passes`,
    );
  }
});

test('comparison cells are validated as numeric or narrative while no-attribution comparison tables still fail (ADV11-5)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  const comparison = (current, previous = '4.75', change = '-0.25') =>
    `| Dimension | Current | Previous | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|---|\n| Policy stance | ${current} | ${previous} | ${change} | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |`;
  const banana = runCheck(append(comparison('banana')));
  assert.equal(banana.status, 1, 'a banana Current comparison cell fails');
  assert.match(banana.stdout, /bare-figure \(value\)/);
  const allBanana = runCheck(append(comparison('banana', 'banana', 'banana')));
  assert.equal(allBanana.status, 1, 'all-banana comparison cells fail');
  assert.match(allBanana.stdout, /bare-figure \(value\)/);
  const valid = runCheck(append(comparison('4.5')));
  assertAccepted(valid, 'a numeric attributed comparison table passes');

  const narrative = runCheck(
    append('| Series | Direction | Base rate | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|\n| S&P 500 | up | The base rate cannot be computed | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'),
  );
  assertAccepted(narrative, 'a narrative Base rate "cannot be computed" passes');

  const noAttribution = runCheck(
    append('| Dimension | Current | Previous | Change |\n|---|---|---|---|\n| Policy stance | 4.5 | 4.75 | -0.25 |'),
  );
  assert.equal(noAttribution.status, 1, 'a numeric comparison table without attribution still fails');
  assert.match(noAttribution.stdout, /bare-figure \(missing-attribution-columns\)/);
});

test('nested parenthetical headers are classified by their base anchor name (nested parentheticals)', () => {
  const sample = dailySample();
  const block = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  const append = (table) => `${sample}\n${table}\n`;
  const withTable = (header, row) => {
    const cols = header.split('|').length - 2;
    return sample.replace(block, `${header}\n|${'---|'.repeat(cols)}\n${row}`);
  };

  const figureNested = runCheck(
    withTable(
      '| Figure (note) (x) | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      '| 4.2 | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    ),
  );
  assert.equal(figureNested.status, 1, 'Figure (note) (x) with N/A source fails');
  assert.match(figureNested.stdout, /missing-value-column|bare-figure \(source\)/);

  assertAccepted(
    runCheck(append('| Band (note) (x) | Value |\n|---|---|\n| Brier score | 0.12 |')),
    'Band (note) (x) with a derived note passes',
  );

  const seriesNested = runCheck(
    append('| Series (a) (b) | Direction | Base rate | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|\n| S&P 500 | up | .5 | — | — | — |'),
  );
  assert.equal(seriesNested.status, 1, 'Series (a) (b) with dash attribution fails attribution checks');
  assert.match(seriesNested.stdout, /bare-figure \(source\)|bare-figure \(published\)|bare-figure \(as of\)/);

  const categoryValue = runCheck(
    withTable(
      '| Category | Value (note) (x) | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      '| S&P 500 | abc | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |',
    ),
  );
  assert.equal(categoryValue.status, 1, 'Category | Value (note) (x) with abc and N/A source fails');
  assert.match(categoryValue.stdout, /bare-figure \(value\)/);
  assert.match(categoryValue.stdout, /bare-figure \(source\)/);

  // Single-paren controls unchanged.
  assertAccepted(
    runCheck(append('| Band (note) | Value |\n|---|---|\n| Brier score | 0.12 |')),
    'single-paren Band (note) with derived label still passes',
  );
  const singleSeries = runCheck(
    append('| Series (note) | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | 4.2 | N/A | 2026-12-09 15:00 | 2026-12-09 15:00 |'),
  );
  assert.equal(singleSeries.status, 1, 'single-paren Series (note) with N/A source still fails');
  assert.match(singleSeries.stdout, /bare-figure \(source\)/);
});

test('numeric forms in value-optional tables and daily tape values are accepted while placeholders fail (numeric forms)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;

  const comparison = runCheck(
    append('| Dimension | Current | Previous | Change |\n|---|---|---|---|\n| Policy stance | .5 | 5. | 1e3 |'),
  );
  assert.equal(comparison.status, 1, 'numeric comparison without attribution fails');
  assert.match(comparison.stdout, /bare-figure \(missing-attribution-columns\)/);

  const reading = runCheck(append('| Instrument | Reading |\n|---|---|\n| S&P 500 | .5 |'));
  assert.equal(reading.status, 1, 'unattributed numeric Instrument | Reading fails');
  assert.match(reading.stdout, /bare-figure \(missing-attribution-columns\)/);

  const seriesDash = runCheck(
    append('| Series | Direction | Base rate | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|\n| S&P 500 | up | .5 | — | — | — |'),
  );
  assert.equal(seriesDash.status, 1, 'Series | Direction with .5 and dash attribution fails attribution');
  assert.match(seriesDash.stdout, /bare-figure \(source\)|bare-figure \(published\)|bare-figure \(as of\)/);
  assert.doesNotMatch(seriesDash.stdout, /bare-figure \(value\)/);

  // Daily tape value forms: valid numeric forms pass the value check; placeholders still fail.
  const lines = sample.split('\n');
  const spLine = lines.find((line) => line.startsWith('| S&P 500 |'));
  const headers = lines.find((line) => line.startsWith('| Instrument | Status | Value |')).split('|').slice(1, -1).map((c) => c.trim());
  const valueAt = headers.indexOf('Value');
  const setTapeValue = (value) => {
    const cells = spLine.split('|').slice(1, -1).map((c) => c.trim());
    cells[valueAt] = value;
    return sample.replace(spLine, `| ${cells.join(' | ')} |`);
  };
  for (const good of ['1e-7', '.5', '4.5']) {
    const result = runCheck(setTapeValue(good));
    assert.doesNotMatch(result.stdout, /daily-tape-value/, `tape value "${good}" passes the value check`);
  }
  for (const bad of ['NaN', 'Infinity', 'banana']) {
    const result = runCheck(setTapeValue(bad));
    assert.equal(result.status, 1, `tape value "${bad}" fails`);
    assert.match(result.stdout, /daily-tape-value/);
  }
});

test('comma-grouped and percent figure/comparison/tape values are refused while valid numeric forms pass (ADV12-1)', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const spLine = lines.find((line) => line.startsWith('| S&P 500 |'));
  const headers = lines.find((line) => line.startsWith('| Instrument | Status | Value |')).split('|').slice(1, -1).map((c) => c.trim());
  const cellAt = (line, prefix, value) => {
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    cells[headers.findIndex((h) => h.startsWith(prefix))] = value;
    return sample.replace(line, `| ${cells.join(' | ')} |`);
  };
  for (const bad of ['1,000', '5%']) {
    const result = runCheck(cellAt(spLine, 'Value', bad));
    assert.equal(result.status, 1, `tape Value "${bad}" fails`);
    assert.match(result.stdout, /daily-tape-value/);
    assert.match(result.stdout, /bare-figure \(value\)/);
  }
  const priorGrouped = runCheck(
    cellAt(spLine, 'Prior close', '5,100.00 — Example Market Data, published 2026-12-09 14:00, as of 2026-12-09 15:00'),
  );
  assert.equal(priorGrouped.status, 1, 'prior 5,100.00 fails');
  assert.match(priorGrouped.stdout, /daily-tape-context/);

  const rangeGrouped = runCheck(
    sample.replace(
      /^- Context \(derived\):.*$/m,
      '- Context (derived): S&P 500 5,123.45; 60-day range 4900–5200, position 74.5% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).',
    ),
  );
  assert.equal(rangeGrouped.status, 1, 'range context S&P 500 5,123.45 fails');
  assert.match(rangeGrouped.stdout, /daily-item-context/);

  const append = (table) => `${sample}\n${table}\n`;
  const comparison = (current) =>
    `| Dimension | Current | Previous | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|---|\n| Policy stance | ${current} | 4.75 | -0.25 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |`;
  const groupedCurrent = runCheck(append(comparison('1,000')));
  assert.equal(groupedCurrent.status, 1, 'comparison Current 1,000 fails');
  assert.match(groupedCurrent.stdout, /bare-figure \(value\)/);
  for (const good of ['5%', '5 %', '.5', '5.', '1e3']) {
    assertAccepted(runCheck(append(comparison(good))), `comparison Current "${good}" passes`);
  }

  const readingGrouped = runCheck(append('| Instrument | Reading |\n|---|---|\n| S&P 500 | 1,000 |'));
  assert.equal(readingGrouped.status, 1, 'Instrument | Reading 1,000 fails');
  assert.match(readingGrouped.stdout, /bare-figure \(missing-attribution-columns\)/);

  const block = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  for (const bad of ['1,000', '5%']) {
    const result = runCheck(
      sample.replace(
        block,
        `| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | ${bad} | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |`,
      ),
    );
    assert.equal(result.status, 1, `figure Value "${bad}" fails`);
    assert.match(result.stdout, /bare-figure \(value\)/);
  }
});

test('mixed figure/comparison tables validate their Current cells (ADV12-2)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  const full = (current) =>
    `| Figure | Value | Current | Previous | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|---|---|\n| S&P 500 | 5123.45 | ${current} | 5090 | 33.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |`;
  const fullBad = runCheck(append(full('banana')));
  assert.equal(fullBad.status, 1, 'Figure|Value|Current with banana fails');
  assert.match(fullBad.stdout, /bare-figure \(value\)/);
  assertAccepted(runCheck(append(full('5123.45'))), 'the valid mixed figure/comparison table passes');

  for (const [label, table] of [
    ['Figure|Value|Current', '| Figure | Value | Current | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|\n| S&P 500 | 5123.45 | banana | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['Instrument|Value|Current', '| Instrument | Value | Current | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|\n| S&P 500 | 5123.45 | banana | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
  ]) {
    const result = runCheck(append(table));
    assert.equal(result.status, 1, `${label} Current banana fails`);
    assert.match(result.stdout, /bare-figure \(value\)/);
  }

  const unavailableCurrent = runCheck(
    append('| Dimension | Current | Previous | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|---|\n| Policy stance | unavailable | — | — | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'),
  );
  assertAccepted(unavailableCurrent, 'a narrative/unavailable Current cell with dash siblings and valid attribution is allowed');
});

test('value-optional comparison/trend anchors accept Metric/Reading/Index and synonyms while Instrument/Figure direction tables fail (ADV12-3, ADV12-4)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  for (const [label, table] of [
    ['Metric | Direction | Base rate', '| Metric | Direction | Base rate | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|\n| Policy stance | tightening | 50% | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['Reading | Shifted', '| Reading | Shifted | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| Policy stance | no | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['Index | Regime label', '| Index | Regime label | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| Equilibrium | neutral | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['Dimension | Percent change', '| Dimension | Percent change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| Policy stance | 50% | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['Dimension | Pct change', '| Dimension | Pct change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| Policy stance | 50% | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['Dimension | Delta', '| Dimension | Delta | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| Policy stance | 0.5 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['Series | Base-rate', '| Series | Base-rate | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | 50% | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['Series | Base_rate', '| Series | Base_rate | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | 50% | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['Series | Shift', '| Series | Shift | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | no | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
  ]) {
    assertAccepted(runCheck(append(table)), `${label} with attribution passes`);
  }
  for (const [label, table] of [
    ['Instrument | Direction', '| Instrument | Direction | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | up | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
    ['Figure | Direction', '| Figure | Direction | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | up | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'],
  ]) {
    const result = runCheck(append(table));
    assert.equal(result.status, 1, `${label} without Value fails`);
    assert.match(result.stdout, /bare-figure \(missing-value-column\)/);
  }
});

test('Index What moved note columns with numeric values pass without attribution (ADV12-5)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  for (const [label, table] of [
    ['Index | What moved (note)', '| Index | What moved (note) |\n|---|---|\n| S&P 500 | 12 |'],
    ['Index (note) | What moved (note)', '| Index (note) | What moved (note) |\n|---|---|\n| S&P 500 | 12 |'],
    ['Index | What moved', '| Index | What moved |\n|---|---|\n| S&P 500 | 12 |'],
  ]) {
    assertAccepted(runCheck(append(table)), `${label} numeric passes`);
  }
});

test('unavailable figure rows with comparison columns stay all-dash (unavailable comparison rows)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  const row = (header, cells) => {
    const cols = header.split('|').length - 2;
    return `${header}\n|${'---|'.repeat(cols)}\n| ${cells.join(' | ')} |`;
  };
  const currentHeader = '| Figure | Status | Value | Current | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  for (const [label, cells] of [
    ['unavailable with banana Current and dash attribution', ['S&P 500', 'unavailable', '—', 'banana', '—', '—', '—']],
    ['unavailable with numeric Current and valid attribution', ['S&P 500', 'unavailable', '—', '4.2', 'Example Market Data', '2026-12-09 15:00', '2026-12-09 15:00']],
    ['unavailable with percent Change', ['S&P 500', 'unavailable', '—', '5%', '—', '—', '—']],
  ]) {
    const result = runCheck(append(row(currentHeader, cells)));
    assert.equal(result.status, 1, `${label}: fails`);
    assert.match(result.stdout, /bare-figure \(?value|unavailable|bare-figure/);
  }
  assertAccepted(
    runCheck(append(row(currentHeader, ['S&P 500', 'unavailable', '—', '—', '—', '—', '—']))),
    'the all-dash unavailable comparison row passes',
  );

  const previousHeader = '| Figure | Status | Value | Previous | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  const previousAttributed = runCheck(
    append(row(previousHeader, ['S&P 500', 'unavailable', '—', '4.2', 'Example Market Data', '2026-12-09 15:00', '2026-12-09 15:00'])),
  );
  assert.equal(previousAttributed.status, 1, 'unavailable with attributed non-dash Previous fails');
  assert.match(previousAttributed.stdout, /bare-figure|unavailable/);
});

test('derived tape change/ratio/bar numeric forms and scientific context levels pass (derived numeric forms)', () => {
  const sample = dailySample();
  const block = '| Instrument | Status | Value | Change (derived) | Prior close (source, as of) | Normal-range ratio / moved (derived) | Normal-range bar (series, source, as of) | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  const lines = sample.split('\n');
  const headerAt = lines.findIndex((line) => line.startsWith('| Instrument | Status | Value |'));
  assert.ok(headerAt >= 0 && lines[headerAt] === block, 'the tape header exists');
  const spLine = lines.find((line) => line.startsWith('| S&P 500 |'));
  const barAt = lines[headerAt].split('|').slice(1, -1).map((c) => c.trim()).findIndex((h) => h.startsWith('Normal-range bar'));
  const priorAt = lines[headerAt].split('|').slice(1, -1).map((c) => c.trim()).findIndex((h) => h.startsWith('Prior close'));
  const ratioAt = lines[headerAt].split('|').slice(1, -1).map((c) => c.trim()).findIndex((h) => h.startsWith('Normal-range ratio'));
  const changeAt = lines[headerAt].split('|').slice(1, -1).map((c) => c.trim()).findIndex((h) => h.startsWith('Change'));
  const valueAt = lines[headerAt].split('|').slice(1, -1).map((c) => c.trim()).findIndex((h) => h === 'Value');
  const withRow = (cells) => {
    const next = [...lines];
    next[lines.indexOf(spLine)] = `| ${cells.join(' | ')} |`;
    return next.join('\n');
  };
  const baseCells = spLine.split('|').slice(1, -1).map((c) => c.trim());
  const priorCell = (value) => `${value} — Example Market Data, published 2026-12-09 14:00, as of 2026-12-09 15:00`;
  const barCell = (value) => `${value} — Example Market Data S&P 500 daily closes — Example Market Data, published 2026-12-09 14:00, as of 2026-12-09 15:00`;
  const row = ({ value, change, prior = '99', ratio, bar }) => {
    const cells = [...baseCells];
    cells[valueAt] = value;
    cells[changeAt] = change;
    cells[priorAt] = priorCell(prior);
    cells[ratioAt] = ratio;
    cells[barAt] = barCell(bar);
    return withRow(cells);
  };

  for (const [label, opts] of [
    ['bar .5 ratio 2 moved', { value: '100', change: '+1.00', ratio: '2 — moved', bar: '.5' }],
    ['bar 5. ratio 0.2 not moved', { value: '100', change: '+1.00', ratio: '0.2 — not moved', bar: '5.' }],
    ['bar 1e3 ratio 0.001 not moved', { value: '100', change: '+1.00', ratio: '0.001 — not moved', bar: '1e3' }],
    ['change +.5', { value: '99.5', change: '+.5', ratio: '1 — not moved', bar: '.5' }],
    ['change +5.', { value: '104', change: '+5.', ratio: '1 — not moved', bar: '5.' }],
    ['change +1e0', { value: '100', change: '+1e0', ratio: '2 — moved', bar: '.5' }],
  ]) {
    assertAccepted(runCheck(row(opts)), `${label} passes`);
  }
  for (const bad of ['1,000', '5%']) {
    const result = runCheck(row({ value: '100', change: '+1.00', ratio: '2 — moved', bar: bad }));
    assert.equal(result.status, 1, `bar ${JSON.stringify(bad)} fails`);
    assert.match(result.stdout, /daily-tape-context \(S&P 500:bar\)/);
    assert.match(result.stdout, /daily-tape-context \(S&P 500:ratio\)/);
  }

  const contextLine = (level, position) =>
    `- Context (derived): S&P 500 ${level}; 60-day range 100–300, ${position} — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).`;
  assertAccepted(
    runCheck(sample.replace(/^- Context \(derived\):.*$/m, contextLine('1e22', 'above the 60-day range (5e+21%)'))),
    'a 1e22 level with scientific percentage position passes',
  );
  assertAccepted(runCheck(sample), 'ordinary fixtures are unchanged');
});

test('daily Conflict readings accept valid numeric forms and refuse placeholders (conflict numeric forms)', () => {
  const sample = dailySample();
  const conflictLine = (reading) =>
    `- Conflict: S&P 500 — primary 5123.45 (Example Market Data, as of 2026-12-09T15:00:00+08:00) vs ${reading} (Other Wire, as of 2026-12-09T15:00:00+08:00); marked ambiguous and held out from selection until resolved.`;
  const withConflict = (reading) =>
    sample.replace('\n## Selected items', `\n${conflictLine(reading)}\n\n## Selected items`);
  for (const good of ['.5', '5.', '1e3']) {
    assertAccepted(runCheck(withConflict(good)), `conflict reading "${good}" passes`);
  }
  for (const bad of ['1,000', '5%', 'banana']) {
    const result = runCheck(withConflict(bad));
    assert.equal(result.status, 1, `conflict reading "${bad}" fails`);
    assert.match(result.stdout, /daily-conflict/);
  }
  assertAccepted(runCheck(sample), 'the ordinary daily sample is unchanged');
});

test('comparison and mixed figure/comparison tables validate values and attribution together (ADV13-1)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  const comparison = (current, previous = '4.75', change = '-0.25', source = 'Example Market Data', published = '2026-12-09 15:00', asOf = '2026-12-09 15:00') =>
    `| Dimension | Current | Previous | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|---|\n| Policy stance | ${current} | ${previous} | ${change} | ${source} | ${published} | ${asOf} |`;

  const dashBanana = runCheck(append(comparison('banana', '4.75', '-0.25', '—', '—', '—')));
  assert.equal(dashBanana.status, 1, 'banana Current with dash attribution fails');
  assert.match(dashBanana.stdout, /bare-figure \(value\)/);
  assert.match(dashBanana.stdout, /bare-figure \(source\)/);
  assert.match(dashBanana.stdout, /bare-figure \(published\)/);
  assert.match(dashBanana.stdout, /bare-figure \(as of\)/);

  const allBanana = runCheck(append(comparison('banana', 'banana', 'banana', '—', '—', '—')));
  assert.equal(allBanana.status, 1, 'all-banana comparison with dash attribution fails');
  assert.match(allBanana.stdout, /bare-figure \(value\)/);

  const noAttribution = runCheck(append('| Dimension | Current | Previous | Change |\n|---|---|---|---|\n| Policy stance | banana | banana | banana |'));
  assert.equal(noAttribution.status, 1, 'all-banana comparison without attribution fails');
  assert.match(noAttribution.stdout, /bare-figure \(missing-attribution-columns\)/);

  const mixedDashValue = runCheck(
    append('| Figure | Value | Current | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|\n| S&P 500 | — | banana | — | — | — |'),
  );
  assert.equal(mixedDashValue.status, 1, 'Figure|Value|Current with Value dash and Current banana fails');
  assert.match(mixedDashValue.stdout, /bare-figure \(value\)/);

  assertAccepted(
    runCheck(append('| Figure | Value | Current | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|\n| S&P 500 | — | 5 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |')),
    'Figure|Value|Current with Value dash and numeric Current + valid attribution passes',
  );

  const instrumentValueCurrent = runCheck(
    append('| Instrument | Value | Current | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|---|\n| S&P 500 | 5123.45 | banana | 0.5 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |'),
  );
  assert.equal(instrumentValueCurrent.status, 1, 'non-Figure Instrument|Value|Current|Change with banana Current fails');
  assert.match(instrumentValueCurrent.stdout, /bare-figure \(value\)/);

  assertAccepted(runCheck(append(comparison('4.5'))), 'a valid comparison control still passes');
  assertAccepted(runCheck(sample), 'the ordinary sample is unchanged');
});


test('unavailable figure rows with Direction/Base rate/Reading or comparison columns stay all-dash (ADV13-2)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  const row = (header, cells) => {
    const cols = header.split('|').length - 2;
    return `${header}\n|${'---|'.repeat(cols)}\n| ${cells.join(' | ')} |`;
  };
  for (const [label, header, cells] of [
    [
      'unavailable with Direction up',
      '| Figure | Status | Value | Direction | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      ['S&P 500', 'unavailable', '—', 'up', '—', '—', '—'],
    ],
    [
      'unavailable with Base rate 50%',
      '| Figure | Status | Value | Base rate | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      ['S&P 500', 'unavailable', '—', '50%', '—', '—', '—'],
    ],
    [
      'unavailable with Reading 5',
      '| Figure | Status | Value | Reading | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      ['S&P 500', 'unavailable', '—', '5', '—', '—', '—'],
    ],
  ]) {
    const result = runCheck(append(row(header, cells)));
    assert.equal(result.status, 1, `${label}: fails`);
    assert.match(result.stdout, /bare-figure \(unavailable\)/);
  }
  assertAccepted(
    runCheck(
      append(
        row(
          '| Figure | Status | Value | Direction | Base rate | Reading | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
          ['S&P 500', 'unavailable', '—', '—', '—', '—', '—', '—', '—'],
        ),
      ),
    ),
    'the all-dash unavailable row passes',
  );
  const comparisonBanana = runCheck(
    append(
      `| Figure | Status | Value | Current | Previous | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|---|---|---|\n| S&P 500 | unavailable | — | banana | — | — | — | — | — |`,
    ),
  );
  assert.equal(comparisonBanana.status, 1, 'unavailable comparison row with banana Current fails');
  assert.match(comparisonBanana.stdout, /bare-figure \(value\)|bare-figure \(unavailable\)/);
});

test('overflowing numeric magnitudes are refused everywhere while finite forms pass (ADV13-3)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  const block = '| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | 5123.45 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |';
  const withFigureValue = (value) =>
    sample.replace(block, `| Figure | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|\n| S&P 500 | ${value} | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |`);

  for (const overflow of ['1e309', '1e999', '-1e309']) {
    const figure = runCheck(withFigureValue(overflow));
    assert.equal(figure.status, 1, `figure Value ${overflow} fails`);
    assert.match(figure.stdout, /bare-figure \(value\)/);
    const comparison = runCheck(
      append(
        `| Dimension | Current | Previous | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|---|\n| Policy stance | ${overflow} | 4.75 | -0.25 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |`,
      ),
    );
    assert.equal(comparison.status, 1, `comparison Current ${overflow} fails`);
    assert.match(comparison.stdout, /bare-figure \(value\)/);
  }

  const lines = sample.split('\n');
  const spLine = lines.find((line) => line.startsWith('| S&P 500 |'));
  const headers = lines.find((line) => line.startsWith('| Instrument | Status | Value |')).split('|').slice(1, -1).map((c) => c.trim());
  const cellAt = (prefix, value) => {
    const cells = spLine.split('|').slice(1, -1).map((c) => c.trim());
    cells[headers.findIndex((h) => h.startsWith(prefix))] = value;
    return sample.replace(spLine, `| ${cells.join(' | ')} |`);
  };
  const tapeOverflow = runCheck(cellAt('Value', '1e309'));
  assert.equal(tapeOverflow.status, 1, 'tape Value 1e309 fails');
  assert.match(tapeOverflow.stdout, /daily-tape-value/);
  const priorOverflow = runCheck(
    cellAt('Prior close', '1e309 — Example Market Data, published 2026-12-09 14:00, as of 2026-12-09 15:00'),
  );
  assert.equal(priorOverflow.status, 1, 'prior 1e309 fails');
  assert.match(priorOverflow.stdout, /daily-tape-context/);

  const contextOverflow = runCheck(
    sample.replace(
      /^- Context \(derived\):.*$/m,
      '- Context (derived): S&P 500 1e309; 60-day range 100–300, position 25% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).',
    ),
  );
  assert.equal(contextOverflow.status, 1, 'context level 1e309 fails');
  assert.match(contextOverflow.stdout, /daily-item-context/);
  const positionOverflow = runCheck(
    sample.replace(
      /^- Context \(derived\):.*$/m,
      '- Context (derived): S&P 500 5123.45; 60-day range 100–300, position 1e309% — Example Market Data, as of 2026-12-09 15:00 (published 2026-12-09 15:00).',
    ),
  );
  assert.equal(positionOverflow.status, 1, 'context position 1e309% fails');
  assert.match(positionOverflow.stdout, /daily-item-context/);

  for (const finite of ['.5', '5.', '1e-7', '1e+21', '-2.5', '5e-324']) {
    assertAccepted(runCheck(withFigureValue(finite)), `figure Value ${finite} passes`);
    assertAccepted(
      runCheck(
        append(
          `| Dimension | Current | Previous | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |\n|---|---|---|---|---|---|---|\n| Policy stance | ${finite} | 4.75 | -0.25 | Example Market Data | 2026-12-09 15:00 | 2026-12-09 15:00 |`,
        ),
      ),
      `comparison Current ${finite} passes`,
    );
  }
  assertAccepted(runCheck(sample), 'the ordinary sample is unchanged');
});

test('Dimension|Value|Current variants report missing attribution and value failures together (ADV14-1, residual)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  const table = (header, row) => {
    const cols = header.split('|').length - 2;
    return `${header}\n|${'---|'.repeat(cols)}\n| ${row.join(' | ')} |`;
  };
  const checkBoth = (label, tableText, expectValue = true) => {
    const result = runCheck(append(tableText));
    assert.equal(result.status, 1, `${label}: fails`);
    assert.match(result.stdout, /bare-figure \(missing-attribution-columns\)/, `${label}: missing-attribution-columns`);
    if (expectValue) assert.match(result.stdout, /bare-figure \(value\)/, `${label}: reports value`);
    return result;
  };

  checkBoth(
    'Dimension|Value|Current banana no attribution',
    table('| Dimension | Value | Current |', ['Policy stance', '5', 'banana']),
  );
  for (const bad of ['5%%', '1,000', '1e309', 'N/A']) {
    checkBoth(
      `Dimension|Value|Current ${bad} no attribution`,
      table('| Dimension | Value | Current |', ['Policy stance', '5', bad]),
    );
  }
  checkBoth(
    'Dimension|Value|Current|Source only',
    table('| Dimension | Value | Current | Source |', ['Policy stance', '5', 'banana', 'Example Market Data']),
  );
  checkBoth(
    'Dimension|Value|Current|Previous',
    table('| Dimension | Value | Current | Previous |', ['Policy stance', '5', 'banana', '4.75']),
  );
  checkBoth(
    'Instrument|Value|Current',
    table('| Instrument | Value | Current |', ['S&P 500', '5', 'banana']),
  );

  const missingOnly = checkBoth(
    'Dimension|Value|Current numeric values',
    table('| Dimension | Value | Current |', ['Policy stance', '5', '4.5']),
    false,
  );
  assert.doesNotMatch(missingOnly.stdout, /bare-figure \(value\)/, 'valid numeric values do not report value');

  const withAttribution = runCheck(
    append(table('| Dimension | Value | Current | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |', ['Policy stance', '5', 'banana', 'Example Market Data', '2026-12-09 15:00', '2026-12-09 15:00'])),
  );
  assert.equal(withAttribution.status, 1, 'banana Current with attribution fails');
  assert.match(withAttribution.stdout, /bare-figure \(value\)/);

  const instrumentAllBanana = runCheck(
    append('| Instrument | Current | Previous | Change |\n|---|---|---|---|\n| S&P 500 | banana | banana | banana |'),
  );
  assert.equal(instrumentAllBanana.status, 1, 'Instrument all-banana without attribution fails');
  assert.match(instrumentAllBanana.stdout, /bare-figure \(missing-attribution-columns\)/);
  assert.match(instrumentAllBanana.stdout, /bare-figure \(value\)/);
});

test('unavailable Current cells allow dashes or lone narrative but reject sibling numeric cells (ADV14-2)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  const row = (header, cells) => {
    const cols = header.split('|').length - 2;
    return `${header}\n|${'---|'.repeat(cols)}\n| ${cells.join(' | ')} |`;
  };
  const comparisonHeader = '| Dimension | Current | Previous | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  const withPreviousNumeric = runCheck(
    append(row(comparisonHeader, ['Policy stance', 'unavailable', '4.75', '-0.25', 'Example Market Data', '2026-12-09 15:00', '2026-12-09 15:00'])),
  );
  assert.equal(withPreviousNumeric.status, 1, 'unavailable Current with numeric Previous/Change fails');
  assert.match(withPreviousNumeric.stdout, /bare-figure|unavailable/);

  const figureBase = (header, cells) => append(row(header, cells));
  const baseRate = runCheck(
    figureBase(
      '| Figure | Value | Current | Base rate | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      ['S&P 500', '—', 'unavailable', '50%', 'Example Market Data', '2026-12-09 15:00', '2026-12-09 15:00'],
    ),
  );
  assert.equal(baseRate.status, 1, 'unavailable Current with Base rate 50% fails');
  assert.match(baseRate.stdout, /bare-figure \(unavailable\)/);

  const reading = runCheck(
    figureBase(
      '| Figure | Value | Current | Reading | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      ['S&P 500', '—', 'unavailable', '5', 'Example Market Data', '2026-12-09 15:00', '2026-12-09 15:00'],
    ),
  );
  assert.equal(reading.status, 1, 'unavailable Current with Reading 5 fails');
  assert.match(reading.stdout, /bare-figure \(unavailable\)/);

  assertAccepted(
    runCheck(
      append(row(comparisonHeader, ['Policy stance', 'unavailable', '—', '—', 'Example Market Data', '2026-12-09 15:00', '2026-12-09 15:00'])),
    ),
    'unavailable Current with all other cells dash and valid attribution passes',
  );

  const previousBanana = runCheck(
    append(row(comparisonHeader, ['Policy stance', 'unavailable', 'banana', '-0.25', 'Example Market Data', '2026-12-09 15:00', '2026-12-09 15:00'])),
  );
  assert.equal(previousBanana.status, 1, 'unavailable Current with Previous banana fails');
  assert.match(previousBanana.stdout, /bare-figure \(value\)/);
});

test('metric/reading/measure/series value-optional tables validate comparison columns (ADV14-3)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  const row = (header, cells) => {
    const cols = header.split('|').length - 2;
    return `${header}\n|${'---|'.repeat(cols)}\n| ${cells.join(' | ')} |`;
  };
  const attributed = [
    'Example Market Data',
    '2026-12-09 15:00',
    '2026-12-09 15:00',
  ];
  const cases = [
    [
      'Metric|Current|Direction Current banana',
      '| Metric | Current | Direction | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      ['Policy stance', 'banana', 'up', ...attributed],
    ],
    [
      'Metric|Previous|Regime label Previous banana',
      '| Metric | Previous | Regime label | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      ['Policy stance', 'banana', 'neutral', ...attributed],
    ],
    [
      'Reading|Change|Shifted Change banana',
      '| Reading | Change | Shifted | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      ['Policy stance', 'banana', 'no', ...attributed],
    ],
    [
      'Measure|Delta|Direction Delta banana',
      '| Measure | Delta | Direction | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      ['Policy stance', 'banana', 'up', ...attributed],
    ],
    [
      'Series|Current|Direction Current banana',
      '| Series | Current | Direction | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |',
      ['S&P 500', 'banana', 'up', ...attributed],
    ],
  ];
  for (const [label, header, cells] of cases) {
    const result = runCheck(append(row(header, cells)));
    assert.equal(result.status, 1, `${label}: fails`);
    assert.match(result.stdout, /bare-figure \(value\)/, `${label}: reports value`);
  }

  const noAttribution = runCheck(
    append('| Metric | Current | Direction |\n|---|---|---|\n| Policy stance | banana | up |'),
  );
  assert.equal(noAttribution.status, 1, 'no-attribution Metric Current banana fails');
  assert.match(noAttribution.stdout, /bare-figure \(missing-attribution-columns\)/);
  assert.match(noAttribution.stdout, /bare-figure \(value\)/);

  assertAccepted(
    runCheck(append(row('| Metric | Current | Direction | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |', ['Policy stance', '4.5', 'up', ...attributed]))),
    'a valid Metric|Current|Direction table passes',
  );
  assertAccepted(runCheck(sample), 'the ordinary sample is unchanged');
});

test('Figure-headed comparison tables without Value report missing rules together with value failures (ADV14-1b)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  const row = (header, cells) => {
    const cols = header.split('|').length - 2;
    return `${header}\n|${'---|'.repeat(cols)}\n| ${cells.join(' | ')} |`;
  };
  const expectBoth = (label, tableText, patterns) => {
    const result = runCheck(append(tableText));
    assert.equal(result.status, 1, `${label}: fails`);
    for (const pattern of patterns) {
      assert.match(result.stdout, pattern, `${label}: reports ${pattern}`);
    }
    return result;
  };

  expectBoth(
    'Figure|Current|Previous|Change banana/4.75/-0.25',
    row('| Figure | Current | Previous | Change |', ['S&P 500', 'banana', '4.75', '-0.25']),
    [/missing-value-column/, /missing-attribution-columns/, /bare-figure \(value\)/],
  );

  const cases = [
    ['Figure|Current banana', '| Figure | Current |', ['S&P 500', 'banana']],
    ['Figure|Current|Previous|Change|Source banana', '| Figure | Current | Previous | Change | Source |', ['S&P 500', 'banana', '4.75', '-0.25', 'Example Market Data']],
    ['Figure|Source|Current banana', '| Figure | Source | Current |', ['S&P 500', 'Example Market Data', 'banana']],
    ['Instrument|Source|Current banana', '| Instrument | Source | Current |', ['S&P 500', 'Example Market Data', 'banana']],
    ['Instrument|Current|Source banana', '| Instrument | Current | Source |', ['S&P 500', 'banana', 'Example Market Data']],
    ['Figure|Current|Direction banana no attribution', '| Figure | Current | Direction |', ['S&P 500', 'banana', 'up']],
    ['Instrument|Reading|Current Reading 5 Current banana', '| Instrument | Reading | Current |', ['S&P 500', '5', 'banana']],
  ];
  for (const [label, header, cells] of cases) {
    expectBoth(label, row(header, cells), [/bare-figure \(value\)/, /missing-value-column|missing-attribution-columns/]);
  }

  expectBoth(
    'Figure|Value|Current 5%% no attribution',
    row('| Dimension | Value | Current |', ['Policy stance', '5', '5%%']),
    [/missing-attribution-columns/, /bare-figure \(value\)/],
  );
  expectBoth(
    'Figure|Current 5%% no attribution',
    row('| Figure | Current |', ['S&P 500', '5%%']),
    [/missing-value-column|missing-attribution-columns/, /bare-figure \(value\)/],
  );

  const numericControl = runCheck(append(row('| Figure | Current |', ['S&P 500', '5'])));
  assert.equal(numericControl.status, 1, 'Figure|Current numeric without Value still fails missing checks');
  assert.match(numericControl.stdout, /missing-value-column|missing-attribution-columns/);
  assert.doesNotMatch(numericControl.stdout, /bare-figure \(value\)/, 'a numeric Current does not report value');
  const numericDimension = runCheck(append(row('| Dimension | Value | Current |', ['Policy stance', '5', '4.5'])));
  assert.equal(numericDimension.status, 1, 'Dimension|Value|Current numeric no attribution fails missing attribution');
  assert.match(numericDimension.stdout, /bare-figure \(missing-attribution-columns\)/);
  assert.doesNotMatch(numericDimension.stdout, /bare-figure \(value\)/, 'numeric controls report no value');

  const attributedBanana = runCheck(
    append(row('| Figure | Value | Current | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |', ['S&P 500', '5', 'banana', 'Example Market Data', '2026-12-09 15:00', '2026-12-09 15:00'])),
  );
  assert.equal(attributedBanana.status, 1, 'attributed banana Current fails');
  assert.match(attributedBanana.stdout, /bare-figure \(value\)/);
  assert.doesNotMatch(attributedBanana.stdout, /missing-/, 'attributed banana reports no missing rule');
  assertAccepted(
    runCheck(append(row('| Figure | Value | Current | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |', ['S&P 500', '5', '4.5', 'Example Market Data', '2026-12-09 15:00', '2026-12-09 15:00']))),
    'attributed numeric control passes',
  );
});

test('Dimension|Value|Current unavailable markers report missing-attribution and unavailable rules together (ADV14-2b)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  const row = (header, cells) => {
    const cols = header.split('|').length - 2;
    return `${header}\n|${'---|'.repeat(cols)}\n| ${cells.join(' | ')} |`;
  };
  const checkNoAttr = (label, header, cells, expected, absent = []) => {
    const result = runCheck(append(row(header, cells)));
    assert.equal(result.status, 1, `${label}: fails`);
    for (const pattern of expected) {
      assert.match(result.stdout, pattern, `${label}: reports ${pattern}`);
    }
    for (const pattern of absent) {
      assert.doesNotMatch(result.stdout, pattern, `${label}: does not report ${pattern}`);
    }
    return result;
  };

  checkNoAttr(
    '5|unavailable no attribution',
    '| Dimension | Value | Current |',
    ['Policy stance', '5', 'unavailable'],
    [/missing-attribution-columns/, /bare-figure \(unavailable\)/],
  );
  checkNoAttr(
    'banana|unavailable no attribution',
    '| Dimension | Value | Current |',
    ['Policy stance', 'banana', 'unavailable'],
    [/missing-attribution-columns/, /bare-figure \(unavailable\)/],
  );
  checkNoAttr(
    '—|unavailable no attribution',
    '| Dimension | Value | Current |',
    ['Policy stance', '—', 'unavailable'],
    [/missing-attribution-columns/],
    [/bare-figure \(unavailable\)/],
  );
  checkNoAttr(
    'Value|Unit|Current 5|u|unavailable',
    '| Dimension | Value | Unit | Current |',
    ['Policy stance', '5', 'u', 'unavailable'],
    [/missing-attribution-columns/, /bare-figure \(unavailable\)/],
  );
  checkNoAttr(
    'Value|Current|Previous 5|unavailable|4.75',
    '| Dimension | Value | Current | Previous |',
    ['Policy stance', '5', 'unavailable', '4.75'],
    [/missing-attribution-columns/, /bare-figure \(value\)/, /bare-figure \(unavailable\)/],
  );
  checkNoAttr(
    'Value|Current|Previous 5|unavailable|—',
    '| Dimension | Value | Current | Previous |',
    ['Policy stance', '5', 'unavailable', '—'],
    [/missing-attribution-columns/, /bare-figure \(unavailable\)/],
  );
  checkNoAttr(
    'Source-only 5|unavailable|Example Market Data',
    '| Dimension | Value | Current | Source |',
    ['Policy stance', '5', 'unavailable', 'Example Market Data'],
    [/missing-attribution-columns/, /bare-figure \(unavailable\)/],
  );
  checkNoAttr(
    'extra Base rate 50%',
    '| Dimension | Value | Current | Base rate |',
    ['Policy stance', '5', 'unavailable', '50%'],
    [/missing-attribution-columns/, /bare-figure \(unavailable\)/],
  );

  // Full-attribution controls.
  const fullHeader = '| Dimension | Value | Current | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  const attributed = ['Example Market Data', '2026-12-09 15:00', '2026-12-09 15:00'];
  const numericUnavailable = runCheck(append(row(fullHeader, ['Policy stance', '5', 'unavailable', ...attributed])));
  assert.equal(numericUnavailable.status, 1, '5+unavailable with valid attribution fails');
  assert.match(numericUnavailable.stdout, /bare-figure \(unavailable\)/);

  const valueDashUnavailable = runCheck(append(row(fullHeader, ['Policy stance', '—', 'unavailable', ...attributed])));
  assertAccepted(valueDashUnavailable, 'Value dash + unavailable with valid attribution passes');

  const dashAttribution = runCheck(append(row(fullHeader, ['Policy stance', '5', 'unavailable', '—', '—', '—'])));
  assert.equal(dashAttribution.status, 1, '5+unavailable with dash attribution fails');
  assert.match(dashAttribution.stdout, /bare-figure \(unavailable\)/);

  assertAccepted(
    runCheck(append(row(fullHeader, ['Policy stance', '5', '4.5', ...attributed]))),
    'the ordinary full-attribution numeric control passes',
  );
});

test('Figure|Status|Value tables with unavailable status report missing-attribution with unavailable/value rules (ADV14-2c)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  const row = (header, cells) => {
    const cols = header.split('|').length - 2;
    return `${header}\n|${'---|'.repeat(cols)}\n| ${cells.join(' | ')} |`;
  };
  const checkNoAttr = (label, header, cells, expected, absent = []) => {
    const result = runCheck(append(row(header, cells)));
    assert.equal(result.status, 1, `${label}: fails`);
    for (const pattern of expected) {
      assert.match(result.stdout, pattern, `${label}: reports ${pattern}`);
    }
    for (const pattern of absent) {
      assert.doesNotMatch(result.stdout, pattern, `${label}: does not report ${pattern}`);
    }
    return result;
  };

  checkNoAttr(
    'Status unavailable Value 5 no attribution',
    '| Figure | Status | Value |',
    ['S&P 500', 'unavailable', '5'],
    [/missing-attribution-columns/, /bare-figure \(unavailable\)/],
  );
  checkNoAttr(
    'Status unavailable Value dash no attribution',
    '| Figure | Status | Value |',
    ['S&P 500', 'unavailable', '—'],
    [/missing-attribution-columns/],
    [/bare-figure \(unavailable\)/],
  );
  checkNoAttr(
    'Source-only Value 5',
    '| Figure | Status | Value | Source |',
    ['S&P 500', 'unavailable', '5', 'Example Market Data'],
    [/missing-attribution-columns/, /bare-figure \(unavailable\)/],
  );
  checkNoAttr(
    'Source+Published Value 5',
    '| Figure | Status | Value | Source | Published (Asia/Shanghai) |',
    ['S&P 500', 'unavailable', '5', 'Example Market Data', '2026-12-09 15:00'],
    [/missing-attribution-columns/, /bare-figure \(unavailable\)/],
  );
  checkNoAttr(
    'Base rate 50%',
    '| Figure | Status | Value | Base rate |',
    ['S&P 500', 'unavailable', '—', '50%'],
    [/missing-attribution-columns/, /bare-figure \(unavailable\)/],
  );

  const currentHeader = '| Figure | Status | Value | Current |';
  checkNoAttr('Status unavailable Current 5', currentHeader, ['S&P 500', 'unavailable', '—', '5'], [
    /missing-attribution-columns/,
    /bare-figure \(value\)/,
  ]);
  checkNoAttr('Status unavailable Current —', currentHeader, ['S&P 500', 'unavailable', '—', '—'], [
    /missing-attribution-columns/,
  ], [/bare-figure \(unavailable\)/, /bare-figure \(value\)/]);
  checkNoAttr('Status unavailable Current banana', currentHeader, ['S&P 500', 'unavailable', '—', 'banana'], [
    /missing-attribution-columns/,
    /bare-figure \(value\)/,
  ]);
  checkNoAttr('Status unavailable Current unavailable', currentHeader, ['S&P 500', 'unavailable', '—', 'unavailable'], [
    /missing-attribution-columns/,
  ], [/bare-figure \(unavailable\)/, /bare-figure \(value\)/]);
  checkNoAttr('Status unavailable Value 5 Current 5', currentHeader, ['S&P 500', 'unavailable', '5', '5'], [
    /missing-attribution-columns/,
    /bare-figure \(unavailable\)/,
    /bare-figure \(value\)/,
  ]);

  const fullHeader = '| Figure | Status | Value | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  const attributed = ['Example Market Data', '2026-12-09 15:00', '2026-12-09 15:00'];
  const fullValid = runCheck(append(row(fullHeader, ['S&P 500', 'unavailable', '5', ...attributed])));
  assert.equal(fullValid.status, 1, 'Status unavailable Value 5 with valid attribution fails');
  for (const pattern of [
    /bare-figure \(unavailable\)/,
    /bare-figure \(source\)/,
    /bare-figure \(published\)/,
    /bare-figure \(as of\)/,
  ]) {
    assert.match(fullValid.stdout, pattern, `Status unavailable Value 5 full attribution: ${pattern}`);
  }

  const fullDash = runCheck(append(row(fullHeader, ['S&P 500', 'unavailable', '5', '—', '—', '—'])));
  assert.equal(fullDash.status, 1, 'Status unavailable Value 5 with dash attribution fails');
  assert.match(fullDash.stdout, /bare-figure \(unavailable\)/);
  assert.doesNotMatch(fullDash.stdout, /bare-figure \(source\)/);

  assertAccepted(
    runCheck(append(row(fullHeader, ['S&P 500', 'unavailable', '—', '—', '—', '—']))),
    'Status unavailable Value dash with dash attribution passes',
  );

  const fullCurrent = '| Figure | Status | Value | Current | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  const fullCurrentResult = runCheck(
    append(row(fullCurrent, ['S&P 500', 'unavailable', '—', '5', ...attributed])),
  );
  assert.equal(fullCurrentResult.status, 1, 'Status unavailable Current 5 with full attribution fails');
  assert.match(fullCurrentResult.stdout, /bare-figure \(value\)/);
  assert.match(fullCurrentResult.stdout, /bare-figure \(source\)/);
  assert.match(fullCurrentResult.stdout, /bare-figure \(published\)/);
  assert.match(fullCurrentResult.stdout, /bare-figure \(as of\)/);

  assertAccepted(runCheck(sample), 'the ordinary sample is unchanged');
});

test('comparison tables allow at most one unavailable marker and validate sibling cells (ADV14-2d)', () => {
  const sample = dailySample();
  const append = (table) => `${sample}\n${table}\n`;
  const row = (header, cells) => {
    const cols = header.split('|').length - 2;
    return `${header}\n|${'---|'.repeat(cols)}\n| ${cells.join(' | ')} |`;
  };
  const statusHeader = '| Dimension | Status | Value | Current | Previous | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';

  const twoMarkers = runCheck(
    append(row(statusHeader, ['Policy stance', 'unavailable', '—', 'unavailable', 'unavailable', '—', '—', '—'])),
  );
  assert.equal(twoMarkers.status, 1, 'two unavailable markers fail');
  assert.match(twoMarkers.stdout, /bare-figure \(value\)/);

  const mixedCase = runCheck(
    append(row(statusHeader, ['Policy stance', 'unavailable', '—', 'Unavailable', 'unavailable', '—', '—', '—'])),
  );
  assert.equal(mixedCase.status, 1, 'case-variant two markers fail');
  assert.match(mixedCase.stdout, /bare-figure \(value\)/);

  const noValueHeader = '| Dimension | Status | Current | Previous | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  const noValueTwo = runCheck(
    append(row(noValueHeader, ['Policy stance', 'unavailable', 'unavailable', 'unavailable', 'Example Market Data', '2026-12-09 15:00', '2026-12-09 15:00'])),
  );
  assert.equal(noValueTwo.status, 1, 'no-Value full-attribution two markers fails');
  assert.match(noValueTwo.stdout, /bare-figure/);

  assertAccepted(
    runCheck(append(row(statusHeader, ['Policy stance', 'unavailable', '—', 'unavailable', '—', '—', '—', '—']))),
    'Status unavailable single marker with dashes passes',
  );

  const siblingNumeric = runCheck(
    append(row(statusHeader, ['Policy stance', 'unavailable', '—', 'unavailable', '5', '—', '—', '—'])),
  );
  assert.equal(siblingNumeric.status, 1, 'marker with sibling 5 fails');
  assert.match(siblingNumeric.stdout, /bare-figure \(value\)/);

  const validAttribution = runCheck(
    append(row(statusHeader, ['Policy stance', 'unavailable', '—', 'unavailable', '—', 'Example Market Data', '2026-12-09 15:00', '2026-12-09 15:00'])),
  );
  assert.equal(validAttribution.status, 1, 'marker with valid attribution fails attribution rules');
  assert.match(validAttribution.stdout, /bare-figure \(source\)/);
  assert.match(validAttribution.stdout, /bare-figure \(published\)/);
  assert.match(validAttribution.stdout, /bare-figure \(as of\)/);
  assert.doesNotMatch(validAttribution.stdout, /bare-figure \(value\)/, 'no value failure for the marker row');

  const noAttrHeader = '| Dimension | Status | Value | Current | Previous |';
  const noAttrTwo = runCheck(
    append(row(noAttrHeader, ['Policy stance', 'unavailable', '—', 'unavailable', 'unavailable'])),
  );
  assert.equal(noAttrTwo.status, 1, 'no-attribution Status unavailable two markers fails');
  assert.match(noAttrTwo.stdout, /bare-figure \(missing-attribution-columns\)/);
  assert.match(noAttrTwo.stdout, /bare-figure \(value\)/);

  const normalHeader = '| Dimension | Current | Previous | Change | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';
  const normalTwo = runCheck(
    append(row(normalHeader, ['Policy stance', 'unavailable', 'unavailable', '—', 'Example Market Data', '2026-12-09 15:00', '2026-12-09 15:00'])),
  );
  assert.equal(normalTwo.status, 1, 'non-Status two markers fail');
  assert.match(normalTwo.status === 1 ? normalTwo.stdout : '', /bare-figure \(value\)/);
});

test('quarterly claim-record counts refuse non-number long strings with bounded gate output (observation)', () => {
  const file = fileURLToPath(new URL('../examples/sample-quarterly.md', import.meta.url));
  const sample = fs.readFileSync(file, 'utf8');
  const line = '- Recorded: 4; accepted: 3; self-selected: yes.';
  assert.ok(sample.includes(line), 'the quarterly example carries the claim-record line');
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(5000 - canary.length)}`;
  for (const mutated of [
    sample.replace(line, `- Recorded: ${long}; accepted: 3; self-selected: yes.`),
    sample.replace(line, `- Recorded: 4; accepted: ${long}; self-selected: yes.`),
    sample.replace(line, '- Recorded: long-claims; accepted: 3; self-selected: yes.'),
    sample.replace(line, '- Recorded: 4; accepted: long-accepted; self-selected: yes.'),
  ]) {
    assert.notEqual(mutated, sample, 'fixture mutated');
    const result = runCheck(mutated);
    assert.equal(result.status, 1, 'a non-number claim-record count fails the gate');
    const output = `${result.stdout}${result.stderr}`;
    assert.ok(!output.includes(canary), 'canary absent from gate output');
    assert.ok(!/A{64}/.test(output), 'no 64-char payload run in gate output');
    assert.ok(output.length <= 500, `gate output bounded (${output.length})`);
  }
});

test('long heading and advice payloads are refused with bounded gate output (M-extra)', () => {
  const sample = dailySample();
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4984)}`;

  const headingResult = runCheck(`${sample}\n## ${long}\n`);
  assert.equal(headingResult.status, 1, 'a long unknown heading fails the gate');
  assert.ok(`${headingResult.stdout}${headingResult.stderr}`.length <= 500, 'heading gate output bounded');
  assert.ok(!`${headingResult.stdout}${headingResult.stderr}`.includes(canary), 'heading canary absent');
  assert.ok(!/A{64}/.test(`${headingResult.stdout}${headingResult.stderr}`), 'heading payload run absent');

  const adviceLine = `Consider buying ${long} stocks today.`;
  const adviceSample = sample.replace('\n## Selected items', `\n${adviceLine}\n\n## Selected items`);
  assert.notEqual(adviceSample, sample, 'advice fixture inserted');
  const adviceResult = runCheck(adviceSample);
  assert.equal(adviceResult.status, 1, 'the advice line fails the gate');
  const adviceOutput = `${adviceResult.stdout}${adviceResult.stderr}`;
  assert.ok(adviceOutput.length <= 500, `advice gate output bounded (${adviceOutput.length})`);
  assert.ok(!adviceOutput.includes(canary), 'advice canary absent');
  assert.ok(!/A{64}/.test(adviceOutput), 'advice payload run absent');

  assertAccepted(runCheck(sample), 'the ordinary sample passes');
});

test('the quarterly Claim record requires the canonical Recorded line (ADV20-3)', () => {
  const file = fileURLToPath(new URL('../examples/sample-quarterly.md', import.meta.url));
  const sample = fs.readFileSync(file, 'utf8');
  const line = '- Recorded: 4; accepted: 3; self-selected: yes.';
  assert.ok(sample.includes(line), 'the quarterly example carries the canonical line');
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(200)}`;
  for (const [label, replacement] of [
    ['asterisk bullet', `* Recorded: ${long}; accepted: 3; self-selected: maybe.`],
    ['plus bullet', `+ Recorded: ${long}; accepted: 3; self-selected: yes.`],
    ['no bullet', `Recorded: ${long}; accepted: 3; self-selected: yes.`],
    ['space before colon', `- Recorded : ${long}; accepted: 3; self-selected: yes.`],
    ['numbered', `1. Recorded: ${long}; accepted: 3; self-selected: yes.`],
    ['removed line', null],
  ]) {
    const mutated = replacement === null ? sample.replace(`${line}\n`, '') : sample.replace(line, replacement);
    assert.notEqual(mutated, sample, `${label}: fixture mutated`);
    const result = runCheck(mutated);
    assert.equal(result.status, 1, `${label}: fails the gate`);
    assert.match(result.stdout, /quarterly-claim-record/, `${label}: reports quarterly-claim-record`);
  }
  assertAccepted(runCheck(sample), 'the canonical quarterly sample passes');
  assertAccepted(
    runCheck(sample.replace(line, '- Recorded: 0; accepted: 0; self-selected: no.')),
    'zero recorded and accepted passes',
  );
});

test('the quarterly Claim record accepts case variants and notes, and rejects duplicate Recorded lines (ADV21-3)', () => {
  const file = fileURLToPath(new URL('../examples/sample-quarterly.md', import.meta.url));
  const sample = fs.readFileSync(file, 'utf8');
  const line = '- Recorded: 4; accepted: 3; self-selected: yes.';
  assert.ok(sample.includes(line), 'the quarterly example carries the canonical line');
  for (const [label, replacement] of [
    ['upper YES', '- Recorded: 4; accepted: 3; self-selected: YES.'],
    ['lower recorded', '- recorded: 4; accepted: 3; self-selected: yes.'],
    ['upper RECORDED', '- RECORDED: 4; accepted: 3; self-selected: yes.'],
    ['canonical with note', '- Recorded: 4; accepted: 3; self-selected: yes.\n- Note: sample note.'],
    ['case variant with note', '- RECORDED: 4; accepted: 3; self-selected: YES.\n- Note: sample note.'],
  ]) {
    const mutated = sample.replace(line, replacement);
    assert.notEqual(mutated, sample, `${label}: fixture mutated`);
    assertAccepted(runCheck(mutated), `${label}: passes`);
  }
  for (const [label, replacement] of [
    ['two Recorded lines', '- Recorded: 4; accepted: 3; self-selected: yes.\n- Recorded: 4; accepted: 3; self-selected: yes.'],
    ['malformed count', '- Recorded: four; accepted: 3; self-selected: yes.'],
    ['maybe self-selected', '- Recorded: 4; accepted: 3; self-selected: maybe.'],
  ]) {
    const mutated = sample.replace(line, replacement);
    assert.notEqual(mutated, sample, `${label}: fixture mutated`);
    const result = runCheck(mutated);
    assert.equal(result.status, 1, `${label}: fails the gate`);
    assert.match(result.stdout, /quarterly-claim-record/, `${label}: reports quarterly-claim-record`);
  }
});

function gateSeriesFor(instrument) {
  return `Example Market Data ${instrument} daily closes`;
}

function gateRealRowOverrides(instrument, value, prior, normalRange) {
  return {
    [instrument]: {
      status: 'open',
      value,
      priorClose: {
        value: prior,
        source: 'Example Market Data',
        publicationTime: '2026-12-24T15:00:00+08:00',
        asOf: '2026-12-24T16:00:00+08:00',
        series: gateSeriesFor(instrument),
      },
      normalRange,
      normalRangeSource: 'Example Market Data',
      normalRangeAsOf: '2026-12-27T15:00:00+08:00',
      normalRangePublicationTime: '2026-12-27T14:00:00+08:00',
      series: gateSeriesFor(instrument),
    },
  };
}

function gateRealArtifact(overrides) {
  return renderArtifact({
    cadence: 'daily',
    date: '2026-12-27',
    timeZone: 'Asia/Shanghai',
    generatedAt: '2026-12-27T17:11:00+08:00',
    marketSummary: tapeSummaryRows(overrides),
    clearedBarCount: 0,
    items: [],
    carry: { count: 0, items: [], deferred: 0 },
    retries: [],
    rehearsals: [],
    claimsSettled: [],
    claimInvitation: 'The reader may record about one or two claims this week, chosen by the reader.',
    corrections: null,
  }).markdown;
}

function replaceTapeCell(markdown, instrument, columnPrefix, value) {
  const lines = markdown.split('\n');
  const headerAt = lines.findIndex(
    (line) => line.startsWith('| Instrument | Status | Value |') && line.includes('Change (derived)'),
  );
  assert.ok(headerAt >= 0, 'the tape header exists');
  const headers = lines[headerAt].split('|').slice(1, -1).map((cell) => cell.trim());
  const columnAt = headers.findIndex((heading) => heading.startsWith(columnPrefix));
  assert.ok(columnAt >= 0, `the ${columnPrefix} column exists`);
  const rowAt = lines.findIndex((line, index) => index > headerAt + 1 && line.startsWith(`| ${instrument} |`));
  assert.ok(rowAt >= 0, `the ${instrument} row exists`);
  const cells = lines[rowAt].split('|').slice(1, -1).map((cell) => cell.trim());
  cells[columnAt] = value;
  const next = [...lines];
  next[rowAt] = `| ${cells.join(' | ')} |`;
  return next.join('\n');
}

test('a rendered real-data daily artifact with native precision and basis-point changes passes the gate (H1)', () => {
  const overrides = {
    ...gateRealRowOverrides('US 10-year yield', 5.011, 4.98, 0.064),
    ...gateRealRowOverrides('China 10-year yield', 1.5389, 1.5339, 0.0144),
    ...gateRealRowOverrides('US dollar index', 106.244, 106.109, 0.48),
    ...gateRealRowOverrides('USD/CNH', 6.6845, 6.6794, 0.0067),
    ...gateRealRowOverrides('copper', 5.5125, 5.411, 0.115),
  };
  const markdown = gateRealArtifact(overrides);
  assertAccepted(runCheck(markdown), 'the H1 real-data artifact passes the daily gate');
  assert.match(markdown, /\| US 10-year yield \| open \| 5\.0110 \| \+3\.10 bp \|/);
  assert.match(markdown, /\| China 10-year yield \| open \| 1\.5389 \| \+0\.50 bp \|/);
  assert.match(markdown, /\| US dollar index \| open \| 106\.244 \| \+0\.135 \|/);
  assert.match(markdown, /\| USD\/CNH \| open \| 6\.6845 \| \+0\.0051 \|/);
  assert.match(markdown, /\| copper \| open \| 5\.5125 \| \+0\.1015 \|/);

  const moved = gateRealArtifact(gateRealRowOverrides('China 10-year yield', 1.5638, 1.5456, 0.0145));
  assertAccepted(runCheck(moved), 'the moved China 10-year artifact passes the daily gate');
  assert.match(moved, /\| China 10-year yield \| open \| 1\.5638 \| \+1\.82 bp \|/);
  assert.match(moved, /\| 1\.255 — moved \|/);
});

test('the daily gate enforces per-instrument change units and the rounded-change ratio (H1)', () => {
  const markdown = gateRealArtifact({
    ...gateRealRowOverrides('US 10-year yield', 5.011, 4.98, 0.064),
    ...gateRealRowOverrides('S&P 500', 5123.45, 5100, 20),
  });
  assertAccepted(runCheck(markdown), 'the base real-data artifact passes');

  // A yield row must use the bp form.
  const nativeYieldChange = replaceTapeCell(markdown, 'US 10-year yield', 'Change', '+0.0310');
  const nativeYieldResult = runCheck(nativeYieldChange);
  assert.equal(nativeYieldResult.status, 1, 'a yield row without bp fails');
  assert.match(nativeYieldResult.stdout, /daily-tape-context \(US 10-year yield:change\)/);

  // A non-yield row must not use bp.
  const bpEquityChange = replaceTapeCell(markdown, 'S&P 500', 'Change', '+100.00 bp');
  const bpEquityResult = runCheck(bpEquityChange);
  assert.equal(bpEquityResult.status, 1, 'a non-yield row with bp fails');
  assert.match(bpEquityResult.stdout, /daily-tape-context \(S&P 500:change\)/);

  // The ratio and moved flag must come from the displayed change cell.
  const wrongRatio = replaceTapeCell(
    replaceTapeCell(markdown, 'US 10-year yield', 'Normal-range ratio', '0.469 — not moved'),
    'US 10-year yield',
    'Change',
    '+3.10 bp',
  );
  const wrongRatioResult = runCheck(wrongRatio);
  assert.equal(wrongRatioResult.status, 1, 'a ratio from the unrounded change fails');
  assert.match(wrongRatioResult.stdout, /daily-tape-context \(US 10-year yield:ratio\)/);

  const wrongMoved = replaceTapeCell(
    replaceTapeCell(markdown, 'US 10-year yield', 'Normal-range ratio', '0.484 — moved'),
    'US 10-year yield',
    'Change',
    '+3.10 bp',
  );
  const wrongMovedResult = runCheck(wrongMoved);
  assert.equal(wrongMovedResult.status, 1, 'a moved flag contradicting the displayed change fails');
  assert.match(wrongMovedResult.stdout, /daily-tape-context \(US 10-year yield:ratio\)/);

  const malformedBp = replaceTapeCell(markdown, 'US 10-year yield', 'Change', '+3.10bp');
  const malformedBpResult = runCheck(malformedBp);
  assert.equal(malformedBpResult.status, 1, 'a bp change without the space fails');
  assert.match(malformedBpResult.stdout, /daily-tape-context \(US 10-year yield:change\)/);
});

test('the daily gate accepts and validates a reading own prior close in Conflict and Corroboration lines (J1)', () => {
  const sample = dailySample();
  const insert = (line) => sample.replace('\n## Selected items', `\n${line}\n\n## Selected items`);
  const conflictLine =
    '- Conflict: China 10-year yield — primary 1.5638 (Eastmoney, as of 2026-12-27 16:00) vs 1.543 (CNBC, as of 2026-12-27 17:47; prior close 1.5456 CNBC, as of 2026-12-24 16:00); marked ambiguous and held out from selection until resolved.';
  assertAccepted(runCheck(insert(conflictLine)), 'a Conflict line with a reading own prior close passes');
  const corroborationLine =
    '- Corroboration: China 10-year yield — 1.543 (CNBC, as of 2026-12-27 17:47; prior close 1.5456 CNBC, as of 2026-12-24 16:00); the other reading does not change qualification.';
  assertAccepted(
    runCheck(insert(corroborationLine)),
    'a Corroboration line with a reading own prior close passes',
  );

  const malformedPriors = [
    ['missing prior source', '1.543 (CNBC, as of 2026-12-27 17:47; prior close 1.5456, as of 2026-12-24 16:00)'],
    ['nonnumeric prior value', '1.543 (CNBC, as of 2026-12-27 17:47; prior close abc CNBC, as of 2026-12-24 16:00)'],
    ['missing prior as-of', '1.543 (CNBC, as of 2026-12-27 17:47; prior close 1.5456 CNBC)'],
    ['placeholder prior source', '1.543 (CNBC, as of 2026-12-27 17:47; prior close 1.5456 —, as of 2026-12-24 16:00)'],
    ['invalid prior as-of', '1.543 (CNBC, as of 2026-12-27 17:47; prior close 1.5456 CNBC, as of banana)'],
    ['missing semicolon marker', '1.543 (CNBC, as of 2026-12-27 17:47 prior close 1.5456 CNBC, as of 2026-12-24 16:00)'],
    ['trailing junk', '1.543 (CNBC, as of 2026-12-27 17:47; prior close 1.5456 CNBC, as of 2026-12-24 16:00; extra)'],
  ];
  for (const [label, reading] of malformedPriors) {
    const sampleWith = insert(
      `- Corroboration: China 10-year yield — ${reading}; the other reading does not change qualification.`,
    );
    const result = runCheck(sampleWith);
    assert.equal(result.status, 1, `${label}: the gate rejects the malformed own prior`);
    assert.match(result.stdout, /daily-conflict/, `${label}: reports daily-conflict`);
  }
  for (const [label, reading] of malformedPriors) {
    const sampleWith = insert(
      `- Conflict: China 10-year yield — primary 1.5638 (Eastmoney, as of 2026-12-27 16:00) vs ${reading}; marked ambiguous and held out from selection until resolved.`,
    );
    const result = runCheck(sampleWith);
    assert.equal(result.status, 1, `${label}: the gate rejects a Conflict line with a malformed own prior`);
    assert.match(result.stdout, /daily-conflict/, `${label}: reports daily-conflict on the Conflict line`);
  }
});

test('the daily gate accepts a prior-close source marked (previous-close metadata) and still refuses placeholder sources (J3)', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const headerAt = lines.findIndex((line) => line.startsWith('| Instrument | Status | Value |'));
  assert.ok(headerAt >= 0, 'the tape header exists');
  const headers = lines[headerAt]
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
  const priorAt = headers.findIndex((heading) => heading.startsWith('Prior close'));
  assert.ok(priorAt >= 0, 'the Prior close column exists');
  const rowAt = lines.findIndex(
    (line, index) => index > headerAt + 1 && line.startsWith('| S&P 500 |'),
  );
  assert.ok(rowAt >= 0, 'the S&P 500 row exists');
  const cells = lines[rowAt].split('|').slice(1, -1).map((cell) => cell.trim());
  const originalPrior = cells[priorAt];
  assert.match(originalPrior, / — Example Market Data, published /);
  const mutatePrior = (prior) => {
    const nextCells = [...cells];
    nextCells[priorAt] = prior;
    const nextLines = [...lines];
    nextLines[rowAt] = `| ${nextCells.join(' | ')} |`;
    return nextLines.join('\n');
  };

  const metadataPrior = originalPrior.replace(
    ' — Example Market Data, published ',
    ' — Example Market Data (previous-close metadata), published ',
  );
  assertAccepted(
    runCheck(mutatePrior(metadataPrior)),
    'a prior cell whose source carries (previous-close metadata) is a real source',
  );

  const placeholderPrior = originalPrior.replace(
    ' — Example Market Data, published ',
    ' — Unknown (previous-close metadata), published ',
  );
  const placeholderResult = runCheck(mutatePrior(placeholderPrior));
  assert.equal(placeholderResult.status, 1, 'a placeholder source with the metadata suffix still fails');
  assert.match(placeholderResult.stdout, /daily-tape-context/);

  // A normal prior cell stays accepted unchanged.
  assertAccepted(runCheck(sample), 'normal prior cells stay unchanged and pass');
});

test('the daily gate requires canonical contract or roll-adjusted disclosure on available commodity rows (K3 Important 1)', () => {
  const sample = dailySample();
  const lines = sample.split('\n');
  const headerAt = lines.findIndex((line) => line.startsWith('| Instrument | Status | Value |'));
  assert.ok(headerAt >= 0, 'the tape header exists');
  const headers = lines[headerAt]
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
  const barAt = headers.findIndex((heading) => heading.startsWith('Normal-range bar'));
  assert.ok(barAt >= 0, 'the Normal-range bar column exists');
  const replaceBarSeries = (instrument, series) => {
    const rowAt = lines.findIndex(
      (line, index) => index > headerAt + 1 && line.startsWith(`| ${instrument} |`),
    );
    assert.ok(rowAt >= 0, `${instrument} row exists`);
    const cells = lines[rowAt].split('|').slice(1, -1).map((cell) => cell.trim());
    const cell = cells[barAt];
    const first = cell.indexOf(' — ');
    const second = cell.indexOf(' — ', first + 3);
    assert.ok(first >= 0 && second > first, `${instrument} bar cell has range/series/source parts`);
    cells[barAt] = `${cell.slice(0, first + 3)}${series}${cell.slice(second)}`;
    const nextLines = [...lines];
    nextLines[rowAt] = `| ${cells.join(' | ')} |`;
    return nextLines.join('\n');
  };

  const legacy = runCheck(
    replaceBarSeries('Brent', 'Yahoo Finance BZ=F continuous Brent'),
  );
  assert.equal(legacy.status, 1, 'the legacy handcrafted continuous commodity series is rejected');
  assert.match(legacy.stdout, /daily-tape-context \(Brent:series\)/);

  const noDisclosure = runCheck(
    replaceBarSeries('gold', 'Example Market Data gold February 2027 daily closes'),
  );
  assert.equal(noDisclosure.status, 1, 'an available commodity row without a suffix is rejected');
  assert.match(noDisclosure.stdout, /daily-tape-context \(gold:series\)/);

  assertAccepted(
    runCheck(
      replaceBarSeries(
        'Brent',
        'ICE Brent March 2027 daily settlement (contract: March 2027)',
      ),
    ),
    'the canonical contract disclosure is accepted',
  );
  assertAccepted(
    runCheck(
      replaceBarSeries(
        'gold',
        'Yahoo Finance GC=F roll-adjusted gold (roll-adjusted; roll dates: 2026-11-20, 2026-12-22)',
      ),
    ),
    'the canonical roll-adjusted disclosure with real ordered roll dates is accepted',
  );
  for (const [label, series] of [
    ['invalid roll date', 'Yahoo Finance GC=F roll-adjusted gold (roll-adjusted; roll dates: 2026-02-30)'],
    ['unordered roll dates', 'Yahoo Finance GC=F roll-adjusted gold (roll-adjusted; roll dates: 2026-12-22, 2026-11-20)'],
    ['missing roll dates', 'Yahoo Finance GC=F roll-adjusted gold (roll-adjusted; roll dates: )'],
  ]) {
    const result = runCheck(replaceBarSeries('gold', series));
    assert.equal(result.status, 1, `${label}: malformed roll-adjusted disclosure is rejected`);
    assert.match(result.stdout, /daily-tape-context \(gold:series\)/);
  }
});

test('the gate accepts a conforming incoming carry queue line and a rendered incoming artifact (K2)', () => {
  const withIncoming = dailySample().replace(
    'Cleared the bar: 6.',
    'Cleared the bar: 6.\n\nIncoming carry queue: 3 item(s) merged into the ranking; 1 selected in this run.',
  );
  assertAccepted(runCheck(withIncoming), 'a daily with a consistent incoming carry line');

  const rendered = renderArtifact({
    cadence: 'daily',
    date: DATE,
    timeZone: 'Asia/Shanghai',
    generatedAt: `${DATE} 20:00 (Asia/Shanghai)`,
    marketSummary: tapeSummaryRows(),
    clearedBarCount: 2,
    items: [],
    carry: {
      count: 1,
      items: ['a'],
      deferred: 0,
      incoming: { merged: 3, selected: 1 },
    },
    retries: [],
    rehearsals: [],
    claimsSettled: [],
    claimInvitation: 'About one or two claims a week, chosen by the reader.',
    corrections: null,
  });
  assertAccepted(runCheck(rendered.markdown), 'a rendered artifact with an incoming carry line passes');

  const larger = renderArtifact({
    cadence: 'daily',
    date: DATE,
    timeZone: 'Asia/Shanghai',
    generatedAt: `${DATE} 20:00 (Asia/Shanghai)`,
    marketSummary: tapeSummaryRows(),
    clearedBarCount: 0,
    items: [],
    carry: {
      count: 0,
      items: [],
      deferred: 0,
      incoming: { merged: 6, selected: 2 },
    },
    retries: [],
    rehearsals: [],
    claimsSettled: [],
    claimInvitation: 'About one or two claims a week, chosen by the reader.',
    corrections: null,
  });
  assertAccepted(runCheck(larger.markdown), 'a merged count above five is not confused with the carry cap');
  assertAccepted(runCheck(dailySample()), 'the incoming carry line stays optional');
});

test('the gate rejects malformed or contradictory incoming carry queue lines (K2)', () => {
  const cases = [
    [
      'selected exceeds merged',
      'Incoming carry queue: 2 item(s) merged into the ranking; 3 selected in this run.',
    ],
    [
      'negative merged',
      'Incoming carry queue: -1 item(s) merged into the ranking; 0 selected in this run.',
    ],
    [
      'negative selected',
      'Incoming carry queue: 1 item(s) merged into the ranking; -1 selected in this run.',
    ],
    ['missing selected clause', 'Incoming carry queue: 2 item(s) merged into the ranking.'],
    [
      'malformed item count',
      'Incoming carry queue: 2 items merged into the ranking; 1 selected in this run.',
    ],
    [
      'missing final period',
      'Incoming carry queue: 2 item(s) merged into the ranking; 1 selected in this run',
    ],
    [
      'extra clause',
      'Incoming carry queue: 2 item(s) merged into the ranking; 1 selected in this run; deferred 3.',
    ],
    [
      'non-numeric counts',
      'Incoming carry queue: two item(s) merged into the ranking; one selected in this run.',
    ],
    [
      'reversed fields',
      'Incoming carry queue: 2 item(s) selected in this run; 1 merged into the ranking.',
    ],
    ['bare phrase', 'Incoming carry queue: unknown.'],
  ];
  for (const [label, line] of cases) {
    const result = runCheck(`${dailySample()}\n\n${line}\n`);
    assertRejected(result, label);
    assert.match(result.stdout, /incoming-carry/i, `${label}: the failure names the incoming carry rule`);
  }
  const duplicate = `${dailySample()}\n\nIncoming carry queue: 2 item(s) merged into the ranking; 1 selected in this run.\nIncoming carry queue: 2 item(s) merged into the ranking; 1 selected in this run.\n`;
  const duplicateResult = runCheck(duplicate);
  assertRejected(duplicateResult, 'two incoming carry lines are contradictory');
  assert.match(duplicateResult.stdout, /incoming-carry/i);
});

test('the gate accepts readable parentheses in untrusted prose and corrections while brackets stay escaped (F5 recurrence)', () => {
  const linkLike = '[link](https://example.com/a)';
  const rendered = renderArtifact({
    cadence: 'daily',
    date: DATE,
    timeZone: 'Asia/Shanghai',
    generatedAt: `${DATE} 20:00 (Asia/Shanghai)`,
    marketSummary: tapeSummaryRows(),
    clearedBarCount: 1,
    items: [
      {
        id: 'dev-1',
        headline: `Indexes rise on a policy signal ${linkLike}`,
        domain: 'Global markets',
        mark: 'new',
        publicationTime: `${DATE}T14:00:00+08:00`,
        asOf: `${DATE}T14:30:00+08:00`,
        primary: { outlet: 'Example Wire', url: 'https://example.com/a' },
        corroboration: [],
        figures: [],
        whatChanged: 'The index rose (about 2 per cent) after the report.',
        context: {
          label: 'S&P 500',
          level: 150,
          range: { window: '60-day', low: 100, high: 300 },
          source: 'Example Market Data',
          publicationTime: `${DATE}T15:00:00+08:00`,
          asOf: `${DATE}T15:00:00+08:00`,
        },
      },
    ],
    carry: { count: 0, items: [], deferred: 0 },
    retries: [],
    rehearsals: [],
    claimsSettled: [],
    claimInvitation: 'About one or two claims a week, chosen by the reader.',
    corrections: [
      'Correction: the earlier Brent item (Brent follow-up) compared the March contract ($88.33) with February.',
    ],
  });

  const lines = rendered.markdown.split('\n');
  const headlineLine = lines.find((line) => line.startsWith('### 1.'));
  const changedLine = lines.find((line) => line.startsWith('- What changed:'));
  const correctionLine = lines.find((line) => line.startsWith('- Correction:'));
  assert.ok(headlineLine, 'the rendered item headline is present');
  assert.ok(changedLine, 'the rendered item whatChanged line is present');
  assert.ok(correctionLine, 'the rendered correction line is present');
  assert.ok(
    headlineLine.includes('\\[link\\](https://example.com/a)'),
    'the headline escapes link brackets while keeping parentheses readable',
  );
  assert.ok(!headlineLine.includes(linkLike), 'the headline carries no raw Markdown link delimiter');
  assert.ok(changedLine.includes('(about 2 per cent)'), 'whatChanged keeps literal parentheses');
  assert.doesNotMatch(changedLine, /\\\(|\\\)/, 'whatChanged has no backslash-escaped parentheses');
  assert.ok(correctionLine.includes('(Brent follow-up)'), 'the correction keeps literal parentheses');
  assert.ok(correctionLine.includes('($88.33)'), 'the correction keeps its parenthetical figure');
  assert.doesNotMatch(correctionLine, /\\\(|\\\)/, 'the correction has no backslash-escaped parentheses');
  assertAccepted(runCheck(rendered.markdown), 'the rendered daily with readable parentheses passes the gate');
});
