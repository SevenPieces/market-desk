/**
 * inc5 / T-22 (R-035, R-048) — durable behavioural contract for
 * `scripts/lib/monthly.mjs`, the monthly artifact content of design FR-13
 * read against FR-9, FR-26, FR-27 and 9.10, plus the monthly renderer path of
 * `scripts/lib/render.mjs` and the shared static gate.
 *
 * `buildMonthlyArtifact(input)` returns a plain frozen object
 * `{ cadence: 'monthly', date, timeZone, month: { start, end }, sections,
 *    records }` whose `sections` keys are exactly the nine monthly required
 * sections of `scripts/lib/contract.mjs` (`REQUIRED_SECTIONS.monthly`), in
 * that order:
 *   Regime check; Trend and expectation view; Month-over-month comparison;
 *   Learning progress; Claims due next month; Proxy table; Transmission map;
 *   Practice exposure; Model revision.
 *
 * CONTRACT (named exports, plain functions/objects, no classes)
 *
 *   buildMonthlyArtifact({
 *     date, timeZone, month: { start, end },
 *     regime: { policyStance, inflation, growth, credit },
 *     trend: { month, domains?, items?, history?, decisions?, expectations? },
 *     tape: { current: [{ instrument, value, driver }], previous: [{ instrument, value }], drivers? },
 *     learning: { concepts?, retries?, deferred? },
 *     claims: [{ id, proposition, resolutionTime, settlingSource }],
 *     proxy: { indices, moves? },
 *     practice: { items?, attempts? },
 *     modelRevision: { text, asOf, recordedAt },
 *     corrections?
 *   }) -> { cadence: 'monthly', date, timeZone, month, sections, records }
 *
 *     - Regime check: `{ month, previousMonth, entries }` with the four
 *       dimensions in FR-13 order — Policy stance, Inflation, Growth, Credit —
 *       each `{ dimension, current, previous, change, source, asOf }` against
 *       the previous month.
 *     - Trend and expectation view: the FR-9 view from `scripts/lib/trend.mjs`.
 *     - Month-over-month comparison: `{ month, previousMonth, rows, drivers }`
 *       for the tape, each row `{ instrument, previousValue, currentValue,
 *       change, direction, driver }`.
 *     - Learning progress: `{ demonstrated, openRetries, deferredReoffers }`
 *       with the demonstrated concept orders, the still-open retry orders and
 *       the deferred concepts re-offered this month with their reasons.
 *     - Claims due next month: `{ count, entries }` for claims whose
 *       resolution time falls in the calendar month after `month.end`, each
 *       naming what would settle it.
 *     - Proxy table, Transmission map and Practice exposure:
 *       `scripts/lib/proxy.mjs` FR-26 content.
 *     - Model revision: `{ text, writtenBy: 'reader', month, asOf,
 *       recordedAt, record }` where `record` is a frozen 9.10
 *       `model_revision` record in state `written` whose content is the
 *       reader's text; the same record appears in `records` so the run stores
 *       it as a record.
 *
 * `renderArtifact(artifact)` renders the monthly artifact as a dated
 * Markdown/HTML pair with header `- Cadence: monthly` and the nine headings in
 * order, file names `<date>-monthly.md` / `<date>-monthly.html`. The rendered
 * Markdown passes `scripts/check-artifact.mjs`, so the shared gate accepts a
 * monthly artifact (its cadence, its nine required sections, its labelled
 * expectations and its attributed figures).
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
import { DOMAINS } from '../scripts/lib/parameters.mjs';
import { renderArtifact } from '../scripts/lib/render.mjs';
import { buildMonthlyArtifact } from '../scripts/lib/monthly.mjs';
import { proposeProxySet } from '../scripts/lib/proxy.mjs';
import {
  regimeAreaForSeries,
  regimeLabel,
  monthlyDirection,
  baseRate,
  buildTrendView,
} from '../scripts/lib/trend.mjs';

const CLI_PATH = fileURLToPath(new URL('../scripts/check-artifact.mjs', import.meta.url));

const DATE = '2026-12-09';
const TIME_ZONE = 'Asia/Shanghai';
const MONTH = {
  start: '2026-12-01T00:00:00+08:00',
  end: '2026-12-31T23:59:59+08:00',
};
const MONTH_KEY = '2026-12';

const INDICES = [
  { name: 'S&P 500', market: 'global', kind: 'public_index' },
  { name: 'Nasdaq 100', market: 'global', kind: 'public_index' },
  { name: 'STOXX 600', market: 'global', kind: 'public_index' },
  { name: 'Nikkei 225', market: 'global', kind: 'public_index' },
  { name: 'CSI 300', market: 'china', kind: 'public_index' },
  { name: 'Hang Seng', market: 'china', kind: 'public_index' },
];

function proxyMoves() {
  return INDICES.map((index, position) => ({
    index: index.name,
    whatMoved: `${index.name} ${position % 2 === 0 ? 'rose' : 'fell'} over the month.`,
    driver: position % 2 === 0 ? 'Policy rates and money' : 'Asset prices',
    transmission: `The driver reached ${index.name} through its own channel.`,
  }));
}

function monthlyInput(overrides = {}) {
  return {
    date: DATE,
    timeZone: TIME_ZONE,
    month: MONTH,
    regime: {
      policyStance: {
        current: 4.5,
        previous: 4.75,
        source: 'Example Central Bank statement',
        publicationTime: '2026-12-01T09:00:00+08:00',
        asOf: '2026-12-09T09:00:00+08:00',
      },
      inflation: {
        current: 2.8,
        previous: 3.0,
        source: 'Example Statistics Office release',
        publicationTime: '2026-12-01T09:00:00+08:00',
        asOf: '2026-12-09T09:00:00+08:00',
      },
      growth: {
        current: 2.1,
        previous: 1.9,
        source: 'Example Statistics Office release',
        publicationTime: '2026-12-01T09:00:00+08:00',
        asOf: '2026-12-09T09:00:00+08:00',
      },
      credit: {
        current: 5.2,
        previous: 5.4,
        source: 'Example Central Bank release',
        publicationTime: '2026-12-01T09:00:00+08:00',
        asOf: '2026-12-09T09:00:00+08:00',
      },
    },
    trend: {
      month: MONTH_KEY,
      domains: DOMAINS,
      items: [],
      history: [],
      decisions: [],
      expectations: [],
    },
    tape: {
      current: [
        { instrument: 'S&P 500', value: 5123.45, driver: 'Policy rates and money', source: 'Example Market Data', publicationTime: '2026-12-11T15:00:00+08:00', asOf: '2026-12-11T15:00:00+08:00' },
        { instrument: 'gold', value: 2650.4, driver: 'Commodity supply shocks', source: 'Example Market Data', publicationTime: '2026-12-11T15:00:00+08:00', asOf: '2026-12-11T15:00:00+08:00' },
      ],
      previous: [
        { instrument: 'S&P 500', value: 5090.0 },
        { instrument: 'gold', value: 2620.0 },
      ],
    },
    learning: {
      concepts: [
        { order: 1, state: 'demonstrated' },
        { order: 2, state: 'demonstrated' },
        { order: 3, state: 'admitted' },
        { order: 4, state: 'deferred' },
      ],
      retries: [
        { conceptOrder: 3, state: 'open' },
        { conceptOrder: 2, state: 'closed' },
      ],
      deferred: [{ order: 4, reason: 'The week was too busy to attempt it.' }],
    },
    claims: [
      {
        id: 'claim-1',
        proposition: 'The example policy rate is unchanged at the January meeting.',
        resolutionTime: '2027-01-15T09:00:00+08:00',
        settlingSource: 'Example Central Bank decision statement',
      },
      {
        id: 'claim-outside',
        proposition: 'An example release later in the year.',
        resolutionTime: '2027-03-01T09:00:00+08:00',
        settlingSource: 'Example Statistics Office release',
      },
    ],
    proxy: { indices: INDICES, moves: proxyMoves() },
    practice: {
      items: [
        { id: 'item-1', state: 'explained', tapeInstrument: 'S&P 500' },
        { id: 'item-2', state: 'explained', tapeInstrument: 'gold' },
        { id: 'item-3', state: 'unread' },
      ],
      attempts: [{ itemId: 'item-1' }, { itemId: 'item-2' }, { itemId: 'item-3' }],
    },
    modelRevision: {
      text: 'I now think the policy rate stays higher for longer than I assumed last month.',
      asOf: '2026-12-09T20:00:00+08:00',
      recordedAt: '2026-12-09T20:05:00+08:00',
    },
    corrections: [],
    ...overrides,
  };
}

function artifact(overrides = {}) {
  return buildMonthlyArtifact(monthlyInput(overrides));
}

test('the monthly artifact carries exactly the nine required sections in order', () => {
  const result = artifact();

  assert.equal(result.cadence, 'monthly');
  assert.deepEqual(result.month, MONTH);
  assert.deepEqual(Object.keys(result.sections), REQUIRED_SECTIONS.monthly);
  assert.deepEqual(Object.keys(result.sections), [
    'Regime check',
    'Trend and expectation view',
    'Month-over-month comparison',
    'Learning progress',
    'Claims due next month',
    'Proxy table',
    'Transmission map',
    'Practice exposure',
    'Model revision',
  ]);
});

test('the regime check compares policy stance, inflation, growth and credit with the previous month', () => {
  const regime = artifact().sections['Regime check'];

  assert.equal(regime.month, MONTH_KEY);
  assert.deepEqual(
    regime.entries.map((entry) => entry.dimension),
    ['Policy stance', 'Inflation', 'Growth', 'Credit'],
  );
  const policy = regime.entries.find((entry) => entry.dimension === 'Policy stance');
  assert.equal(policy.current, 4.5);
  assert.equal(policy.previous, 4.75);
  assert.equal(policy.change, -0.25);
  assert.ok(policy.source.length > 0);
  assert.ok(policy.asOf.length > 0);
});

test('the trend and expectation view is the FR-9 view for every domain', () => {
  const trend = artifact().sections['Trend and expectation view'];

  assert.equal(trend.month, MONTH_KEY);
  assert.equal(trend.views.length, DOMAINS.length);
});

test('the month-over-month comparison carries the tape and its main drivers', () => {
  const comparison = artifact().sections['Month-over-month comparison'];

  assert.equal(comparison.month, MONTH_KEY);
  assert.equal(comparison.rows.length, 2);
  const sp500 = comparison.rows.find((row) => row.instrument === 'S&P 500');
  assert.equal(sp500.previousValue, 5090.0);
  assert.equal(sp500.currentValue, 5123.45);
  assert.equal(sp500.direction, 'up');
  assert.equal(sp500.driver, 'Policy rates and money');
  assert.ok(comparison.drivers.includes('Commodity supply shocks'));
});

test('learning progress lists demonstrated concepts, open retries and deferred re-offers', () => {
  const progress = artifact().sections['Learning progress'];

  assert.deepEqual(progress.demonstrated, [1, 2]);
  assert.deepEqual(progress.openRetries, [3]);
  assert.deepEqual(progress.deferredReoffers, [
    { order: 4, reason: 'The week was too busy to attempt it.' },
  ]);
});

test('claims due next month name what would settle them', () => {
  const due = artifact().sections['Claims due next month'];

  assert.equal(due.count, 1);
  assert.equal(due.entries.length, 1);
  assert.equal(due.entries[0].claimId, 'claim-1');
  assert.equal(due.entries[0].settlingSource, 'Example Central Bank decision statement');
  assert.equal(due.entries[0].resolutionTime, '2027-01-15T09:00:00+08:00');
});

test('the proxy table and transmission map are the FR-26 content', () => {
  const sections = artifact().sections;

  assert.equal(sections['Proxy table'].rows.length, INDICES.length);
  assert.deepEqual(
    sections['Proxy table'].rows.map((row) => row.index),
    INDICES.map((index) => index.name),
  );
  assert.equal(sections['Transmission map'].complete, true);
  assert.equal(sections['Transmission map'].count, 12 * INDICES.length);
});

test('the practice-exposure figure counts explained items and attempts, never money', () => {
  const section = artifact().sections['Practice exposure'];

  assert.equal(section.explainedItemsRead, 2);
  assert.equal(section.explanationsAttempted, 3);
  assert.equal(section.exposure, 5);
  assert.equal(section.money, false);
  assert.match(section.statement, /never[^.]*money|money[^.]*never/i);
});

test('the model revision is the reader\'s and is stored as a model_revision record', () => {
  const result = artifact();
  const section = result.sections['Model revision'];

  assert.equal(section.writtenBy, 'reader');
  assert.equal(section.text, monthlyInput().modelRevision.text);
  assert.equal(section.month, MONTH_KEY);
  assert.ok(section.record, 'the section carries the stored record');
  assert.equal(section.record.kind, 'model_revision');
  assert.equal(section.record.state, 'written');
  assert.equal(Object.isFrozen(section.record), true);
  assert.equal(Object.isFrozen(section.record.content), true);
  assert.equal(section.record.content.text, monthlyInput().modelRevision.text);
  assert.equal(section.record.content.writtenBy, 'reader');
  assert.equal(section.record.content.month, MONTH_KEY);
  assert.ok(
    result.records.some((record) => record.id === section.record.id),
    'the model revision is among the artifact records the run stores',
  );
  const kind = getRecordKind('model_revision');
  assert.deepEqual(kind.states, ['written']);
  assert.deepEqual(kind.terminalStates, ['written']);
});

test('the reader-written model revision keeps readable parentheses in its blockquote (F5 recurrence)', () => {
  const rendered = renderArtifact(
    artifact({
      modelRevision: {
        text: 'I now think [the policy rate](https://example.com) stays higher (for longer) than I assumed.',
        asOf: '2026-12-09T20:00:00+08:00',
        recordedAt: '2026-12-09T20:05:00+08:00',
      },
    }),
  );
  const blockLine = rendered.markdown
    .split('\n')
    .find((line) => line.startsWith('> ') && line.includes('stays higher'));
  assert.ok(blockLine, 'the model revision blockquote renders');
  assert.ok(blockLine.includes('(for longer)'), 'blockquote parentheses stay readable');
  assert.doesNotMatch(blockLine, /\\\(|\\\)/, 'blockquote has no backslash-escaped parentheses');
  assert.ok(
    blockLine.includes('\\[the policy rate\\](https://example.com)'),
    'blockquote escapes link brackets while keeping parentheses readable',
  );
  assert.ok(
    !blockLine.includes('[the policy rate](https://example.com)'),
    'no raw Markdown link delimiter remains in the blockquote',
  );
});

test('the renderer emits the monthly header, the nine headings in order and the monthly file names', () => {
  const rendered = renderArtifact(artifact());

  assert.match(rendered.markdown, /^- Cadence: monthly$/m);
  assert.match(rendered.markdown, /^- Date: 2026-12-09$/m);
  assert.match(rendered.markdown, /^- Time zone: Asia\/Shanghai$/m);
  const headings = [...rendered.markdown.matchAll(/^##\s+(.+?)\s*$/gm)].map((match) => match[1]);
  assert.deepEqual(headings.slice(0, 9), REQUIRED_SECTIONS.monthly);
  for (const heading of REQUIRED_SECTIONS.monthly) {
    assert.match(rendered.html, new RegExp(`<h2>${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</h2>`));
  }
  assert.deepEqual(rendered.fileNames, {
    markdown: '2026-12-09-monthly.md',
    html: '2026-12-09-monthly.html',
  });
});

test('the rendered monthly artifact passes the shared static gate', () => {
  const rendered = renderArtifact(artifact());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-monthly-'));
  const file = path.join(dir, '2026-12-09-monthly.md');
  fs.writeFileSync(file, rendered.markdown, 'utf8');
  try {
    const result = spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
    assert.equal(
      result.status,
      0,
      `the monthly artifact must pass the shared gate\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
    );
    assert.match(result.stdout, /OK/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


function splitMonthlyCells(line) {
  const cells = [];
  let current = '';
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '\\' && index + 1 < line.length) {
      current += line[index + 1];
      index += 1;
      continue;
    }
    if (character === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += character;
  }
  cells.push(current.trim());
  return cells.filter((cell, position, all) => !(cell === '' && (position === 0 || position === all.length - 1)));
}

function sectionTables(markdown) {
  const sections = new Map();
  let heading = null;
  let buffer = [];
  for (const line of markdown.split('\n')) {
    const match = line.match(/^##\s+(.+?)\s*$/);
    if (match) {
      if (heading !== null) sections.set(heading, buffer);
      heading = match[1].trim();
      buffer = [];
    } else if (heading !== null) {
      buffer.push(line);
    }
  }
  if (heading !== null) sections.set(heading, buffer);

  const result = new Map();
  for (const [name, lines] of sections) {
    const tables = [];
    let rows = [];
    for (const line of lines) {
      if (line.trim().startsWith('|')) {
        rows.push(line.trim());
        continue;
      }
      if (rows.length >= 2) tables.push(rows);
      rows = [];
    }
    if (rows.length >= 2) tables.push(rows);
    result.set(
      name,
      tables.map((block) => ({
        header: splitMonthlyCells(block[0]),
        rows: block.slice(2).map(splitMonthlyCells),
      })),
    );
  }
  return result;
}

function monthlyNumeric(cell) {
  return /^[-+]?\d[\d,]*(?:\.\d+)?%?$/.test(String(cell).trim());
}

function assertMonthlySectionAttributed(markdown, heading, label) {
  const tables = sectionTables(markdown).get(heading) ?? [];
  assert.ok(tables.length > 0, `${label}: the ${heading} section renders a table`);
  let numericTables = 0;
  for (const table of tables) {
    const numericRows = table.rows.filter((row) => row.some(monthlyNumeric));
    if (numericRows.length === 0) continue;
    numericTables += 1;
    const sourceAt = table.header.findIndex((cell) => /source/i.test(cell));
    const publishedAt = table.header.findIndex((cell) => /publish/i.test(cell));
    const asOfAt = table.header.findIndex((cell) => /as[\s-]?of/i.test(cell));
    assert.ok(sourceAt >= 0, `${label}: ${heading} carries a Source column`);
    assert.ok(publishedAt >= 0, `${label}: ${heading} carries a Published column`);
    assert.ok(asOfAt >= 0, `${label}: ${heading} carries an As of column`);
    for (const row of numericRows) {
      for (const [column, name] of [
        [sourceAt, 'source'],
        [publishedAt, 'publication'],
        [asOfAt, 'as-of'],
      ]) {
        const value = String(row[column] ?? '').trim();
        assert.ok(
          value.length > 0 && !/^[-—–]$/.test(value),
          `${label}: ${heading} numeric row carries its ${name} (got "${value}")`,
        );
      }
    }
  }
  assert.ok(numericTables > 0, `${label}: ${heading} contains at least one numeric figure table`);
}

test('the monthly regime check and comparisons attribute every numeric figure (A-2)', () => {
  const attributed = {
    current: 5123.45,
    driver: 'Asset prices',
    source: 'Example Market Data',
    publicationTime: '2026-12-11T15:00:00+08:00',
    asOf: '2026-12-11T15:00:00+08:00',
  };
  const rendered = renderArtifact(
    artifact({
      regime: {
        policyStance: {
          current: 4.5,
          previous: 4.75,
          source: 'Example Central Bank statement',
          publicationTime: '2026-12-01T09:00:00+08:00',
          asOf: '2026-12-01T09:00:00+08:00',
        },
        inflation: {
          current: 2.8,
          previous: 3.0,
          source: 'Example Statistics Office release',
          publicationTime: '2026-12-01T09:00:00+08:00',
          asOf: '2026-12-01T09:00:00+08:00',
        },
        growth: {
          current: 2.1,
          previous: 1.9,
          source: 'Example Statistics Office release',
          publicationTime: '2026-12-01T09:00:00+08:00',
          asOf: '2026-12-01T09:00:00+08:00',
        },
        credit: {
          current: 5.2,
          previous: 5.4,
          source: 'Example Central Bank release',
          publicationTime: '2026-12-01T09:00:00+08:00',
          asOf: '2026-12-01T09:00:00+08:00',
        },
      },
      tape: {
        current: [{ instrument: 'S&P 500', value: 5123.45, driver: 'Asset prices', ...attributed }],
        previous: [{ instrument: 'S&P 500', value: 5090.0 }],
      },
      trend: {
        month: MONTH_KEY,
        domains: DOMAINS,
        items: [],
        history: [
          { series: 'S&P 500', month: '2026-11', value: 5090.0 },
          { series: 'S&P 500', month: MONTH_KEY, value: 5123.45 },
        ],
        decisions: [],
        expectations: [],
      },
    }),
  );

  assertMonthlySectionAttributed(rendered.markdown, 'Regime check', 'monthly');
  assertMonthlySectionAttributed(rendered.markdown, 'Month-over-month comparison', 'monthly');
  // The trend and expectation view carries no numeric cells today; if it does,
  // they must be attributed like any other figure.
  const trendTables = sectionTables(rendered.markdown).get('Trend and expectation view') ?? [];
  for (const table of trendTables) {
    const numericRows = table.rows.filter((row) => row.some(monthlyNumeric));
    if (numericRows.length === 0) continue;
    assert.ok(table.header.some((cell) => /source/i.test(cell)), 'trend view: numeric rows carry a Source column');
    assert.ok(table.header.some((cell) => /publish/i.test(cell)), 'trend view: numeric rows carry a Published column');
    assert.ok(table.header.some((cell) => /as[\s-]?of/i.test(cell)), 'trend view: numeric rows carry an As of column');
  }
});


test('claims due next month lists only unresolved claims (A-6)', () => {
  const nextMonth = '2027-01-10T09:00:00+08:00';
  const section = artifact({
    claims: [
      {
        id: 'claim-active',
        state: 'active',
        proposition: 'CPI prints at or above 3 per cent.',
        resolutionTime: nextMonth,
        settlingSource: 'US Bureau of Labor Statistics',
      },
      {
        id: 'claim-settled',
        state: 'settled',
        proposition: 'Payrolls below 150,000.',
        resolutionTime: nextMonth,
        settlingSource: 'US Bureau of Labor Statistics',
      },
      {
        id: 'claim-voided',
        state: 'voided',
        proposition: 'A GDP print below zero.',
        resolutionTime: nextMonth,
        settlingSource: 'US Bureau of Economic Analysis',
      },
      {
        id: 'claim-superseded',
        state: 'superseded',
        proposition: 'A Brent close above 90 dollars.',
        resolutionTime: nextMonth,
        settlingSource: 'Example Market Data',
      },
    ],
  }).sections['Claims due next month'];

  assert.equal(section.count, 1, 'only the active claim is due next month');
  assert.deepEqual(section.entries.map((entry) => entry.claimId), ['claim-active']);
});

test('buildMonthlyArtifact refuses an invalid proxy set (A-14)', () => {
  assert.throws(
    () => artifact({ proxy: { indices: [] } }),
    (error) => error instanceof TypeError && /proxy/i.test(String(error.message)),
    'an empty proxy set is refused',
  );

  const twelve = Array.from({ length: 12 }, (_, position) => ({
    name: position % 2 === 0 ? `Global index ${position}` : `China index ${position}`,
    market: position % 2 === 0 ? 'global' : 'china',
    kind: 'public_index',
  }));
  assert.throws(
    () => artifact({ proxy: { indices: twelve } }),
    (error) => error instanceof TypeError && /proxy/i.test(String(error.message)),
    'a twelve-index proxy set is refused',
  );
});


test('the trend view does not manufacture a source for an unattributed series (B-5)', () => {
  const rendered = renderArtifact(
    artifact({
      trend: {
        month: MONTH_KEY,
        domains: DOMAINS,
        items: [],
        history: [
          { series: 'S&P 500', month: '2026-11', value: 5090.0 },
          { series: 'S&P 500', month: MONTH_KEY, value: 5123.45 },
        ],
        decisions: [],
        expectations: [],
      },
    }),
  );
  assert.doesNotMatch(
    rendered.markdown,
    /recorded monthly series and policy-rate decisions/,
    'an invented provenance is not rendered as a figure attribution',
  );
});

test('a proxy set with a pipe, newline or Series name never forges artifact structure (B-7)', () => {
  const hostile = [
    { name: 'S&P 500', market: 'global', kind: 'public_index' },
    { name: 'Pipe | Index', market: 'global', kind: 'public_index' },
    { name: 'Newline\nIndex', market: 'global', kind: 'public_index' },
    { name: 'Series', market: 'global', kind: 'public_index' },
    { name: 'CSI 300', market: 'china', kind: 'public_index' },
  ];

  let content = null;
  let error = null;
  try {
    content = artifact({ proxy: { indices: hostile, moves: [] } });
  } catch (caught) {
    error = caught;
  }
  assert.ok(
    error === null || error instanceof TypeError,
    'either the set is rejected with a descriptive error or it renders safely',
  );
  if (error !== null) return;

  const rendered = renderArtifact(content);
  const headings = [...rendered.markdown.matchAll(/^##\s+(.+?)\s*$/gm)].map((match) => match[1].trim());
  assert.deepEqual(headings, REQUIRED_SECTIONS.monthly, 'no forged section heading appears');
  assert.doesNotMatch(rendered.markdown, /^##\s+Index\s*$/m, 'a newline index name forges no heading');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-hostile-proxy-'));
  try {
    const file = path.join(dir, '2026-12-09-monthly.md');
    fs.writeFileSync(file, rendered.markdown, 'utf8');
    const result = spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
    assert.equal(result.status, 0, `the hostile-name artifact must pass the gate: ${result.stdout}${result.stderr}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildMonthlyArtifact refuses an absent, empty or malformed proxy object (B-14)', () => {
  assert.throws(
    () => artifact({ proxy: undefined }),
    (error) => error instanceof TypeError && /proxy/i.test(String(error.message)),
    'an absent proxy object is refused',
  );
  assert.throws(
    () => artifact({ proxy: {} }),
    (error) => error instanceof TypeError && /proxy/i.test(String(error.message)),
    'a proxy object without indices is refused',
  );
  assert.throws(
    () => artifact({ proxy: { indices: 'five indices' } }),
    (error) => error instanceof TypeError && /proxy/i.test(String(error.message)),
    'a malformed proxy set is refused',
  );
});


test('an unattributed trend view still states uncertainty, what would change it and expectations (C-1)', () => {
  const rendered = renderArtifact(
    artifact({
      trend: {
        month: MONTH_KEY,
        domains: DOMAINS,
        items: [],
        history: [
          { series: 'S&P 500', month: '2026-11', value: 5090.0 },
          { series: 'S&P 500', month: MONTH_KEY, value: 5123.45 },
        ],
        decisions: [],
        expectations: [
          {
            domain: 'Global markets',
            holder: 'informed',
            basis: 'published consensus',
            asOf: '2026-12-01T09:00:00+08:00',
            recordedAt: '2026-11-28T09:00:00+08:00',
            expectation: '3.1 per cent',
          },
        ],
      },
    }),
  );

  assert.match(rendered.markdown, /Trend figures unavailable/, 'the figures are marked unavailable');
  assert.match(rendered.markdown, /Uncertainty:/, 'the uncertainty line is still rendered');
  assert.match(rendered.markdown, /What would change it:/, 'the what-would-change line is still rendered');
  assert.match(rendered.markdown, /Informed expectation/i, 'the recorded expectation line is still rendered');
  assert.match(rendered.markdown, /3\.1 per cent/, 'the recorded expectation content is carried');
});

test('a proxy name with raw HTML or a Markdown link cannot reach the monthly table header (C-2)', () => {
  const hostileNames = [
    'S&P 500 <img src=x onerror=alert(1)>',
    'S&P 500 [x](javascript:alert(1))',
  ];
  for (const name of hostileNames) {
    const indices = [
      { name, market: 'global', kind: 'public_index' },
      { name: 'FTSE 100', market: 'global', kind: 'public_index' },
      { name: 'Nasdaq 100', market: 'global', kind: 'public_index' },
      { name: 'CSI 300', market: 'china', kind: 'public_index' },
      { name: 'Hang Seng', market: 'china', kind: 'public_index' },
    ];

    let content = null;
    let error = null;
    try {
      content = artifact({ proxy: { indices, moves: [] } });
    } catch (caught) {
      error = caught;
    }
    if (error !== null) {
      assert.ok(error instanceof TypeError, 'an unsafe proxy name is rejected with a TypeError');
      assert.doesNotMatch(String(error.message), /<img\b|\[x\]\(javascript:/i, 'the error does not echo raw markup');
      continue;
    }

    const rendered = renderArtifact(content);
    assert.doesNotMatch(rendered.markdown, /<img\b/i, 'no raw HTML tag reaches the Markdown header');
    assert.doesNotMatch(rendered.markdown, /\[x\]\(javascript:/i, 'no Markdown link reaches the header');

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-proxy-injection-'));
    try {
      const file = path.join(dir, '2026-12-09-monthly.md');
      fs.writeFileSync(file, rendered.markdown, 'utf8');
      const result = spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
      assert.equal(result.status, 0, `the artifact passes the gate: ${result.stdout}${result.stderr}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('an invalid proxy index name is rejected with a bounded, escaped message (invalid-index-name)', () => {
  const badNames = ['Line\nBreak', '<script>alert(1)</script>', 'Tab\tName'];
  for (const name of badNames) {
    const indices = [
      { name, market: 'global', kind: 'public_index' },
      { name: 'FTSE 100', market: 'global', kind: 'public_index' },
      { name: 'Nasdaq 100', market: 'global', kind: 'public_index' },
      { name: 'CSI 300', market: 'china', kind: 'public_index' },
      { name: 'Hang Seng', market: 'china', kind: 'public_index' },
    ];

    let content = null;
    let error = null;
    try {
      content = artifact({ proxy: { indices, moves: [] } });
    } catch (caught) {
      error = caught;
    }

    if (error !== null) {
      assert.ok(error instanceof TypeError, 'the invalid name is rejected');
      const message = String(error.message);
      assert.ok(!message.includes('\n'), 'the error message stays on one line');
      assert.ok(message.length <= 300, `the error message is bounded (got ${message.length} chars)`);
      assert.doesNotMatch(message, /<script>/i, 'the error does not echo raw HTML');
      continue;
    }

    const rendered = renderArtifact(content);
    assert.doesNotMatch(rendered.markdown, /^##\s+(?:Break|Name|Tab)/m, 'a name newline forges no heading');
    assert.doesNotMatch(rendered.markdown, /<script\b/i, 'a name tag reaches no raw HTML');
  }
});


test('a numeric proxy what-moved passes both gates (D-1)', () => {
  const content = artifact({
    proxy: {
      indices: INDICES,
      moves: [
        { index: 'S&P 500', whatMoved: '2.1%', driver: 'Asset prices', transmission: 'x' },
      ],
    },
  });
  const rendered = renderArtifact(content);
  assert.match(rendered.markdown, /\| S&P 500 \| 2\.1% \|/, 'the numeric what-moved cell renders');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-numeric-whatmoved-'));
  try {
    const file = path.join(dir, '2026-12-09-monthly.md');
    fs.writeFileSync(file, rendered.markdown, 'utf8');
    const result = spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
    assert.equal(result.status, 0, `the numeric what-moved artifact passes the gate: ${result.stdout}${result.stderr}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('run-supplied monthly labels containing link syntax do not form Markdown links (NEW-1)', () => {
  const injection = '[x](javascript:alert(1))';
  const rendered = renderArtifact(
    artifact({
      regime: {
        policyStance: {
          current: 4.5,
          previous: 4.75,
          source: injection,
          publicationTime: '2026-12-01T09:00:00+08:00',
          asOf: '2026-12-01T09:00:00+08:00',
        },
        inflation: {
          current: 2.8,
          previous: 3.0,
          source: 'Example Statistics Office release',
          publicationTime: '2026-12-01T09:00:00+08:00',
          asOf: '2026-12-01T09:00:00+08:00',
        },
        growth: {
          current: 2.1,
          previous: 1.9,
          source: 'Example Statistics Office release',
          publicationTime: '2026-12-01T09:00:00+08:00',
          asOf: '2026-12-01T09:00:00+08:00',
        },
        credit: {
          current: 5.2,
          previous: 5.4,
          source: 'Example Central Bank release',
          publicationTime: '2026-12-01T09:00:00+08:00',
          asOf: '2026-12-01T09:00:00+08:00',
        },
      },
      tape: {
        current: [
          {
            instrument: `S&P 500 ${injection}`,
            value: 5123.45,
            driver: 'Asset prices',
            source: injection,
            publicationTime: '2026-12-11T15:00:00+08:00',
            asOf: '2026-12-11T15:00:00+08:00',
          },
        ],
        previous: [{ instrument: `S&P 500 ${injection}`, value: 5090.0 }],
      },
    }),
  );
  assert.doesNotMatch(
    rendered.markdown,
    /\]\(javascript:/i,
    'no Markdown link is formed from a monthly regime or comparison label',
  );
  assert.doesNotMatch(rendered.html, /href\s*=\s*["']\s*javascript:/i);
});


test('a missing or empty reader model revision is refused before any record is produced (F1)', () => {
  for (const modelRevision of [null, undefined, {}, { text: '' }, { text: '   ' }]) {
    assert.throws(
      () => artifact({ modelRevision }),
      TypeError,
      `modelRevision ${JSON.stringify(modelRevision)} is refused with a TypeError`,
    );
  }

  // A valid model revision still renders and records exactly as before.
  const valid = artifact();
  const section = valid.sections['Model revision'];
  assert.equal(section.record.kind, 'model_revision');
  assert.equal(section.record.content.writtenBy, 'reader');
  assert.ok(
    valid.records.some((record) => record.kind === 'model_revision'),
    'the valid revision is still among the artifact records',
  );
});


test('monthly attribution errors stay bounded for a long instrument name (D3)', () => {
  for (const instrument of [
    'S&P 500 ' + 'x'.repeat(5000),
    { toString: () => 'S&P 500 ' + 'y'.repeat(5000) },
  ]) {
    assert.throws(
      () =>
        artifact({
          tape: {
            current: [{ instrument, value: 5123.45, driver: 'Asset prices' }],
            previous: [{ instrument, value: 5090 }],
          },
        }),
      (error) => {
        assert.ok(error instanceof TypeError, 'a monthly attribution error is a TypeError');
        const message = String(error.message);
        assert.ok(message.length <= 250, `monthly attribution message bounded (saw ${message.length} chars)`);
        assert.ok(!/x{64,}/.test(message), 'the long string payload is not echoed');
        assert.ok(!/y{64,}/.test(message), 'the long toString payload is not echoed');
        return true;
      },
    );
  }
});

test('invalid proxy index names produce bounded error messages that name a short index (D3)', () => {
  const baseIndices = [
    { name: 'S&P 500', market: 'global', kind: 'public_index' },
    { name: 'Nasdaq 100', market: 'global', kind: 'public_index' },
    { name: 'STOXX 600', market: 'global', kind: 'public_index' },
    { name: 'Nikkei 225', market: 'global', kind: 'public_index' },
    { name: 'CSI 300', market: 'china', kind: 'public_index' },
    { name: 'Hang Seng', market: 'china', kind: 'public_index' },
  ];
  const longName = 'S&P 500 ' + 'x'.repeat(5000);
  const cases = [
    ['unknown market', (name) => ({ name, market: 'bogus', kind: 'public_index' })],
    ['non-public kind', (name) => ({ name, market: 'global', kind: 'not_a_public_index' })],
  ];

  for (const [label, buildIndex] of cases) {
    for (const name of [longName, 'S&P 500']) {
      const indices = baseIndices.map((index, position) =>
        position === 0 ? buildIndex(name) : index,
      );
      assert.throws(
        () => artifact({ proxy: { indices, moves: [] } }),
        (error) => {
          assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
          const message = String(error.message);
          if (name === longName) {
            assert.ok(
              message.length <= 300,
              `${label}: message bounded (saw ${message.length} chars)`,
            );
            assert.ok(
              !message.includes('x'.repeat(64)),
              `${label}: the long name payload is not echoed`,
            );
          } else {
            assert.match(message, /S&P 500/, `${label}: a short index name appears in the message`);
          }
          return true;
        },
      );
    }
  }
});

test('the monthly builder requires a valid recordedAt timestamp (ADV-11)', () => {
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

test('long monthly proxy, regime and comparison labels render bounded cells (ADV2-6)', () => {
  const long = (ch) => ch.repeat(2000);
  const series = long('A');
  const regimeSource = long('R');
  const instrument = long('I');
  const content = artifact({
    proxy: { indices: INDICES.map((index, position) => (position === 0 ? { ...index, name: series } : index)), moves: [] },
    regime: {
      policyStance: { current: 4.5, previous: 4.75, source: regimeSource, publicationTime: '2026-12-01T09:00:00+08:00', asOf: '2026-12-01T09:00:00+08:00' },
      inflation: { current: 2.8, previous: 3.0, source: 'Example Statistics Office release', publicationTime: '2026-12-01T09:00:00+08:00', asOf: '2026-12-01T09:00:00+08:00' },
      growth: { current: 2.1, previous: 1.9, source: 'Example Statistics Office release', publicationTime: '2026-12-01T09:00:00+08:00', asOf: '2026-12-01T09:00:00+08:00' },
      credit: { current: 5.2, previous: 5.4, source: 'Example Central Bank release', publicationTime: '2026-12-01T09:00:00+08:00', asOf: '2026-12-01T09:00:00+08:00' },
    },
    tape: {
      current: [{ instrument, value: 5123.45, driver: 'Asset prices', source: 'Example Market Data', publicationTime: '2026-12-11T15:00:00+08:00', asOf: '2026-12-11T15:00:00+08:00' }],
      previous: [{ instrument, value: 5090 }],
    },
  });
  const rendered = renderArtifact(content);
  for (const [label, text] of [
    ['Markdown', rendered.markdown],
    ['HTML', rendered.html],
  ]) {
    assert.ok(!text.includes('A'.repeat(64)), `${label}: the long proxy name is not echoed`);
    assert.ok(!text.includes('R'.repeat(64)), `${label}: the long regime source is not echoed`);
    assert.ok(!text.includes('I'.repeat(64)), `${label}: the long comparison instrument is not echoed`);
    assert.ok(text.includes('AAAA'), `${label}: a short proxy prefix stays visible`);
  }
  for (const line of rendered.markdown.split('\n').filter((candidate) => candidate.startsWith('|'))) {
    assert.ok(line.length <= 2000, `a table line is bounded (saw ${line.length} chars)`);
  }
  const valid = renderArtifact(artifact());
  assert.ok(valid.markdown.includes('S&P 500'), 'a valid monthly still renders its short labels');
});

test('monthly content renders in full while labels and ids stay bounded (ADV2-6 follow-up)', () => {
  const longRevision = 'M'.repeat(200);
  const longProposition = 'A long proposition sentence that runs well beyond one hundred and twenty characters for the claims due list.';
  const content = artifact({
    modelRevision: { text: longRevision, asOf: '2026-12-09T09:00:00+08:00', recordedAt: '2026-12-09T09:05:00+08:00' },
    claims: [
      {
        id: 'c'.repeat(5000),
        proposition: longProposition,
        settlingSource: 's'.repeat(5000),
        resolutionTime: '2027-01-20T00:00:00+08:00',
      },
    ],
  });
  const rendered = renderArtifact(content);
  assert.ok(rendered.markdown.includes(longRevision), 'the long model revision is rendered in full');
  assert.ok(rendered.html.includes(longRevision), 'the long model revision appears in HTML in full');
  assert.ok(rendered.markdown.includes(longProposition), 'the long claim proposition renders in full');
  assert.ok(rendered.html.includes(longProposition), 'the long claim proposition appears in HTML');
  const firstTransmission = content.sections['Transmission map'].mechanisms[0].transmissions[0].transmission;
  assert.ok(rendered.markdown.includes(firstTransmission), 'the transmission sentence renders in full');
  for (const [label, text] of [
    ['Markdown', rendered.markdown],
    ['HTML', rendered.html],
  ]) {
    assert.ok(!text.includes('c'.repeat(64)), `${label}: the long claim id is bounded`);
    assert.ok(!text.includes('s'.repeat(64)), `${label}: the long settling source is bounded`);
  }
  const valid = renderArtifact(artifact());
  assert.ok(valid.markdown.includes('S&P 500'));
});

test('monthly whatMoved and transmission content stays full while an embedded hostile index name is bounded (ADV3-2)', () => {
  const whatMoved = 'W'.repeat(300);
  const transmission = 'T'.repeat(300);
  const content = artifact({
    proxy: {
      indices: INDICES,
      moves: [{ index: 'S&P 500', whatMoved, driver: 'Asset prices', transmission }],
    },
  });
  const rendered = renderArtifact(content);
  for (const [label, text] of [['Markdown', rendered.markdown], ['HTML', rendered.html]]) {
    assert.ok(text.includes(whatMoved), `${label}: the 300-char whatMoved renders in full`);
    assert.ok(text.includes(transmission), `${label}: the 300-char transmission renders in full`);
  }

  const hostileName = 'H'.repeat(5000);
  const hostile = artifact({
    proxy: { indices: INDICES.map((index, position) => (position === 0 ? { ...index, name: hostileName } : index)), moves: [] },
  });
  const hostileRendered = renderArtifact(hostile);
  for (const [label, text] of [['Markdown', hostileRendered.markdown], ['HTML', hostileRendered.html]]) {
    assert.ok(!text.includes('H'.repeat(64)), `${label}: the hostile embedded index name is bounded`);
    assert.match(text, /transmits into/, `${label}: the builder sentence stays`);
  }
  const valid = renderArtifact(artifact());
  assert.ok(valid.markdown.includes('S&P 500'));
});

test('null monthly proxy whatMoved/transmission cells render a dash, while 300-char content stays full (monthly proxy dashes)', () => {
  const proxySection = (content) => content.sections['Proxy table'];
  const markdownProxyRows = (markdown) => {
    const lines = markdown.split('\n');
    const headingAt = lines.indexOf('## Proxy table');
    assert.ok(headingAt >= 0, 'the Proxy table section renders');
    const tableLines = [];
    for (let index = headingAt + 1; index < lines.length; index += 1) {
      if (lines[index].startsWith('|')) tableLines.push(lines[index]);
      else if (tableLines.length > 0) break;
    }
    assert.ok(tableLines.length >= 2, 'the proxy table rows render');
    const headers = tableLines[0].split('|').slice(1, -1).map((cell) => cell.trim());
    return tableLines.slice(2).map((line) => {
      const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
      return Object.fromEntries(headers.map((heading, position) => [heading, cells[position]]));
    });
  };

  // Default rows without a recorded move carry null driver/transmission.
  const noMoves = artifact({ proxy: { indices: INDICES, moves: [] } });
  const nullRows = proxySection(noMoves).rows.filter((row) => row.transmission === null);
  assert.ok(nullRows.length > 0, 'the no-move rows carry a null transmission');
  const noMoveRendered = renderArtifact(noMoves);
  const noMoveMd = markdownProxyRows(noMoveRendered.markdown);
  const nullRow = noMoveMd.find((row) => row.Index === nullRows[0].index);
  assert.ok(nullRow, 'the null-transmission row renders');
  assert.equal(nullRow.Transmission, '—', 'a null transmission renders as a dash in Markdown');
  assert.equal(nullRow.Driver, '—', 'a null driver renders as a dash in Markdown');
  assert.ok(!/\bnull\b/.test(noMoveRendered.markdown), 'the Markdown never shows the literal null');
  assert.ok(!/\bnull\b/.test(noMoveRendered.html), 'the HTML never shows the literal null');
  assert.ok(noMoveRendered.html.includes('<td>—</td>'), 'the HTML renders the dash cell');
  assert.ok(!noMoveRendered.html.includes('<td></td>'), 'no empty HTML cell is emitted');

  // Mutating a built row to null whatMoved and transmission renders dashes too.
  const mutated = {
    ...noMoves,
    sections: {
      ...noMoves.sections,
      'Proxy table': {
        ...proxySection(noMoves),
        rows: proxySection(noMoves).rows.map((row, position) =>
          position === 0 ? { ...row, whatMoved: null, transmission: null } : row,
        ),
      },
    },
  };
  const mutatedRendered = renderArtifact(mutated);
  const mutatedRows = markdownProxyRows(mutatedRendered.markdown);
  assert.equal(mutatedRows[0]['What moved'], '—', 'a null whatMoved renders as a dash in Markdown');
  assert.equal(mutatedRows[0].Transmission, '—', 'a null transmission renders as a dash in Markdown');
  assert.ok(!/\bnull\b/.test(mutatedRendered.markdown));
  assert.ok(!/\bnull\b/.test(mutatedRendered.html));

  // 300-char whatMoved and transmission strings still render in full, not as dashes.
  const whatMoved = 'W'.repeat(300);
  const transmission = 'T'.repeat(300);
  const longContent = artifact({
    proxy: {
      indices: INDICES,
      moves: [{ index: 'S&P 500', whatMoved, driver: 'Asset prices', transmission }],
    },
  });
  const longRendered = renderArtifact(longContent);
  const longRows = markdownProxyRows(longRendered.markdown);
  const longRow = longRows.find((row) => row.Index === 'S&P 500');
  assert.equal(longRow['What moved'], whatMoved, 'the 300-char whatMoved renders full in the cell');
  assert.equal(longRow.Transmission, transmission, 'the 300-char transmission renders full in the cell');
  assert.ok(longRendered.html.includes(whatMoved));
  assert.ok(longRendered.html.includes(transmission));

  // A valid default monthly still renders its non-null cells as recorded.
  const validContent = artifact();
  const validRow = proxySection(validContent).rows[0];
  const validRows = markdownProxyRows(renderArtifact(validContent).markdown);
  const renderedValidRow = validRows.find((row) => row.Index === validRow.index);
  assert.equal(renderedValidRow['What moved'], validRow.whatMoved, 'a valid default whatMoved cell matches the content');
  assert.equal(renderedValidRow.Transmission, validRow.transmission, 'a valid default transmission cell matches the content');
});

test('a null Transmission map cell renders a dash in Markdown and HTML (ADV4-5)', () => {
  const content = artifact();
  const mechanisms = content.sections['Transmission map'].mechanisms.map((mechanism) => ({
    ...mechanism,
    transmissions: mechanism.transmissions.map((entry, index) =>
      index === 0 ? { ...entry, transmission: null } : entry,
    ),
  }));
  const mutated = {
    ...content,
    sections: {
      ...content.sections,
      'Transmission map': { ...content.sections['Transmission map'], mechanisms },
    },
  };
  const rendered = renderArtifact(mutated);
  const lines = rendered.markdown.split('\n');
  const headingAt = lines.indexOf('## Transmission map');
  assert.ok(headingAt >= 0, 'the Transmission map section renders');
  const tableLines = [];
  for (let index = headingAt + 1; index < lines.length; index += 1) {
    if (lines[index].startsWith('|')) tableLines.push(lines[index]);
    else if (tableLines.length > 0) break;
  }
  const headers = tableLines[0].split('|').slice(1, -1).map((cell) => cell.trim());
  const firstIndexColumn = headers.findIndex((heading) => heading === mechanisms[0].transmissions[0].index);
  assert.ok(firstIndexColumn >= 0, 'the transmission column for the first index renders');
  const firstRowCells = tableLines[2].split('|').slice(1, -1).map((cell) => cell.trim());
  assert.equal(firstRowCells[firstIndexColumn], '—', 'a null transmission renders as a dash in Markdown');
  assert.ok(!/\bnull\b/.test(rendered.markdown), 'the Markdown never shows the literal null');
  assert.ok(!/\bnull\b/.test(rendered.html), 'the HTML never shows the literal null');
  assert.ok(!rendered.html.includes('<td>null</td>'), 'the HTML never renders a null cell');
  assert.ok(rendered.html.includes('<td>—</td>'), 'the HTML renders the dash cell');
  for (const line of tableLines.slice(2)) {
    assert.ok(!line.includes('|  |'), 'no empty transmission cell is emitted');
  }

  // Valid transmission strings still render in full.
  const valid = renderArtifact(artifact());
  const sentence = content.sections['Transmission map'].mechanisms[0].transmissions[0].transmission;
  assert.ok(valid.markdown.includes(sentence), 'a valid transmission sentence stays full');
});

test('a monthly trend table with real attribution renders and passes both gates, while table checks still apply (monthly trend attribution)', () => {
  const base = monthlyInput();
  const content = artifact({
    trend: {
      ...base.trend,
      source: 'Example Market Data',
      publicationTime: '2026-12-09T15:00:00+08:00',
      asOf: '2026-12-09T15:00:00+08:00',
      history: [
        { series: 'S&P 500', month: '2026-11', value: 5090.0 },
        { series: 'S&P 500', month: MONTH_KEY, value: 5123.45 },
      ],
      decisions: [],
      expectations: [],
    },
  });
  const rendered = renderArtifact(content);
  assert.ok(
    rendered.markdown.includes('| Series | Direction | Regime label | Shifted | Base rate | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |'),
    'the rendered monthly carries the trend table header',
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-monthly-trend-'));
  const htmlCli = fileURLToPath(new URL('../scripts/check-artifact-html.mjs', import.meta.url));
  const gates = (markdown, html) => {
    const mdFile = path.join(dir, `${DATE}-monthly.md`);
    const htmlFile = path.join(dir, `${DATE}-monthly.html`);
    fs.writeFileSync(mdFile, markdown, 'utf8');
    fs.writeFileSync(htmlFile, html, 'utf8');
    return {
      md: spawnSync(process.execPath, [CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      html: spawnSync(process.execPath, [htmlCli, '--check', htmlFile], { encoding: 'utf8' }),
    };
  };
  try {
    const attributed = gates(rendered.markdown, rendered.html);
    assert.equal(attributed.md.status, 0, `the attributed monthly trend table passes the Markdown gate:\n${attributed.md.stdout}${attributed.md.stderr}`);
    assert.equal(attributed.html.status, 0, `the attributed monthly trend table passes the HTML gate:\n${attributed.html.stdout}${attributed.html.stderr}`);

    const unattributed = renderArtifact(artifact());
    const unattributedGates = gates(unattributed.markdown, unattributed.html);
    assert.equal(unattributedGates.md.status, 0, 'the monthly without trend attribution still passes the Markdown gate');
    assert.equal(unattributedGates.html.status, 0, 'the monthly without trend attribution still passes the HTML gate');

    const noValueFigure = `${rendered.markdown}\n| Figure | Source |\n|---|---|\n| S&P 500 | Example Market Data |\n`;
    const noValue = spawnSync(process.execPath, [CLI_PATH, '--check', path.join(dir, 'no-value.md')], { encoding: 'utf8' });
    void noValue;
    fs.writeFileSync(path.join(dir, 'no-value.md'), noValueFigure, 'utf8');
    const noValueResult = spawnSync(process.execPath, [CLI_PATH, '--check', path.join(dir, 'no-value.md')], { encoding: 'utf8' });
    assert.equal(noValueResult.status, 1, 'a real figure table without Value fails');
    assert.match(noValueResult.stdout, /bare-figure \(missing-value-column\)/);

    // Mutate the trend table Source cell to a placeholder.
    const lines = rendered.markdown.split('\n');
    const headerAt = lines.findIndex((line) => line.startsWith('| Series | Direction | Regime label |'));
    assert.ok(headerAt >= 0, 'the trend table header exists');
    const headers = lines[headerAt].split('|').slice(1, -1).map((c) => c.trim());
    const sourceAt = headers.indexOf('Source');
    const rowAt = lines.findIndex((line, index) => index > headerAt + 1 && line.startsWith('|') && line.split('|')[1].trim() === 'S&P 500');
    assert.ok(rowAt > headerAt, 'the trend table row exists');
    const cells = lines[rowAt].split('|').slice(1, -1).map((c) => c.trim());
    cells[sourceAt] = 'N/A';
    const mutated = [...lines];
    mutated[rowAt] = `| ${cells.join(' | ')} |`;
    fs.writeFileSync(path.join(dir, 'bad-source.md'), mutated.join('\n'), 'utf8');
    const placeholderResult = spawnSync(process.execPath, [CLI_PATH, '--check', path.join(dir, 'bad-source.md')], { encoding: 'utf8' });
    assert.equal(placeholderResult.status, 1, 'a trend table with placeholder Source fails');
    assert.match(placeholderResult.stdout, /bare-figure \(source\)/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('monthly attributed trend and comparison tables are not mistaken for Value-less figure tables (monthly comparison tables)', () => {
  const base = monthlyInput();
  const content = artifact({
    trend: {
      ...base.trend,
      source: 'Example Market Data',
      publicationTime: '2026-12-09T15:00:00+08:00',
      asOf: '2026-12-09T15:00:00+08:00',
      history: [
        { series: 'S&P 500', month: '2026-11', value: 5090.0 },
        { series: 'S&P 500', month: MONTH_KEY, value: 5123.45 },
      ],
      decisions: [],
      expectations: [],
    },
  });
  const rendered = renderArtifact(content);
  for (const header of [
    '| Dimension | Current | Previous | Change |',
    '| Instrument | Previous | Current | Change |',
    '| Series | Direction | Regime label | Shifted | Base rate |',
  ]) {
    assert.ok(rendered.markdown.includes(header), `the monthly carries the ${header} table`);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-monthly-tables-'));
  const htmlCli = fileURLToPath(new URL('../scripts/check-artifact-html.mjs', import.meta.url));
  try {
    const mdFile = path.join(dir, `${DATE}-monthly.md`);
    const htmlFile = path.join(dir, `${DATE}-monthly.html`);
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    const mdGate = spawnSync(process.execPath, [CLI_PATH, '--check', mdFile], { encoding: 'utf8' });
    assert.equal(mdGate.status, 0, `the monthly attributed tables pass the Markdown gate:\n${mdGate.stdout}${mdGate.stderr}`);
    const htmlGate = spawnSync(process.execPath, [htmlCli, '--check', htmlFile], { encoding: 'utf8' });
    assert.equal(htmlGate.status, 0, `the monthly attributed tables pass the HTML gate:\n${htmlGate.stdout}${htmlGate.stderr}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('trend and monthly helpers refuse long invalid identifiers with bounded TypeErrors (M1)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(200)}`;
  const bounded = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  bounded('regimeAreaForSeries', () => regimeAreaForSeries(long));
  bounded('regimeLabel area', () => regimeLabel({ area: long }));
  bounded('regimeLabel month', () => regimeLabel({ month: long }));
  bounded('monthlyDirection month', () => monthlyDirection({ month: long }));
  bounded('baseRate series', () => baseRate({ series: long }));
  bounded('buildTrendView month', () => buildTrendView({ month: long }));
  bounded('buildMonthlyArtifact trend month', () => buildMonthlyArtifact({ trend: { month: long } }));
});

test('buildMonthlyArtifact rejects invalid modelRevision asOf and recordedAt with bounded TypeErrors (NEW-2)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(4983)}`;
  const hostile = {
    toString() { throw new Error(long); },
    toJSON() { throw new Error(long); },
  };
  const input = {
    date: DATE,
    month: { start: '2026-12-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    proxy: { indices: proposeProxySet().indices },
    recordedAt: `${DATE}T09:00:00+08:00`,
  };
  const boundedType = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      return true;
    });
  };
  for (const field of ['asOf', 'recordedAt']) {
    for (const [label, bad] of [
      ['not-a-timestamp', 'not-a-timestamp'],
      ['long', long],
      ['hostile', hostile],
    ]) {
      boundedType(`buildMonthlyArtifact modelRevision.${field} ${label}`, () =>
        buildMonthlyArtifact({
          ...input,
          modelRevision: {
            text: 'I now think the policy rate stays higher for longer.',
            asOf: `${DATE}T09:00:00+08:00`,
            recordedAt: `${DATE}T09:05:00+08:00`,
            [field]: bad,
          },
        }),
      );
    }
  }
  const valid = buildMonthlyArtifact({
    ...input,
    modelRevision: {
      text: 'I now think the policy rate stays higher for longer.',
      asOf: `${DATE}T09:00:00+08:00`,
      recordedAt: `${DATE}T09:05:00+08:00`,
    },
  });
  assert.ok(valid.sections['Model revision'], 'a valid modelRevision still builds');
});
