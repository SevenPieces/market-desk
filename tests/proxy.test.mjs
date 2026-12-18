/**
 * inc5 / T-22 (R-035, R-048) — durable behavioural contract for
 * `scripts/lib/proxy.mjs`, the proxy exposure set, transmission map, monthly
 * proxy table and practice-exposure figure of design FR-26, read against
 * FR-13, 9.8's spine and the FR-26 glossary terms.
 *
 * The module is a set of pure functions over plain records. It reads no clock,
 * writes no file and holds no mutable state. A missing module fails at import
 * (RED) until T-22 implements it; these assertions are not to be weakened.
 *
 * CONTRACT (named exports, plain functions/objects, frozen data, no classes)
 *
 *   PROXY_SET_MIN = 5, PROXY_SET_MAX = 7, PROXY_SET_SIZE = { min: 5, max: 7 }.
 *   PROXY_MARKETS : frozen `['global', 'china']`.
 *   PROPOSED_INDICES : frozen five-to-seven index proposals, each
 *     `{ name, market: 'global' | 'china', kind: 'public_index' }`, spanning
 *     both markets and drawn from the 9.8 tape's public indices.
 *
 *   proposeProxySet() -> {
 *     proposed: true, indices, size, spansGlobal, spansChina, statement
 *   }
 *     The first run's proposal: five to seven public indices spanning global
 *     and China markets.
 *
 *   confirmProxySet({ proposed, adjustment = null }) -> {
 *     confirmed: true, adjusted, indices, size, spansGlobal, spansChina,
 *     statement
 *   }
 *     The reader confirms the proposal (no adjustment) or replaces it with
 *     an adjusted set of the same 5-to-7 bound. An invalid set throws.
 *
 *   reviewProxySet({ indices, month, adjustment = null }) -> {
 *     reviewed: true, month, adjusted, indices, size, spansGlobal,
 *     spansChina, statement
 *   }
 *     The set is reviewed monthly, with the same confirm-or-adjust rule.
 *
 *   validateProxySet({ indices }) -> {
 *     valid, size, spansGlobal, spansChina, problems: string[]
 *   }
 *     Valid exactly at 5 to 7 unique public indices that span both markets.
 *     The indices are public indices and need not be on the 9.8 tape: FR-26
 *     allows a reader-adjusted set such as FTSE 100 or ChiNext (H-13). Only
 *     the count, uniqueness, market span and `kind: 'public_index'` are
 *     constrained.
 *
 *   transmissionMap({ indices }) -> {
 *     complete: true, count, mechanisms: [{
 *       order, mechanism, statement,
 *       transmissions: [{ index, mechanism, transmission }]
 *     }]
 *   }
 *     A transmission explanation for every 9.8 spine mechanism (12) into every
 *     proxy index, in 9.9 order and index order; count is 12 * indices.length
 *     and every explanation is a non-empty, distinct string.
 *
 *   proxyTable({ indices, month, moves = [] }) -> {
 *     month, count, rows: [{ index, whatMoved, driver, transmission }]
 *   }
 *     One row per index stating what moved, the spine-mechanism driver and how
 *     it transmitted into that index. An index with no recorded move says so
 *     and carries null driver and transmission rather than an invented one.
 *
 *   practiceExposure({ items = [], attempts = [] }) -> {
 *     explainedItemsRead, explanationsAttempted, exposure,
 *     tapeInstrumentsExplained, money: false, statement
 *   }
 *     Practice exposure is explained items read plus explanations attempted,
 *     never money: `items` are item records with a state ('explained',
 *     'read-unexplained', 'unread', ...) and an optional `tapeInstrument`;
 *     `attempts` are recorded explanation attempts. `exposure` is the sum of
 *     the two counts and `tapeInstrumentsExplained` is the number of distinct
 *     tape instruments among the explained items.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { SPINE, TAPE_INSTRUMENTS } from '../scripts/lib/parameters.mjs';
import * as PROXY from '../scripts/lib/proxy.mjs';
import { buildMonthlyArtifact } from '../scripts/lib/monthly.mjs';

const MONTH = '2026-12';
const MECHANISMS = SPINE.map((entry) => entry.mechanism);

function proposal() {
  return PROXY.proposeProxySet();
}

test('the first run proposes five to seven public indices spanning global and China markets', () => {
  const proposed = proposal();
  const names = proposed.indices.map((index) => index.name);

  assert.equal(proposed.proposed, true);
  assert.equal(proposed.size, proposed.indices.length);
  assert.ok(proposed.size >= 5 && proposed.size <= 7, `size ${proposed.size}`);
  assert.equal(proposed.spansGlobal, true);
  assert.equal(proposed.spansChina, true);
  assert.equal(new Set(names).size, names.length, 'index names are unique');
  for (const index of proposed.indices) {
    assert.equal(index.kind, 'public_index');
    assert.ok(PROXY.PROXY_MARKETS.includes(index.market), index.name);
    assert.ok(TAPE_INSTRUMENTS.includes(index.name), `${index.name} is a 9.8 public index`);
  }
  assert.equal(PROXY.PROXY_SET_MIN, 5);
  assert.equal(PROXY.PROXY_SET_MAX, 7);
  assert.deepEqual(PROXY.PROXY_SET_SIZE, { min: 5, max: 7 });
  assert.match(proposed.statement, /five to seven|5 to 7/i);
});

test('the reader confirms the proposed set unchanged', () => {
  const proposed = proposal();
  const confirmed = PROXY.confirmProxySet({ proposed });

  assert.equal(confirmed.confirmed, true);
  assert.equal(confirmed.adjusted, false);
  assert.deepEqual(confirmed.indices, proposed.indices);
  assert.equal(confirmed.size, proposed.size);
  assert.equal(confirmed.spansGlobal, true);
  assert.equal(confirmed.spansChina, true);
});

test('the reader may adjust the set, and the adjusted set is the confirmed one', () => {
  const proposed = proposal();
  const adjustedIndices = proposed.indices.map((index, position) =>
    position === proposed.indices.length - 1
      ? { name: 'Shanghai Composite', market: 'china', kind: 'public_index' }
      : index,
  );
  const confirmed = PROXY.confirmProxySet({ proposed, adjustment: adjustedIndices });

  assert.equal(confirmed.confirmed, true);
  assert.equal(confirmed.adjusted, true);
  assert.deepEqual(confirmed.indices, adjustedIndices);
  assert.equal(confirmed.spansGlobal, true);
  assert.equal(confirmed.spansChina, true);
});

test('the proxy set is reviewed monthly', () => {
  const { indices } = proposal();
  const reviewed = PROXY.reviewProxySet({ indices, month: MONTH });

  assert.equal(reviewed.reviewed, true);
  assert.equal(reviewed.month, MONTH);
  assert.equal(reviewed.adjusted, false);
  assert.deepEqual(reviewed.indices, indices);
  assert.match(reviewed.statement, /monthly|each month|every month/i);

  const adjustedIndices = indices.map((index, position) =>
    position === 0 ? { name: 'Shenzhen Component', market: 'china', kind: 'public_index' } : index,
  );
  const reviewedWithChange = PROXY.reviewProxySet({
    indices,
    month: '2027-01',
    adjustment: adjustedIndices,
  });
  assert.equal(reviewedWithChange.adjusted, true);
  assert.deepEqual(reviewedWithChange.indices, adjustedIndices);
});

test('a proxy set outside five to seven, or missing a market, is invalid', () => {
  const good = proposal().indices;
  const goodResult = PROXY.validateProxySet({ indices: good });
  assert.equal(goodResult.valid, true);
  assert.deepEqual(goodResult.problems, []);

  const tooFew = PROXY.validateProxySet({ indices: good.slice(0, 4) });
  assert.equal(tooFew.valid, false);
  assert.ok(tooFew.problems.length > 0);

  const tooMany = PROXY.validateProxySet({
    indices: [
      ...good,
      { name: 'Shenzhen Component', market: 'china', kind: 'public_index' },
      { name: 'US 10-year yield', market: 'global', kind: 'public_index' },
    ],
  });
  assert.equal(tooMany.valid, false);
  assert.ok(tooMany.problems.length > 0);

  const noChina = PROXY.validateProxySet({
    indices: good.map((index) => ({ ...index, market: 'global' })),
  });
  assert.equal(noChina.valid, false);
  assert.equal(noChina.spansChina, false);

  const noGlobal = PROXY.validateProxySet({
    indices: good.map((index) => ({ ...index, market: 'china' })),
  });
  assert.equal(noGlobal.valid, false);
  assert.equal(noGlobal.spansGlobal, false);
});

test('every 9.8 spine mechanism transmits into every proxy index', () => {
  const { indices } = proposal();
  const map = PROXY.transmissionMap({ indices });

  assert.equal(map.complete, true);
  assert.equal(map.count, SPINE.length * indices.length);
  assert.deepEqual(
    map.mechanisms.map((entry) => entry.order),
    SPINE.map((entry) => entry.order),
  );
  assert.deepEqual(
    map.mechanisms.map((entry) => entry.mechanism),
    MECHANISMS,
  );

  const explanations = [];
  for (const entry of map.mechanisms) {
    assert.ok(entry.statement.length > 0, entry.mechanism);
    assert.deepEqual(
      entry.transmissions.map((transmission) => transmission.index),
      indices.map((index) => index.name),
      entry.mechanism,
    );
    for (const transmission of entry.transmissions) {
      assert.equal(transmission.mechanism, entry.mechanism);
      assert.equal(typeof transmission.transmission, 'string');
      assert.ok(transmission.transmission.trim().length > 0, transmission.index);
      explanations.push(transmission.transmission.trim());
    }
  }
  assert.equal(explanations.length, map.count);
  assert.equal(new Set(explanations).size, explanations.length, 'each explanation is distinct');
});

test('the monthly proxy table states what moved, the driver and the transmission into each index', () => {
  const { indices } = proposal();
  const moves = indices.map((index, position) => ({
    index: index.name,
    whatMoved: `${index.name} moved ${position % 2 === 0 ? 'up' : 'down'} over the month.`,
    driver: MECHANISMS[position % MECHANISMS.length],
    transmission: `That driver reached ${index.name} through its own channel.`,
  }));
  const table = PROXY.proxyTable({ indices, month: MONTH, moves });

  assert.equal(table.month, MONTH);
  assert.equal(table.count, indices.length);
  assert.deepEqual(
    table.rows.map((row) => row.index),
    indices.map((index) => index.name),
  );
  for (const row of table.rows) {
    assert.ok(row.whatMoved.trim().length > 0, row.index);
    assert.ok(MECHANISMS.includes(row.driver), row.index);
    assert.ok(row.transmission.trim().length > 0, row.index);
  }
});

test('an index with no recorded move is marked rather than invented', () => {
  const { indices } = proposal();
  const table = PROXY.proxyTable({ indices, month: MONTH, moves: [] });

  for (const row of table.rows) {
    assert.ok(row.whatMoved.trim().length > 0, row.index);
    assert.equal(row.driver, null);
    assert.equal(row.transmission, null);
  }
});

test('practice exposure counts explained items and attempts and never money', () => {
  const items = [
    { id: 'item-1', state: 'explained', tapeInstrument: 'S&P 500' },
    { id: 'item-2', state: 'explained', tapeInstrument: 'S&P 500' },
    { id: 'item-3', state: 'explained', tapeInstrument: 'gold' },
    { id: 'item-4', state: 'read-unexplained', tapeInstrument: 'Brent' },
    { id: 'item-5', state: 'unread' },
  ];
  const attempts = [{ itemId: 'item-1' }, { itemId: 'item-4' }, { itemId: 'item-5' }];
  const exposure = PROXY.practiceExposure({ items, attempts });

  assert.equal(exposure.explainedItemsRead, 3);
  assert.equal(exposure.explanationsAttempted, 3);
  assert.equal(exposure.exposure, 6);
  assert.equal(exposure.tapeInstrumentsExplained, 2);
  assert.equal(exposure.money, false);
  assert.match(exposure.statement, /explained items read/i);
  assert.match(exposure.statement, /explanations attempted/i);
  assert.match(exposure.statement, /never[^.]*money|money[^.]*never/i);
  assert.doesNotMatch(
    JSON.stringify(exposure),
    /holdings|balances|positions|cost basis|net worth/i,
  );
});


test('a five-to-seven public-index set spanning global and China may include non-tape indices (H-13)', () => {
  const nonTapeFive = [
    { name: 'S&P 500', market: 'global', kind: 'public_index' },
    { name: 'FTSE 100', market: 'global', kind: 'public_index' },
    { name: 'DAX', market: 'global', kind: 'public_index' },
    { name: 'CSI 300', market: 'china', kind: 'public_index' },
    { name: 'ChiNext', market: 'china', kind: 'public_index' },
  ];
  const five = PROXY.validateProxySet({ indices: nonTapeFive });
  assert.equal(five.valid, true, `a five-index set with non-tape indices is valid: ${five.problems}`);
  assert.deepEqual(five.problems, []);
  assert.equal(five.size, 5);
  assert.equal(five.spansGlobal, true);
  assert.equal(five.spansChina, true);

  const nonTapeSeven = [
    ...nonTapeFive,
    { name: 'STOXX 600', market: 'global', kind: 'public_index' },
    { name: 'Hang Seng', market: 'china', kind: 'public_index' },
  ];
  const seven = PROXY.validateProxySet({ indices: nonTapeSeven });
  assert.equal(seven.valid, true, `a seven-index set with non-tape indices is valid: ${seven.problems}`);
  assert.equal(seven.size, 7);
});

test('the proxy set still rejects the size, duplicate, single-market and kind violations (H-13)', () => {
  const base = [
    { name: 'S&P 500', market: 'global', kind: 'public_index' },
    { name: 'FTSE 100', market: 'global', kind: 'public_index' },
    { name: 'DAX', market: 'global', kind: 'public_index' },
    { name: 'CSI 300', market: 'china', kind: 'public_index' },
    { name: 'ChiNext', market: 'china', kind: 'public_index' },
  ];

  const tooFew = PROXY.validateProxySet({ indices: base.slice(0, 4) });
  assert.equal(tooFew.valid, false, 'fewer than five is invalid');

  const tooMany = PROXY.validateProxySet({
    indices: [
      ...base,
      { name: 'STOXX 600', market: 'global', kind: 'public_index' },
      { name: 'Hang Seng', market: 'china', kind: 'public_index' },
      { name: 'Nikkei 225', market: 'global', kind: 'public_index' },
    ],
  });
  assert.equal(tooMany.valid, false, 'more than seven is invalid');

  const duplicate = PROXY.validateProxySet({
    indices: [...base.slice(0, 4), { ...base[0] }],
  });
  assert.equal(duplicate.valid, false, 'duplicate names are invalid');
  assert.ok(duplicate.problems.some((problem) => /duplicate/i.test(problem)));

  const globalOnly = PROXY.validateProxySet({
    indices: base.map((index) => ({ ...index, market: 'global' })),
  });
  assert.equal(globalOnly.valid, false, 'a single-market set is invalid');
  assert.equal(globalOnly.spansChina, false);

  const wrongKind = PROXY.validateProxySet({
    indices: base.map((index, position) =>
      position === 1 ? { ...index, kind: 'future' } : index,
    ),
  });
  assert.equal(wrongKind.valid, false, 'a non-public-index kind is invalid');
  assert.ok(wrongKind.problems.some((problem) => /not-a-public-index/i.test(problem)));
});


test('an empty proxy set does not produce a complete transmission map (A-14)', () => {
  const map = PROXY.transmissionMap({ indices: [] });
  assert.equal(map.count, 0);
  assert.equal(map.complete, false, 'an empty set is not a complete transmission map');
});

test('a whitespace-padded duplicate proxy name is refused (A-17)', () => {
  const result = PROXY.validateProxySet({
    indices: [
      { name: 'S&P 500', market: 'global', kind: 'public_index' },
      { name: 'S&P 500 ', market: 'global', kind: 'public_index' },
      { name: 'FTSE 100', market: 'global', kind: 'public_index' },
      { name: 'CSI 300', market: 'china', kind: 'public_index' },
      { name: 'ChiNext', market: 'china', kind: 'public_index' },
    ],
  });
  assert.equal(result.valid, false, 'the padded duplicate is not a second unique index');
  assert.ok(result.problems.some((problem) => /duplicate/i.test(problem)));
});

test('proxy validation bounds error output, caps problems and bounds long index names (ADV30-1)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(5000 - canary.length)}`;
  const badIndices = Array.from({ length: 12 }, () => ({ name: canary, market: 'bad', kind: 'bad' }));
  const fullMonthly = {
    date: '2026-12-11',
    month: { start: '2026-12-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    proxy: { indices: badIndices },
    recordedAt: '2026-12-11T09:00:00+08:00',
    modelRevision: {
      text: 'I now think the policy rate stays higher for longer than I assumed last month.',
      asOf: '2026-12-09T09:00:00+08:00',
      recordedAt: '2026-12-09T09:05:00+08:00',
    },
  };
  const boundedProxyError = (label, fn) => {
    assert.throws(fn, (error) => {
      assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
      const message = String(error.message);
      assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
      assert.ok(!/A{64}/.test(message), `${label}: no long payload run`);
      const canaryCount = message.split(canary).length - 1;
      assert.ok(canaryCount <= 1, `${label}: canary appears at most once (${canaryCount})`);
      return true;
    });
  };
  boundedProxyError('confirmProxySet invalid set', () =>
    PROXY.confirmProxySet({ proposed: { indices: badIndices } }),
  );
  boundedProxyError('reviewProxySet invalid set', () =>
    PROXY.reviewProxySet({ indices: badIndices, month: '2026-12' }),
  );
  boundedProxyError('buildMonthlyArtifact invalid set', () => buildMonthlyArtifact(fullMonthly));
  void long;

  const badResult = PROXY.validateProxySet({ indices: badIndices });
  assert.equal(badResult.valid, false, 'invalid set is invalid');
  assert.ok(badResult.problems.length > 0, 'problems listed');
  assert.ok(badResult.problems.length <= 10, `problems capped at 10 or fewer (${badResult.problems.length})`);
  const joined = badResult.problems.join('; ');
  const numericTotals = Object.entries(badResult)
    .filter(([, value]) => typeof value === 'number')
    .map(([, value]) => value);
  const hasTotal =
    numericTotals.includes(28) ||
    Object.values(badResult).some((value) => value === 28) ||
    /28|more|total/i.test(joined) ||
    /28|more|total/i.test(JSON.stringify(badResult));
  assert.ok(hasTotal, `problems report the total count (${joined})`);

  const good = PROXY.proposeProxySet().indices;
  const ordinaryBad = good.map((index, position) =>
    position === 0 ? { ...index, name: 'Bogus Index', market: 'bad', kind: 'bad' } : index,
  );
  const ordinaryResult = PROXY.validateProxySet({ indices: ordinaryBad });
  assert.equal(ordinaryResult.valid, false, 'ordinary invalid set invalid');
  assert.match(ordinaryResult.problems.join('; '), /Bogus Index/, 'ordinary invalid set still names the bad index');

  const longName = 'X'.repeat(40);
  const longBad = good.map((index, position) =>
    position === 0 ? { ...index, name: longName, market: 'bad', kind: 'bad' } : index,
  );
  const longResult = PROXY.validateProxySet({ indices: longBad });
  assert.equal(longResult.valid, false, 'long-name invalid set invalid');
  assert.match(longResult.problems.join('; '), /\[value of 40 chars\]/, 'long name is bounded with a length placeholder');
  assert.ok(!longResult.problems.join('; ').includes(longName), 'raw long name is not echoed');

  assert.equal(PROXY.validateProxySet({ indices: good }).valid, true, 'valid set passes');
});

test('boundedProxyProblemText bounds long problems, total counts and hostile entries (ADV30-1b)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(5000 - canary.length)}`;
  const first = PROXY.boundedProxyProblemText(['x'.repeat(300)], 'T'.repeat(5000));
  assert.equal(typeof first, 'string', 'returns a string');
  assert.ok(first.length <= 270, `problem text bounded (${first.length})`);
  assert.ok(!first.includes('x'.repeat(64)), 'no long problem run echoed');
  assert.ok(!first.includes('T'.repeat(64)), 'no long total run echoed');

  const hostileText = PROXY.boundedProxyProblemText([{ toString() { throw new Error(long); } }], 1);
  assert.equal(typeof hostileText, 'string', 'hostile problem returns a string');
  assert.ok(hostileText.length <= 300, `hostile problem text bounded (${hostileText.length})`);
  assert.ok(!hostileText.includes(canary), 'hostile canary absent');
  assert.ok(!/A{64}/.test(hostileText), 'hostile no long payload run');
  assert.match(hostileText, /\{\}|\[unprintable\]/, `hostile bounded representation (${hostileText})`);

  const distinct = Array.from({ length: 6 }, (_, index) => ({ name: `${canary}-${index}`, market: 'bad', kind: 'bad' }));
  assert.throws(
    () => PROXY.confirmProxySet({ proposed: { indices: distinct } }),
    (error) => {
      assert.ok(error instanceof TypeError, 'distinct canary names throws TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, `message bounded (${message.length})`);
      assert.ok(!/A{64}/.test(message), 'no long payload run');
      const occurrences = message.split(canary).length - 1;
      assert.ok(occurrences <= 3, `canary appears at most three times (${occurrences})`);
      return true;
    },
  );

  const identical = Array.from({ length: 12 }, () => ({ name: canary, market: 'bad', kind: 'bad' }));
  assert.throws(
    () => PROXY.confirmProxySet({ proposed: { indices: identical } }),
    (error) => {
      assert.ok(error instanceof TypeError, 'identical canary names throws TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, `message bounded (${message.length})`);
      const occurrences = message.split(canary).length - 1;
      assert.ok(occurrences <= 1, `identical canary names appear once (${occurrences})`);
      return true;
    },
  );
});
