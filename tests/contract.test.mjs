/**
 * inc2 / T-09 (R-023, R-025, R-050, R-060, R-071, R-103) — durable contract for
 * `scripts/lib/contract.mjs`, the artifact content model: one item per
 * development with primary plus corroboration, mandatory attribution in the
 * declared zone, the inaccessible-article view and the missing-data view
 * (design FR-1, FR-3, FR-28, FR-30, FR-38, NFR-8, S-3, A.8).
 *
 * CONTRACT (named exports, plain functions/objects, frozen data, no classes;
 * no I/O and no ambient clock)
 *   DECLARED_TIME_ZONE : 'Asia/Shanghai'.
 *   ITEM_MARKS : frozen `{ new: 'New', follow_up: 'Follow-up' }`.
 *   REPORT_STATUS : frozen `{ confirmed, unconfirmed, developing, inaccessible,
 *                  missing }` with those exact string values.
 *   EXPECTATION_LABELS : frozen `{ fact: 'Fact', informed: 'Informed expectation',
 *                  system: 'System expectation', reader: 'Reader expectation' }`.
 *   REQUIRED_SECTIONS : frozen `{ daily, weekly, monthly, quarterly, yearly,
 *                  corrections }`; each cadence entry is a frozen string[] in
 *                  order and `corrections` is the string 'Corrections'. The
 *                  daily list is exactly:
 *                    ['Market summary', 'Selected items',
 *                     'Due retries and rehearsal prompts',
 *                     'Claims settled since the previous run',
 *                     'Claim invitation'].
 *
 *   toDeclaredZone(iso) -> string
 *     Converts any ISO-8601 instant to a fixed `+08:00` (Asia/Shanghai) ISO
 *     string; an invalid timestamp throws.
 *   createFigure({ label, value, unit = null, source, publicationTime, asOf })
 *       -> frozen `{ label, value, unit, source, publicationTime, asOf }`
 *     `source` is required and non-empty; `publicationTime` and `asOf` are
 *     required and converted with toDeclaredZone. A figure is never created
 *     without all three attribution fields.
 *   createItem({ id, headline, domain, mark = 'new', followsUp = null,
 *                reports = [], figures = [] }) -> frozen item
 *     One item. `reports` are the reports of that one development:
 *       `{ developmentId, headline, domain, sourceClass: 'primary' |
 *          'secondary' | 'market_data', outlet, url, publicationTime, asOf }`.
 *     `primary` is the primary-class report (earliest publicationTime, then
 *     outlet) or, when none is primary-class, the earliest report by
 *     publicationTime then outlet. `corroboration` is every other report,
 *     sorted by publicationTime then outlet. Item times are converted to
 *     +08:00; `item.asOf` is the latest report or figure as-of. `figures` are
 *     createFigure results and each keeps its own as-of time.
 *   itemsFromReports(reports) -> frozen item[]
 *     Exactly one item per `developmentId`, in first-appearance order, via
 *     createItem. Several reports of one development never become several
 *     items.
 *   inaccessibleReport({ headline, outlet, url }) -> frozen
 *       `{ headline, outlet, url, status: 'inaccessible',
 *          explainable: false, claimable: false }`
 *     The headline-only view: shown by headline, outlet and link, excluded
 *     from explanation and claims.
 *   missingField({ field, source = null, asOf = null }) -> frozen
 *       `{ field, status: 'missing', value: null, source, asOf }`
 *     Missing data is marked missing; no value is filled, estimated or
 *     substituted.
 *
 * The module does not exist yet, so this file is RED (missing module).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DECLARED_TIME_ZONE,
  ITEM_MARKS,
  REPORT_STATUS,
  EXPECTATION_LABELS,
  REQUIRED_SECTIONS,
  toDeclaredZone,
  createFigure,
  createItem,
  itemsFromReports,
  inaccessibleReport,
  missingField,
} from '../scripts/lib/contract.mjs';

const report = (overrides) => ({
  developmentId: 'dev-1',
  headline: 'Example development',
  domain: 'global_markets',
  sourceClass: 'secondary',
  outlet: 'Example Wire',
  url: 'https://example.com/report',
  publicationTime: '2026-12-09T06:00:00Z',
  asOf: '2026-12-09T06:00:00Z',
  ...overrides,
});

test('the declared zone, marks, statuses and expectation labels are fixed', () => {
  assert.equal(DECLARED_TIME_ZONE, 'Asia/Shanghai');
  assert.deepEqual({ ...ITEM_MARKS }, { new: 'New', follow_up: 'Follow-up' });
  assert.deepEqual({ ...REPORT_STATUS }, {
    confirmed: 'confirmed',
    unconfirmed: 'unconfirmed',
    developing: 'developing',
    inaccessible: 'inaccessible',
    missing: 'missing',
  });
  assert.deepEqual({ ...EXPECTATION_LABELS }, {
    fact: 'Fact',
    informed: 'Informed expectation',
    system: 'System expectation',
    reader: 'Reader expectation',
  });
});

test('the daily required sections are the FR-11 set, plus corrections', () => {
  assert.deepEqual([...REQUIRED_SECTIONS.daily], [
    'Market summary',
    'Selected items',
    'Due retries and rehearsal prompts',
    'Claims settled since the previous run',
    'Claim invitation',
  ]);
  assert.equal(REQUIRED_SECTIONS.corrections, 'Corrections');
  for (const cadence of ['daily', 'weekly', 'monthly', 'quarterly', 'yearly']) {
    assert.ok(Array.isArray(REQUIRED_SECTIONS[cadence]), `${cadence} carries a section list`);
    assert.ok(Object.isFrozen(REQUIRED_SECTIONS[cadence]), `${cadence} section list is frozen`);
  }
});

test('timestamps are converted to the one declared time zone', () => {
  assert.equal(toDeclaredZone('2026-12-09T07:00:00Z'), '2026-12-09T15:00:00+08:00');
  assert.equal(toDeclaredZone('2026-12-09T15:00:00+08:00'), '2026-12-09T15:00:00+08:00');
  assert.equal(toDeclaredZone('2026-12-09T15:00:00+09:00'), '2026-12-09T14:00:00+08:00');
  assert.throws(() => toDeclaredZone('not-a-timestamp'));
});

test('a figure carries source, publication time and as-of time in Asia/Shanghai', () => {
  const figure = createFigure({
    label: 'S&P 500',
    value: 5123.45,
    unit: 'index points',
    source: 'Example Market Data',
    publicationTime: '2026-12-09T07:00:00Z',
    asOf: '2026-12-09T07:05:00Z',
  });
  assert.equal(figure.label, 'S&P 500');
  assert.equal(figure.value, 5123.45);
  assert.equal(figure.unit, 'index points');
  assert.equal(figure.source, 'Example Market Data');
  assert.equal(figure.publicationTime, '2026-12-09T15:00:00+08:00');
  assert.equal(figure.asOf, '2026-12-09T15:05:00+08:00');
  assert.ok(Object.isFrozen(figure));

  for (const field of ['source', 'publicationTime', 'asOf']) {
    assert.throws(
      () => createFigure({ label: 'x', value: 1, [field]: undefined }),
      `a figure without ${field} is refused`,
    );
  }
});

test('one item per development: primary source cited, others corroboration', () => {
  const reports = [
    report({
      sourceClass: 'secondary',
      outlet: 'Second Wire',
      url: 'https://example.com/second',
      publicationTime: '2026-12-09T08:00:00Z',
    }),
    report({
      sourceClass: 'primary',
      outlet: 'Official Release',
      url: 'https://example.com/primary',
      publicationTime: '2026-12-09T06:00:00Z',
    }),
    report({
      sourceClass: 'secondary',
      outlet: 'First Wire',
      url: 'https://example.com/first',
      publicationTime: '2026-12-09T07:00:00Z',
    }),
  ];
  const items = itemsFromReports(reports);
  assert.equal(items.length, 1, 'three reports of one development are one item');
  const [item] = items;
  assert.equal(item.id, 'dev-1');
  assert.equal(item.primary.outlet, 'Official Release');
  assert.equal(item.primary.url, 'https://example.com/primary');
  assert.equal(item.primary.sourceClass, 'primary');
  assert.deepEqual(
    item.corroboration.map((entry) => entry.outlet),
    ['First Wire', 'Second Wire'],
    'corroboration keeps every other report, in publication order',
  );
  assert.match(item.primary.publicationTime, /\+08:00$/);
  assert.match(item.primary.asOf, /\+08:00$/);
  assert.match(item.publicationTime, /\+08:00$/);
  assert.match(item.asOf, /\+08:00$/);
});

test('distinct developments stay distinct items', () => {
  const items = itemsFromReports([
    report({ developmentId: 'dev-1' }),
    report({ developmentId: 'dev-2', headline: 'Another development' }),
  ]);
  assert.deepEqual(items.map((item) => item.id), ['dev-1', 'dev-2']);
});

test('a multi-vintage item keeps a per-figure as-of time', () => {
  const item = createItem({
    id: 'dev-1',
    headline: 'Example development',
    domain: 'global_markets',
    reports: [report()],
    figures: [
      createFigure({
        label: 'Early print',
        value: 1,
        source: 'Source A',
        publicationTime: '2026-12-09T06:00:00Z',
        asOf: '2026-12-09T06:00:00Z',
      }),
      createFigure({
        label: 'Revised print',
        value: 2,
        source: 'Source B',
        publicationTime: '2026-12-09T09:00:00Z',
        asOf: '2026-12-09T09:00:00Z',
      }),
    ],
  });
  assert.equal(item.figures.length, 2);
  assert.equal(item.figures[0].asOf, '2026-12-09T14:00:00+08:00');
  assert.equal(item.figures[1].asOf, '2026-12-09T17:00:00+08:00');
  assert.notEqual(item.figures[0].asOf, item.figures[1].asOf);
  assert.equal(item.asOf, '2026-12-09T17:00:00+08:00', 'the item carries the latest as-of');
});

test('an inaccessible article is shown by headline, outlet and link, excluded from explanation and claims', () => {
  const article = inaccessibleReport({
    headline: 'A headline that could not be fetched',
    outlet: 'Example Wire',
    url: 'https://example.com/inaccessible',
  });
  assert.equal(article.headline, 'A headline that could not be fetched');
  assert.equal(article.outlet, 'Example Wire');
  assert.equal(article.url, 'https://example.com/inaccessible');
  assert.equal(article.status, 'inaccessible');
  assert.equal(article.explainable, false);
  assert.equal(article.claimable, false);
  assert.ok(Object.isFrozen(article));
});

test('missing data is marked missing and never filled', () => {
  const missing = missingField({ field: 'S&P 500 close' });
  assert.equal(missing.field, 'S&P 500 close');
  assert.equal(missing.status, 'missing');
  assert.equal(missing.value, null);
  assert.equal(missing.source, null);
  assert.equal(missing.asOf, null);
  assert.ok(Object.isFrozen(missing));

  const attributed = missingField({
    field: 'China 10-year yield',
    source: 'Example Market Data',
    asOf: '2026-12-09T15:00:00+08:00',
  });
  assert.equal(attributed.value, null);
  assert.equal(attributed.source, 'Example Market Data');
  assert.equal(attributed.asOf, '2026-12-09T15:00:00+08:00');
});

test('toDeclaredZone and createFigure refuse hostile toString inputs with bounded TypeErrors (M2)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(200)}`;
  const hostile = { toString: () => long };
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
  bounded('toDeclaredZone', () => toDeclaredZone(hostile));
  bounded('createFigure publicationTime', () =>
    createFigure({
      label: 'L',
      value: 1,
      unit: 'u',
      source: 'Example Market Data',
      publicationTime: hostile,
      asOf: '2026-12-09T15:00:00+08:00',
    }),
  );
});

test('over-limit values in toDeclaredZone and createFigure are bounded with a length placeholder, and hostile objects are safe (ADV20-1, ADV20-2)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(200)}`;
  const bounded = (label, fn, expectPlaceholder) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${label}: canary absent`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      if (expectPlaceholder) {
        assert.ok(message.includes(`[value of ${long.length} chars]`), `${label}: length placeholder (${message})`);
      }
      return true;
    });
  };
  bounded('toDeclaredZone long', () => toDeclaredZone(long), true);
  bounded(
    'createFigure long publicationTime',
    () =>
      createFigure({
        label: 'L',
        value: 1,
        unit: 'u',
        source: 'Example Market Data',
        publicationTime: long,
        asOf: '2026-12-09T15:00:00+08:00',
      }),
    true,
  );

  const hostile = {
    toString() {
      throw new Error(long);
    },
    toJSON() {
      throw new Error(long);
    },
  };
  assert.throws(
    () => toDeclaredZone(hostile),
    (error) => {
      const message = String(error.message);
      assert.ok(message.length <= 300, `hostile toDeclaredZone message bounded (${message.length})`);
      assert.ok(!message.includes(canary), 'hostile canary absent');
      assert.ok(!/A{64}/.test(message), 'hostile no long payload run');
      assert.ok(message === 'invalid timestamp: [unprintable]' || message === 'invalid timestamp: {}', `hostile message safe (${message})`);
      return true;
    },
  );
  assert.throws(
    () => toDeclaredZone({}),
    (error) => {
      assert.equal(String(error.message), 'invalid timestamp: {}');
      return true;
    },
  );
});
