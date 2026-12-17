/**
 * inc1 / T-06b (R-049, R-074, R-075) — durable contract for
 * `scripts/lib/records.mjs`, the 9.10 record model and its no-edit rule
 * (design FR-27, FR-30, 9.10, NFR-3).
 *
 * CONTRACT (named exports, plain functions/objects, no classes)
 *   RECORD_KINDS : frozen { kind, label, states: string[], terminalWhen: string,
 *                  terminalStates: string[] }[8] for the eight 9.10 record types,
 *                  in 9.10 order. `states` are the 9.10 state cells; `terminalWhen`
 *                  is the 9.10 terminal condition; `terminalStates` are the
 *                  states that make a record terminal (a period-close condition
 *                  stays external). `gap_record` also carries
 *                  `closedBy: ['explanation', 'correction']`.
 *   CORRECTION_KIND : 'correction' (FR-27's correction record, which is not one
 *                  of the eight 9.10 types).
 *   getRecordKind(kind) -> the definition for a 9.10 kind, or undefined.
 *   createRecord({ kind, content = {}, now, id }) -> frozen
 *                  { id, kind, state, createdAt, content }.
 *                  The default state is the first 9.10 state for the eight kinds;
 *                  any other FR-27 kind (e.g. 'observation', 'event',
 *                  'expectation') defaults to 'recorded'.
 *   transitionRecord(record, nextState, { now }) -> a NEW frozen record with the
 *                  same id and content plus the next state; the original is
 *                  untouched. A state outside the kind's `states` throws.
 *   makeCorrection({ original, whatWasWrong, now, id, correction }) -> a NEW
 *                  frozen correction record whose content carries
 *                  `{ corrects: original.id, correctsKind: original.kind,
 *                  whatWasWrong, correction }`; the original is untouched.
 *   appendRecord(records, record) -> a NEW frozen array; the input array is
 *                  not mutated.
 *   isTerminal(record) -> boolean, true when `record.state` is in the kind's
 *                  `terminalStates`.
 *
 * There is no exported update/edit/patch/set/replace/delete path. A written
 * explanation, claim or earlier observation is never edited: a correction or a
 * revised observation is a new record, and every record and its content are
 * frozen.
 *
 * A missing module fails at import (RED).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import * as RECORDS from '../scripts/lib/records.mjs';

const NOW = '2026-12-09T12:00:00+08:00';
const NOW2 = '2026-12-09T13:00:00+08:00';

const EXPECTED_KINDS = [
  {
    kind: 'item',
    label: 'Item',
    states: ['unread', 'read-unexplained', 'explained', 'held out'],
    terminalWhen: 'explained, or the period closes',
    terminalStates: ['explained'],
  },
  {
    kind: 'claim',
    label: 'Claim',
    states: ['draft', 'active', 'superseded', 'open outcome', 'settled', 'voided', 'disputed'],
    terminalWhen: 'settled, voided, or dispute resolved',
    terminalStates: ['settled', 'voided'],
  },
  {
    kind: 'retry',
    label: 'Retry',
    states: ['queued', 'attempted', 'closed'],
    terminalWhen: 'concept demonstrated or natural recurrence',
    terminalStates: ['closed'],
  },
  {
    kind: 'concept',
    label: 'Concept',
    states: ['admitted', 'demonstrated', 'deferred'],
    terminalWhen: 'demonstrated, or deferred and re-offered monthly',
    terminalStates: ['demonstrated'],
  },
  {
    kind: 'rehearsal',
    label: 'Rehearsal',
    states: ['offered', 'answered', 'declined'],
    terminalWhen: 'answered or declined',
    terminalStates: ['answered', 'declined'],
  },
  {
    kind: 'model_revision',
    label: 'Model revision',
    states: ['written'],
    terminalWhen: 'stored at the monthly run',
    terminalStates: ['written'],
  },
  {
    kind: 'framework_version',
    label: 'Framework version',
    states: ['written'],
    terminalWhen: 'stored at the yearly run',
    terminalStates: ['written'],
  },
  {
    kind: 'gap_record',
    label: 'Gap record',
    states: ['open', 'closed'],
    terminalWhen: 'closed',
    terminalStates: ['closed'],
    closedBy: ['explanation', 'correction'],
  },
];

function projection(definition) {
  return {
    kind: definition.kind,
    label: definition.label,
    states: [...definition.states],
    terminalWhen: definition.terminalWhen,
    terminalStates: [...definition.terminalStates],
    ...(definition.closedBy ? { closedBy: [...definition.closedBy] } : {}),
  };
}

test('the eight 9.10 record kinds carry their states and terminal conditions', () => {
  assert.equal(RECORDS.RECORD_KINDS.length, 8);
  assert.deepEqual(RECORDS.RECORD_KINDS.map(projection), EXPECTED_KINDS.map(projection));
  assert.ok(Object.isFrozen(RECORDS.RECORD_KINDS));
  for (const definition of RECORDS.RECORD_KINDS) {
    assert.deepEqual(projection(RECORDS.getRecordKind(definition.kind)), projection(definition));
  }
  assert.equal(RECORDS.getRecordKind('no-such-kind'), undefined);
});

test('a created record carries its kind, first state and frozen content', () => {
  const claim = RECORDS.createRecord({
    kind: 'claim',
    id: 'claim-1',
    content: { proposition: 'CPI prints below 3%', reasoning: 'disinflation continues' },
    now: NOW,
  });
  assert.equal(claim.id, 'claim-1');
  assert.equal(claim.kind, 'claim');
  assert.equal(claim.state, 'draft');
  assert.equal(claim.createdAt, NOW);
  assert.deepEqual(claim.content, {
    proposition: 'CPI prints below 3%',
    reasoning: 'disinflation continues',
  });
  assert.ok(Object.isFrozen(claim));
  assert.ok(Object.isFrozen(claim.content));
});

test('a state transition is a new record; the original is not edited', () => {
  const claim = RECORDS.createRecord({
    kind: 'claim',
    id: 'claim-2',
    content: { proposition: 'a', reasoning: 'b' },
    now: NOW,
  });
  const active = RECORDS.transitionRecord(claim, 'active', { now: NOW2 });
  assert.equal(active.state, 'active');
  assert.equal(active.id, claim.id);
  assert.deepEqual(active.content, claim.content);
  assert.equal(claim.state, 'draft', 'the original record is unchanged');
  assert.throws(() => RECORDS.transitionRecord(claim, 'explained', { now: NOW2 }));
});

test('a correction is a new record linking the original and naming what was wrong', () => {
  const claim = RECORDS.createRecord({
    kind: 'claim',
    id: 'claim-3',
    content: { proposition: 'x', reasoning: 'the wrong channel' },
    now: NOW,
  });
  const correction = RECORDS.makeCorrection({
    original: claim,
    whatWasWrong: 'the reasoning named the wrong channel',
    correction: 'the channel is credit, not currency',
    now: NOW2,
    id: 'correction-1',
  });

  assert.equal(correction.kind, RECORDS.CORRECTION_KIND);
  assert.notEqual(correction.id, claim.id, 'a correction is a new record, not the original');
  assert.equal(correction.content.corrects, claim.id);
  assert.equal(correction.content.correctsKind, claim.kind);
  assert.equal(correction.content.whatWasWrong, 'the reasoning named the wrong channel');
  assert.equal(correction.content.correction, 'the channel is credit, not currency');
  assert.deepEqual(claim.content, {
    proposition: 'x',
    reasoning: 'the wrong channel',
  });
  assert.equal(claim.state, 'draft');
});

test('no exported API path edits a written explanation, claim or earlier observation', () => {
  const forbidden = Object.keys(RECORDS).filter(
    (name) =>
      typeof RECORDS[name] === 'function' &&
      /(update|edit|patch|modify|set|rewrite|overwrite|replace|delete|remove|mutate)/i.test(name),
  );
  assert.deepEqual(forbidden, [], 'the module exposes no in-place edit/delete path');

  const claim = RECORDS.createRecord({
    kind: 'claim',
    id: 'claim-4',
    content: { proposition: 'p', reasoning: 'r' },
    now: NOW,
  });
  assert.throws(
    () => {
      claim.content.reasoning = 'edited later';
    },
    TypeError,
    'record content is frozen against in-place edits',
  );

  const observation = RECORDS.createRecord({
    kind: 'observation',
    id: 'obs-1',
    content: { subject: 'CPI', value: '3.1%' },
    now: NOW,
  });
  const revised = RECORDS.createRecord({
    kind: 'observation',
    id: 'obs-2',
    content: { subject: 'CPI', value: '3.2%', revises: observation.id },
    now: NOW2,
  });
  assert.notEqual(revised.id, observation.id);
  assert.equal(revised.content.revises, observation.id);
  assert.deepEqual(observation.content, { subject: 'CPI', value: '3.1%' });
  assert.equal(observation.state, 'recorded');
});

test('appendRecord returns a new list and leaves the input list untouched', () => {
  const first = RECORDS.createRecord({ kind: 'claim', id: 'c-a', content: {}, now: NOW });
  const second = RECORDS.createRecord({ kind: 'claim', id: 'c-b', content: {}, now: NOW });
  const original = [first];
  const appended = RECORDS.appendRecord(original, second);
  assert.equal(original.length, 1);
  assert.equal(appended.length, 2);
  assert.notEqual(appended, original);
  assert.deepEqual(appended.map((record) => record.id), ['c-a', 'c-b']);
});

test('isTerminal reads each kind terminal condition', () => {
  for (const definition of RECORDS.RECORD_KINDS) {
    const fresh = RECORDS.createRecord({
      kind: definition.kind,
      id: `t-${definition.kind}`,
      content: {},
      now: NOW,
    });
    assert.equal(
      RECORDS.isTerminal(fresh),
      definition.terminalStates.includes(fresh.state),
      `${definition.kind} fresh state`,
    );

    const terminalState = definition.terminalStates[0];
    const terminal = RECORDS.transitionRecord(fresh, terminalState, { now: NOW2 });
    assert.equal(RECORDS.isTerminal(terminal), true, `${definition.kind} terminal state`);
  }
});

test('transitionRecord refuses a long invalid nextState with a bounded TypeError (M3)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(200)}`;
  const claim = RECORDS.createRecord({
    kind: 'claim',
    id: 'claim-m3',
    content: { proposition: 'a', reasoning: 'b' },
    now: NOW,
  });
  assert.throws(
    () => RECORDS.transitionRecord(claim, long, { now: NOW2 }),
    (error) => {
      assert.ok(error instanceof TypeError, 'a long invalid nextState throws a TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, `message bounded (${message.length})`);
      assert.ok(!message.includes(canary), 'canary absent');
      assert.ok(!/A{64}/.test(message), 'no long payload run');
      return true;
    },
  );
});
