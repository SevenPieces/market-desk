/**
 * inc6 / T-24 (R-034) — durable behavioural contract for
 * `scripts/lib/weekly.mjs`, the weekly artifact content of design FR-12 read
 * against FR-34, 9.8's normal range and calendar, and 9.10, plus the weekly
 * renderer path of `scripts/lib/render.mjs` and the shared static gate.
 *
 * `buildWeeklyArtifact(input)` returns a plain frozen object
 * `{ cadence: 'weekly', date, timeZone, week, previousWeek, sections, records,
 *    corrections }` whose `sections` keys are exactly the six weekly required
 * sections of `scripts/lib/contract.mjs` (`REQUIRED_SECTIONS.weekly`), in that
 * order:
 *   Claims resolved since the previous weekly; Deep treatment;
 *   Coming week's calendar; Explanation gaps; Week-over-week comparison;
 *   Reader's unaided account.
 *
 * CONTRACT (named exports, plain functions/objects, no classes)
 *
 *   WEEKLY_CALENDAR_BODIES : frozen `['Federal Reserve', 'US Bureau of Labor
 *     Statistics', 'ECB', 'Eurostat', 'PBoC', 'NBS of China', 'Bank of Japan']`
 *     (the 9.8 calendar bodies).
 *
 *   buildWeeklyArtifact({
 *     date, timeZone, week: { start, end }, previousWeek: { start, end },
 *     recordedAt?,            // ISO instant for any record this run creates
 *     claims: [{ id, proposition, outcome, lesson }],
 *     deepTreatment: { mechanism, origin, transmission,
 *                      historicalParallel: { period, source, description },
 *                      falsifier },
 *     calendar: { retrieved: true, releases: [{ body, date, release, impact? }],
 *                 decisions: [{ body, date, decision }] }
 *             | { retrieved: false, statement?|reason? },
 *     gaps: [{ kind: 'explanation_gap', itemId, linkId, quote, missing }],
 *     items: [{ id, headline, domain, state: 'unread'|'read-unexplained'|'explained' }],
 *     tape: {
 *       current:  [{ instrument, value, driver, series, dailyChanges,
 *                   dailyChangeDates, normalRange, normalRangeSource,
 *                   normalRangeAsOf, normalRangePublicationTime,
 *                   source, publicationTime, asOf, ambiguous? }],
 *       previous: [{ instrument, value, source, publicationTime, asOf, series }],
 *     },
 *     - `series` names the public series supplying the quote and the bar;
 *       `dailyChanges` is the covered days' close-to-close changes (numbers)
 *       and `dailyChangeDates` the matching covered calendar days (YYYY-MM-DD,
 *       same length, within the covered week, no duplicates); the normal-range
 *       bar carries source, as-of and publication time. All are required; a
 *       missing, mismatched or invalid one throws a TypeError naming the
 *       instrument. A previous row carries its own source, publication time,
 *       as-of and the same series as the current row.

 *     account: {
 *       writtenWithoutArtifacts: true,
 *       explanations: [{ instrument, mechanism?, channel? }],
 *       domainMechanisms: [{ itemId, mechanism }],
 *       whatWouldChangeMyMind,
 *     },
 *     corrections?
 *   }) -> { cadence: 'weekly', date, timeZone, week, previousWeek, sections,
 *           records, corrections }
 *
 *     - Claims resolved since the previous weekly: `{ count, entries }`; each
 *       entry `{ claimId, proposition, outcome, lesson, lessonEmpty }`. An
 *       empty lesson is permitted and flagged, and the claim is still listed.
 *     - Deep treatment: `{ mechanism, origin, transmission, historicalParallel,
 *       falsifier, complete, missing }`. `historicalParallel` has `period`
 *       (a dated period) and `source`; `complete` is true only when all of
 *       mechanism, origin, transmission, historicalParallel.period,
 *       historicalParallel.source, historicalParallel.description and
 *       falsifier are non-empty; `missing` names the absent parts.
 *     - Coming week's calendar: `{ retrieved, releases, decisions, statement }`.
 *       With `retrieved: false` the section is present, lists nothing and its
 *       `statement` says the calendar could not be retrieved.
 *     - Explanation gaps: `{ count, entries }`; the week's recorded gaps are
 *       listed, and an addressed tape instrument with no named mechanism is a
 *       missing link recorded as a frozen 9.10 `gap_record` in state `open`,
 *       also present in `records`.
 *     - Week-over-week comparison: `{ week, previousWeek, rows, drivers, moved,
 *       movedCount }`; each row `{ instrument, previousValue, currentValue,
 *       change, direction, driver, series, dailyChanges, normalRange,
 *       normalRangeSource, normalRangeAsOf, moved, source, publicationTime,
 *       asOf }`. `moved` is true exactly when at least one covered day's
 *       close-to-close change in `dailyChanges` has an absolute value greater
 *       than the row's normal range (the strict rule of `market.qualifies`);
 *       the week-over-week `change` is shown for context and does not replace
 *       that test. `moved` lists the instruments in tape order and `drivers`
 *       the distinct non-null row drivers.
 *     - Reader's unaided account: `{ writtenWithoutArtifacts, addressed,
 *       moved, addressedMoved, movedCount, score, scoreStatement,
 *       mechanismCoverage, unreadBarItems, gaps, whatWouldChangeMyMind }`.
 *       `addressed` is the distinct tape instruments in `account.explanations`;
 *       `addressedMoved` is their intersection with the moved set; `score` is
 *       `addressedMoved / movedCount` (null when nothing moved).
 *       `mechanismCoverage` is `{ complete, domains, missingDomains }` for
 *       every clearing non-market domain in 9.8 domain order.
 *       `unreadBarItems` lists the bar items in state `unread` separately.
 *       `account.writtenWithoutArtifacts` must be true or the builder throws.
 *
 * `renderArtifact(artifact)` renders the weekly artifact as a dated
 * Markdown/HTML pair with header `- Cadence: weekly` and the six headings in
 * order, file names `<date>-weekly.md` / `<date>-weekly.html`. The rendered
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
import { renderArtifact } from '../scripts/lib/render.mjs';
import { tapeRow } from '../scripts/lib/market.mjs';
import {
  WEEKLY_CALENDAR_BODIES,
  buildWeeklyArtifact,
} from '../scripts/lib/weekly.mjs';

const CLI_PATH = fileURLToPath(new URL('../scripts/check-artifact.mjs', import.meta.url));

const DATE = '2026-12-13';
const TIME_ZONE = 'Asia/Shanghai';
const WEEK = {
  start: '2026-12-07T00:00:00+08:00',
  end: '2026-12-13T23:59:59+08:00',
};
const PREVIOUS_WEEK = {
  start: '2026-11-30T00:00:00+08:00',
  end: '2026-12-06T23:59:59+08:00',
};
const RECORDED_AT = '2026-12-13T20:00:00+08:00';

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function deepTreatment() {
  return {
    mechanism: 'Commodity supply shocks',
    origin:
      'The mechanism originates in the 1973-74 oil embargo, when a supply cut removed crude from the market faster than demand could adjust.',
    transmission:
      'A supply cut draws inventories, the spot premium rises, and higher input costs pass into consumer prices over the following months.',
    historicalParallel: {
      period: '1973-10 to 1974-03',
      source: 'Example historical review, 1974 (peer-reviewed)',
      description:
        'The first oil shock produced the same inventory draw and spot premium before consumer prices rose.',
    },
    falsifier:
      'Inventories rebuilding above the five-year average while the spot premium falls would refute it.',
  };
}

function account() {
  return {
    writtenWithoutArtifacts: true,
    explanations: [
      { instrument: 'S&P 500', mechanism: 'Asset prices', channel: 'discount rates' },
      { instrument: 'gold', channel: 'real yields' },
      { instrument: 'US dollar index', mechanism: 'Currency', channel: 'relative policy paths' },
      { instrument: 'copper', mechanism: 'Commodity supply shocks', channel: 'inventories' },
      { instrument: 'Euro Stoxx 50', mechanism: 'Asset prices', channel: 'not a tape instrument' },
    ],
    domainMechanisms: [
      { itemId: 'item-1', mechanism: 'Inflation' },
      { itemId: 'item-2', mechanism: 'Trade and supply chains' },
      { itemId: 'item-5', mechanism: 'Earnings and valuation' },
    ],
    whatWouldChangeMyMind:
      'A week in which gold falls while real yields fall would show my link is wrong.',
  };
}

function weeklyInput(overrides = {}) {
  return {
    date: DATE,
    timeZone: TIME_ZONE,
    week: WEEK,
    previousWeek: PREVIOUS_WEEK,
    recordedAt: RECORDED_AT,
    claims: [
      {
        id: 'claim-1',
        state: 'settled',
        settled: true,
        settledAt: '2026-12-11T09:00:00+08:00',
        proposition: 'US CPI prints at or above 3.0 per cent for November.',
        confidence: 0.7,
        outcome: true,
        lesson: 'Shelter disinflation took longer than my reasoning allowed for.',
      },
      {
        id: 'claim-2',
        state: 'settled',
        settled: true,
        settledAt: '2026-12-09T09:00:00+08:00',
        proposition: 'Brent stays below 70 dollars a barrel through November.',
        confidence: 0.6,
        outcome: false,
        lesson: '',
      },
    ],
    deepTreatment: deepTreatment(),
    calendar: {
      retrieved: true,
      releases: [
        {
          body: 'US Bureau of Labor Statistics',
          date: '2026-12-15',
          release: 'Consumer price index',
          impact: 'high',
        },
        { body: 'ECB', date: '2026-12-17', release: 'Staff projections' },
      ],
      decisions: [
        { body: 'Federal Reserve', date: '2026-12-16', decision: 'Policy rate decision' },
        { body: 'Bank of Japan', date: '2026-12-18', decision: 'Policy rate decision' },
      ],
    },
    gaps: [
      {
        kind: 'explanation_gap',
        itemId: 'item-2',
        linkId: 'l2',
        quote: 'I thought tariffs only hit importers.',
        missing: 'link',
      },
    ],
    items: [
      {
        id: 'item-1',
        headline: 'US consumer prices rise on shelter and energy',
        domain: 'global_macro_and_policy',
        state: 'explained',
      },
      {
        id: 'item-2',
        headline: 'Tariff announcement reprices imported goods',
        domain: 'geopolitics_and_trade',
        state: 'explained',
      },
      {
        id: 'item-3',
        headline: 'Equity indices advance through the week',
        domain: 'global_markets',
        state: 'explained',
      },
      {
        id: 'item-4',
        headline: 'Fed officials speak but no decision is scheduled',
        domain: 'global_macro_and_policy',
        state: 'unread',
      },
      {
        id: 'item-5',
        headline: 'Company results beat expectations',
        domain: 'corporate_and_earnings',
        state: 'explained',
      },
    ],
    tape: {
      current: [
        { instrument: 'S&P 500', value: 5123.45, driver: 'Asset prices', series: 'Example Market Data S&P 500 daily closes', dailyChanges: [30, 5], dailyChangeDates: ['2026-12-07', '2026-12-08'], normalRange: 20, normalRangeSource: 'Example Market Data', normalRangeAsOf: '2026-12-11T14:00:00+08:00', normalRangePublicationTime: '2026-12-11T13:00:00+08:00', source: 'Example Market Data', publicationTime: '2026-12-11T15:00:00+08:00', asOf: '2026-12-11T15:00:00+08:00' },
        { instrument: 'gold', value: 2650.4, driver: 'Commodity supply shocks', series: 'Example Market Data gold daily closes', contract: 'February 2027', dailyChanges: [25, 5], dailyChangeDates: ['2026-12-07', '2026-12-08'], normalRange: 20, normalRangeSource: 'Example Market Data', normalRangeAsOf: '2026-12-11T14:00:00+08:00', normalRangePublicationTime: '2026-12-11T13:00:00+08:00', source: 'Example Market Data', publicationTime: '2026-12-11T15:00:00+08:00', asOf: '2026-12-11T15:00:00+08:00' },
        { instrument: 'Nikkei 225', value: 39100.5, driver: 'Currency', series: 'Example Market Data Nikkei 225 daily closes', dailyChanges: [-210, -140], dailyChangeDates: ['2026-12-07', '2026-12-08'], normalRange: 200, normalRangeSource: 'Example Market Data', normalRangeAsOf: '2026-12-11T14:00:00+08:00', normalRangePublicationTime: '2026-12-11T13:00:00+08:00', source: 'Example Market Data', publicationTime: '2026-12-11T15:00:00+08:00', asOf: '2026-12-11T15:00:00+08:00' },
        { instrument: 'US dollar index', value: 103.4, driver: 'Policy rates and money', series: 'Example Market Data dollar index daily closes', dailyChanges: [1.1, -0.1], dailyChangeDates: ['2026-12-07', '2026-12-08'], normalRange: 0.8, normalRangeSource: 'Example Market Data', normalRangeAsOf: '2026-12-11T14:00:00+08:00', normalRangePublicationTime: '2026-12-11T13:00:00+08:00', source: 'Example Market Data', publicationTime: '2026-12-11T15:00:00+08:00', asOf: '2026-12-11T15:00:00+08:00' },
        { instrument: 'copper', value: 4.25, driver: 'Commodity supply shocks', series: 'Example Market Data copper daily closes', contract: 'March 2027', dailyChanges: [0.05, 0.01], dailyChangeDates: ['2026-12-07', '2026-12-08'], normalRange: 0.1, normalRangeSource: 'Example Market Data', normalRangeAsOf: '2026-12-11T14:00:00+08:00', normalRangePublicationTime: '2026-12-11T13:00:00+08:00', source: 'Example Market Data', publicationTime: '2026-12-11T15:00:00+08:00', asOf: '2026-12-11T15:00:00+08:00' },
      ],
      previous: [
        { instrument: 'S&P 500', value: 5090.0, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data S&P 500 daily closes' },
        { instrument: 'gold', value: 2620.0, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data gold daily closes', contract: 'February 2027' },
        { instrument: 'Nikkei 225', value: 39450.0, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data Nikkei 225 daily closes' },
        { instrument: 'US dollar index', value: 102.4, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data dollar index daily closes' },
        { instrument: 'copper', value: 4.2, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data copper daily closes', contract: 'March 2027' },
      ],
    },
    account: account(),
    corrections: [],
    ...overrides,
  };
}

function artifact(overrides = {}) {
  return buildWeeklyArtifact(weeklyInput(overrides));
}

test('the weekly artifact carries exactly the six required sections in order', () => {
  const result = artifact();

  assert.equal(result.cadence, 'weekly');
  assert.deepEqual(result.week, WEEK);
  assert.deepEqual(result.previousWeek, PREVIOUS_WEEK);
  assert.deepEqual(Object.keys(result.sections), REQUIRED_SECTIONS.weekly);
  assert.deepEqual(Object.keys(result.sections), [
    'Claims resolved since the previous weekly',
    'Deep treatment',
    "Coming week's calendar",
    'Explanation gaps',
    'Week-over-week comparison',
    "Reader's unaided account",
  ]);
});

test('every claim resolved since the previous weekly is listed with its lesson', () => {
  const section = artifact().sections['Claims resolved since the previous weekly'];

  assert.equal(section.count, 2);
  assert.equal(section.entries.length, 2);
  assert.deepEqual(section.entries.map((entry) => entry.claimId), ['claim-1', 'claim-2']);
  assert.equal(section.entries[0].outcome, true);
  assert.equal(section.entries[0].lesson, weeklyInput().claims[0].lesson);
  assert.equal(section.entries[0].lessonEmpty, false);
  assert.equal(section.entries[1].lessonEmpty, true);
});

test('the deep treatment covers origin, transmission, a dated and sourced historical parallel and a falsifier', () => {
  const section = artifact().sections['Deep treatment'];

  assert.equal(section.mechanism, 'Commodity supply shocks');
  assert.ok(section.origin.trim().length > 0);
  assert.ok(section.transmission.trim().length > 0);
  assert.equal(section.historicalParallel.period, '1973-10 to 1974-03');
  assert.match(section.historicalParallel.period, /\d{4}/);
  assert.ok(section.historicalParallel.source.trim().length > 0);
  assert.ok(section.historicalParallel.description.trim().length > 0);
  assert.ok(section.falsifier.trim().length > 0);
  assert.equal(section.complete, true);
  assert.deepEqual(section.missing, []);
});

test('an incomplete deep treatment reports the missing part instead of passing as complete', () => {
  const treatment = deepTreatment();
  const section = artifact({
    deepTreatment: {
      ...treatment,
      falsifier: '',
      historicalParallel: { ...treatment.historicalParallel, source: '' },
    },
  }).sections['Deep treatment'];

  assert.equal(section.complete, false);
  assert.deepEqual(section.missing, ['historicalParallel.source', 'falsifier']);
});

test("the coming week's calendar lists the scheduled releases and decisions of the 9.8 bodies", () => {
  const section = artifact().sections["Coming week's calendar"];

  assert.deepEqual(WEEKLY_CALENDAR_BODIES, [
    'Federal Reserve',
    'US Bureau of Labor Statistics',
    'ECB',
    'Eurostat',
    'PBoC',
    'NBS of China',
    'Bank of Japan',
  ]);
  assert.equal(section.retrieved, true);
  assert.equal(section.releases.length, 2);
  assert.equal(section.decisions.length, 2);
  for (const entry of [...section.releases, ...section.decisions]) {
    assert.ok(
      WEEKLY_CALENDAR_BODIES.includes(entry.body),
      `${entry.body} is not a named body of the 9.8 calendar`,
    );
  }
});

test('a calendar that cannot be retrieved is replaced by a retrieval-failure statement, not omitted', () => {
  const result = artifact({
    calendar: { retrieved: false, reason: 'The source was unreachable.' },
  });
  const section = result.sections["Coming week's calendar"];

  assert.equal(section.retrieved, false);
  assert.deepEqual(section.releases, []);
  assert.deepEqual(section.decisions, []);
  assert.match(section.statement, /could not be retrieved/i);
  assert.deepEqual(Object.keys(result.sections), REQUIRED_SECTIONS.weekly);
});

test("the week's explanation gaps are listed and a missing link is a gap record", () => {
  const result = artifact();
  const section = result.sections['Explanation gaps'];

  assert.equal(section.count, 2);
  assert.ok(
    section.entries.some(
      (entry) => entry.itemId === 'item-2' && entry.linkId === 'l2' && entry.missing === 'link',
    ),
    "the recorded item gap is listed",
  );
  const derived = section.entries.find((entry) => entry.instrument === 'gold');
  assert.ok(derived, 'the addressed gold move with no mechanism is a missing link');
  assert.equal(derived.missing, 'link');
  assert.equal(derived.source, 'unaided account');

  const records = result.records.filter((record) => record.kind === 'gap_record');
  assert.equal(records.length, 1);
  assert.equal(records[0].state, 'open');
  assert.equal(Object.isFrozen(records[0]), true);
  assert.equal(records[0].content.instrument, 'gold');
  assert.equal(records[0].content.missing, 'link');
  assert.equal(records[0].content.source, 'unaided account');
  assert.ok(
    section.entries.some((entry) => entry.record?.id === records[0].id),
    'the derived gap record appears in the section',
  );
  assert.deepEqual(getRecordKind('gap_record').states, ['open', 'closed']);
});

test('the week-over-week comparison carries the tape, its drivers and the instruments that moved beyond normal range', () => {
  const section = artifact().sections['Week-over-week comparison'];

  assert.deepEqual(section.week, WEEK);
  assert.deepEqual(section.previousWeek, PREVIOUS_WEEK);
  assert.equal(section.rows.length, 5);

  const gold = section.rows.find((row) => row.instrument === 'gold');
  assert.equal(gold.previousValue, 2620.0);
  assert.equal(gold.currentValue, 2650.4);
  assert.equal(gold.change, 30.4);
  assert.equal(gold.direction, 'up');
  assert.equal(gold.driver, 'Commodity supply shocks');
  assert.equal(gold.normalRange, 20);
  assert.equal(gold.moved, true);

  const copper = section.rows.find((row) => row.instrument === 'copper');
  assert.equal(copper.moved, false);

  assert.deepEqual(section.moved, ['S&P 500', 'gold', 'Nikkei 225', 'US dollar index']);
  assert.equal(section.movedCount, 4);
  assert.ok(section.drivers.includes('Asset prices'));
  assert.ok(section.drivers.includes('Currency'));
  assert.equal(section.drivers.includes(null), false);
});

test('the unaided account scores instruments addressed over instruments that moved', () => {
  const section = artifact().sections["Reader's unaided account"];

  assert.equal(section.writtenWithoutArtifacts, true);
  assert.deepEqual(section.addressed, ['S&P 500', 'gold', 'US dollar index', 'copper']);
  assert.deepEqual(section.moved, ['S&P 500', 'gold', 'Nikkei 225', 'US dollar index']);
  assert.equal(section.addressedMoved, 3);
  assert.equal(section.movedCount, 4);
  assert.equal(section.score, 0.75);
  assert.match(section.scoreStatement, /0\.75/);
});

test('the account names a mechanism for at least one item in every clearing non-market domain', () => {
  const section = artifact().sections["Reader's unaided account"];

  assert.equal(section.mechanismCoverage.complete, true);
  assert.deepEqual(
    section.mechanismCoverage.domains.map((entry) => entry.domain),
    ['global_macro_and_policy', 'corporate_and_earnings', 'geopolitics_and_trade'],
  );
  assert.deepEqual(section.mechanismCoverage.missingDomains, []);

  const missing = artifact({
    account: {
      ...account(),
      domainMechanisms: account().domainMechanisms.filter((entry) => entry.itemId !== 'item-5'),
    },
  }).sections["Reader's unaided account"];
  assert.equal(missing.mechanismCoverage.complete, false);
  assert.deepEqual(missing.mechanismCoverage.missingDomains, ['corporate_and_earnings']);
});

test('unread bar items are listed separately', () => {
  const section = artifact().sections["Reader's unaided account"];

  assert.equal(section.unreadBarItems.length, 1);
  assert.equal(section.unreadBarItems[0].itemId, 'item-4');
  assert.equal(section.unreadBarItems[0].domain, 'global_macro_and_policy');
  assert.match(section.unreadBarItems[0].headline, /Fed/);
});

test("the account ends with what observation would change the reader's mind", () => {
  const section = artifact().sections["Reader's unaided account"];

  assert.equal(section.whatWouldChangeMyMind, account().whatWouldChangeMyMind);
  assert.ok(section.whatWouldChangeMyMind.trim().length > 0);
});

test("the account must be written without reference to the week's artifacts", () => {
  assert.throws(() =>
    artifact({ account: { ...account(), writtenWithoutArtifacts: false } }),
  );
});

test('when no tape instrument moved, the score is null and the account states so', () => {
  const section = artifact({
    tape: {
      current: [
        { instrument: 'S&P 500', value: 5091, driver: 'Asset prices', series: 'Example Market Data S&P 500 daily closes', dailyChanges: [1, 0.5], dailyChangeDates: ['2026-12-07', '2026-12-08'], normalRange: 20, normalRangeSource: 'Example Market Data', normalRangeAsOf: '2026-12-11T14:00:00+08:00', normalRangePublicationTime: '2026-12-11T13:00:00+08:00', source: 'Example Market Data', publicationTime: '2026-12-11T15:00:00+08:00', asOf: '2026-12-11T15:00:00+08:00' },
      ],
      previous: [{ instrument: 'S&P 500', value: 5090, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data S&P 500 daily closes' }],
    },
    account: { ...account(), explanations: [] },
  }).sections["Reader's unaided account"];

  assert.equal(section.movedCount, 0);
  assert.equal(section.score, null);
  assert.match(section.scoreStatement, /no tape instrument|nothing moved|none/i);
});

test('the renderer emits the weekly header, the six headings in order and the weekly file names', () => {
  const rendered = renderArtifact(artifact());

  assert.match(rendered.markdown, /^- Cadence: weekly$/m);
  assert.match(rendered.markdown, /^- Date: 2026-12-13$/m);
  assert.match(rendered.markdown, /^- Time zone: Asia\/Shanghai$/m);

  const headings = [...rendered.markdown.matchAll(/^##\s+(.+?)\s*$/gm)].map((match) => match[1]);
  assert.deepEqual(headings.slice(0, 6), REQUIRED_SECTIONS.weekly);
  for (const heading of REQUIRED_SECTIONS.weekly) {
    assert.match(rendered.html, new RegExp(`<h2>${escapeRegExp(heading)}</h2>`));
  }
  assert.deepEqual(rendered.fileNames, {
    markdown: '2026-12-13-weekly.md',
    html: '2026-12-13-weekly.html',
  });
});

test('the rendered weekly artifact passes the shared static gate', () => {
  const rendered = renderArtifact(artifact());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-'));
  const file = path.join(dir, '2026-12-13-weekly.md');
  fs.writeFileSync(file, rendered.markdown, 'utf8');
  try {
    const result = spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
    assert.equal(
      result.status,
      0,
      `the weekly artifact must pass the shared gate\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
    );
    assert.match(result.stdout, /OK/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


function splitAttributionCells(line) {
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

function markdownTables(text) {
  const tables = [];
  let rows = [];
  for (const line of text.split('\n')) {
    if (line.trim().startsWith('|')) {
      rows.push(line.trim());
      continue;
    }
    if (rows.length >= 2) tables.push(rows);
    rows = [];
  }
  if (rows.length >= 2) tables.push(rows);
  return tables.map((block) => ({
    header: splitAttributionCells(block[0]),
    rows: block.slice(2).map(splitAttributionCells),
  }));
}

function isNumericCell(cell) {
  return /^[-+]?\d[\d,]*(?:\.\d+)?%?$/.test(String(cell).trim());
}

function attributionColumns(header) {
  return {
    source: header.findIndex((cell) => /source/i.test(cell)),
    published: header.findIndex((cell) => /publish/i.test(cell)),
    asOf: header.findIndex((cell) => /as[\s-]?of/i.test(cell)),
  };
}

test('the week-over-week comparison attributes every numeric figure (A-2)', () => {
  const rendered = renderArtifact(
    artifact({
      tape: {
        current: [
          {
            instrument: 'S&P 500',
            value: 5123.45,
            driver: 'Asset prices',
            series: 'Example Market Data S&P 500 daily closes',
            dailyChanges: [5, 3], dailyChangeDates: ['2026-12-07', '2026-12-08'],
            normalRange: 20,
            normalRangeSource: 'Example Market Data',
            normalRangeAsOf: '2026-12-11T14:00:00+08:00', normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
            source: 'Example Market Data',
            publicationTime: '2026-12-11T15:00:00+08:00',
            asOf: '2026-12-11T15:00:00+08:00',
          },
          {
            instrument: 'gold',
            value: 2650.4,
            driver: 'Commodity supply shocks',
            series: 'Example Market Data gold daily closes',
            contract: 'February 2027',
            dailyChanges: [5, 3], dailyChangeDates: ['2026-12-07', '2026-12-08'],
            normalRange: 20,
            normalRangeSource: 'Example Market Data',
            normalRangeAsOf: '2026-12-11T14:00:00+08:00', normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
            source: 'Example Market Data',
            publicationTime: '2026-12-11T15:00:00+08:00',
            asOf: '2026-12-11T15:00:00+08:00',
          },
        ],
        previous: [
          { instrument: 'S&P 500', value: 5090.0, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data S&P 500 daily closes' },
          { instrument: 'gold', value: 2620.0, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data gold daily closes', contract: 'February 2027' },
        ],
      },
    }),
  );

  const comparison = markdownTables(rendered.markdown).find(
    (table) =>
      table.header.some((cell) => /instrument/i.test(cell)) &&
      table.header.some((cell) => /previous/i.test(cell)) &&
      table.header.some((cell) => /current/i.test(cell)),
  );
  assert.ok(comparison, 'the week-over-week comparison table renders');

  const columns = attributionColumns(comparison.header);
  assert.ok(columns.source >= 0, 'the comparison carries a Source column');
  assert.ok(columns.published >= 0, 'the comparison carries a Published column');
  assert.ok(columns.asOf >= 0, 'the comparison carries an As of column');

  for (const row of comparison.rows) {
    for (const [column, name] of [
      [columns.source, 'source'],
      [columns.published, 'publication'],
      [columns.asOf, 'as-of'],
    ]) {
      const value = String(row[column] ?? '').trim();
      assert.ok(value.length > 0 && !/^[-—–]$/.test(value), `every numeric row carries its ${name} (got "${value}")`);
    }
  }
});


test('run-supplied weekly comparison labels containing link syntax do not form Markdown links (NEW-1)', () => {
  const injection = '[x](javascript:alert(1))';
  const rendered = renderArtifact(
    artifact({
      tape: {
        current: [
          {
            instrument: 'S&P 500',
            value: 5123.45,
            driver: `Asset prices ${injection}`,
            series: `Example Market Data S&P 500 daily closes ${injection}`,
            dailyChanges: [5, 3],
            dailyChangeDates: ['2026-12-07', '2026-12-08'],
            normalRange: 20,
            normalRangeSource: `Example Market Data ${injection}`,
            normalRangeAsOf: '2026-12-11T14:00:00+08:00',
            normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
            source: injection,
            publicationTime: '2026-12-11T15:00:00+08:00',
            asOf: '2026-12-11T15:00:00+08:00',
          },
        ],
        previous: [
          {
            instrument: 'S&P 500',
            value: 5090.0,
            source: injection,
            publicationTime: '2026-12-04T15:00:00+08:00',
            asOf: '2026-12-04T16:00:00+08:00',
            series: `Example Market Data S&P 500 daily closes ${injection}`,
          },
        ],
      },
    }),
  );
  assert.doesNotMatch(
    rendered.markdown,
    /(?<!\\)\[[^\]\n]*\]\(\s*javascript:/i,
    'no live Markdown link is formed from a weekly label field',
  );
  assert.match(
    rendered.markdown,
    /Asset prices \\\[x\\\]\(javascript:alert\(1\)\)/,
    'the untrusted weekly driver escapes brackets while keeping parentheses readable',
  );
  assert.doesNotMatch(rendered.markdown, /!\[/, 'no Markdown image is formed from a label field');
  assert.doesNotMatch(rendered.markdown, /<(?:script|img)\b/i, 'no raw HTML tag is emitted in the Markdown');
  assert.doesNotMatch(
    rendered.html,
    /href\s*=\s*["']\s*javascript:/i,
    'no unsafe href is emitted in the HTML',
  );
  assert.doesNotMatch(rendered.html, /<(?:script|img)\b|onerror\s*=/i, 'no active HTML payload is emitted');
  assert.ok(rendered.html.includes('S&amp;P 500'), 'the valid tape instrument still renders');

  // An injected timestamp is refused by the builder with a bounded TypeError.
  assert.throws(
    () =>
      artifact({
        tape: {
          current: [
            {
              instrument: 'S&P 500',
              value: 5123.45,
              driver: 'Asset prices',
              series: 'Example Market Data S&P 500 daily closes',
              dailyChanges: [5, 3],
              dailyChangeDates: ['2026-12-07', '2026-12-08'],
              normalRange: 20,
              normalRangeSource: 'Example Market Data',
              normalRangeAsOf: `2026-12-11T14:00:00+08:00 ${injection}`,
              normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
              source: 'Example Market Data',
              publicationTime: '2026-12-11T15:00:00+08:00',
              asOf: '2026-12-11T15:00:00+08:00',
            },
          ],
          previous: [
            {
              instrument: 'S&P 500',
              value: 5090.0,
              source: 'Example Market Data',
              publicationTime: '2026-12-04T15:00:00+08:00',
              asOf: '2026-12-04T16:00:00+08:00',
              series: 'Example Market Data S&P 500 daily closes',
            },
          ],
        },
      }),
    (error) => {
      assert.ok(error instanceof TypeError, 'an injected timestamp is refused');
      assert.ok(String(error.message).length <= 200, 'the refusal message is bounded');
      return true;
    },
  );
});


test('a missing weekly unaided account is refused like an unverified one (F1)', () => {
  assert.throws(() => artifact({ account: null }), TypeError, 'a null account is refused');
  assert.throws(() => artifact({ account: undefined }), TypeError, 'a missing account is refused');
  assert.throws(() => artifact({ account: {} }), TypeError, 'an account without the verification flag is refused');
});


test("the weekly moved test uses each covered day's change, not the week-over-week change (D2)", () => {
  const baseRow = {
    driver: 'Asset prices',
    series: 'Example Market Data S&P 500 daily closes',
    normalRange: 20,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-11T14:00:00+08:00', normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
    source: 'Example Market Data',
    publicationTime: '2026-12-11T15:00:00+08:00',
    asOf: '2026-12-11T15:00:00+08:00',
  };
  const result = artifact({
    tape: {
      current: [
        { ...baseRow, instrument: 'S&P 500', value: 5110, dailyChanges: [25, -5], dailyChangeDates: ['2026-12-07', '2026-12-08'] },
        {
          ...baseRow,
          instrument: 'gold',
          value: 5130,
          driver: 'Commodity supply shocks',
          series: 'Example Market Data gold daily closes',
          contract: 'February 2027',
          dailyChanges: [18, -15, 20], dailyChangeDates: ['2026-12-07', '2026-12-08', '2026-12-09'],
        },
      ],
      previous: [
        { instrument: 'S&P 500', value: 5100, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data S&P 500 daily closes' },
        { instrument: 'gold', value: 5090, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data gold daily closes', contract: 'February 2027' },
      ],
    },
    account: { ...account(), explanations: [] },
  });

  const comparison = result.sections['Week-over-week comparison'];
  const sp = comparison.rows.find((row) => row.instrument === 'S&P 500');
  assert.equal(sp.change, 10, 'the week-over-week change is still shown for context');
  assert.equal(
    sp.moved,
    true,
    'a covered day above the range moves the instrument even when the week-over-week change is below it',
  );

  const gold = comparison.rows.find((row) => row.instrument === 'gold');
  assert.equal(gold.change, 40, 'the week-over-week change is still shown for context');
  assert.equal(
    gold.moved,
    false,
    'a week-over-week change above the range does not move an instrument when every covered day is at or below it',
  );

  assert.deepEqual(comparison.moved, ['S&P 500'], 'the moved set follows the covered-day rule');
  assert.equal(comparison.movedCount, 1);

  const accountSection = result.sections["Reader's unaided account"];
  assert.deepEqual(accountSection.moved, ['S&P 500'], 'the account moved set follows the covered-day rule');
  assert.equal(accountSection.movedCount, 1);
  assert.equal(accountSection.score, 0, 'the score denominator follows the covered-day moved set');
});

test('a weekly tape row missing series, dailyChanges or bar provenance is refused naming the instrument (D3)', () => {
  const base = {
    instrument: 'S&P 500',
    value: 5123.45,
    driver: 'Asset prices',
    series: 'Example Market Data S&P 500 daily closes',
    dailyChanges: [30, 5], dailyChangeDates: ['2026-12-07', '2026-12-08'],
    normalRange: 20,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-11T14:00:00+08:00', normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
    source: 'Example Market Data',
    publicationTime: '2026-12-11T15:00:00+08:00',
    asOf: '2026-12-11T15:00:00+08:00',
  };
  const badByField = {
    series: [undefined, null, ''],
    dailyChanges: [undefined, null, '30', 30, {}, [NaN], [Infinity]],
    normalRangeSource: [undefined, null, ''],
    normalRangeAsOf: [undefined, null, ''],
  };
  for (const [field, badValues] of Object.entries(badByField)) {
    for (const badValue of badValues) {
      const row = { ...base };
      if (badValue === undefined) delete row[field];
      else row[field] = badValue;
      assert.throws(
        () =>
          artifact({
            tape: { current: [row], previous: [{ instrument: 'S&P 500', value: 5090, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data S&P 500 daily closes' }] },
          }),
        (error) => {
          assert.ok(error instanceof TypeError, `${field}=${JSON.stringify(badValue)} throws a TypeError`);
          assert.match(String(error.message), /S&P 500/, 'the error names the instrument');
          return true;
        },
      );
    }
  }

  // An empty dailyChanges list is valid: the market was closed on every
  // covered day, so nothing moved, while the week-over-week change is shown.
  const emptyDays = artifact({
    tape: {
      current: [{ ...base, dailyChanges: [], dailyChangeDates: [] }],
      previous: [{ instrument: 'S&P 500', value: 5090, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data S&P 500 daily closes' }],
    },
  }).sections['Week-over-week comparison'];
  const row = emptyDays.rows.find((entry) => entry.instrument === 'S&P 500');
  assert.equal(row.moved, false, 'empty dailyChanges yields moved:false');
  assert.equal(row.change, 33.45, 'the week-over-week change is still shown');
  assert.deepEqual(emptyDays.moved, []);
});

test('the weekly comparison shows the series and the bar source and as-of with the figure (D3)', () => {
  const rendered = renderArtifact(
    artifact({
      tape: {
        current: [
          {
            instrument: 'S&P 500',
            value: 5123.45,
            driver: 'Asset prices',
            series: 'Example Market Data S&P 500 daily closes',
            dailyChanges: [30, 5], dailyChangeDates: ['2026-12-07', '2026-12-08'],
            normalRange: 20,
            normalRangeSource: 'Example Range Authority',
            normalRangeAsOf: '2026-12-11T13:30:00+08:00', normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
            source: 'Example Market Data',
            publicationTime: '2026-12-11T15:00:00+08:00',
            asOf: '2026-12-11T15:00:00+08:00',
          },
        ],
        previous: [{ instrument: 'S&P 500', value: 5090, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data S&P 500 daily closes' }],
      },
    }),
  );

  // Markdown carries the series raw; HTML escapes the ampersand.
  assert.ok(
    rendered.markdown.includes('Example Market Data S&P 500 daily closes'),
    'Markdown shows the series',
  );
  assert.ok(
    rendered.html.includes('Example Market Data S&amp;P 500 daily closes'),
    'HTML shows the series with the ampersand escaped',
  );
  assert.ok(
    !rendered.html.includes('Example Market Data S&P 500 daily closes'),
    'HTML does not emit an unescaped ampersand',
  );
  for (const [label, text] of [
    ['Markdown', rendered.markdown],
    ['HTML', rendered.html],
  ]) {
    assert.ok(text.includes('Example Range Authority'), `${label} shows the bar source`);
    assert.match(text, /2026-12-11(?:T| )13:30/, `${label} shows the bar as-of time`);
    assert.ok(text.includes('5123.45'), `${label} shows the figure`);
  }
});


test('weekly comparison validation errors stay bounded for a long instrument name (D3)', () => {
  const base = {
    value: 5123.45,
    driver: 'Asset prices',
    series: 'Example Market Data S&P 500 daily closes',
    dailyChanges: [30, 5], dailyChangeDates: ['2026-12-07', '2026-12-08'],
    normalRange: 20,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-11T14:00:00+08:00', normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
    source: 'Example Market Data',
    publicationTime: '2026-12-11T15:00:00+08:00',
    asOf: '2026-12-11T15:00:00+08:00',
  };
  const longString = 'S&P 500 ' + 'x'.repeat(5000);
  const longObject = { toString: () => 'S&P 500 ' + 'y'.repeat(5000) };
  const cases = [
    ['missing dailyChanges', (row) => delete row.dailyChanges],
    ['missing series', (row) => delete row.series],
    ['missing normalRangeSource', (row) => delete row.normalRangeSource],
    ['missing source attribution', (row) => delete row.source],
  ];

  for (const instrument of [longString, longObject]) {
    for (const [label, mutate] of cases) {
      const row = { ...base, instrument };
      mutate(row);
      const run = () =>
        artifact({
          tape: { current: [row], previous: [{ instrument, value: 5090 }] },
        });
      assert.throws(run, (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.ok(message.length <= 250, `${label}: message bounded (saw ${message.length} chars)`);
        assert.ok(!/x{64,}/.test(message), `${label}: the long string payload is not echoed`);
        assert.ok(!/y{64,}/.test(message), `${label}: the long toString payload is not echoed`);
        return true;
      });
    }
  }

  // A normal instrument is still named in its error message.
  const normalRow = { ...base, instrument: 'S&P 500' };
  delete normalRow.dailyChanges;
  assert.throws(
    () =>
      artifact({
        tape: { current: [normalRow], previous: [{ instrument: 'S&P 500', value: 5090, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data S&P 500 daily closes' }] },
      }),
    (error) => {
      assert.ok(error instanceof TypeError);
      assert.match(String(error.message), /S&P 500/, 'a normal instrument is still named');
      return true;
    },
  );
});

test('the static gate accepts the thirteen-column weekly header and rejects the old eleven-column form (ADV2-1)', () => {
  const rendered = renderArtifact(artifact());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-header-'));
  const check = (markdown) => {
    const file = path.join(dir, 'weekly.md');
    fs.writeFileSync(file, markdown, 'utf8');
    return spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
  };
  try {
    const fresh = check(rendered.markdown);
    assert.equal(
      fresh.status,
      0,
      `the thirteen-column weekly comparison passes the gate:\n${fresh.stdout}${fresh.stderr}`,
    );

    const lines = rendered.markdown.split('\n');
    const headerAt = lines.findIndex((line) =>
      /^\| Instrument \| Previous \| Current \|/.test(line),
    );
    assert.ok(headerAt >= 0, 'the rendered comparison header is present');
    const headers = lines[headerAt]
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    const coveredAt = headers.findIndex((heading) => /^covered-day changes/i.test(heading));
    const heldAt = headers.indexOf('Held out');
    assert.ok(coveredAt >= 0 && heldAt >= 0, 'the fresh header carries Covered-day changes and Held out');

    const dropColumns = (line) => {
      const cells = line.split('|').slice(1, -1);
      return `|${cells.filter((_, index) => index !== coveredAt && index !== heldAt).join('|')}|`;
    };
    const oldLines = lines.map((line, index) => {
      if (index === headerAt) {
        const cells = headers.filter((_, position) => position !== coveredAt && position !== heldAt);
        return `| ${cells.join(' | ')} |`;
      }
      if (index === headerAt + 1) return dropColumns(line);
      if (index > headerAt + 1 && line.startsWith('|')) return dropColumns(line);
      if (line.startsWith('Held out (ambiguous):')) return '';
      return line;
    });

    const old = check(oldLines.join('\n'));
    assert.equal(old.status, 1, `the old eleven-column header fails the gate:\n${old.stdout}${old.stderr}`);
    assert.match(old.stdout, /FAIL/);
    assert.match(old.stdout, /weekly-comparison/, 'the gate reports a weekly comparison rule');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the weekly builder refuses a missing or empty reader-written account (ADV-1)', () => {
  for (const accountValue of [
    { writtenWithoutArtifacts: true },
    { ...account(), explanations: [], domainMechanisms: [], whatWouldChangeMyMind: '' },
    { ...account(), explanations: [], domainMechanisms: [], whatWouldChangeMyMind: '   ' },
  ]) {
    assert.throws(
      () => artifact({ account: accountValue }),
      (error) => {
        assert.ok(error instanceof TypeError, 'an empty reader account is refused with a TypeError');
        assert.match(String(error.message), /account/i, 'the error names the reader account');
        return true;
      },
    );
  }

  // A non-empty reader-written piece is accepted.
  const textOnly = artifact({
    account: {
      writtenWithoutArtifacts: true,
      explanations: [],
      domainMechanisms: [],
      whatWouldChangeMyMind: 'Gold falling while real yields fall would change my mind.',
    },
  });
  assert.equal(
    textOnly.sections["Reader's unaided account"].whatWouldChangeMyMind,
    'Gold falling while real yields fall would change my mind.',
  );
  for (const statement of ['', '   ']) {
    assert.throws(
      () => artifact({ account: { ...account(), domainMechanisms: [], whatWouldChangeMyMind: statement } }),
      (error) => {
        assert.ok(error instanceof TypeError, 'explanations without a statement are refused');
        assert.match(String(error.message), /account/i);
        return true;
      },
    );
  }
  assert.ok(
    artifact().sections["Reader's unaided account"].whatWouldChangeMyMind.trim().length > 0,
    "the default account states what would change the reader's mind",
  );
});

test('the weekly comparison holds ambiguous rows out of moved and lists them (ADV-2)', () => {
  const row = (instrument, overrides) => ({
    instrument,
    value: 5110,
    driver: 'Asset prices',
    series: `Example Market Data ${instrument} daily closes`,
    dailyChanges: [25, 5], dailyChangeDates: ['2026-12-07', '2026-12-08'],
    normalRange: 20,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-11T14:00:00+08:00', normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
    source: 'Example Market Data',
    publicationTime: '2026-12-11T15:00:00+08:00',
    asOf: '2026-12-11T15:00:00+08:00',
    ...overrides,
  });
  const result = artifact({
    tape: {
      current: [
        row('S&P 500', {
          priorClose: {
            value: 5090,
            source: 'Example Market Data',
            publicationTime: '2026-12-10T15:00:00+08:00',
            asOf: '2026-12-10T16:00:00+08:00',
            series: 'Example Market Data S&P 500 daily closes',
          },
          conflict: {
            ambiguous: true,
            readings: [
              {
                value: 5140,
                source: 'Other Wire',
                publicationTime: '2026-12-11T15:00:00+08:00',
                asOf: '2026-12-11T15:00:00+08:00',
              },
            ],
          },
        }),
        row('gold', { ambiguous: false, series: 'Example Market Data gold daily closes', contract: 'February 2027' }),
      ],
      previous: [
        { instrument: 'S&P 500', value: 5090, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data S&P 500 daily closes' },
        { instrument: 'gold', value: 5090, source: 'Example Market Data', publicationTime: '2026-12-04T15:00:00+08:00', asOf: '2026-12-04T16:00:00+08:00', series: 'Example Market Data gold daily closes', contract: 'February 2027' },
      ],
    },
  });
  const comparison = result.sections['Week-over-week comparison'];
  assert.deepEqual(comparison.moved, ['gold'], 'an ambiguous row is excluded from the moved set');
  assert.equal(comparison.movedCount, 1, 'the moved count excludes ambiguous rows');
  assert.deepEqual(comparison.heldOut, ['S&P 500'], 'ambiguous rows are listed as held out');
  const accountSection = result.sections["Reader's unaided account"];
  assert.deepEqual(accountSection.moved, ['gold']);
  assert.equal(accountSection.movedCount, 1);
});

test('previous-week rows require attribution and the same series, and are rendered (ADV-3)', () => {
  const current = (overrides = {}) => ({
    instrument: 'S&P 500',
    value: 5123.45,
    driver: 'Asset prices',
    series: 'Example Market Data S&P 500 daily closes',
    dailyChanges: [30, 5],
    dailyChangeDates: ['2026-12-07', '2026-12-08'],
    normalRange: 20,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-11T14:00:00+08:00',
    normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
    source: 'Example Market Data',
    publicationTime: '2026-12-11T15:00:00+08:00',
    asOf: '2026-12-11T15:00:00+08:00',
    ...overrides,
  });
  const previous = (overrides = {}) => ({
    instrument: 'S&P 500',
    value: 5090,
    source: 'Previous Wire',
    publicationTime: '2026-12-04T10:00:00+08:00',
    asOf: '2026-12-04T12:00:00+08:00',
    series: 'Example Market Data S&P 500 daily closes',
    ...overrides,
  });
  const namesInstrument = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
      assert.match(String(error.message), /S&P 500/, `${label}: names the instrument`);
      return true;
    });
  };

  for (const field of ['source', 'publicationTime', 'asOf', 'series']) {
    const previousRow = previous();
    delete previousRow[field];
    namesInstrument(`previous without ${field}`, () =>
      artifact({ tape: { current: [current()], previous: [previousRow] } }),
    );
  }
  namesInstrument('mismatched previous series', () =>
    artifact({
      tape: { current: [current()], previous: [previous({ series: 'Another Series' })] },
    }),
  );
  const noBarPublication = current();
  delete noBarPublication.normalRangePublicationTime;
  namesInstrument('current without normalRangePublicationTime', () =>
    artifact({ tape: { current: [noBarPublication], previous: [previous()] } }),
  );

  const result = artifact({ tape: { current: [current()], previous: [previous()] } });
  const row = result.sections['Week-over-week comparison'].rows[0];
  assert.equal(row.previousSource, 'Previous Wire', 'the comparison row carries previousSource');
  assert.equal(row.previousPublicationTime, '2026-12-04T10:00:00+08:00');
  assert.equal(row.previousAsOf, '2026-12-04T12:00:00+08:00');
  assert.deepEqual([...row.dailyChangeDates], ['2026-12-07', '2026-12-08']);

  const rendered = renderArtifact(result);
  for (const [label, text] of [
    ['Markdown', rendered.markdown],
    ['HTML', rendered.html],
  ]) {
    assert.ok(text.includes('Previous Wire'), `${label} shows the previous source`);
    assert.match(text, /2026-12-04(?:T| )10:00/, `${label} shows the previous publication time`);
    assert.match(text, /2026-12-04(?:T| )12:00/, `${label} shows the previous as-of`);
    assert.match(text, /2026-12-11(?:T| )13:00/, `${label} shows the bar publication time`);
  }
});

test('dailyChangeDates are required, matching and inside the covered week (ADV-9)', () => {
  const currentRow = (overrides = {}) => ({
    instrument: 'S&P 500',
    value: 5123.45,
    driver: 'Asset prices',
    series: 'Example Market Data S&P 500 daily closes',
    dailyChanges: [30, 5],
    dailyChangeDates: ['2026-12-07', '2026-12-08'],
    normalRange: 20,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-11T14:00:00+08:00',
    normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
    source: 'Example Market Data',
    publicationTime: '2026-12-11T15:00:00+08:00',
    asOf: '2026-12-11T15:00:00+08:00',
    ...overrides,
  });
  const previous = {
    instrument: 'S&P 500',
    value: 5090,
    source: 'Example Market Data',
    publicationTime: '2026-12-04T15:00:00+08:00',
    asOf: '2026-12-04T16:00:00+08:00',
    series: 'Example Market Data S&P 500 daily closes',
  };
  const cases = [
    ['missing dailyChangeDates', (row) => delete row.dailyChangeDates],
    ['non-array dailyChangeDates', (row) => { row.dailyChangeDates = '2026-12-07'; }],
    ['length mismatch', (row) => { row.dailyChangeDates = ['2026-12-07']; }],
    ['invalid calendar day', (row) => { row.dailyChangeDates = ['2026-02-30', '2026-12-08']; }],
    ['day outside the covered week', (row) => { row.dailyChangeDates = ['2026-11-30', '2026-12-08']; }],
    ['duplicate day', (row) => { row.dailyChangeDates = ['2026-12-07', '2026-12-07']; }],
  ];
  for (const [label, mutate] of cases) {
    const row = currentRow();
    mutate(row);
    assert.throws(
      () => artifact({ tape: { current: [row], previous: [previous] } }),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        assert.match(String(error.message), /S&P 500/, `${label}: names the instrument`);
        return true;
      },
    );
  }

  const valid = artifact({ tape: { current: [currentRow()], previous: [previous] } });
  assert.deepEqual(
    [...valid.sections['Week-over-week comparison'].rows[0].dailyChangeDates],
    ['2026-12-07', '2026-12-08'],
    'the comparison row records dailyChangeDates',
  );
});

test('the static gate rejects a weekly comparison row with blank provenance (ADV-6)', () => {
  const rendered = renderArtifact(artifact());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-row-'));
  const check = (markdown) => {
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, markdown, 'utf8');
    return spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
  };
  try {
    const lines = rendered.markdown.split('\n');
    const headerAt = lines.findIndex((line) =>
      /^\| Instrument \| Previous \| Current \|/.test(line),
    );
    assert.ok(headerAt >= 0, 'the weekly comparison table renders');
    const headers = lines[headerAt]
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    const seriesAt = headers.findIndex((heading) => /^series$/i.test(heading));
    const barAt = headers.findIndex((heading) => /^normal-range bar/i.test(heading));
    assert.ok(seriesAt >= 0, 'the header carries Series');
    assert.ok(barAt >= 0, 'the header carries Normal-range bar');
    const rowAt = lines.findIndex(
      (line, index) => index > headerAt + 1 && line.startsWith('| S&P 500 |'),
    );
    assert.ok(rowAt > headerAt, 'the S&P 500 comparison row renders');

    const blankCell = (index) => {
      const cells = lines[rowAt]
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim());
      cells[index] = '—';
      const next = [...lines];
      next[rowAt] = `| ${cells.join(' | ')} |`;
      return next.join('\n');
    };
    for (const [label, index] of [
      ['series', seriesAt],
      ['bar', barAt],
    ]) {
      const result = check(blankCell(index));
      assert.equal(result.status, 1, `a blank ${label} cell fails the weekly gate`);
      assert.match(result.stdout, /weekly-comparison/, 'the gate reports a weekly comparison rule');
    }
    assert.equal(check(rendered.markdown).status, 0, 'the valid weekly passes the gate');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('long weekly comparison labels and values render bounded cells and rows (bounded cells)', () => {
  const long = (prefix, ch) => `${prefix} ${ch.repeat(5000)}`;
  const sharedSeries = long('Series A', 'x');
  const built = artifact();
  const comparison = built.sections['Week-over-week comparison'];
  const rows = comparison.rows.map((row, index) =>
    index === 0
      ? {
          ...row,
          currentValue: long('Current', 'c'),
          previousValue: long('Previous', 'p'),
          driver: long('Driver A', 'z'),
          series: sharedSeries,
          source: long('Wire A', 'y'),
          publicationTime: long('2026-12-11T15:00:00+08:00', 'q'),
          asOf: long('2026-12-11T15:00:00+08:00', 'w'),
          previousSource: long('Prev Wire', 'u'),
          previousPublicationTime: long('2026-12-04T15:00:00+08:00', 'r'),
          previousAsOf: long('2026-12-04T16:00:00+08:00', 's'),
        }
      : row,
  );
  const mutated = {
    ...built,
    sections: {
      ...built.sections,
      'Week-over-week comparison': { ...comparison, rows },
    },
  };
  const rendered = renderArtifact(mutated);

  const payloads = ['c', 'z', 'x', 'y', 'q', 'w', 'p', 'u', 'r', 's'];
  const prefixes = [
    'Current',
    'Driver A',
    'Series A',
    'Wire A',
    'Prev Wire',
    'Previous',
    '2026-12-11T15:00:00+08:00',
    '2026-12-04T15:00:00+08:00',
  ];
  for (const [label, text] of [
    ['Markdown', rendered.markdown],
    ['HTML', rendered.html],
  ]) {
    for (const ch of payloads) {
      assert.ok(!text.includes(ch.repeat(64)), `${label}: the ${ch} payload is not echoed`);
    }
    for (const prefix of prefixes) {
      assert.ok(text.includes(prefix), `${label}: the short prefix "${prefix}" stays visible`);
    }
  }
  const row = rendered.markdown.split('\n').find((line) => line.startsWith('| S&P 500 |'));
  assert.ok(row, 'the comparison row renders');
  assert.ok(row.length <= 3000, `the comparison row is bounded (saw ${row.length} chars)`);

  // A valid weekly still renders its full values unchanged.
  const validRow = renderArtifact(artifact())
    .markdown.split('\n')
    .find((line) => line.startsWith('| S&P 500 |'));
  assert.ok(validRow.includes('Example Market Data S&P 500 daily closes'));
  assert.ok(validRow.includes('5123.45'));
  assert.ok(validRow.includes('2026-12-11T15:00:00+08:00'));
  assert.ok(validRow.includes('Asset prices'));
});

test('the static gate validates weekly Published and As of timestamps (bounded cells)', () => {
  const rendered = renderArtifact(artifact());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-ts-'));
  const check = (markdown) => {
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, markdown, 'utf8');
    return spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
  };
  try {
    const lines = rendered.markdown.split('\n');
    const headerAt = lines.findIndex((line) =>
      /^\| Instrument \| Previous \| Current \|/.test(line),
    );
    assert.ok(headerAt >= 0, 'the weekly comparison table renders');
    const headers = lines[headerAt]
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    const publishedAt = headers.findIndex((heading) => /^published/i.test(heading));
    const asOfAt = headers.findIndex((heading) => /^as of/i.test(heading));
    assert.ok(publishedAt >= 0, 'the header carries Published');
    assert.ok(asOfAt >= 0, 'the header carries As of');
    const rowAt = lines.findIndex(
      (line, index) => index > headerAt + 1 && line.startsWith('| S&P 500 |'),
    );
    assert.ok(rowAt > headerAt, 'the S&P 500 comparison row renders');

    const replaceCell = (index, value) => {
      const cells = lines[rowAt]
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim());
      cells[index] = value;
      const next = [...lines];
      next[rowAt] = `| ${cells.join(' | ')} |`;
      return next.join('\n');
    };
    for (const [label, index] of [
      ['published', publishedAt],
      ['as of', asOfAt],
    ]) {
      for (const bad of ['not-a-time', '2026-02-30 09:00']) {
        const result = check(replaceCell(index, bad));
        assert.equal(result.status, 1, `a ${label} cell "${bad}" fails the weekly gate`);
        assert.match(result.stdout, /weekly-comparison-row/, 'the gate reports a weekly comparison row rule');
      }
    }
    assert.equal(
      check(replaceCell(publishedAt, '2026-12-11 15:00')).status,
      0,
      'a valid display-form published cell passes',
    );
    assert.equal(
      check(replaceCell(asOfAt, '2026-12-11T15:00:00+08:00')).status,
      0,
      'a valid ISO as-of cell passes',
    );
    assert.equal(check(rendered.markdown).status, 0, 'the valid weekly passes the gate');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('non-tape weekly instrument names are refused bounded, while renderer lines bound long names (bounded cells)', () => {
  // (a) The builder refuses non-tape instrument names with a bounded TypeError.
  const longName = 'Long Mover ' + 'x'.repeat(5000);
  const longObject = { toString: () => 'Long Mover ' + 'y'.repeat(5000) };
  const current = (instrument) => ({
    instrument,
    value: 5123.45,
    driver: 'Asset prices',
    series: 'Example Market Data S&P 500 daily closes',
    dailyChanges: [30, 5],
    dailyChangeDates: ['2026-12-07', '2026-12-08'],
    normalRange: 20,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-11T14:00:00+08:00',
    normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
    source: 'Example Market Data',
    publicationTime: '2026-12-11T15:00:00+08:00',
    asOf: '2026-12-11T15:00:00+08:00',
  });
  const previous = (instrument) => ({
    instrument,
    value: 5090,
    source: 'Example Market Data',
    publicationTime: '2026-12-04T15:00:00+08:00',
    asOf: '2026-12-04T16:00:00+08:00',
    series: 'Example Market Data S&P 500 daily closes',
  });
  const boundedTypeError = (fn, label) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 200, `${label}: message bounded (saw ${message.length} chars)`);
      assert.ok(!/x{64,}/.test(message), `${label}: long string payload not echoed`);
      assert.ok(!/y{64,}/.test(message), `${label}: long toString payload not echoed`);
      return true;
    });
  };

  for (const bad of [longName, longObject]) {
    boundedTypeError(
      () => artifact({ tape: { current: [current(bad)], previous: [previous('S&P 500')] } }),
      'long current instrument',
    );
    boundedTypeError(
      () => artifact({ tape: { current: [current('S&P 500')], previous: [previous(bad)] } }),
      'long previous instrument',
    );
  }
  assert.throws(
    () =>
      artifact({
        tape: {
          current: [current('S&P 500 [x](javascript:alert(1))')],
          previous: [previous('S&P 500')],
        },
      }),
    (error) => {
      assert.ok(error instanceof TypeError, 'an injected non-tape instrument is refused');
      assert.ok(String(error.message).length <= 200, 'the refusal message is bounded');
      return true;
    },
  );
  assert.throws(
    () => artifact({ tape: { current: [current('Bogus Index')], previous: [previous('S&P 500')] } }),
    (error) => {
      assert.ok(error instanceof TypeError, 'a non-tape short name is refused');
      assert.match(String(error.message), /Bogus Index/, 'a short non-tape name is named');
      return true;
    },
  );
  assert.throws(
    () => artifact({ tape: { current: [current('S&P 500')], previous: [previous('Bogus Index')] } }),
    (error) => {
      assert.ok(error instanceof TypeError, 'a non-tape previous name is refused');
      assert.match(String(error.message), /Bogus Index/, 'a short non-tape previous name is named');
      return true;
    },
  );
  // Valid tape instruments still build.
  const validBuilt = artifact({
    tape: { current: [current('S&P 500')], previous: [previous('S&P 500')] },
  });
  assert.deepEqual(validBuilt.sections['Week-over-week comparison'].moved, ['S&P 500']);

  // (b) Renderer defence: a built weekly whose comparison/account lists carry a
  // long instrument name still renders bounded lines.
  const built = artifact();
  const comparison = built.sections['Week-over-week comparison'];
  const accountSection = built.sections["Reader's unaided account"];
  const mutated = {
    ...built,
    sections: {
      ...built.sections,
      'Week-over-week comparison': { ...comparison, moved: [longName], movedCount: 1 },
      "Reader's unaided account": {
        ...accountSection,
        addressed: [longName],
        moved: [longName],
        addressedMoved: 1,
        movedCount: 1,
      },
    },
  };
  const rendered = renderArtifact(mutated);
  const markdownLines = rendered.markdown.split('\n');
  const movedLine = markdownLines.find((line) => line.startsWith('Moved beyond normal range:'));
  const addressedLine = markdownLines.find((line) => line.startsWith('Instruments addressed:'));
  const accountMovedLine = markdownLines.find((line) =>
    line.startsWith('Instruments that moved beyond normal range:'),
  );
  for (const [label, line] of [
    ['Moved beyond normal range', movedLine],
    ['Instruments addressed', addressedLine],
    ['Instruments that moved beyond normal range', accountMovedLine],
  ]) {
    assert.ok(line, `${label}: the line renders`);
    assert.ok(!/x{64,}/.test(line), `${label}: the long instrument payload is not echoed`);
    assert.ok(line.includes('Long Mover'), `${label}: the short instrument prefix stays visible`);
    assert.ok(line.length <= 600, `${label}: the line is bounded (saw ${line.length} chars)`);
  }
  assert.ok(!rendered.html.includes('x'.repeat(64)), 'HTML does not echo the long instrument payload');
  for (const opening of [
    '<p>Moved beyond normal range:',
    '<p>Instruments addressed:',
    '<p>Instruments that moved beyond normal range:',
  ]) {
    const start = rendered.html.indexOf(opening);
    assert.ok(start >= 0, `HTML carries ${opening}`);
    const end = rendered.html.indexOf('</p>', start);
    const paragraph = rendered.html.slice(start, end);
    assert.ok(paragraph.includes('Long Mover'), `HTML ${opening} keeps the short prefix visible`);
    assert.ok(paragraph.length <= 600, `HTML ${opening} is bounded (saw ${paragraph.length} chars)`);
  }

  // Valid short names still render unchanged.
  const valid = renderArtifact(artifact());
  assert.ok(
    valid.markdown.includes(
      'Moved beyond normal range: S&P 500; gold; Nikkei 225; US dollar index (4 of 5).',
    ),
    'the valid moved line is unchanged',
  );
  assert.ok(
    valid.markdown.includes('Instruments addressed: S&P 500; gold; US dollar index; copper.'),
    'the valid addressed line is unchanged',
  );
  assert.ok(
    valid.markdown.includes(
      'Instruments that moved beyond normal range: S&P 500; gold; Nikkei 225; US dollar index.',
    ),
    'the valid account moved line is unchanged',
  );
});

test('the weekly render shows covered-day changes and held-out rows, and the gate requires them (ADV2-1)', () => {
  const mutated = artifact({
    tape: {
      current: artifact().sections ? undefined : undefined,
    },
  });
  void mutated;
  // Ambiguous row (no conflict: the flag alone marks it held out).
  const input = weeklyInput();
  const current = input.tape.current.map((row) => ({ ...row }));
  current[0] = {
    ...current[0],
    priorClose: {
      value: 5120,
      source: 'Example Market Data',
      publicationTime: '2026-12-10T15:00:00+08:00',
      asOf: '2026-12-10T16:00:00+08:00',
      series: 'Example Market Data S&P 500 daily closes',
    },
    conflict: {
      ambiguous: true,
      readings: [
        {
          value: 5095,
          source: 'Other Wire',
          publicationTime: '2026-12-11T15:00:00+08:00',
          asOf: '2026-12-11T15:00:00+08:00',
        },
      ],
    },
  };
  const held = buildWeeklyArtifact({ ...input, tape: { current, previous: input.tape.previous } });
  const rendered = renderArtifact(held);
  const lines = rendered.markdown.split('\n');
  const headerAt = lines.findIndex((line) => /^\| Instrument \| Previous \| Current \|/.test(line));
  assert.ok(headerAt >= 0, 'the comparison table renders');
  const headers = lines[headerAt].split('|').slice(1, -1).map((cell) => cell.trim());
  const coveredAt = headers.findIndex((heading) => /^covered-day changes/i.test(heading));
  const heldAt = headers.indexOf('Held out');
  assert.ok(coveredAt >= 0, 'the header carries Covered-day changes');
  assert.ok(heldAt >= 0, 'the header carries Held out');
  const spAt = lines.findIndex((line, index) => index > headerAt + 1 && line.startsWith('| S&P 500 |'));
  const spCells = lines[spAt].split('|').slice(1, -1).map((cell) => cell.trim());
  assert.equal(spCells[heldAt], 'yes', 'an ambiguous row is marked held out yes');
  assert.match(spCells[coveredAt], /2026-12-07/, 'the covered-day dates are shown');
  assert.match(spCells[coveredAt], /2026-12-08/);
  assert.match(spCells[coveredAt], /[+-]?30/, 'the covered-day signed change is shown');
  const goldCells = lines
    .find((line) => line.startsWith('| gold |'))
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
  assert.equal(goldCells[heldAt], 'no', 'a non-ambiguous row is marked held out no');
  const heldLine = lines.find((line) => line.startsWith('Held out (ambiguous):'));
  assert.ok(heldLine, 'the Held out (ambiguous) line renders');
  assert.match(heldLine, /S&P 500/);
  assert.match(rendered.html, /Held out \(ambiguous\):/);

  // Gate: an old weekly comparison without the new columns / line fails.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-held-'));
  const check = (markdown) => {
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, markdown, 'utf8');
    return spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
  };
  try {
    assert.equal(check(rendered.markdown).status, 0, 'the valid weekly with held-out columns passes');
    const dropColumns = (line) => {
      const cells = line.split('|').slice(1, -1);
      return `|${cells.filter((_, index) => index !== coveredAt && index !== heldAt).join('|')}|`;
    };
    const oldLines = lines.map((line, index) => {
      if (index === headerAt) {
        const cells = headers.filter((_, position) => position !== coveredAt && position !== heldAt);
        return `| ${cells.join(' | ')} |`;
      }
      if (index === headerAt + 1) return dropColumns(line);
      if (index > headerAt + 1 && line.startsWith('|')) return dropColumns(line);
      if (line.startsWith('Held out (ambiguous):')) return '';
      return line;
    });
    const old = check(oldLines.join('\n'));
    assert.equal(old.status, 1, 'the old weekly comparison form fails the gate');
    assert.match(old.stdout, /weekly-comparison/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('weekly conflict materiality is enforced in both directions (ADV2-2)', () => {
  const input = weeklyInput();
  const base = {
    ...input.tape.current[0],
    priorClose: {
      value: 5120,
      source: 'Example Market Data',
      publicationTime: '2026-12-10T15:00:00+08:00',
      asOf: '2026-12-10T16:00:00+08:00',
      series: 'Example Market Data S&P 500 daily closes',
    },
  };
  const reading = (value) => ({
    value,
    source: 'Other Wire',
    publicationTime: '2026-12-11T15:00:00+08:00',
    asOf: '2026-12-11T15:00:00+08:00',
  });
  // Primary daily change 3.45 (not moved, range 20); reading 5095 gives -25 (moved): material.
  const material = { ambiguous: false, readings: [reading(5095)] };
  assert.throws(
    () =>
      artifact({
        tape: { current: [{ ...base, conflict: material }], previous: input.tape.previous },
      }),
    (error) => {
      assert.ok(error instanceof TypeError, 'a material conflict marked non-ambiguous is refused');
      assert.match(String(error.message), /S&P 500/);
      return true;
    },
  );
  // Non-material reading 5124 → change 4 (still not moved) marked ambiguous.
  assert.throws(
    () =>
      artifact({
        tape: {
          current: [{ ...base, conflict: { ambiguous: true, readings: [reading(5124)] } }],
          previous: input.tape.previous,
        },
      }),
    (error) => {
      assert.ok(error instanceof TypeError, 'a non-material conflict marked ambiguous is refused');
      return true;
    },
  );
  const held = artifact({
    tape: {
      current: [{ ...base, conflict: { ambiguous: true, readings: [reading(5095)] } }],
      previous: input.tape.previous,
    },
  }).sections['Week-over-week comparison'];
  assert.deepEqual(held.moved, [], 'the material ambiguous row is excluded from moved');
  assert.deepEqual(held.heldOut, ['S&P 500'], 'the material ambiguous row is held out');
  // Bare ambiguous:true without a conflict object is refused (ADV3-6).
  assert.throws(
    () =>
      artifact({
        tape: { current: [{ ...base, ambiguous: true }], previous: input.tape.previous },
      }),
    (error) => {
      assert.ok(error instanceof TypeError, 'ambiguous without a conflict is refused');
      return true;
    },
  );
});

test('weekly builder and gate reject malformed previous attribution and non-tape instruments (ADV2-8)', () => {
  const input = weeklyInput();
  for (const field of ['publicationTime', 'asOf']) {
    const previous = input.tape.previous.map((row, index) =>
      index === 0 ? { ...row, [field]: 'banana' } : row,
    );
    assert.throws(
      () => artifact({ tape: { current: input.tape.current, previous } }),
      (error) => {
        assert.ok(error instanceof TypeError, `${field} invalid timestamp is refused`);
        assert.match(String(error.message), /S&P 500/);
        return true;
      },
    );
    const previousBlank = input.tape.previous.map((row, index) =>
      index === 0 ? { ...row, source: '' } : row,
    );
    assert.throws(() => artifact({ tape: { current: input.tape.current, previous: previousBlank } }), TypeError);
  }

  const rendered = renderArtifact(artifact());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-malformed-'));
  const check = (markdown) => {
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, markdown, 'utf8');
    return spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
  };
  try {
    const lines = rendered.markdown.split('\n');
    const headerAt = lines.findIndex((line) => /^\| Instrument \| Previous \| Current \|/.test(line));
    const rowAt = lines.findIndex((line, index) => index > headerAt + 1 && line.startsWith('| S&P 500 |'));
    const replaceRow = (mutate) => {
      const cells = lines[rowAt].split('|').slice(1, -1).map((cell) => cell.trim());
      mutate(cells);
      const next = [...lines];
      next[rowAt] = `| ${cells.join(' | ')} |`;
      return next.join('\n');
    };
    const cases = [
      ['bogus instrument', (cells) => { cells[0] = 'Bogus Index'; }],
      ['previous blank source', (cells) => { cells[1] = '5090 — , published 2026-12-04 15:00, as of 2026-12-04 16:00'; }],
      ['previous bad times', (cells) => { cells[1] = '5090 — Example Market Data, published banana, as of xyz'; }],
    ];
    for (const [label, mutate] of cases) {
      const result = check(replaceRow(mutate));
      assert.equal(result.status, 1, `${label} fails the weekly gate`);
      assert.match(result.stdout, /weekly-comparison/, `${label} reports a weekly comparison rule`);
    }
    assert.equal(check(rendered.markdown).status, 0, 'the valid weekly passes');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('long weekly claim propositions and lessons render in full (content full)', () => {
  const longProposition = 'A weekly claim proposition that runs beyond one hundred and twenty characters for the content check.';
  const longLesson = 'A lesson sentence that also runs beyond one hundred and twenty characters to prove content is not truncated.';
  const result = artifact({
    claims: [
      {
        id: 'claim-1',
        state: 'settled',
        settled: true,
        settledAt: '2026-12-11T09:00:00+08:00',
        proposition: longProposition,
        confidence: 0.7,
        outcome: true,
        lesson: longLesson,
      },
    ],
  });
  const rendered = renderArtifact(result);
  assert.ok(rendered.markdown.includes(longProposition), 'the proposition renders in full');
  assert.ok(rendered.markdown.includes(longLesson), 'the lesson renders in full');
  assert.ok(rendered.html.includes(longProposition), 'the proposition appears in HTML in full');
  assert.ok(rendered.html.includes(longLesson), 'the lesson appears in HTML in full');
});

test('long weekly calendar, gap, unread-item and mechanism labels render bounded while content stays full (weekly bounded labels)', () => {
  const long = (ch) => ch.repeat(5000);
  const payloads = {
    body: long('B'),
    date: long('C'),
    release: long('X'),
    impact: long('Y'),
    decisionBody: long('Z'),
    decisionDate: long('W'),
    decision: long('V'),
    gapItem: long('I'),
    gapLink: long('L'),
    gapMissing: long('M'),
    gapInstrument: long('N'),
    gapSource: long('S'),
    unreadId: long('U'),
    unreadDomain: long('P'),
    clearingId: long('O'),
  };
  const quote = 'Q'.repeat(300);
  const mechanism = 'K'.repeat(300);
  const headline = 'H'.repeat(300);
  const result = artifact({
    calendar: {
      retrieved: true,
      releases: [
        { body: payloads.body, date: payloads.date, release: payloads.release, impact: payloads.impact },
      ],
      decisions: [
        { body: payloads.decisionBody, date: payloads.decisionDate, decision: payloads.decision },
      ],
    },
    gaps: [
      {
        kind: 'explanation_gap',
        itemId: payloads.gapItem,
        linkId: payloads.gapLink,
        quote,
        missing: payloads.gapMissing,
        instrument: payloads.gapInstrument,
        source: payloads.gapSource,
      },
    ],
    items: [
      { id: payloads.unreadId, headline, domain: payloads.unreadDomain, state: 'unread' },
      {
        id: payloads.clearingId,
        headline: 'Clearing non-market item',
        domain: 'global_macro_and_policy',
        state: 'explained',
      },
    ],
    account: {
      ...account(),
      explanations: [{ instrument: 'S&P 500', mechanism }],
      domainMechanisms: [
        { itemId: payloads.unreadId, mechanism },
        { itemId: payloads.clearingId, mechanism },
      ],
    },
  });
  const rendered = renderArtifact(result);
  const chars = ['B', 'C', 'X', 'Y', 'Z', 'W', 'V', 'I', 'L', 'M', 'N', 'S', 'U', 'P', 'O'];
  for (const [label, text] of [
    ['Markdown', rendered.markdown],
    ['HTML', rendered.html],
  ]) {
    for (const ch of chars) {
      assert.ok(!text.includes(ch.repeat(64)), `${label}: the ${ch} label payload is not echoed`);
    }
    assert.ok(text.includes('BBBB'), `${label}: a short calendar prefix stays visible`);
    assert.ok(text.includes(quote), `${label}: the gap quote stays full content`);
    assert.ok(text.includes(mechanism), `${label}: the mechanism stays full content`);
    assert.ok(text.includes(headline), `${label}: the unread headline stays full content`);
  }
  for (const line of rendered.markdown.split('\n')) {
    assert.ok(line.length <= 2000, `a weekly line is bounded (saw ${line.length} chars)`);
  }
  const valid = renderArtifact(artifact());
  assert.ok(valid.markdown.includes('Example Market Data S&P 500 daily closes'), 'a valid weekly still renders its short labels');
  assert.ok(valid.markdown.includes('Asset prices'), 'a valid weekly still renders its drivers');
});

test('weekly covered-day changes show all seven days and conflict lines show both readings (ADV3-2, ADV3-4)', () => {
  const input = weeklyInput();
  const current = input.tape.current.map((row) => ({ ...row }));
  current[0] = {
    ...current[0],
    dailyChanges: [1.234, -2.345, 3.456, -4.567, 5.678, -6.789, 7.89],
    dailyChangeDates: ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'],
  };
  current[1] = {
    ...current[1],
    priorClose: {
      value: 2620,
      source: 'Example Market Data',
      publicationTime: '2026-12-10T15:00:00+08:00',
      asOf: '2026-12-10T16:00:00+08:00',
      series: 'Example Market Data gold daily closes',
      contract: 'February 2027',
    },
    conflict: {
      ambiguous: true,
      readings: [
        {
          value: 2600,
          source: 'Alt Source',
          publicationTime: '2026-12-11T15:00:00+08:00',
          asOf: '2026-12-11T16:00:00+08:00',
        },
      ],
    },
  };
  const result = buildWeeklyArtifact({ ...input, tape: { current, previous: input.tape.previous } });
  const rendered = renderArtifact(result);
  for (const [label, text] of [['Markdown', rendered.markdown], ['HTML', rendered.html]]) {
    for (const day of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']) {
      assert.ok(text.includes(day), `${label}: covered day ${day} appears in full`);
    }
    assert.ok(text.includes('+7.89'), `${label}: the last covered-day change appears in full`);
    assert.match(text, /Conflict:/, `${label}: the weekly conflict line renders`);
    assert.ok(text.includes('2620.4') || text.includes('2650.4'), `${label}: the primary reading is shown`);
    assert.ok(text.includes('2600'), `${label}: the alternate reading is shown`);
    assert.ok(text.includes('Alt Source'), `${label}: the alternate source is shown`);
    assert.match(text, /2026-12-11(?:T| )16:00/, `${label}: the alternate as-of is shown`);
  }

  // Gate: the weekly with conflict lines passes; malformed conflict lines fail.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-conflict-'));
  const check = (markdown) => {
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, markdown, 'utf8');
    return spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
  };
  try {
    assert.equal(check(rendered.markdown).status, 0, 'the valid weekly with a conflict line passes the gate');
    const lines = rendered.markdown.split('\n');
    const conflictAt = lines.findIndex((line) => /Conflict:/.test(line));
    assert.ok(conflictAt >= 0, 'a Conflict line is present');
    const conflictLine = lines[conflictAt];
    for (const [label, replacement] of [
      ['missing vs', conflictLine.replace(/\bvs\b/, 'and')],
      ['missing ambiguous', conflictLine.replace(/; marked ambiguous.*/, '.')],
      ['missing tail', conflictLine.replace(/; marked ambiguous and held out from selection until resolved\./, '; marked ambiguous.')],
      ['bogus instrument', conflictLine.replace(/S&P 500|gold/, 'Bogus Index')],
    ]) {
      const next = [...lines];
      next[conflictAt] = replacement;
      const out = check(next.join('\n'));
      assert.equal(out.status, 1, `${label}: malformed weekly conflict line fails`);
      assert.match(out.stdout, /weekly/, `${label}: the weekly rule reports`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a daily-ambiguous row copied into the weekly builds and is held out (ADV3-1, ADV3-6)', () => {
  const input = weeklyInput();
  const row = {
    ...input.tape.current[0],
    priorClose: {
      value: 5120,
      source: 'Example Market Data',
      publicationTime: '2026-12-10T15:00:00+08:00',
      asOf: '2026-12-10T16:00:00+08:00',
      series: 'Example Market Data S&P 500 daily closes',
    },
    conflict: {
      ambiguous: true,
      readings: [
        { value: 5150, source: 'Other Wire', publicationTime: '2026-12-11T15:00:00+08:00', asOf: '2026-12-11T15:00:00+08:00' },
      ],
    },
  };
  const comparison = artifact({ tape: { current: [row], previous: input.tape.previous } }).sections['Week-over-week comparison'];
  assert.deepEqual(comparison.moved, [], 'the daily-material ambiguous row is held out of moved');
  assert.deepEqual(comparison.heldOut, ['S&P 500']);

  const nonMaterial = artifact({
    tape: {
      current: [
        {
          ...input.tape.current[0],
          priorClose: row.priorClose,
          conflict: {
            ambiguous: false,
            readings: [
              { value: 5110, source: 'Other Wire', publicationTime: '2026-12-11T15:00:00+08:00', asOf: '2026-12-11T15:00:00+08:00' },
            ],
          },
        },
      ],
      previous: input.tape.previous,
    },
  }).sections['Week-over-week comparison'];
  assert.deepEqual(nonMaterial.moved, ['S&P 500'], 'a daily-non-material corroboration row stays moved');
  assert.deepEqual(nonMaterial.heldOut, []);
});

test('the weekly gate rejects arbitrary covered-day changes, wrong ratio semantics and a dash previous value (ADV3-5)', () => {
  const rendered = renderArtifact(artifact());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-malformed2-'));
  const check = (markdown) => {
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, markdown, 'utf8');
    return spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
  };
  try {
    const lines = rendered.markdown.split('\n');
    const headerAt = lines.findIndex((line) => /^\| Instrument \| Previous \| Current \|/.test(line));
    const headers = lines[headerAt].split('|').slice(1, -1).map((cell) => cell.trim());
    const rowAt = lines.findIndex((line, index) => index > headerAt + 1 && line.startsWith('| S&P 500 |'));
    const at = (name) => headers.findIndex((heading) => new RegExp(`^${name}`, 'i').test(heading));
    const replace = (index, value) => {
      const cells = lines[rowAt].split('|').slice(1, -1).map((cell) => cell.trim());
      cells[index] = value;
      const next = [...lines];
      next[rowAt] = `| ${cells.join(' | ')} |`;
      return next.join('\n');
    };
    const cases = [
      ['covered-day banana', at('covered-day changes'), 'banana'],
      ['dash previous value', at('previous'), '— — Example Market Data, published 2026-12-04 15:00, as of 2026-12-04 16:00'],
    ];
    for (const [label, index, value] of cases) {
      assert.ok(index >= 0, `${label}: column exists`);
      const result = check(replace(index, value));
      assert.equal(result.status, 1, `${label} fails the weekly gate`);
      assert.match(result.stdout, /weekly-comparison/, `${label} reports a weekly comparison rule`);
    }
    assert.equal(check(rendered.markdown).status, 0, 'the valid weekly passes');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('weekly conflict priorClose requires the full daily object and renders its attribution (ADV4-1)', () => {
  const input = weeklyInput();
  const series = 'Example Market Data S&P 500 daily closes';
  const base = {
    ...input.tape.current[0],
    series,
    priorClose: {
      value: 5120,
      source: 'Prior Source',
      publicationTime: '2026-12-10T15:00:00+08:00',
      asOf: '2026-12-10T16:00:00+08:00',
      series,
    },
    conflict: {
      ambiguous: true,
      readings: [
        { value: 5150, source: 'Other Wire', publicationTime: '2026-12-11T15:00:00+08:00', asOf: '2026-12-11T15:00:00+08:00' },
      ],
    },
  };
  const namesInstrument = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
      assert.match(String(error.message), /S&P 500/, `${label}: names the instrument`);
      return true;
    });
  };
  for (const [label, priorClose] of [
    ['bare number', 5120],
    ['missing series', { value: 5120, source: 'Prior Source', publicationTime: '2026-12-10T15:00:00+08:00', asOf: '2026-12-10T16:00:00+08:00' }],
    ['mismatched series', { value: 5120, source: 'Prior Source', publicationTime: '2026-12-10T15:00:00+08:00', asOf: '2026-12-10T16:00:00+08:00', series: 'Other series' }],
    ['missing source', { value: 5120, publicationTime: '2026-12-10T15:00:00+08:00', asOf: '2026-12-10T16:00:00+08:00', series }],
    ['missing publicationTime', { value: 5120, source: 'Prior Source', asOf: '2026-12-10T16:00:00+08:00', series }],
    ['missing asOf', { value: 5120, source: 'Prior Source', publicationTime: '2026-12-10T15:00:00+08:00', series }],
  ]) {
    namesInstrument(label, () =>
      artifact({ tape: { current: [{ ...base, priorClose }], previous: input.tape.previous } }),
    );
  }

  const result = artifact({ tape: { current: [base], previous: input.tape.previous } });
  const rendered = renderArtifact(result);
  const conflictLine = rendered.markdown.split('\n').find((line) => /Conflict:/.test(line));
  assert.ok(conflictLine, 'the weekly conflict line renders');
  for (const expected of ['5120', 'Prior Source', '2026-12-10']) {
    assert.ok(conflictLine.includes(expected), `the weekly conflict line names the prior close ${expected}`);
  }
  assert.match(rendered.html, /Prior Source/);

  // Gate: the valid conflict weekly passes; a line missing the prior-close part fails.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-prior-'));
  const check = (markdown) => {
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, markdown, 'utf8');
    return spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
  };
  try {
    assert.equal(check(rendered.markdown).status, 0, 'the valid weekly conflict with prior close passes');
    const lines = rendered.markdown.split('\n');
    const lineAt = lines.findIndex((line) => /Conflict:/.test(line));
    const stripped = lines.map((line, index) =>
      index === lineAt
        ? line.replace(/5120/g, '').replace(/Prior Source/g, '').replace(/2026-12-10[T ]\d\d:\d\d/g, '')
        : line,
    );
    const out = check(stripped.join('\n'));
    assert.equal(out.status, 1, 'a weekly conflict line missing the prior-close part fails the gate');
    assert.match(out.stdout, /weekly/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('weekly gap quotes none/unknown/n/a pass the gate, while empty or dash-only quotes fail (ADV4-4)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-quote-'));
  const check = (quote) => {
    const input = weeklyInput();
    const result = artifact({
      gaps: [
        { kind: 'explanation_gap', itemId: 'item-2', linkId: 'l2', quote, missing: 'link' },
      ],
    });
    const rendered = renderArtifact(result);
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, rendered.markdown, 'utf8');
    void input;
    return spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
  };
  try {
    for (const quote of ['none', 'unknown', 'n/a']) {
      const result = check(quote);
      assert.equal(result.status, 0, `the reader quote "${quote}" passes the weekly gate:\\n${result.stdout}${result.stderr}`);
    }
    for (const quote of ['', '—']) {
      const result = check(quote);
      assert.equal(result.status, 1, `the empty/dash quote "${quote}" fails the weekly gate`);
      assert.match(result.stdout, /weekly-gap-quote/);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a weekly comparison with an unavailable tape row builds, renders dashes and passes the gate (ADV6-1)', () => {
  const input = weeklyInput();
  const unavailable = {
    ...tapeRow({ instrument: 'S&P 500', status: 'unavailable' }),
    driver: 'Asset prices supplied',
  };
  const result = buildWeeklyArtifact({
    ...input,
    tape: { current: [unavailable, ...input.tape.current.slice(1)], previous: input.tape.previous },
  });
  const comparison = result.sections['Week-over-week comparison'];
  const row = comparison.rows.find((entry) => entry.instrument === 'S&P 500');
  assert.ok(row, 'the unavailable row appears in the comparison');
  assert.equal(row.moved, false, 'the unavailable row is not moved');
  const rendered = renderArtifact(result);
  const line = rendered.markdown.split('\n').find((candidate) => candidate.startsWith('| S&P 500 |'));
  assert.ok(line, 'the unavailable comparison row renders');
  assert.ok(line.includes('unavailable'), 'the row states unavailable');
  assert.ok(!line.includes('N/A'), 'no supplied source is echoed');
  assert.ok(!line.includes('Asset prices supplied'), 'no supplied driver is echoed');
  assert.match(line, /—/, 'the row carries dashes');
  assert.ok(!rendered.markdown.includes('Asset prices supplied'), 'the supplied driver appears nowhere');
  assert.ok(!rendered.html.includes('Asset prices supplied'), 'the supplied driver appears nowhere in HTML');
  const driverAt = line.split('|').slice(1, -1).map((cell) => cell.trim()).findIndex((cell, position) => position >= 0 && cell === 'Asset prices');
  assert.equal(driverAt, -1, 'no supplied driver cell is rendered');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-unavailable-'));
  try {
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, rendered.markdown, 'utf8');
    const out = spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
    assert.equal(out.status, 0, `the weekly with an unavailable row passes the gate:\n${out.stdout}${out.stderr}`);
    const htmlCli = fileURLToPath(new URL('../scripts/check-artifact-html.mjs', import.meta.url));
    const htmlFile = path.join(dir, '2026-12-13-weekly.html');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    const htmlOut = spawnSync(process.execPath, [htmlCli, '--check', htmlFile], { encoding: 'utf8' });
    assert.equal(htmlOut.status, 0, `the weekly HTML with an unavailable row passes the gate:\n${htmlOut.stdout}${htmlOut.stderr}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('weekly gate refuses dash-leading sources and enforces unavailable-row cells and Current dash handling (ADV7-1, ADV7-2)', () => {
  const rendered = renderArtifact(artifact());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-adv7-'));
  const check = (markdown) => {
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, markdown, 'utf8');
    return spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
  };
  try {
    const lines = rendered.markdown.split('\n');
    const headerAt = lines.findIndex((line) => /^\| Instrument \| Previous \| Current \|/.test(line));
    const headers = lines[headerAt].split('|').slice(1, -1).map((c) => c.trim());
    const rowAt = lines.findIndex((line, index) => index > headerAt + 1 && line.startsWith('| S&P 500 |'));
    const at = (name) => headers.findIndex((h) => new RegExp(`^${name}`, 'i').test(h));
    const row = (mutate) => {
      const cells = lines[rowAt].split('|').slice(1, -1).map((c) => c.trim());
      mutate(cells);
      const next = [...lines];
      next[rowAt] = `| ${cells.join(' | ')} |`;
      return next.join('\n');
    };
    const currentAt = at('current');
    const sourceAt = at('source');
    const barAt = at('normal-range bar');
    const coveredAt = at('covered-day changes');
    const previousAt = at('previous');
    const seriesAt = at('series');
    const driverAt = at('driver');
    const publishedAt = at('published');
    const asOfAt = at('as of');

    // Dash-leading and placeholder sources fail the weekly gate.
    for (const bad of ['—Example', '-Example', 'N/A', 'unknown', 'no source']) {
      const source = check(row((cells) => { cells[sourceAt] = bad; }));
      assert.equal(source.status, 1, `weekly current source ${bad} fails`);
      assert.match(source.stdout, /weekly-comparison|bare-figure|source/i);
      const previous = check(row((cells) => { cells[previousAt] = `5090 — ${bad}, published 2026-12-04 15:00, as of 2026-12-04 16:00`; }));
      assert.equal(previous.status, 1, `weekly previous source ${bad} fails`);
      const bar = check(row((cells) => { cells[barAt] = `20 — series — ${bad}, published 2026-12-11 14:00, as of 2026-12-11 15:00`; }));
      assert.equal(bar.status, 1, `weekly bar source ${bad} fails`);
    }
    for (const good of ['Example Market Data', 'N/A Corp', 'Example Wire (research)']) {
      assert.equal(check(row((cells) => { cells[sourceAt] = good; })).status, 0, `weekly current source "${good}" passes`);
    }

    // The weekly builder refuses a dash-leading current source with a bounded TypeError.
    const input = weeklyInput();
    for (const bad of ['—Example', '-Example', 'no.source']) {
      const current = input.tape.current.map((entry, index) => (index === 0 ? { ...entry, source: bad } : entry));
      assert.throws(
        () => artifact({ tape: { current, previous: input.tape.previous } }),
        (error) => {
          assert.ok(error instanceof TypeError, `builder refuses source ${bad}`);
          assert.ok(String(error.message).length <= 300, 'the builder message is bounded');
          return true;
        },
      );
    }

    // Unavailable row: Current 'unavailable' with garbage other cells fails.
    const garbage = row((cells) => {
      cells[currentAt] = 'unavailable';
      cells[coveredAt] = 'banana';
      cells[barAt] = 'garbage — series — source, published 2026-12-11 14:00, as of 2026-12-11 15:00';
      cells[sourceAt] = 'Example Market Data';
    });
    const garbageResult = check(garbage);
    assert.equal(garbageResult.status, 1, 'an unavailable row with real/garbage other cells fails');
    assert.match(garbageResult.stdout, /weekly-comparison-row/);

    // Unavailable row with Current 'unavailable' and all other cells dashes passes.
    const dashed = row((cells) => {
      cells[currentAt] = 'unavailable';
      const changeAt = at('change');
      const directionAt = at('direction');
      const heldOutAt = at('held out');
      for (const index of [
        previousAt,
        changeAt,
        directionAt,
        seriesAt,
        barAt,
        coveredAt,
        heldOutAt,
        driverAt,
        sourceAt,
        publishedAt,
        asOfAt,
      ]) {
        assert.ok(index >= 0, 'the unavailable-row column exists');
        cells[index] = '—';
      }
    });
    assert.equal(check(dashed).status, 0, 'an unavailable row with dashes in its other cells passes');

    // A current dash with real source/bar/covered is not treated as unavailable.
    const dashCurrent = row((cells) => { cells[currentAt] = '—'; });
    assert.equal(check(dashCurrent).status, 1, 'Current — with real source/bar/covered fails');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('weekly builder and gate refuse phrase-token sources while NA-prefixed names pass (phrase sources)', () => {
  const input = weeklyInput();
  for (const bad of ['Wire not recorded', 'Example not recorded', 'NA Corp not recorded']) {
    const current = input.tape.current.map((entry, index) => (index === 0 ? { ...entry, source: bad } : entry));
    assert.throws(
      () => artifact({ tape: { current, previous: input.tape.previous } }),
      (error) => {
        assert.ok(error instanceof TypeError, `weekly builder refuses source ${JSON.stringify(bad)}`);
        assert.match(String(error.message), /S&P 500/);
        assert.ok(String(error.message).length <= 300);
        return true;
      },
    );
  }
  const rendered = renderArtifact(artifact());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-phrase-'));
  const check = (markdown) => {
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, markdown, 'utf8');
    return spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
  };
  try {
    const lines = rendered.markdown.split('\n');
    const headerAt = lines.findIndex((line) => /^\| Instrument \| Previous \| Current \|/.test(line));
    const headers = lines[headerAt].split('|').slice(1, -1).map((c) => c.trim());
    const rowAt = lines.findIndex((line, index) => index > headerAt + 1 && line.startsWith('| S&P 500 |'));
    const sourceAt = headers.findIndex((h) => /^source$/i.test(h));
    const rowWith = (value) => {
      const cells = lines[rowAt].split('|').slice(1, -1).map((c) => c.trim());
      cells[sourceAt] = value;
      const next = [...lines];
      next[rowAt] = `| ${cells.join(' | ')} |`;
      return next.join('\n');
    };
    for (const bad of ['Wire not recorded', 'Example not recorded']) {
      const result = check(rowWith(bad));
      assert.equal(result.status, 1, `weekly gate rejects source ${JSON.stringify(bad)}`);
      assert.match(result.stdout, /weekly-comparison-row/);
    }
    for (const good of ['NA École', 'NA & Co', 'NA Corp2']) {
      assert.equal(check(rowWith(good)).status, 0, `weekly gate accepts source ${JSON.stringify(good)}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  for (const good of ['NA École', 'NA & Co', 'NA Corp2']) {
    const current = input.tape.current.map((entry, index) => (index === 0 ? { ...entry, source: good } : entry));
    const built = artifact({ tape: { current, previous: input.tape.previous } });
    assert.ok(built.sections['Week-over-week comparison'], `weekly builder accepts source ${JSON.stringify(good)}`);
  }
});

test('weekly Previous attributed cells accept percent values and refuse comma-grouped values (ADV12-1)', () => {
  const rendered = renderArtifact(artifact());
  const lines = rendered.markdown.split('\n');
  const headerAt = lines.findIndex((line) => /^\| Instrument \| Previous \| Current \|/.test(line));
  const headers = lines[headerAt].split('|').slice(1, -1).map((c) => c.trim());
  const rowAt = lines.findIndex((line, index) => index > headerAt + 1 && line.startsWith('| S&P 500 |'));
  const previousAt = headers.findIndex((h) => /^Previous$/i.test(h));
  assert.ok(previousAt >= 0, 'the weekly Previous column exists');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-prev-'));
  const check = (previous) => {
    const cells = lines[rowAt].split('|').slice(1, -1).map((c) => c.trim());
    cells[previousAt] = previous;
    const next = [...lines];
    next[rowAt] = `| ${cells.join(' | ')} |`;
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, next.join('\n'), 'utf8');
    return spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
  };
  try {
    assert.equal(
      check('4.5% — Example Market Data, published 2026-12-04 15:00, as of 2026-12-04 16:00').status,
      0,
      'an attributed percent Previous cell passes',
    );
    const grouped = check('1,000 — Example Market Data, published 2026-12-04 15:00, as of 2026-12-04 16:00');
    assert.equal(grouped.status, 1, 'a comma-grouped attributed Previous cell fails');
    assert.match(grouped.stdout, /weekly-comparison|bare-figure \(value\)|value/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('weekly conflict readings and covered-day changes accept scientific and dot numeric forms (weekly numeric forms)', () => {
  const input = weeklyInput();
  const base = {
    ...input.tape.current[0],
    priorClose: {
      value: 5120,
      source: 'Example Market Data',
      publicationTime: '2026-12-10T15:00:00+08:00',
      asOf: '2026-12-10T16:00:00+08:00',
      series: input.tape.current[0].series,
    },
  };
  const built = artifact({
    tape: {
      current: [
        {
          ...base,
          conflict: {
            ambiguous: true,
            readings: [
              {
                value: 1e-7,
                source: 'Other Wire',
                publicationTime: '2026-12-11T15:00:00+08:00',
                asOf: '2026-12-11T16:00:00+08:00',
              },
            ],
          },
        },
        ...input.tape.current.slice(1),
      ],
      previous: input.tape.previous,
    },
  });
  const rendered = renderArtifact(built);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-num-'));
  const check = (markdown) => {
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, markdown, 'utf8');
    return spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
  };
  try {
    assert.equal(check(rendered.markdown).status, 0, 'a weekly conflict reading 1e-7 passes the gate');

    for (const good of [1e-7, 1e21, 0.5]) {
      const current = input.tape.current.map((entry, index) =>
        index === 0 ? { ...entry, dailyChanges: [good, 5], dailyChangeDates: ['2026-12-07', '2026-12-08'] } : entry,
      );
      const covered = artifact({ tape: { current, previous: input.tape.previous } });
      assert.equal(
        check(renderArtifact(covered).markdown).status,
        0,
        `a weekly covered-day change ${good} passes the gate`,
      );
    }

    const lines = rendered.markdown.split('\n');
    const headerAt = lines.findIndex((line) => /^\| Instrument \| Previous \| Current \|/.test(line));
    const headers = lines[headerAt].split('|').slice(1, -1).map((c) => c.trim());
    const rowAt = lines.findIndex((line, index) => index > headerAt + 1 && line.startsWith('| S&P 500 |'));
    const coveredAt = headers.findIndex((h) => /^covered-day changes/i.test(h));
    assert.ok(coveredAt >= 0, 'the Covered-day changes column exists');
    for (const bad of ['1,000', 'banana']) {
      const cells = lines[rowAt].split('|').slice(1, -1).map((c) => c.trim());
      cells[coveredAt] = bad;
      const next = [...lines];
      next[rowAt] = `| ${cells.join(' | ')} |`;
      const result = check(next.join('\n'));
      assert.equal(result.status, 1, `covered-day change ${JSON.stringify(bad)} fails`);
      assert.match(result.stdout, /weekly-comparison-row|covered|value/i);
    }
    // Coverage cell in the unprefixed rendered fixture with a conflict line.
    assert.equal(check(renderArtifact(artifact()).markdown).status, 0, 'the ordinary weekly sample is unchanged');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a long weekly comparison instrument produces bounded gate output (observation)', () => {
  const rendered = renderArtifact(artifact());
  const lines = rendered.markdown.split('\n');
  const headerAt = lines.findIndex((line) => /^\| Instrument \| Previous \| Current \|/.test(line));
  const rowAt = lines.findIndex((line, index) => index > headerAt + 1 && line.startsWith('| S&P 500 |'));
  assert.ok(rowAt > headerAt, 'the S&P 500 row exists');
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(5000 - canary.length)}`;
  const cells = lines[rowAt].split('|').slice(1, -1).map((c) => c.trim());
  cells[0] = long;
  const next = [...lines];
  next[rowAt] = `| ${cells.join(' | ')} |`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-long-'));
  try {
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, next.join('\n'), 'utf8');
    const result = spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
    assert.equal(result.status, 1, 'the long instrument row fails the gate');
    const output = `${result.stdout}${result.stderr}`;
    assert.match(result.stdout, /weekly-comparison-row/);
    assert.ok(!output.includes(canary), 'canary absent from gate output');
    assert.ok(!/A{64}/.test(output), 'no 64-char payload run in gate output');
    assert.ok(output.length <= 500, `gate output bounded (${output.length})`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const WEEKLY_CHINA_SERIES = 'Eastmoney China 10-year yield daily closes';

function weeklyChinaRow(conflict) {
  return {
    instrument: 'China 10-year yield',
    value: 1.5389,
    driver: 'Policy rates and money',
    series: WEEKLY_CHINA_SERIES,
    dailyChanges: [0.02],
    dailyChangeDates: ['2026-12-07'],
    normalRange: 0.0144,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-11T14:00:00+08:00',
    normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
    source: 'Example Market Data',
    publicationTime: '2026-12-11T15:00:00+08:00',
    asOf: '2026-12-11T15:00:00+08:00',
    priorClose: {
      value: 1.5339,
      series: WEEKLY_CHINA_SERIES,
      source: 'Example Market Data',
      publicationTime: '2026-12-10T15:00:00+08:00',
      asOf: '2026-12-10T16:00:00+08:00',
    },
    ...(conflict === undefined ? {} : { conflict }),
  };
}

const WEEKLY_CNBC_PRIOR = Object.freeze({
  value: 1.506,
  source: 'CNBC',
  publicationTime: '2026-12-10T16:00:00+08:00',
  asOf: '2026-12-10 16:00',
});

function weeklyCnbcReading(overrides = {}) {
  return {
    value: 1.539,
    source: 'CNBC',
    publicationTime: '2026-12-11T17:47:00+08:00',
    asOf: '2026-12-11 17:47',
    ...overrides,
  };
}

function weeklyWithChinaRow(conflict) {
  const input = weeklyInput();
  return artifact({
    tape: {
      current: [...input.tape.current, weeklyChinaRow(conflict)],
      previous: input.tape.previous,
    },
  });
}

test('weekly conflict materiality uses a reading own prior close when present (J1)', () => {
  // Without its own prior close, CNBC 1.539 vs the shared prior 1.5339 is
  // +0.0051, not moved, so the reading is non-material corroboration.
  assert.throws(
    () =>
      weeklyWithChinaRow({
        ambiguous: true,
        readings: [weeklyCnbcReading()],
      }),
    (error) => {
      assert.ok(error instanceof TypeError, 'a non-material conflict marked ambiguous is refused');
      assert.match(String(error.message), /China 10-year yield/);
      return true;
    },
  );
  const corroborated = weeklyWithChinaRow({
    ambiguous: false,
    readings: [weeklyCnbcReading()],
  }).sections['Week-over-week comparison'];
  const corroboratedRow = corroborated.rows.find((row) => row.instrument === 'China 10-year yield');
  assert.equal(corroboratedRow.ambiguous, false, 'shared prior keeps the reading non-material');
  assert.ok(!('priorClose' in corroboratedRow.conflict.readings[0]));
  assert.deepEqual(corroborated.heldOut, []);

  // With its own prior close 1.506, CNBC 1.539 is +0.033 (moved) while the
  // primary +0.005 is not: the conflict is material and must be ambiguous.
  assert.throws(
    () =>
      weeklyWithChinaRow({
        ambiguous: false,
        readings: [weeklyCnbcReading({ priorClose: WEEKLY_CNBC_PRIOR })],
      }),
    (error) => {
      assert.ok(error instanceof TypeError, 'a material conflict marked non-ambiguous is refused');
      assert.match(String(error.message), /China 10-year yield/);
      return true;
    },
  );
  const held = weeklyWithChinaRow({
    ambiguous: true,
    readings: [weeklyCnbcReading({ priorClose: WEEKLY_CNBC_PRIOR })],
  }).sections['Week-over-week comparison'];
  const heldRow = held.rows.find((row) => row.instrument === 'China 10-year yield');
  assert.equal(heldRow.ambiguous, true);
  assert.deepEqual(heldRow.conflict.readings[0].priorClose, WEEKLY_CNBC_PRIOR);
  assert.ok(held.heldOut.includes('China 10-year yield'), 'the ambiguous row is held out');
  assert.ok(!held.moved.includes('China 10-year yield'), 'the ambiguous row is excluded from moved');
});

test('weekly conflict reading priorClose is validated when present (J1)', () => {
  const badPriors = [
    ['non-object', 1.506],
    ['array', [1.506]],
    ['non-finite value', { ...WEEKLY_CNBC_PRIOR, value: NaN }],
    ['missing source', { value: 1.506, publicationTime: '2026-12-10T16:00:00+08:00', asOf: '2026-12-10 16:00' }],
    ['placeholder source', { ...WEEKLY_CNBC_PRIOR, source: 'n/a' }],
    ['invalid publicationTime', { ...WEEKLY_CNBC_PRIOR, publicationTime: 'banana' }],
    ['invalid asOf', { ...WEEKLY_CNBC_PRIOR, asOf: '2026-02-30 09:00' }],
  ];
  for (const [label, priorClose] of badPriors) {
    assert.throws(
      () =>
        weeklyWithChinaRow({
          ambiguous: true,
          readings: [weeklyCnbcReading({ priorClose })],
        }),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.match(message, /China 10-year yield/, `${label}: names the instrument`);
        assert.match(message, /priorClose/, `${label}: names the field`);
        assert.ok(message.length <= 200, `${label}: message bounded`);
        return true;
      },
    );
  }
});

test('weekly Conflict and Corroboration lines show a reading own prior close and the gate validates it (J1)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-own-prior-'));
  const check = (markdown) => {
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, markdown, 'utf8');
    return spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
  };
  try {
    const conflictArtifact = weeklyWithChinaRow({
      ambiguous: true,
      readings: [weeklyCnbcReading({ priorClose: WEEKLY_CNBC_PRIOR })],
    });
    const rendered = renderArtifact(conflictArtifact);
    const conflictLine = rendered.markdown.split('\n').find((line) => /Conflict:/.test(line));
    assert.ok(conflictLine, 'the weekly Conflict line renders');
    assert.ok(
      conflictLine.includes(
        '1.539 (CNBC, as of 2026-12-11 17:47; prior close 1.506 CNBC, as of 2026-12-10 16:00)',
      ),
      `the weekly Conflict line shows the own prior close (saw ${conflictLine})`,
    );
    assert.ok(
      rendered.html.includes('prior close 1.506 CNBC, as of 2026-12-10 16:00'),
      'the weekly HTML Conflict entry shows the own prior close',
    );
    assert.equal(check(rendered.markdown).status, 0, 'the valid own-prior weekly passes the gate');

    const corroborationArtifact = weeklyWithChinaRow({
      ambiguous: false,
      readings: [
        weeklyCnbcReading({
          value: 1.535,
          priorClose: {
            value: 1.53,
            source: 'CNBC',
            publicationTime: '2026-12-10T16:00:00+08:00',
            asOf: '2026-12-10 16:00',
          },
        }),
      ],
    });
    const corroborated = renderArtifact(corroborationArtifact);
    const corroborationLine = corroborated.markdown
      .split('\n')
      .find((line) => /Corroboration:/.test(line));
    assert.ok(corroborationLine, 'the weekly Corroboration line renders');
    assert.ok(
      corroborationLine.includes(
        '1.535 (CNBC, as of 2026-12-11 17:47; prior close 1.53 CNBC, as of 2026-12-10 16:00)',
      ),
      `the weekly Corroboration line shows the own prior close (saw ${corroborationLine})`,
    );
    assert.equal(check(corroborated.markdown).status, 0, 'the valid own-prior weekly corroboration passes');

    const lines = rendered.markdown.split('\n');
    const lineAt = lines.findIndex((line) => /Conflict:/.test(line));
    const conflictCellPiece =
      '1.539 (CNBC, as of 2026-12-11 17:47; prior close 1.506 CNBC, as of 2026-12-10 16:00)';
    for (const [label, replacement] of [
      [
        'missing prior source',
        lines[lineAt].replace(
          conflictCellPiece,
          '1.539 (CNBC, as of 2026-12-11 17:47; prior close 1.506, as of 2026-12-10 16:00)',
        ),
      ],
      [
        'missing prior as-of',
        lines[lineAt].replace(
          conflictCellPiece,
          '1.539 (CNBC, as of 2026-12-11 17:47; prior close 1.506 CNBC)',
        ),
      ],
    ]) {
      const next = [...lines];
      next[lineAt] = replacement;
      const out = check(next.join('\n'));
      assert.equal(out.status, 1, `${label}: malformed own prior fails the weekly gate`);
      assert.match(out.stdout, /weekly-conflict/, `${label}: reports weekly-conflict`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const WEEKLY_BRENT_SERIES = 'Yahoo Finance BZ=F continuous Brent (roll dates documented)';

function weeklyBrentRow(overrides = {}) {
  return {
    instrument: 'Brent',
    value: 87.94,
    driver: 'Commodity supply shocks',
    series: WEEKLY_BRENT_SERIES,
    contract: 'March 2027',
    dailyChanges: [-0.51],
    dailyChangeDates: ['2026-12-07'],
    normalRange: 2.11,
    normalRangeSource: 'Yahoo Finance',
    normalRangeAsOf: '2026-12-11T14:00:00+08:00',
    normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
    source: 'Yahoo Finance',
    publicationTime: '2026-12-11T15:00:00+08:00',
    asOf: '2026-12-11T15:00:00+08:00',
    priorClose: {
      value: 88.45,
      series: WEEKLY_BRENT_SERIES,
      source: 'Yahoo Finance',
      publicationTime: '2026-12-10T15:00:00+08:00',
      asOf: '2026-12-10T16:00:00+08:00',
      contract: 'March 2027',
    },
    ...overrides,
  };
}

function weeklyWithAddedRow(row) {
  const input = weeklyInput();
  return artifact({
    tape: {
      current: [...input.tape.current, row],
      previous: input.tape.previous,
    },
  });
}

test('weekly comparison refuses a contract roll between prior and current and accepts a like-for-like same-contract row (K3)', () => {
  for (const [label, overrides] of [
    ['mismatched contracts', { priorClose: { ...weeklyBrentRow().priorClose, contract: 'February 2027' } }],
    ['missing prior contract', { priorClose: { ...weeklyBrentRow().priorClose, contract: undefined } }],
    ['missing current contract', { contract: undefined }],
  ]) {
    assert.throws(
      () => weeklyWithAddedRow(weeklyBrentRow(overrides)),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.match(message, /Brent/, `${label}: names the instrument`);
        assert.match(message, /contract roll/i, `${label}: states the contract roll`);
        assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
        return true;
      },
      label,
    );
  }
  for (const [label, contract] of [
    ['empty contract', ''],
    ['blank contract', '   '],
    ['non-string contract', 7],
  ]) {
    assert.throws(
      () => weeklyWithAddedRow(weeklyBrentRow({ contract })),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.match(message, /Brent/, `${label}: names the instrument`);
        assert.match(message, /contract/, `${label}: names the contract field`);
        assert.ok(message.length <= 200, `${label}: message bounded`);
        return true;
      },
    );
  }

  const likeForLike = weeklyWithAddedRow(weeklyBrentRow());
  const comparison = likeForLike.sections['Week-over-week comparison'];
  const brent = comparison.rows.find((row) => row.instrument === 'Brent');
  assert.ok(brent, 'the Brent comparison row builds');
  assert.equal(brent.contract, 'March 2027', 'the row contract is preserved');
  assert.equal(brent.moved, false, 'a like-for-like same-contract row is not a false move');
  assert.ok(!comparison.moved.includes('Brent'), 'the like-for-like row is not in the moved set');
});

test('weekly comparison refuses an invalid prior-close origin and discloses provider previous-close metadata (J3)', () => {
  assert.throws(
    () =>
      weeklyWithAddedRow(
        weeklyBrentRow({
          priorClose: { ...weeklyBrentRow().priorClose, origin: 'bogus' },
        }),
      ),
    (error) => {
      assert.ok(error instanceof TypeError, 'an invalid weekly row priorClose origin throws a TypeError');
      const message = String(error.message);
      assert.match(message, /Brent/, 'names the instrument');
      assert.match(message, /origin/, 'names the origin field');
      assert.ok(message.length <= 200, 'message bounded');
      return true;
    },
  );

  const conflict = { ambiguous: false, readings: [weeklyCnbcReading()] };
  const baseRow = weeklyChinaRow(conflict);
  const withOrigin = (origin) => ({
    ...baseRow,
    priorClose: { ...baseRow.priorClose, origin },
  });

  assert.throws(
    () => weeklyWithAddedRow(withOrigin('bogus')),
    (error) => {
      assert.ok(error instanceof TypeError, 'an invalid weekly prior-close origin throws a TypeError');
      const message = String(error.message);
      assert.match(message, /China 10-year yield/, 'names the instrument');
      assert.match(message, /origin/, 'names the origin field');
      assert.ok(message.length <= 200, 'message bounded');
      return true;
    },
  );

  const metadata = weeklyWithAddedRow(withOrigin('provider_previous_close'));
  const rendered = renderArtifact(metadata);
  const corroborationLine = rendered.markdown
    .split('\n')
    .find((line) => /^- Corroboration: China 10-year yield/.test(line));
  assert.ok(corroborationLine, 'the weekly Corroboration line renders');
  assert.ok(
    corroborationLine.includes('Example Market Data (previous-close metadata)'),
    `the weekly prior close discloses the metadata source (saw ${corroborationLine})`,
  );
  assert.ok(
    rendered.html.includes('Example Market Data (previous-close metadata)'),
    'the weekly HTML prior close discloses the metadata source',
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-metadata-'));
  try {
    const file = path.join(dir, '2026-12-13-weekly.md');
    fs.writeFileSync(file, rendered.markdown, 'utf8');
    const result = spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
    assert.equal(
      result.status,
      0,
      `the weekly gate accepts the metadata prior close\nSTDOUT: ${result.stdout}\nSTDERR: ${result.stderr}`,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('weekly comparison refuses a commodity row without structured identity and discloses canonical contract or roll-adjusted identity (K3 Important 1)', () => {
  const legacy = weeklyBrentRow({
    series: 'Yahoo Finance BZ=F continuous Brent',
    contract: undefined,
    priorClose: {
      ...weeklyBrentRow().priorClose,
      series: 'Yahoo Finance BZ=F continuous Brent',
      contract: undefined,
    },
  });
  assert.throws(
    () => weeklyWithAddedRow(legacy),
    (error) => {
      assert.ok(error instanceof TypeError, 'the legacy continuous row is refused');
      const message = String(error.message);
      assert.match(message, /Brent/, 'names the instrument');
      assert.match(message, /contract roll/i, 'states the contract roll');
      assert.ok(message.length <= 300, 'message is bounded');
      return true;
    },
  );

  for (const [label, rollDates] of [
    ['missing rollDates', undefined],
    ['empty rollDates', []],
    ['invalid rollDates', ['2026-02-30']],
    ['unordered rollDates', ['2026-12-22', '2026-11-20']],
  ]) {
    const row = weeklyBrentRow({
      series: 'Yahoo Finance BZ=F roll-adjusted Brent',
      contract: undefined,
      priorClose: {
        ...weeklyBrentRow().priorClose,
        series: 'Yahoo Finance BZ=F roll-adjusted Brent',
        contract: undefined,
      },
      seriesRollAdjusted: true,
      ...(rollDates === undefined ? {} : { rollDates }),
    });
    assert.throws(
      () => weeklyWithAddedRow(row),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.match(message, /Brent/, `${label}: names the instrument`);
        assert.match(message, /rollDates|roll-adjusted/i, `${label}: names the roll-date requirement`);
        assert.ok(message.length <= 300, `${label}: message is bounded`);
        return true;
      },
      label,
    );
  }

  const contractResult = weeklyWithAddedRow(weeklyBrentRow());
  const contractRendered = renderArtifact(contractResult);
  assert.ok(
    contractRendered.markdown.includes('(contract: March 2027)'),
    'the weekly Series and bar cells disclose the specific contract canonically',
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-contract-'));
  try {
    const check = (markdown) => {
      const file = path.join(dir, '2026-12-13-weekly.md');
      fs.writeFileSync(file, markdown, 'utf8');
      return spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
    };
    assert.equal(check(contractRendered.markdown).status, 0, 'the specific-contract weekly passes the gate');
    const legacyGate = check(
      contractRendered.markdown
        .split('\n')
        .map((line) =>
          line.startsWith('| Brent |')
            ? line.replace(
                /Yahoo Finance BZ=F continuous Brent \(roll dates documented\) \(contract: March 2027\)/g,
                'Yahoo Finance BZ=F continuous Brent',
              )
            : line,
        )
        .join('\n'),
    );
    assert.equal(legacyGate.status, 1, 'the legacy continuous weekly row fails the gate');
    assert.match(legacyGate.stdout, /weekly-comparison-row \(Brent\)/);

    const rollRow = weeklyBrentRow({
      series: 'Yahoo Finance BZ=F roll-adjusted Brent',
      contract: undefined,
      priorClose: {
        ...weeklyBrentRow().priorClose,
        series: 'Yahoo Finance BZ=F roll-adjusted Brent',
        contract: undefined,
      },
      seriesRollAdjusted: true,
      rollDates: ['2026-11-20', '2026-12-22'],
    });
    const rollRendered = renderArtifact(weeklyWithAddedRow(rollRow));
    const disclosure =
      'Yahoo Finance BZ=F roll-adjusted Brent (roll-adjusted; roll dates: 2026-11-20, 2026-12-22)';
    const brentLine = rollRendered.markdown
      .split('\n')
      .find((line) => line.startsWith('| Brent |'));
    assert.ok(brentLine, 'the roll-adjusted Brent row renders');
    assert.equal(
      brentLine.split(disclosure).length - 1,
      2,
      'the weekly Series and bar cells both carry the canonical roll-adjusted disclosure',
    );
    assert.equal(check(rollRendered.markdown).status, 0, 'the documented roll-adjusted weekly passes the gate');
    const undocumentedRoll = check(
      rollRendered.markdown.replace(
        / \(roll-adjusted; roll dates: 2026-11-20, 2026-12-22\)/g,
        '',
      ),
    );
    assert.equal(undocumentedRoll.status, 1, 'the roll-adjusted weekly row without disclosure fails the gate');
    assert.match(undocumentedRoll.stdout, /weekly-comparison-row \(Brent\)/);
    assert.ok(
      rollRendered.html.includes('Yahoo Finance BZ=F roll-adjusted Brent (roll-adjusted; roll dates: 2026-11-20, 2026-12-22)'),
      'the weekly HTML discloses the roll-adjusted identity',
    );

    // Unavailable commodity rows are exempt from the identity requirement.
    const unavailable = weeklyWithAddedRow({
      instrument: 'copper',
      status: 'unavailable',
      unavailable: true,
    });
    const unavailableRendered = renderArtifact(unavailable);
    assert.equal(
      check(unavailableRendered.markdown).status,
      0,
      'the unavailable commodity weekly row passes the gate',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('weekly comparison requires the previous value to carry the current specific contract (K3 Minor 3)', () => {
  const build = (previousOverride = {}) => {
    const input = weeklyInput();
    const previous = {
      instrument: 'Brent',
      value: 88.45,
      source: 'Yahoo Finance',
      publicationTime: '2026-12-04T15:00:00+08:00',
      asOf: '2026-12-04T16:00:00+08:00',
      series: WEEKLY_BRENT_SERIES,
      contract: 'March 2027',
      ...previousOverride,
    };
    return artifact({
      tape: {
        current: [...input.tape.current, weeklyBrentRow()],
        previous: [...input.tape.previous, previous],
      },
    });
  };
  const matched = build();
  const brent = matched.sections['Week-over-week comparison'].rows.find(
    (row) => row.instrument === 'Brent',
  );
  assert.equal(brent.contract, 'March 2027');
  assert.equal(brent.change, -0.51);
  for (const [label, previousOverride] of [
    ['cross-contract previous value', { contract: 'February 2027' }],
    ['missing previous contract', { contract: undefined }],
  ]) {
    assert.throws(
      () => build(previousOverride),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.match(message, /Brent/, `${label}: names the instrument`);
        assert.match(message, /contract roll/i, `${label}: states the contract roll`);
        assert.ok(message.length <= 300, `${label}: message is bounded`);
        return true;
      },
      label,
    );
  }
});

test('weekly comparison enforces same-provider metadata and a same-contract conflict reading prior (J3 Minor 1, K3 Minor 2)', () => {
  assert.throws(
    () =>
      weeklyWithAddedRow(
        weeklyBrentRow({
          priorClose: {
            ...weeklyBrentRow().priorClose,
            source: 'CNBC',
            origin: 'provider_previous_close',
          },
        }),
      ),
    (error) => {
      assert.ok(error instanceof TypeError, 'cross-vendor metadata prior is refused');
      const message = String(error.message);
      assert.match(message, /Brent/, 'names the instrument');
      assert.match(message, /same provider|provider_previous_close/i, 'names the same-provider rule');
      assert.ok(message.length <= 300);
      return true;
    },
  );

  const conflictRow = (readingPriorOverride) =>
    weeklyBrentRow({
      conflict: {
        ambiguous: false,
        readings: [
          {
            value: 87.94,
            source: 'Yahoo Finance',
            publicationTime: '2026-12-11T15:00:00+08:00',
            asOf: '2026-12-11T15:00:00+08:00',
            priorClose: {
              value: 88.45,
              source: 'Yahoo Finance',
              publicationTime: '2026-12-10T15:00:00+08:00',
              asOf: '2026-12-10T16:00:00+08:00',
              contract: 'March 2027',
              ...readingPriorOverride,
            },
          },
        ],
      },
    });
  for (const [label, readingPriorOverride] of [
    ['cross-contract reading prior', { contract: 'February 2027' }],
    ['missing contract on reading prior', { contract: undefined }],
  ]) {
    assert.throws(
      () => weeklyWithAddedRow(conflictRow(readingPriorOverride)),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.match(message, /Brent/, `${label}: names the instrument`);
        assert.match(message, /contract roll/i, `${label}: states the contract roll`);
        assert.ok(message.length <= 300, `${label}: message is bounded`);
        return true;
      },
      label,
    );
  }
  const same = weeklyWithAddedRow(conflictRow({}));
  assert.equal(
    same.sections['Week-over-week comparison'].rows.find((row) => row.instrument === 'Brent')
      .ambiguous,
    false,
  );
});
