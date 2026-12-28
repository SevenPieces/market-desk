/**
 * inc1 / T-04 (R-054, R-063, R-089) — durable contract for the human contract
 * documents that must state the same fixed values and order as
 * `scripts/lib/parameters.mjs` (design 9.8, 9.9, FR-32, FR-41, A.8).
 *
 * CONTRACT
 *   reference/parameters.md carries, with the same values and order as the
 *   module: the twenty tape instruments in 9.8 order; the seven domains in 9.8
 *   order with Global markets and China markets named as the market domains and
 *   the other domains non-market; the three confidence bands; retry spacing
 *   (two days, one week, one month); large move (2 standard deviations over 60
 *   trading days); normal range (middle 50 per cent over 60 daily changes);
 *   base rate (24 monthly observations over 10 years); catch-up caps (72 hours,
 *   4 weeks, 3 months, 2 quarters, 2 years); the claim limits (95 per cent and
 *   at most two accepted per week); and the one declared time zone
 *   (Asia/Shanghai), stated exactly once across the two documents.
 *   reference/spine.md carries the 9.9 spine as a twelve-row table with columns
 *   Order | Mechanism | Statement | Prerequisites (the 9.9 table form; the
 *   statement is compared with Markdown emphasis stripped and whitespace
 *   collapsed). A bullet form is accepted when every mechanism's label,
 *   statement and prerequisite line is present in order.
 *   The spine is stated closed at twelve mechanisms, and the domain set is
 *   stated fixed for this revision with adding one requiring a design revision.
 *
 * Missing documents fail here (RED) until T-04 writes them.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  TAPE_INSTRUMENTS,
  DOMAINS,
  SPINE,
} from '../scripts/lib/parameters.mjs';

function read(relativePath) {
  return fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8');
}

function sentences(text) {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function normalize(value) {
  return value.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
}

function parsePrerequisites(cell) {
  const value = cell.trim();
  if (/^(none|n\/a|—|-|–)?\.?$/i.test(value)) return [];
  return [...value.matchAll(/\d+/g)].map((match) => Number(match[0]));
}

function parseSpineTable(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());
    // A row is '| <order> | <mechanism> | <statement> | <prerequisites> |'.
    if (cells.length >= 6 && /^\d+$/.test(cells[1])) {
      rows.push({
        order: Number(cells[1]),
        mechanism: cells[2],
        statement: cells[3],
        prerequisites: cells[4],
      });
    }
  }
  return rows;
}

function parseSpineBullets(text) {
  const parsed = [];
  let cursor = 0;
  for (const entry of SPINE) {
    const labelAt = text.indexOf(entry.mechanism, cursor);
    if (labelAt < 0) return null;
    const window = text.slice(labelAt, labelAt + 1200);
    if (!normalize(window).includes(normalize(entry.statement))) return null;
    const prerequisite = window.match(/prerequisites?\s*[:\-–]?\s*([^\n|]+)/i);
    if (!prerequisite) return null;
    parsed.push({
      order: entry.order,
      mechanism: entry.mechanism,
      statement: normalize(entry.statement),
      prerequisites: parsePrerequisites(prerequisite[1]),
    });
    cursor = labelAt + entry.mechanism.length;
  }
  return parsed;
}

test('parameters.md states the twenty tape instruments in 9.8 order', () => {
  const parameters = read('../reference/parameters.md');
  const tapeAt = parameters.search(/\bTape\b/);
  assert.ok(tapeAt >= 0, 'parameters.md states the Tape');

  const scope = parameters.slice(tapeAt);
  let cursor = -1;
  for (const instrument of TAPE_INSTRUMENTS) {
    const at = scope.indexOf(instrument, cursor + 1);
    assert.ok(
      at > cursor,
      `parameters.md lists the tape instrument "${instrument}" after the previous one, in 9.8 order`,
    );
    cursor = at;
  }
});

test('parameters.md states the seven domains in order and marks the market domains', () => {
  const parameters = read('../reference/parameters.md');
  const domainsAt = parameters.search(/\bDomains\b/);
  assert.ok(domainsAt >= 0, 'parameters.md states the Domains');

  const scope = parameters.slice(domainsAt).toLowerCase();
  let cursor = -1;
  for (const domain of DOMAINS) {
    const at = scope.indexOf(domain.label.toLowerCase(), cursor + 1);
    assert.ok(at > cursor, `parameters.md lists "${domain.label}" in 9.8 order`);
    cursor = at;
  }

  const marketSentence = sentences(parameters).find((sentence) => /market\s+domains?/i.test(sentence));
  assert.ok(marketSentence, 'parameters.md marks the market domains');
  assert.match(marketSentence, /global\s+markets/i);
  assert.match(marketSentence, /china\s+markets/i);
  assert.match(parameters, /non-market/i, 'parameters.md marks the other domains non-market');
});

test('parameters.md states the confidence bands, retry spacing and claim limits', () => {
  const parameters = read('../reference/parameters.md');

  const percent = '(%|per\\s+cent)';
  const below = parameters.search(new RegExp(`below\\s+60\\s*${percent}`, 'i'));
  const middle = parameters.search(new RegExp(`60\\s*[-–—]?\\s*(to\\s+)?80\\s*${percent}`, 'i'));
  const above = parameters.search(new RegExp(`above\\s+80\\s*${percent}`, 'i'));
  assert.ok(below >= 0, 'below-60 band');
  assert.ok(middle >= 0, '60-80 band');
  assert.ok(above >= 0, 'above-80 band');
  assert.ok(below < middle && middle < above, 'confidence bands appear in 9.8 order');

  const twoDays = parameters.search(/two\s+days/i);
  const oneWeek = parameters.search(/one\s+week/i);
  const oneMonth = parameters.search(/one\s+month/i);
  assert.ok(twoDays >= 0 && oneWeek >= 0 && oneMonth >= 0, 'retry spacing stated');
  assert.ok(twoDays < oneWeek && oneWeek < oneMonth, 'retry spacing in FR-17 order');

  assert.match(parameters, /\b95\s*(%|per\s+cent)/i, 'the 95 per cent claim-probability limit');
  assert.match(
    parameters,
    /(at\s+most\s+two|two[^.\n]{0,40}per\s+week|≤\s*2[^.\n]{0,20}week)/i,
    'at most two accepted claims per week',
  );
});

test('parameters.md states the statistical parameters at their 9.8/A.3 values', () => {
  const parameters = read('../reference/parameters.md');
  const allSentences = sentences(parameters);

  const largeMove = allSentences.find(
    (sentence) => /large\s+move/i.test(sentence) && /\b2\b/.test(sentence) && /standard|SD/i.test(sentence),
  );
  assert.ok(largeMove, 'parameters.md states the large-move threshold');
  assert.match(largeMove, /\b2\b/);
  assert.match(largeMove, /standard\s+deviations?|SDs?/i);
  assert.match(largeMove, /\b60\b/);
  assert.match(largeMove, /trading\s+(days|sessions)/i);

  const normalRange = allSentences.find(
    (sentence) => /normal\s+range/i.test(sentence) && /50/.test(sentence) && /\b60\b/.test(sentence),
  );
  assert.ok(normalRange, 'parameters.md states the normal range');
  assert.match(normalRange, /middle\s*-?\s*50\s*(%|per\s+cent)/i);
  assert.match(normalRange, /\b60\b/);
  assert.match(normalRange, /(close-to-close|daily\s+changes)/i);

  const baseRate = allSentences.find(
    (sentence) => /base\s+rate/i.test(sentence) && /\b24\b/.test(sentence) && /\b10\b/.test(sentence),
  );
  assert.ok(baseRate, 'parameters.md states the base rate');
  assert.match(baseRate, /\b24\b/);
  assert.match(baseRate, /monthly\s+observations?/i);
  assert.match(baseRate, /\b10\b/);
  assert.match(baseRate, /years?/i);

  for (const [label, pattern] of [
    ['72 hours', /72\s*hours/i],
    ['4 weeks', /(4|four)\s*weeks/i],
    ['3 months', /(3|three)\s*months/i],
    ['2 quarters', /(2|two)\s*quarters/i],
    ['2 years', /(2|two)\s*years/i],
  ]) {
    assert.match(parameters, pattern, `catch-up cap ${label}`);
  }
});

test('the declared time zone is stated once, and it is Asia/Shanghai', () => {
  const parameters = read('../reference/parameters.md');
  const spine = read('../reference/spine.md');
  const occurrences = (parameters.match(/Asia\/Shanghai/g) ?? []).length +
    (spine.match(/Asia\/Shanghai/g) ?? []).length;
  assert.equal(occurrences, 1, 'the declared time zone is stated exactly once across the two contracts');
  assert.match(parameters, /Asia\/Shanghai/, 'parameters.md carries the declaration');
});

test('spine.md states the twelve 9.9 mechanisms in order with exact statements and prerequisites', () => {
  const spine = read('../reference/spine.md');
  const expected = SPINE.map((entry) => ({
    order: entry.order,
    mechanism: entry.mechanism,
    statement: normalize(entry.statement),
    prerequisites: [...entry.prerequisites],
  }));

  let parsed = parseSpineTable(spine);
  if (parsed.length !== 12) {
    parsed = parseSpineBullets(spine);
  }
  assert.ok(parsed, 'spine.md states every 9.9 mechanism with its statement and prerequisites');

  const actual = parsed.map((row) => ({
    order: row.order,
    mechanism: normalize(row.mechanism),
    statement: normalize(row.statement),
    prerequisites: Array.isArray(row.prerequisites)
      ? row.prerequisites
      : parsePrerequisites(row.prerequisites),
  }));
  assert.deepEqual(actual, expected);
});

test('the spine is stated closed at twelve mechanisms', () => {
  const text = `${read('../reference/parameters.md')}\n${read('../reference/spine.md')}`;
  const closure = sentences(text).find(
    (sentence) =>
      /(closed|fixed)/i.test(sentence) &&
      /(twelve|12)/i.test(sentence) &&
      /(spine|mechanisms?)/i.test(sentence),
  );
  assert.ok(closure, 'the contracts state the spine is closed at twelve mechanisms');
});

test('the domain set is stated fixed for this revision, and adding one needs a design revision', () => {
  const text = `${read('../reference/parameters.md')}\n${read('../reference/spine.md')}`;
  const allSentences = sentences(text);

  const fixed = allSentences.find(
    (sentence) => /domain/i.test(sentence) && /fixed/i.test(sentence) && /this\s+revision/i.test(sentence),
  );
  assert.ok(fixed, 'the seven-domain coverage is stated fixed for this revision');

  const designRevision = allSentences.find(
    (sentence) =>
      /domain/i.test(sentence) &&
      /design\s+revision/i.test(sentence) &&
      /(adding|add|scope\s+change)/i.test(sentence),
  );
  assert.ok(designRevision, 'adding a domain is stated to require a design revision');
});

test('the docs state the instrument-native tape display precision and per-reading prior-close materiality (H1, J1)', () => {
  const parameters = read('../reference/parameters.md');
  assert.match(parameters, /basis points?/i, 'parameters.md states yield changes in basis points');
  assert.match(parameters, /display precision/i, 'parameters.md carries a display precision rule');
  assert.match(parameters, /native precision/i, 'parameters.md states native precision');
  for (const precision of [/\b2 decimals?\b/i, /\b3 decimals?\b/i, /\b4 decimals?\b/i]) {
    assert.match(parameters, precision, 'parameters.md states the native decimal places');
  }
  for (const yieldName of ['US 10-year yield', 'China 10-year yield', 'German 10-year yield']) {
    assert.ok(parameters.includes(yieldName), `parameters.md names ${yieldName}`);
  }
  assert.match(
    parameters,
    /(rounded native change|rounded change)[^.]{0,200}(ratio|moved)|(ratio|moved)[^.]{0,200}(rounded native change|rounded change)/i,
    'parameters.md derives ratio and moved from the rounded native change',
  );
  assert.match(
    parameters,
    /own prior close|its own prior close|reading[^.]{0,80}prior close/i,
    'parameters.md states the per-reading prior close for conflict materiality',
  );

  const output = read('../reference/output-contract.md');
  const operations = read('../reference/operations.md');
  const skill = read('../SKILL.md');
  for (const [name, text] of [
    ['output-contract.md', output],
    ['operations.md', operations],
    ['SKILL.md', skill],
  ]) {
    assert.match(text, /basis points/i, `${name}: states yield changes in basis points`);
    assert.match(
      text,
      /(rounded native change|native precision|rounded change)/i,
      `${name}: states the rounded native change basis`,
    );
    assert.match(
      text,
      /own prior close|its own prior close|reading's own prior close/i,
      `${name}: states a reading's own prior close`,
    );
  }
});

test('the docs state same-series provider previous-close metadata, no normal-range substitution and the missing-session rule (J3)', () => {
  const parameters = read('../reference/parameters.md');
  const output = read('../reference/output-contract.md');
  const operations = read('../reference/operations.md');
  const skill = read('../SKILL.md');

  assert.match(parameters, /provider_previous_close/, 'parameters.md names the provider_previous_close origin');
  assert.match(parameters, /daily_bar/, 'parameters.md names the daily_bar origin');
  for (const [name, text] of [
    ['parameters.md', parameters],
    ['output-contract.md', output],
    ['operations.md', operations],
    ['SKILL.md', skill],
  ]) {
    assert.match(
      text,
      /previous[- ]close metadata/i,
      `${name}: states previous-close metadata disclosure`,
    );
    assert.match(
      text,
      /\(previous-close metadata\)/,
      `${name}: names the disclosure token (previous-close metadata)`,
    );
    assert.match(
      text,
      /same\s+provider'?s?\s+own\s+previous[- ]close\s+field/i,
      `${name}: states the same-provider previous-close metadata rule`,
    );
    assert.match(
      text,
      /(not\s+reconstructed|not\s+substituted|never\s+substituted|no\s+substitution)/i,
      `${name}: states a missing session is not reconstructed or substituted into the history`,
    );
    assert.match(
      text,
      /(fewer\s+than\s+60|less\s+than\s+60)[^.]{0,200}(unavailable|bar\s+cannot\s+be\s+computed)/i,
      `${name}: states fewer than 60 actual daily changes leaves the row unavailable with the gap`,
    );
    assert.match(
      text,
      /(different|other)\s+(vendor|provider)[^.]{0,160}(conflict|corroborat)/i,
      `${name}: states another vendor's previous close is conflict/corroboration only`,
    );
    assert.match(
      text,
      /no\s+same-series\s+prior\s+close[^.]{0,160}(unavailable|gap)/i,
      `${name}: states no same-series prior close leaves the row unavailable with the gap`,
    );
    assert.match(
      text,
      /provider_previous_close[^.]{0,220}same provider/i,
      `${name}: states that provider previous-close metadata must come from the same provider as the quote`,
    );
  }
});

test('the docs state the commodity contract-roll guard and the corrected-item review rule (K3, K1-merge)', () => {
  const parameters = read('../reference/parameters.md');
  const output = read('../reference/output-contract.md');
  const operations = read('../reference/operations.md');
  const skill = read('../SKILL.md');
  for (const [name, text] of [
    ['parameters.md', parameters],
    ['output-contract.md', output],
    ['operations.md', operations],
    ['SKILL.md', skill],
  ]) {
    for (const instrument of ['Brent', 'gold', 'copper']) {
      assert.match(text, new RegExp(`\\b${instrument}\\b`), `${name}: names ${instrument}`);
    }
    assert.match(text, /specific\s+contract/i, `${name}: states the series identifies the specific contract`);
    assert.match(
      text,
      /documented\s+roll-adjusted\s+continuous\s+series[^.]{0,120}documented\s+roll\s+dates/i,
      `${name}: states the documented roll-adjusted continuous series with documented roll dates`,
    );
    assert.match(
      text,
      /like-for-like\s+on\s+the\s+same\s+contract/i,
      `${name}: states quote, prior close, bar and normal range are like-for-like on the same contract`,
    );
    assert.match(
      text,
      /series\s+identity\s+is\s+mandatory[^.]{0,160}unavailable\s+rows\s+are\s+exempt/i,
      `${name}: states mandatory series identity for available commodity rows with unavailable rows exempt`,
    );
    assert.match(
      text,
      /non-empty\s+`?contract`?\s+on\s+the\s+row\s+and\s+on\s+`?priorClose`?/i,
      `${name}: states the non-empty contract on the row and priorClose`,
    );
    assert.match(
      text,
      /seriesRollAdjusted:\s*true/i,
      `${name}: names the structured roll-adjusted flag`,
    );
    assert.match(
      text,
      /rollDates[^.]{0,220}YYYY-MM-DD/i,
      `${name}: states documented rollDates as real YYYY-MM-DD calendar dates`,
    );
    assert.match(
      text,
      /row\s+without\s+either\s+structured\s+identity\s+is\s+refused/i,
      `${name}: states a row without either structured identity is refused`,
    );
    assert.match(
      text,
      /both\s+must\s+be\s+present\s+and\s+equal/i,
      `${name}: states both contract sides must be present and equal`,
    );
    assert.match(
      text,
      /bounded\s+TypeError[^.]{0,220}naming\s+the\s+instrument[^.]{0,160}contract\s+roll/i,
      `${name}: states a bounded TypeError naming the instrument and stating the contract roll`,
    );
    assert.match(
      text,
      /before\s+change,\s+ratio\s+or\s+moved\s+is\s+computed/i,
      `${name}: states the roll guard runs before change, ratio or moved`,
    );
    const rollSentence = sentences(text).find(
      (sentence) =>
        /roll/i.test(sentence) &&
        /not\s+a\s+close-to-close\s+move/i.test(sentence) &&
        /never\s+marks?\s+the\s+row\s+moved|never\s+qualified|never\s+qualifies|never\s+selected|never\s+selects|never\s+triggers/i.test(
          sentence,
        ),
    );
    assert.ok(
      rollSentence,
      `${name}: states a contract roll is not a close-to-close move and never marks moved, qualifies or selects an item, or triggers a rehearsal`,
    );
    assert.match(
      text,
      /rows?\s+without\s+contract\s+metadata[^.]{0,160}(existing\s+behavior|legacy|unchanged)/i,
      `${name}: states rows without contract metadata keep existing behavior`,
    );
    assert.match(
      text,
      /series\s+label[^.]{0,160}names?\s+the\s+contract[^.]{0,80}documented\s+continuous\s+series/i,
      `${name}: states the series label names the contract or documented continuous series`,
    );
    assert.match(
      text,
      /\(contract:\s*<contract>\)/,
      `${name}: states the canonical contract disclosure in the bar and Series display`,
    );
    assert.match(
      text,
      /\(roll-adjusted;\s*roll\s+dates:\s*<d1>,\s*<d2>\)/,
      `${name}: states the canonical roll-adjusted disclosure with roll dates`,
    );
    assert.match(
      text,
      /gates?[^.]{0,160}reject\s+an\s+undocumented\s+continuous\s+commodity\s+series/i,
      `${name}: states the gate rejects an undocumented continuous commodity series`,
    );
    assert.match(
      text,
      /conflict\s+reading'?s?\s+own\s+`?priorClose`?\s+must\s+name\s+the\s+same\s+contract/i,
      `${name}: states a conflict reading prior must name the same contract`,
    );
    assert.match(
      text,
      /weekly\s+comparison'?s?\s+previous\s+value\s+must\s+name\s+the\s+same\s+contract/i,
      `${name}: states the weekly previous value must name the same contract`,
    );
  }

  const learning = read('../reference/learning-loop.md');
  const schema = read('../reference/records-schema.md');
  for (const [name, text] of [
    ['parameters.md', parameters],
    ['output-contract.md', output],
    ['operations.md', operations],
    ['SKILL.md', skill],
    ['learning-loop.md', learning],
    ['records-schema.md', schema],
  ]) {
    const correctionSentence = sentences(text).find(
      (sentence) =>
        /correct(?:ed|ion)/i.test(sentence) &&
        /review/i.test(sentence) &&
        /(pending\s+admission|verdict|credit)/i.test(sentence),
    );
    assert.ok(
      correctionSentence,
      `${name}: states a correction reviews the linked explanation verdict, pending admission and credit`,
    );
    assert.match(
      text,
      /no\s+credit[^.]{0,160}(corrected\s+false\s+move|false\s+move)|corrected\s+false\s+move[^.]{0,160}no\s+credit/i,
      `${name}: states no credit is granted for an explanation of a corrected false move`,
    );
  }
});

test('the 9.8 design wording states commodity contract identity and same-contract prior close (K3)', () => {
  const design = read('../docs/design/market-desk-design.md');
  for (const [label, fragment] of [
    [
      'Normal-range series',
      'For commodity tape instruments (Brent, gold, copper) the named series identifies the specific contract or is a documented roll-adjusted continuous series with documented roll dates, and the quote, prior close, bar and normal range are like-for-like on the same contract.',
    ],
    [
      'Prior close',
      'For commodity tape instruments the previous close is from the same contract; a contract roll between bars is not a close-to-close change and never marks a row moved or qualifies an item or rehearsal.',
    ],
  ]) {
    assert.ok(design.includes(fragment), `the 9.8 ${label} row carries the approved commodity wording`);
  }
});

test('the docs state covered-period settled-close selection and the open-price/intraday rule (J2, K1)', () => {
  const parameters = read('../reference/parameters.md');
  const output = read('../reference/output-contract.md');
  const operations = read('../reference/operations.md');
  const skill = read('../SKILL.md');

  for (const [name, text] of [
    ['parameters.md', parameters],
    ['output-contract.md', output],
    ['operations.md', operations],
    ['SKILL.md', skill],
  ]) {
    assert.match(
      text,
      /every\s+settled\s+close-to-close\s+change/i,
      `${name}: states daily selection covers every settled close-to-close change`,
    );
    assert.match(
      text,
      /earlier\s+covered\s+sessions?[^.]{0,140}(previous|prior)\s+completion\s+marker/i,
      `${name}: states earlier covered sessions whose settlement fell after the previous completion marker`,
    );
    assert.match(
      text,
      /current\s+tape\s+row'?s?\s+change[^.]{0,80}(one\s+such\s+change|not\s+the\s+only)/i,
      `${name}: states the current tape row change is one such change, not the only one`,
    );
    assert.match(
      text,
      /enumerat\w*[^.]{0,160}actual\s+daily\s+closes?[^.]{0,120}(daily\s+records?)/i,
      `${name}: states earlier-session changes are enumerated from the named series actual daily closes or daily records`,
    );
    assert.match(
      text,
      /qualifying\s+change\s+may\s+be\s+a\s+separate\s+item/i,
      `${name}: states each qualifying change may be a separate item`,
    );
    assert.match(
      text,
      /cleared[- ]bar\s+count[^.]{0,80}includes?\s+them/i,
      `${name}: states the cleared-bar count includes earlier covered sessions`,
    );
    assert.match(
      text,
      /settled\s+close-to-close\s+change[^.]{0,120}never\s+an?\s+intraday\s+or\s+live\s+price/i,
      `${name}: states market-move qualification uses a settled close-to-close change, never intraday/live price`,
    );
    assert.match(
      text,
      /open[- ]market\s+live\s+quote[^.]{0,160}context\s+only/i,
      `${name}: states an open-market live quote is context only`,
    );
    assert.match(
      text,
      /cannot\s+by\s+itself[^.]{0,160}close-to-close/i,
      `${name}: states an open live quote cannot by itself satisfy close-to-close qualification`,
    );
    assert.match(
      text,
      /settles?\s+after\s+the\s+run[^.]{0,160}next\s+run'?s?\s+covered\s+period/i,
      `${name}: states a market settling after the run is evaluated in the next run covered period`,
    );
    assert.match(
      text,
      /intraday\s+item[^.]{0,160}(intraday|developing)[^.]{0,120}as-of[^.]{0,160}never\s+phrased\s+as\s+a\s+settled\s+close-to-close\s+change/i,
      `${name}: states an intraday item is labelled intraday/developing with its as-of and never phrased as settled close-to-close`,
    );
  }

  // The ambiguous current-day / select-from-rows phrasing is repaired.
  assert.doesNotMatch(
    output,
    /daily\s+artifact\s+reports\s+the\s+current\s+day/i,
    'output-contract.md no longer says the daily artifact reports only the current day',
  );
  assert.doesNotMatch(
    skill,
    /select\s+from\s+the\s+rows\s+returned\s+by\s+`?selectableTapeRows`?/i,
    'SKILL.md no longer limits selection to the current tape rows only',
  );
  assert.match(
    skill,
    /selectableTapeRows/,
    'SKILL.md still names selectableTapeRows for the ambiguous-row filter',
  );
});

test('the docs state official-settlement corrections review linked explanations and name affected records (K1)', () => {
  const texts = [
    ['parameters.md', read('../reference/parameters.md')],
    ['output-contract.md', read('../reference/output-contract.md')],
    ['operations.md', read('../reference/operations.md')],
    ['SKILL.md', read('../SKILL.md')],
    ['learning-loop.md', read('../reference/learning-loop.md')],
    ['records-schema.md', read('../reference/records-schema.md')],
  ];
  for (const [name, text] of texts) {
    const officialSettlement = sentences(text).find(
      (sentence) =>
        /correct(?:ed|ion)/i.test(sentence) &&
        /official[- ]settlement/i.test(sentence) &&
        /(magnitude|headline)/i.test(sentence) &&
        /review/i.test(sentence),
    );
    assert.ok(
      officialSettlement,
      `${name}: states an official-settlement revision of a published item's magnitude/headline is corrected and reviewed`,
    );
    assert.match(
      text,
      /correction\s+entry\s+and\s+correction\s+record|correction\s+record[^.]{0,180}names?\s+the\s+affected\s+item/i,
      `${name}: states the correction entry/record names the affected item record`,
    );
    assert.match(
      text,
      /names?\s+the\s+affected\s+item[^.]{0,180}linked\s+explanation\s+record[^.]{0,120}review/i,
      `${name}: states the correction record names any linked explanation record for review`,
    );
  }
});

test('the docs state the admission-filtered due retries, legacy retry reconciliation and optional daily retryNote (H2)', () => {
  const docs = [
    ['SKILL.md', read('../SKILL.md')],
    ['reference/learning-loop.md', read('../reference/learning-loop.md')],
    ['reference/output-contract.md', read('../reference/output-contract.md')],
    ['reference/records-schema.md', read('../reference/records-schema.md')],
  ];
  for (const [name, text] of docs) {
    const flat = normalize(text);
    assert.match(
      flat,
      /legacy\s+queued\s+retry\s+records?[^.]{0,200}unadmitted\s+concepts?[^.]{0,160}append-only\s+log/i,
      `${name}: states legacy queued retry records for unadmitted concepts remain in the append-only log`,
    );
    assert.match(
      flat,
      /not\s+edited,\s*closed,\s*rewritten\s+or\s+carried\s+as\s+due/i,
      `${name}: states legacy queued retry records are not edited, closed, rewritten or carried as due`,
    );
    assert.match(
      flat,
      /never\s+presented\s+as\s+due/i,
      `${name}: states filtered legacy retries are never presented as due`,
    );
    assert.match(
      flat,
      /dueRetries/,
      `${name}: names the due-retry computation`,
    );
    assert.match(
      flat,
      /concept\s+admission/i,
      `${name}: states the filter on concept admission`,
    );
    assert.match(
      flat,
      /retryNote/,
      `${name}: names the daily artifact optional retryNote`,
    );
    assert.match(
      flat,
      /Retry\s+filter:/i,
      `${name}: states the retryNote renders as a Retry filter line`,
    );
    assert.match(
      flat,
      /retry_?closed/i,
      `${name}: names the retry_closed filter reason`,
    );
    assert.match(
      flat,
      /concept_?demonstrated/i,
      `${name}: names the concept_demonstrated filter reason`,
    );
    assert.match(
      flat,
      /origin[^.]{0,80}prior_?knowledge|prior_?knowledge[^.]{0,80}origin/i,
      `${name}: names the prior-knowledge retry origin field`,
    );
  }
});

test('the docs state the persisted daily carry queue, incoming merge and consumption (K2)', () => {
  const output = read('../reference/output-contract.md');
  const operations = read('../reference/operations.md');
  const skill = read('../SKILL.md');
  const schema = read('../reference/records-schema.md');
  for (const [name, text] of [
    ['output-contract.md', output],
    ['operations.md', operations],
    ['SKILL.md', skill],
    ['records-schema.md', schema],
  ]) {
    const flat = normalize(text);
    assert.match(flat, /planDailySelection/, `${name}: names planDailySelection`);
    assert.match(flat, /readCarryQueue/, `${name}: names readCarryQueue`);
    assert.match(flat, /writeCarryQueue/, `${name}: names writeCarryQueue`);
    assert.match(flat, /finishRun/, `${name}: names finishRun carry persistence`);
    assert.match(
      flat,
      /persisted (?:incoming )?carry queue/i,
      `${name}: states the persisted carry queue`,
    );
    assert.match(flat, /carried:\s*true/, `${name}: names legacy carried: true item records`);
    assert.match(
      flat,
      /never\s+edited\s+or\s+deleted/i,
      `${name}: states legacy carried records are never edited or deleted`,
    );
    assert.match(
      flat,
      /persisted\s+queue\s+is\s+the\s+incoming[- ]carry\s+source/i,
      `${name}: states the persisted queue is the incoming-carry source`,
    );
    assert.match(flat, /across a gap/i, `${name}: states unselected items carry across a gap`);
    assert.match(
      flat,
      /until\s+(?:they\s+are\s+)?consumed/i,
      `${name}: states carried items persist until consumed`,
    );
    assert.match(flat, /atomic(?:ally)?/i, `${name}: states atomic persistence`);
    assert.match(flat, /Incoming carry queue:/i, `${name}: states the incoming carry line`);
    assert.match(flat, /carry-queue\.json/, `${name}: names carry-queue.json`);
  }

  const flatSchema = normalize(schema);
  assert.match(
    flatSchema,
    /corrupt\s+queue\s+is\s+reported,?\s+never\s+reset/i,
    'records-schema states a corrupt queue is reported, never reset',
  );
  assert.match(
    flatSchema,
    /interrupted(?:\s+or\s+non-completing)?\s+run\s+leaves\s+the\s+prior\s+queue\s+intact/i,
    'records-schema states an interrupted or non-completing run leaves the prior queue intact',
  );
  assert.match(
    flatSchema,
    /replaced\s+atomically\s+when\s+a\s+daily\s+run\s+completes\s+with\s+carry/i,
    'records-schema states the queue is replaced atomically when a daily run completes with carry',
  );

  const flatOutput = normalize(output);
  assert.match(
    flatOutput,
    /artifact\.carry\.incoming\s*=\s*\{\s*merged,\s*selected\s*\}/,
    'output-contract names artifact.carry.incoming = { merged, selected }',
  );
  assert.match(
    flatOutput,
    /selected\s*<=?\s*merged/i,
    'output-contract states selected does not exceed merged',
  );
  assert.match(flatOutput, /non-negative integers/i, 'output-contract states non-negative integers');
  // The renderer refuses malformed incoming counts and the gate validates the line.
  assert.match(flatOutput, /gate\s+validates|validates\s+the\s+optional\s+incoming/i);
});
