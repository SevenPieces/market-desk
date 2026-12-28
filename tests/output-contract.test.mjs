/**
 * inc2 / T-11 (R-027, R-032, R-033; design FR-5, FR-10, FR-11, FR-12, FR-13,
 * FR-14, FR-15, 9.1, 9.10's artifact content contract, A.8) — durable contract
 * for `reference/output-contract.md`.
 *
 * CONTRACT
 *   The document states, in a parseable form:
 *   - a `Cadence | Question` table with the five 9.1 cadences in the fixed
 *     daily -> yearly order and their exact 9.1 questions:
 *       Daily: What changed, and through which mechanism?
 *       Weekly: What was the story of the period?
 *       Monthly: Is the regime shifting?
 *       Quarterly: What did I believe, and was I right?
 *       Yearly: What changed in how I think?
 *   - that the weekly comparison is week over week and the monthly comparison
 *     is month over month;
 *   - the no-repeat rule: no cadence repeats another cadence's section under
 *     a different name, and a recurring measure may appear at more than one
 *     cadence only when its window differs and that difference is stated;
 *   - a `Cadence | Required sections` table whose cells list the required
 *     sections separated by `;`, in order, exactly these:
 *       daily: Market summary; Selected items;
 *              Due retries and rehearsal prompts;
 *              Claims settled since the previous run; Claim invitation
 *       weekly: Claims resolved since the previous weekly; Deep treatment;
 *               Coming week's calendar; Explanation gaps;
 *               Week-over-week comparison; Reader's unaided account
 *       monthly: Regime check; Trend and expectation view;
 *                Month-over-month comparison; Learning progress;
 *                Claims due next month; Proxy table; Transmission map;
 *                Practice exposure; Model revision
 *       quarterly: Per-band calibration; Claims resolved in the quarter;
 *                  Judgement audit; Spine progress; Subscription review;
 *                  Bias note; Claim record; Expectation comparison
 *       yearly: Framework diff; Annual calibration review; Spine unchanged;
 *               Letter to self
 *     plus a Corrections section whenever a correction is due; no required
 *     section is omitted or renamed, and no other section is mandatory;
 *   - the explanation rule: every explanation supported by a named source and
 *     consistent with observed prices is presented in full, one named leading
 *     and the others alternatives; the leading explanation is supported by the
 *     most recent named source, and on equal recency the primary source's
 *     version leads.
 *
 * The document does not exist yet, so this file is RED (missing file).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const REQUIRED_SECTIONS = {
  daily: [
    'Market summary',
    'Selected items',
    'Due retries and rehearsal prompts',
    'Claims settled since the previous run',
    'Claim invitation',
  ],
  weekly: [
    'Claims resolved since the previous weekly',
    'Deep treatment',
    "Coming week's calendar",
    'Explanation gaps',
    'Week-over-week comparison',
    "Reader's unaided account",
  ],
  monthly: [
    'Regime check',
    'Trend and expectation view',
    'Month-over-month comparison',
    'Learning progress',
    'Claims due next month',
    'Proxy table',
    'Transmission map',
    'Practice exposure',
    'Model revision',
  ],
  quarterly: [
    'Per-band calibration',
    'Claims resolved in the quarter',
    'Judgement audit',
    'Spine progress',
    'Subscription review',
    'Bias note',
    'Claim record',
    'Expectation comparison',
  ],
  yearly: [
    'Framework diff',
    'Annual calibration review',
    'Spine unchanged',
    'Letter to self',
  ],
};

const NINE_ONE_QUESTIONS = {
  daily: 'What changed, and through which mechanism?',
  weekly: 'What was the story of the period?',
  monthly: 'Is the regime shifting?',
  quarterly: 'What did I believe, and was I right?',
  yearly: 'What changed in how I think?',
};

function readOutputContract() {
  return fs.readFileSync(new URL('../reference/output-contract.md', import.meta.url), 'utf8');
}

function normalize(value) {
  return value.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
}

function sentences(text) {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => normalize(sentence))
    .filter(Boolean);
}

/** Contiguous Markdown table blocks, each an array of trimmed cell arrays. */
function tables(text) {
  const blocks = [];
  let current = null;
  for (const line of text.split('\n')) {
    if (line.trim().startsWith('|')) {
      if (!current) {
        current = [];
        blocks.push(current);
      }
      current.push(line.split('|').slice(1, -1).map((cell) => cell.trim()));
    } else {
      current = null;
    }
  }
  return blocks;
}

function isSeparatorRow(row) {
  return row.every((cell) => /^:?-{2,}:?$/.test(cell));
}

function dataRows(block) {
  return block.slice(2).filter((row) => !isSeparatorRow(row));
}

function findTable(blocks, headerIncludes) {
  for (const block of blocks) {
    const header = block[0]?.map((cell) => cell.toLowerCase()) ?? [];
    if (headerIncludes.every((name) => header.some((cell) => cell.includes(name)))) {
      return block;
    }
  }
  return null;
}

/** Index of the header cell containing `name` (case-insensitive). */
function columnIndex(table, name) {
  const header = table[0].map((cell) => cell.toLowerCase());
  const index = header.findIndex((cell) => cell.includes(name));
  assert.ok(index >= 0, `the table carries a "${name}" column`);
  return index;
}

test('output-contract.md states the five 9.1 cadences and their questions in order', () => {
  const doc = readOutputContract();
  const table = findTable(tables(doc), ['cadence', 'question']);
  assert.ok(table, 'output-contract.md carries a Cadence | Question table');

  const cadenceAt = columnIndex(table, 'cadence');
  const questionAt = columnIndex(table, 'question');
  const actual = new Map(
    dataRows(table).map((row) => [
      row[cadenceAt].toLowerCase().replace(/\s+/g, ' '),
      normalize(row[questionAt]),
    ]),
  );
  assert.deepEqual([...actual.keys()], ['daily', 'weekly', 'monthly', 'quarterly', 'yearly']);
  for (const [cadence, question] of Object.entries(NINE_ONE_QUESTIONS)) {
    assert.equal(actual.get(cadence), question, `the ${cadence} question is the exact 9.1 question`);
  }
});

test('output-contract.md fixes week over week for weekly and month over month for monthly', () => {
  const doc = readOutputContract();
  const table = findTable(tables(doc), ['cadence', 'required']);
  assert.ok(table, 'output-contract.md carries a Cadence | Required sections table');
  const cadenceAt = columnIndex(table, 'cadence');
  const sectionsAt = columnIndex(table, 'required');
  const sections = new Map(
    dataRows(table).map((row) => [
      row[cadenceAt].toLowerCase().replace(/\s+/g, ' '),
      row[sectionsAt].split(';').map((section) => normalize(section)).filter(Boolean),
    ]),
  );

  assert.ok(
    sections.get('weekly').some((section) => /week[\s-]*over[\s-]*week/i.test(section)),
    'the weekly required sections include a week-over-week comparison',
  );
  assert.ok(
    sections.get('monthly').some((section) => /month[\s-]*over[\s-]*month/i.test(section)),
    'the monthly required sections include a month-over-month comparison',
  );
  assert.match(doc, /week[\s-]*over[\s-]*week/i);
  assert.match(doc, /month[\s-]*over[\s-]*month/i);
});

test('output-contract.md states the no-repeat rule and the differing-window condition', () => {
  const doc = readOutputContract();
  const all = sentences(doc);

  const noRepeat = all.find(
    (sentence) =>
      /no\s+cadence/i.test(sentence) &&
      /repeat/i.test(sentence) &&
      /section/i.test(sentence),
  );
  assert.ok(noRepeat, 'states that no cadence repeats another cadence section under a different name');

  const differingWindow = all.find(
    (sentence) =>
      /recurring\s+measure/i.test(sentence) &&
      /window/i.test(sentence) &&
      /(differ|difference)/i.test(sentence) &&
      /(state|stated)/i.test(sentence),
  );
  assert.ok(differingWindow, 'states that a recurring measure may recur only with a stated differing window');
});

test('output-contract.md states the exact required sections of FR-11..FR-15, plus corrections when due', () => {
  const doc = readOutputContract();
  const table = findTable(tables(doc), ['cadence', 'required']);
  assert.ok(table, 'output-contract.md carries a Cadence | Required sections table');

  const cadenceAt = columnIndex(table, 'cadence');
  const sectionsAt = columnIndex(table, 'required');
  const actual = new Map(
    dataRows(table).map((row) => [
      row[cadenceAt].toLowerCase().replace(/\s+/g, ' '),
      row[sectionsAt].split(';').map((section) => normalize(section)).filter(Boolean),
    ]),
  );
  assert.deepEqual([...actual.keys()], ['daily', 'weekly', 'monthly', 'quarterly', 'yearly']);

  for (const [cadence, expected] of Object.entries(REQUIRED_SECTIONS)) {
    assert.deepEqual(actual.get(cadence), expected, `the ${cadence} required sections are exact and in order`);
  }

  const corrections = sentences(doc).find(
    (sentence) => /correction/i.test(sentence) && /section/i.test(sentence) && /(due|whenever|when)/i.test(sentence),
  );
  assert.ok(corrections, 'states that a Corrections section is required whenever a correction is due');

  const exactness = sentences(doc).find(
    (sentence) =>
      /no\s+required\s+section/i.test(sentence) &&
      /(omitted|renamed)/i.test(sentence),
  );
  assert.ok(exactness, 'states that no required section may be omitted or renamed');
});

test('output-contract.md states the explanation rule for price-consistent mechanisms', () => {
  const doc = normalize(readOutputContract());

  assert.match(doc, /in\s+full/i, 'both price-consistent explanations are presented in full');
  assert.match(doc, /most\s+recent\s+named\s+source/i, 'the most recent named source leads');
  assert.match(doc, /leading/i);
  assert.match(doc, /alternative/i, 'the other explanation is named an alternative');
  assert.match(doc, /primary\s+source/i, 'the primary source is the equal-recency tie-break');
  assert.match(doc, /(equal(?:ly)?\s+recen(?:t|cy)|same\s+recency)/i);
  assert.match(
    doc,
    /consistent\s+with\s+observed\s+prices|(?:direction|sign)[^.]{0,160}(?:observed|measured)\s+(?:price\s+)?move/i,
    'price-consistency is the direction of the implied move matching the measured move',
  );
});


test('output-contract.md states the HTML presentation contract (F-2)', () => {
  const text = normalize(readOutputContract());

  assert.match(text, /self-contained/i, 'the HTML is self-contained');
  assert.match(
    text,
    /inline\s+(?:CSS|style|stylesheet)|CSS\s+inline/i,
    'CSS is inline in the document',
  );
  assert.match(
    text,
    /(no|without|never|zero)[^.]{0,100}external\s+(?:asset|assets|stylesheet|script|resource|font|image)/i,
    'no external asset is referenced',
  );
  assert.match(text, /status-ok/, 'the ok status class is named');
  assert.match(text, /status-warn/, 'the warn status class is named');
  assert.match(text, /status-dim/, 'the dim status class is named');
  assert.match(text, /panel/i, 'the panel presentation is named');
  assert.match(
    text,
    /(?:header|section)[^.]{0,140}panel|panel[^.]{0,140}(?:header|section)/i,
    'the header/section panel structure is stated',
  );
});


test('output-contract.md states the static validators are heuristics with known limits (NEW-2)', () => {
  const text = normalize(readOutputContract());
  assert.match(text, /heuristic|safety-net/i, 'the validators are described as heuristics');
  assert.match(text, /not exhaustive|known limitation/i, 'their limits are stated');
});

test('output-contract.md states the admission-filtered due retries, legacy reconciliation and optional retryNote (H2)', () => {
  const doc = readOutputContract();
  const all = sentences(doc);

  const legacy = all.find(
    (sentence) =>
      /legacy/i.test(sentence) &&
      /queued\s+retry/i.test(sentence) &&
      /unadmitted/i.test(sentence) &&
      /append-only/i.test(sentence) &&
      /not\s+edited/i.test(sentence) &&
      /(not\s+carried\s+as\s+due|never\s+presented\s+as\s+due)/i.test(sentence),
  );
  assert.ok(
    legacy,
    'states legacy queued retry records for unadmitted concepts stay in the append-only log untouched and are never presented as due',
  );

  const filtered = all.find(
    (sentence) =>
      /due[- ]retr/i.test(sentence) &&
      /filter/i.test(sentence) &&
      /concept\s+admission/i.test(sentence) &&
      /states?\s+the\s+filter/i.test(sentence),
  );
  assert.ok(filtered, 'states the due-retry computation filters on concept admission and states the filter');

  const note = all.find(
    (sentence) =>
      /observation/i.test(sentence) &&
      /retryNote/i.test(sentence) &&
      /Retry\s+filter:/i.test(sentence) &&
      /Due\s+retries\s+and\s+rehearsal\s+prompts/i.test(sentence),
  );
  assert.ok(
    note,
    'states the run records the filter in its observation and the optional retryNote renders as a Retry filter line in the retries section',
  );

  const text = normalize(doc);
  assert.match(
    text,
    /retryNote[^.]{0,240}(240|escaped|bounded)/i,
    'states the optional retryNote is non-empty, escaped and bounded at 240 characters',
  );
  assert.match(
    text,
    /artifacts?\s+without\s+retryNote[^.]{0,120}unchanged|retryNote[^.]{0,180}unchanged/i,
    'states artifacts without retryNote are unchanged',
  );
});
