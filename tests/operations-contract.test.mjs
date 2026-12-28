/**
 * inc7 / T-27 (R-069, R-081, R-084) — durable static contract for
 * `reference/operations.md`, the operating contract derived from design C-4,
 * C-7, NFR-6, NFR-11, NFR-12, NFR-13, FR-33 and FR-34.
 *
 * CONTRACT
 *   The document is the Market Desk operations reference and is organised into
 *   sections whose headings name the run model, self-containment, the cadences,
 *   catch-up, serialization and the records rules.
 *
 *   It records, as normative statements:
 *   - a run is one execution of one cadence, and the run model is a harness
 *     invocation that fetches public sources and reasons over them;
 *   - no separate runtime, service, server, daemon or scheduler is required;
 *   - the system is self-contained, with no runtime dependency beyond the host
 *     agent harness, which is the environment rather than a dependency
 *     (C-4, C-7, NFR-6);
 *   - the system operates at five cadences, daily, weekly, monthly, quarterly
 *     and yearly (FR-10);
 *   - opening: a cadence begins when the reader asks rather than on a fixed
 *     schedule; on opening the system states which cadences are due; nothing is
 *     pushed and nothing runs unattended (FR-34);
 *   - due: a cadence is due when it has not completed in its current calendar
 *     period — the current calendar day for the daily, the current calendar
 *     week (Monday start) for the weekly, the current calendar month for the
 *     monthly, the current calendar quarter for the quarterly and the current
 *     calendar year for the yearly — and a cadence runs only when the reader
 *     asks for it: when the reader asks for several cadences they run daily,
 *     weekly, monthly, quarterly, yearly, in one session, and unasked cadences
 *     remain due (FR-34; operator rulings 2026-12-11 calendar units and the
 *     reader-asked cadence rule);
 *   - catch-up: coverage since the last completion is capped at 72 hours for
 *     the daily, four weeks weekly, three months monthly, two quarters
 *     quarterly and two years yearly; beyond the cap the uncovered period is
 *     stated; a run that reaches the cap completes, advances its completion
 *     marker to the covered end and records the uncovered period as a stated
 *     gap (FR-33);
 *   - serialization: record-modifying runs do not interleave, and a concurrent
 *     run is refused or deferred (NFR-12);
 *   - durability: records survive replacement or update of the system, and
 *     every run finds the same records rather than creating a second archive;
 *     rendered artifacts are disposable outputs, never the source (NFR-11);
 *   - retention: records and evidence are kept indefinitely by default,
 *     deletion requires explicit reader action, and deleting a rendered
 *     artifact does not delete records (NFR-13).
 *
 * The document does not exist yet, so this file is RED until T-27 writes it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function readRequired(relativePath) {
  const url = new URL(relativePath, import.meta.url);
  assert.ok(fs.existsSync(url), `${relativePath} does not exist yet; T-27 must create it`);
  return fs.readFileSync(url, 'utf8');
}

function normalize(value) {
  return value.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
}

function sentences(text) {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => normalize(sentence).trim())
    .filter(Boolean);
}

function hasSentence(document, patterns, label) {
  const found = sentences(document).find((sentence) =>
    patterns.every((pattern) => pattern.test(sentence)),
  );
  assert.ok(
    found,
    `operations.md must state ${label}; no sentence matched all of ${patterns.map(String).join(', ')}`,
  );
  return found;
}

function has(document, pattern, label) {
  assert.match(normalize(document), pattern, `operations.md must state ${label}`);
}

function headings(document) {
  return [...document.matchAll(/^#{1,4}\s+(.+?)\s*$/gm)].map((match) => normalize(match[1]));
}

const CADENCES = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'];

test('operations.md is the Market Desk operations reference, organised by operating topic', () => {
  const document = readRequired('../reference/operations.md');
  const found = headings(document);

  assert.ok(found.length > 0, 'operations.md has Markdown headings');
  assert.match(found[0], /market\s+desk/i, 'the title names Market Desk');
  assert.match(found[0], /operations?|operating/i, 'the title names the operations reference');
  assert.ok(
    found.length >= 7,
    `operations.md is organised into at least seven sections (headings: ${JSON.stringify(found)})`,
  );

  const preamble = document.slice(0, document.search(/^##\s/m));
  assert.match(normalize(preamble), /(states?|records?|defines?)/i, 'a scope paragraph introduces the document');
  assert.match(normalize(preamble), /(run|operat|harness)/i, 'the scope paragraph frames the operating model');

  const topics = [
    ['run model', /run|harness|invocation/i],
    ['self-containment', /self[- ]contain|runtime|dependen/i],
    ['cadences and due', /cadence|due|opening|schedule/i],
    ['catch-up', /catch[- ]?up/i],
    ['serialization', /serial|interleav|concurren|lock/i],
    ['durability and retention', /record|durab|retention|keep/i],
  ];
  for (const [label, pattern] of topics) {
    assert.ok(
      found.some((heading) => pattern.test(heading)),
      `operations.md has a section for the ${label} (headings: ${JSON.stringify(found)})`,
    );
  }
});

test('the run model is a harness invocation that fetches public sources and reasons over them', () => {
  const document = readRequired('../reference/operations.md');

  hasSentence(
    document,
    [/(run|execution)/i, /(one\s+execution|one\s+cadence|single\s+cadence)/i],
    'a run is one execution of one cadence',
  );
  hasSentence(
    document,
    [/(harness|agent\s+harness)/i, /(invocation|invoked|invoke|calls?|runs?\s+within)/i],
    'the run model is a harness invocation',
  );
  hasSentence(
    document,
    [/(fetch|retrieve|collect)/i, /public\s+sources?/i, /(reason|reasoning|analyse|analyze|analysis)/i],
    'the harness fetches public sources and reasons over them',
  );
  has(
    document,
    /(no|without|never)\s+(a\s+)?(separate|own|dedicated|additional|other)\s+(runtime|service|server|daemon|process|scheduler|engine)/i,
    'no separate runtime is required',
  );
});

test('the system is self-contained, with no runtime dependency beyond the host harness', () => {
  const document = readRequired('../reference/operations.md');

  hasSentence(
    document,
    [/(self-contained|self\s+contained)/i, /(host\s+)?(agent\s+)?harness/i],
    'the system is self-contained apart from the host harness',
  );
  has(
    document,
    /(no|not\s+any|without)[^.]{0,140}(runtime\s+)?dependenc(y|ies)[^.]{0,140}(beyond|except|other\s+than|apart\s+from)[^.]{0,90}(host\s+)?(agent\s+)?harness/i,
    'no runtime dependency beyond the host agent harness',
  );
  has(
    document,
    /(host\s+)?(agent\s+)?harness[^.]{0,110}(environment|not\s+a\s+dependency|not\s+a\s+component|rather\s+than\s+a\s+dependency)/i,
    'the harness is the environment rather than a dependency',
  );
});

test('the system operates at five cadences', () => {
  const document = readRequired('../reference/operations.md');

  has(document, /\bfive\s+cadences?\b/i, 'the system operates at five cadences');
  for (const cadence of CADENCES) {
    has(document, new RegExp(`\\b${cadence}\\b`, 'i'), `the ${cadence} cadence is named`);
  }
});

test('opening rule: a cadence begins when the reader asks, the system states what is due, and nothing runs unattended', () => {
  const document = readRequired('../reference/operations.md');

  hasSentence(
    document,
    [/(begins?|starts?|runs?|triggered)/i, /reader\s+(asks|requests|chooses|opens)/i],
    'a cadence begins when the reader asks rather than on a fixed schedule',
  );
  hasSentence(
    document,
    [/(on\s+opening|when\s+(the\s+)?reader\s+opens|session\s+opens?|at\s+opening)/i, /(state|states|report|reports|list|lists|name|names)/i, /due/i],
    'on opening the system states which cadences are due',
  );
  has(
    document,
    /(nothing\s+(is\s+)?pushed|no\s+alerts?|never\s+pushed|no\s+push|nothing\s+runs\s+unattended|no\s+unattended|not\s+unattended)/i,
    'nothing is pushed and nothing runs unattended',
  );
});

test('due rule: a cadence is due when its current calendar period has no completed run', () => {
  const document = readRequired('../reference/operations.md');
  const text = normalize(document);

  hasSentence(
    document,
    [
      /due/i,
      /(not\s+completed|has\s+not\s+completed|no\s+completed\s+run|no\s+run)/i,
      /(current\s+(calendar\s+)?(period|day|week|month|quarter|year)|period)/i,
    ],
    'a cadence is due when it has not completed in its current calendar period',
  );

  const periods = [
    ['daily on its current calendar day', /daily[^.\n]{0,120}(current\s+(calendar\s+)?day|today)/i],
    [
      'weekly on its current calendar week',
      /weekly[^.\n]{0,120}(current\s+(iso\s+|calendar\s+)?week|calendar\s+week)/i,
    ],
    ['monthly on its current calendar month', /monthly[^.\n]{0,120}calendar\s+month/i],
    ['quarterly on its current calendar quarter', /quarterly[^.\n]{0,120}calendar\s+quarter/i],
    ['yearly on its current calendar year', /yearly[^.\n]{0,120}calendar\s+year/i],
  ];
  for (const [label, pattern] of periods) {
    has(document, pattern, `the due period: ${label}`);
  }

  // ISO weeks start Monday.
  has(
    document,
    /(iso\s+)?week[^.]{0,200}monday|monday[^.]{0,200}week/i,
    'the week starts on Monday',
  );

  // The operator ruling replaces the rolling windows: the old due wording must
  // be gone, both the rolling numbers and the nominal-length definition.
  assert.doesNotMatch(
    text,
    /weekly[^.]{0,80}(seven|7)\s+days/i,
    'the weekly due rule no longer uses a rolling seven-day window',
  );
  assert.doesNotMatch(
    text,
    /quarterly[^.]{0,80}(thirteen|13)\s+weeks/i,
    'the quarterly due rule no longer uses a rolling thirteen-week window',
  );
  assert.doesNotMatch(
    text,
    /yearly[^.]{0,80}(twelve|12)\s+months/i,
    'the yearly due rule no longer uses a rolling twelve-month window',
  );
  assert.doesNotMatch(
    text,
    /current\s+period\s+is\s+the\s+period\s+of\s+the\s+cadence'?s?\s+nominal\s+length/i,
    'the nominal-length current-period definition is replaced by the calendar unit',
  );
  assert.doesNotMatch(
    text,
    /nominal\s+length\s+ending\s+at\s+the\s+run\s+date/i,
    'the nominal-length current-period definition is replaced by the calendar unit',
  );

  // A completion inside the current period means not due; a marker in an
  // earlier period leaves the cadence due.
  has(
    document,
    /(completed|completion\s+marker|marker)[^.]{0,160}(that|the|current|its)\s+(calendar\s+)?period[^.]{0,100}(is\s+not\b|not\s+due|never\s+due)/i,
    'a completion inside the current calendar period means the cadence is not due',
  );
  has(
    document,
    /(previous|prior|earlier|last)[^.]{0,120}(calendar\s+)?(period|day|week|month|quarter|year)[^.]{0,180}due/i,
    'a completion in a previous calendar period means the cadence is due',
  );
});

test('when the reader asks for several cadences they run in the fixed daily-to-yearly order in one session', () => {
  const document = readRequired('../reference/operations.md');

  const orderSentence = sentences(document).find(
    (sentence) =>
      CADENCES.every((cadence) => new RegExp(`\\b${cadence}\\b`, 'i').test(sentence)) &&
      /(asks?|asked|requests?)/i.test(sentence) &&
      /(several|multiple|more\s+than\s+one)/i.test(sentence),
  );
  assert.ok(
    orderSentence,
    'operations.md states that when the reader asks for several cadences they run in one session, naming all five',
  );
  assert.match(orderSentence, /session/i, 'the asked cadences run in one session');

  let cursor = -1;
  for (const cadence of CADENCES) {
    const at = orderSentence.toLowerCase().indexOf(cadence, cursor + 1);
    assert.ok(
      at > cursor,
      `operations.md runs the asked cadences in daily, weekly, monthly, quarterly, yearly order (sentence: "${orderSentence}")`,
    );
    cursor = at;
  }

  assert.match(
    document,
    /(unasked|did not ask|not ask|didn't ask)[^.]{0,120}remain[s]? due/i,
    'operations.md states that cadences the reader did not ask for remain due',
  );
  assert.doesNotMatch(
    document,
    /when\s+several(?:\s+cadences)?\s+are\s+due/i,
    'operations.md no longer says cadences run whenever several are due',
  );
});

test('catch-up rule: the caps, the stated uncovered period, and the completion marker at the cap', () => {
  const document = readRequired('../reference/operations.md');

  hasSentence(document, [/(catch-up|catch\s+up)/i, /(cap|limit)/i], 'catch-up is capped');

  for (const [label, pattern] of [
    ['72 hours daily', /72\s*hours/i],
    ['four weeks weekly', /(four|4)\s+weeks/i],
    ['three months monthly', /(three|3)\s+months/i],
    ['two quarters quarterly', /(two|2)\s+quarters/i],
    ['two years yearly', /(two|2)\s+years/i],
  ]) {
    has(document, pattern, `the catch-up cap: ${label}`);
  }

  has(
    document,
    /beyond\s+the\s+cap[^.]{0,180}(uncovered|stated|gap)/i,
    'beyond the cap the uncovered period is stated',
  );
  hasSentence(
    document,
    [/(reach|reaches)[^.]{0,40}cap/i, /(complete|completion)/i, /(advance|marker)/i, /(gap|uncovered)/i],
    'a run that reaches the cap completes, advances its completion marker and records the uncovered period as a stated gap',
  );
});

test('serialization rule: record-modifying runs do not interleave, and a concurrent run is refused or deferred', () => {
  const document = readRequired('../reference/operations.md');

  hasSentence(
    document,
    [
      /(record-modifying|record\s+modifying|writes?\s+(a\s+)?record|writing\s+run|record\s+write)/i,
      /(not\s+interleave|do\s+not\s+interleave|never\s+interleave|serial|one\s+at\s+a\s+time|exclusive)/i,
    ],
    'record-modifying runs do not interleave',
  );
  has(
    document,
    /(concurrent|simultaneous|second\s+run|another\s+run)[^.]{0,140}(refus|defer|reject|wait|block)/i,
    'a concurrent run is refused or deferred',
  );
});

test('durability rule: records survive replacement, every run finds the same records, and artifacts are disposable', () => {
  const document = readRequired('../reference/operations.md');

  hasSentence(
    document,
    [/records?/i, /(survive|outlive|persist|remain)/i, /(replacement|update|upgrade)/i],
    'records survive replacement or update of the system',
  );
  has(
    document,
    /(same\s+records|find(s)?\s+the\s+same|not\s+creat(e|ing)\s+a\s+second\s+archive|no\s+second\s+archive|single\s+(local\s+)?store)/i,
    'every run finds the same records rather than creating a second archive',
  );
  hasSentence(
    document,
    [/records?/i, /(durable|durability|single\s+store|durable\s+store)/i, /(artifacts?|rendered|outputs?)/i, /(disposable|derived|not\s+the\s+source|can\s+be\s+deleted|leaves?)/i],
    'records are the durable store and rendered artifacts are disposable outputs',
  );
});

test('retention rule: records and evidence are kept indefinitely by default, and deletion needs explicit reader action', () => {
  const document = readRequired('../reference/operations.md');

  hasSentence(
    document,
    [/(retention|records?|evidence)/i, /(indefinitely|indefinite|not\s+deleted\s+automatically|kept\s+by\s+default)/i],
    'records and evidence are kept indefinitely by default',
  );
  has(
    document,
    /(delet|remov)[^.]{0,140}(explicit|reader\s+action|reader'?s?\s+request|deliberate|only\s+by\s+the\s+reader)/i,
    'deletion requires explicit reader action',
  );
  has(
    document,
    /deleting[^.]{0,90}(artifact|rendered)[^.]{0,140}(does\s+not|never|not)[^.]{0,50}(delete|remove)[^.]{0,50}records/i,
    'deleting a rendered artifact does not delete records',
  );
});

test('covered-period settled-close selection and open-market live-quote rules are stated (J2, K1)', () => {
  const document = readRequired('../reference/operations.md');

  hasSentence(
    document,
    [
      /every\s+settled\s+close-to-close\s+change/i,
      /covered\s+period/i,
      /earlier\s+covered\s+sessions?/i,
    ],
    'daily selection covers every settled close-to-close change in the covered period, including earlier covered sessions',
  );
  hasSentence(
    document,
    [/earlier\s+covered\s+sessions?[^.]{0,120}(previous|prior)\s+completion\s+marker/i],
    'earlier covered sessions include those whose settlement fell after the previous completion marker',
  );
  hasSentence(
    document,
    [/current\s+tape\s+row'?s?\s+change/i, /(one\s+such\s+change|not\s+the\s+only)/i],
    'the current tape row change is one such change, not the only one',
  );
  hasSentence(
    document,
    [/enumerat/i, /(actual\s+daily\s+closes?|daily\s+records?)/i],
    'earlier-session changes are enumerated from the named series actual daily closes or daily records',
  );
  hasSentence(
    document,
    [/qualifying\s+change\s+may\s+be\s+a\s+separate\s+item/i],
    'each qualifying earlier-session change may be a separate item',
  );
  hasSentence(
    document,
    [/cleared[- ]bar\s+count/i, /includes?\s+them/i],
    'the cleared-bar count includes earlier covered sessions',
  );
  hasSentence(
    document,
    [/qualification\s+uses\s+a\s+settled\s+close-to-close\s+change/i, /never\s+an?\s+intraday\s+or\s+live\s+price/i],
    'market-move qualification uses a settled close-to-close change, never an intraday or live price',
  );
  hasSentence(
    document,
    [/open[- ]market\s+live\s+quote/i, /context\s+only/i],
    'an open-market live quote in the tape row is context only',
  );
  hasSentence(
    document,
    [/cannot\s+by\s+itself/i, /close-to-close/i],
    'an open live quote cannot by itself satisfy the close-to-close qualification',
  );
  hasSentence(
    document,
    [/settles?\s+after\s+the\s+run/i, /next\s+run'?s?\s+covered\s+period/i],
    'a market whose session settles after the run is evaluated in the next run covered period',
  );
  hasSentence(
    document,
    [/intraday\s+item/i, /(intraday|developing)/i, /as-of/i, /never\s+phrased\s+as\s+a\s+settled\s+close-to-close\s+change/i],
    'an intraday item is labelled intraday/developing with its as-of and never phrased as a settled close-to-close change',
  );
});
