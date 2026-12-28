/**
 * inc1 / T-07 (R-049, R-066, R-076, R-078) — durable contract for
 * `reference/records-schema.md`, the human record contract derived from design
 * 9.10 and FR-27 (with NFR-3, NFR-11, NFR-12, NFR-13, C-1).
 *
 * The document must state:
 *   - the eight 9.10 record types with every state and every terminal condition,
 *     in the 9.10 wording (Item, Claim, Retry, Concept, Rehearsal, Model
 *     revision, Framework version, Gap record; the gap record closes "by
 *     explanation or correction");
 *   - the completion-marker rule and the lock/serialization rule (a second
 *     record-modifying run is refused or deferred, not interleaved);
 *   - the no-edit rule: a written explanation, claim or earlier observation is
 *     never edited, and a correction is a new record linking the original with
 *     what was wrong;
 *   - retention: records and evidence are kept indefinitely by default, no
 *     automatic deletion path exists, and deletion requires explicit reader
 *     action;
 *   - one records directory for one reader, with no multi-user surface;
 *   - the expectation-record fields that make an expectation reconstructable:
 *     holder, basis, as-of time, recorded time, settling source, evidence,
 *     amendments and corrections.
 *
 * The document does not exist yet, so this file is RED until T-07 writes it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function readSchema() {
  return fs.readFileSync(new URL('../reference/records-schema.md', import.meta.url), 'utf8');
}

const RECORD_STATES = [
  { label: 'Item', states: ['unread', 'read-unexplained', 'explained', 'held out'] },
  { label: 'Claim', states: ['draft', 'active', 'superseded', 'open outcome', 'settled', 'voided', 'disputed'] },
  { label: 'Retry', states: ['queued', 'attempted', 'closed'] },
  { label: 'Concept', states: ['admitted', 'demonstrated', 'deferred'] },
  { label: 'Rehearsal', states: ['offered', 'answered', 'declined'] },
  { label: 'Model revision', states: ['written'] },
  { label: 'Framework version', states: ['written'] },
  { label: 'Gap record', states: ['open', 'closed'] },
];

test('records-schema.md carries every 9.10 record type, state and terminal condition', () => {
  const schema = readSchema();

  for (const { label, states } of RECORD_STATES) {
    const pattern = new RegExp(label.replace(/\s+/g, '\\s+'), 'i');
    assert.match(schema, pattern, `record type ${label}`);
    for (const state of states) {
      assert.match(
        schema,
        new RegExp(state.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
        `state "${state}" for ${label}`,
      );
    }
  }

  const terminalConditions = [
    /explained[^.\n]{0,60}(period closes|close)|period closes/i,
    /settled[^.\n]{0,80}voided|voided[^.\n]{0,80}(dispute resolved|settled)|dispute resolved/i,
    /concept demonstrated[^.\n]{0,60}natural recurrence|natural recurrence/i,
    /demonstrated[^.\n]{0,80}deferred[^.\n]{0,80}monthly/i,
    /answered[^.\n]{0,40}declined|declined[^.\n]{0,40}answered/i,
    /stored at the monthly run/i,
    /stored at the yearly run/i,
    /closed[^.\n]{0,80}(explanation|correction)/i,
  ];
  for (const terminal of terminalConditions) {
    assert.match(schema, terminal, `terminal condition ${terminal}`);
  }
});

test('records-schema.md states the completion-marker and lock/serialization rules', () => {
  const schema = readSchema();
  assert.match(schema, /completion\s+marker/i, 'completion marker rule');
  assert.match(
    schema,
    /(lock|serializ|interleav|concurrent|second\s+record-modifying)/i,
    'lock or serialization rule',
  );
  assert.match(
    schema,
    /(refused|deferred)[^.\n]{0,80}(lock|serializ|concurrent|interleav)|(lock|serializ|concurrent|interleav)[^.\n]{0,80}(refused|deferred)/i,
    'a concurrent run is refused or deferred',
  );

  // Operator ruling 2026-12-11: a first run covers the current calendar period
  // from its start, not the zero-length [now, now] window, and the old
  // "first use" baseline wording is replaced.
  assert.match(
    schema,
    /(start\s+of\s+the\s+current\s+calendar\s+period|current\s+calendar\s+period\s+start)/i,
    'a first run starts at the start of the current calendar period',
  );
  assert.doesNotMatch(
    schema,
    /from\s+first\s+use/i,
    'the first-run period is no longer worded as starting at "first use"',
  );
});

test('records-schema.md states the no-edit and correction rule', () => {
  const schema = readSchema();
  assert.match(
    schema,
    /(shall\s+not\s+be\s+edited|never\s+edited|not\s+edited|no\s+edit|never\s+overwrit)/i,
    'a written record is not edited',
  );
  assert.match(
    schema,
    /(correction[^.\n]{0,120}new\s+record|new\s+record[^.\n]{0,120}correction)/i,
    'a correction is a new record',
  );
  assert.match(schema, /what\s+was\s+wrong/i, 'the correction names what was wrong');
  assert.match(
    schema,
    /(link|refer|reference|points?\s+to)[^.\n]{0,80}(original|earlier)|original[^.\n]{0,80}(link|refer|reference)/i,
    'the correction links the original',
  );
});

test('records-schema.md states official-settlement corrections review linked explanations and name affected records (K1)', () => {
  const schema = readSchema();
  const correction = schema
    .split(/(?<=[.!?])\s+|\n+/)
    .find(
      (sentence) =>
        /official[- ]settlement/i.test(sentence) &&
        /(magnitude|headline)/i.test(sentence) &&
        /correct/i.test(sentence) &&
        /review/i.test(sentence),
    );
  assert.ok(
    correction,
    'records-schema.md states an official-settlement revision of a published item magnitude/headline is corrected in the next artifact and reviewed',
  );
  assert.match(
    schema,
    /correction\s+record\s+names?\s+the\s+affected\s+item[^.]{0,160}linked\s+explanation\s+record[^.]{0,120}review/i,
    'the correction record names the affected item and linked explanation records for review',
  );
});

test('records-schema.md states indefinite retention with no automatic deletion', () => {
  const schema = readSchema();
  assert.match(schema, /indefinite(ly)?/i, 'records are kept indefinitely');
  assert.match(
    schema,
    /(no\s+automatic\s+deletion|automatic(ally)?\s+delet|never\s+automatic)/i,
    'no automatic deletion path',
  );
  assert.match(schema, /explicit\s+reader\s+action/i, 'deletion requires explicit reader action');
});

test('records-schema.md states one records directory for one reader with no multi-user surface', () => {
  const schema = readSchema();
  assert.match(schema, /one\s+records\s+directory/i, 'one records directory');
  assert.match(schema, /single[-\s]?reader/i, 'single reader');
  assert.match(
    schema,
    /((no|not|never)[^.\n]{0,60}multi[-\s]?user|multi[-\s]?user[^.\n]{0,60}(no|not|never))/i,
    'no multi-user surface',
  );
});

test('records-schema.md carries the expectation-record fields for reconstruction', () => {
  const schema = readSchema();
  for (const [field, pattern] of [
    ['holder', /holder/i],
    ['basis', /basis/i],
    ['as-of time', /as[-\s]?of\s+time/i],
    ['recorded time', /recorded\s+time|time\s+it\s+was\s+recorded/i],
    ['settling source', /settling\s+source/i],
    ['evidence', /evidence/i],
    ['amendments', /amendments?/i],
    ['corrections', /corrections?/i],
  ]) {
    assert.match(schema, pattern, `expectation record field: ${field}`);
  }
});

test('records-schema.md states legacy queued retries for unadmitted concepts stay in the append-only log and are filtered, not edited or due (H2)', () => {
  const schema = readSchema();
  const text = schema.replace(/\s+/g, ' ');

  assert.match(
    text,
    /legacy\s+queued\s+retry\s+records?[^.]{0,240}unadmitted\s+concepts?[^.]{0,120}append-only\s+log/i,
    'states legacy queued retry records for unadmitted concepts remain in the append-only log',
  );
  assert.match(
    text,
    /not\s+edited,\s*closed,\s*rewritten\s+or\s+carried\s+as\s+due/i,
    'states legacy queued retry records are not edited, closed, rewritten or carried as due',
  );
  assert.match(text, /never\s+presented\s+as\s+due/i, 'states filtered legacy retries are never presented as due');
  assert.match(text, /dueRetries/, 'names the dueRetries computation');
  assert.match(text, /concept\s+admission/i, 'states the filter is on concept admission');
  assert.match(text, /concept_not_admitted/, 'names the filtered reason concept_not_admitted');
  assert.match(text, /retryNote/, 'names the daily artifact optional retryNote');
  assert.match(text, /Retry\s+filter:/i, 'states the retryNote renders as a Retry filter line');
});

test('records-schema.md documents the persisted daily carry queue file, integrity and durability (K2)', () => {
  const schema = readSchema();
  const text = schema.replace(/[*_`]/g, '').replace(/\s+/g, ' ');
  assert.match(schema, /carry-queue\.json/, 'names the carry-queue.json state file');
  assert.match(text, /readCarryQueue/, 'names the readCarryQueue state read');
  assert.match(text, /writeCarryQueue/, 'names the writeCarryQueue state write');
  assert.match(text, /finishRun/, 'names the finishRun carry persistence');
  assert.match(text, /planDailySelection/, 'names the daily selection merge helper');
  assert.match(
    text,
    /replaced\s+atomically\s+when\s+a\s+daily\s+run\s+completes\s+with\s+carry/i,
    'states the queue is replaced atomically when a daily run completes with carry',
  );
  assert.match(
    text,
    /corrupt\s+queue\s+is\s+reported,?\s+never\s+reset/i,
    'states a corrupt queue is reported, never reset',
  );
  assert.match(
    text,
    /interrupted(?:\s+or\s+non-completing)?\s+run\s+leaves\s+the\s+prior\s+queue\s+intact/i,
    'states an interrupted or non-completing run leaves the prior queue intact',
  );
  assert.match(text, /carried:\s*true/i, 'names legacy carried: true item records');
  assert.match(
    text,
    /never\s+edited\s+or\s+deleted/i,
    'states legacy carried item records are never edited or deleted',
  );
  assert.match(
    text,
    /persisted\s+queue\s+is\s+the\s+incoming[- ]carry\s+source/i,
    'states the persisted queue is the incoming-carry source',
  );
});
