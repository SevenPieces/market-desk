/**
 * Market Desk — the 9.10 record model and its no-edit rule (design FR-27,
 * FR-30, 9.10, NFR-3).
 *
 * A record is written once. It is never edited, patched or deleted: a state
 * change or a correction produces a new frozen record, and a revised
 * observation is a new observation that refers to the earlier one. The module
 * exposes no in-place edit path.
 */
import { randomUUID } from 'node:crypto';

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function freshId(prefix) {
  return `${prefix}-${randomUUID()}`;
}

/** The eight record types of 9.10, in 9.10 order, with their states and terminal conditions. */
export const RECORD_KINDS = deepFreeze([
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
]);

/** FR-27's correction record, which is not one of the eight 9.10 types. */
export const CORRECTION_KIND = 'correction';

/** The 9.10 definition of a record kind, or undefined for any other kind. */
export function getRecordKind(kind) {
  return RECORD_KINDS.find((definition) => definition.kind === kind);
}

function defaultState(kind) {
  const definition = getRecordKind(kind);
  return definition ? definition.states[0] : 'recorded';
}

/**
 * Create a frozen record. The eight 9.10 kinds start in their first 9.10 state;
 * any other FR-27 kind (observation, event, expectation, correction) starts in
 * `recorded`.
 */
export function createRecord({ kind, content = {}, now, id }) {
  return Object.freeze({
    id: id ?? freshId('record'),
    kind,
    state: defaultState(kind),
    createdAt: now,
    content: deepFreeze(structuredClone(content)),
  });
}

/**
 * The canonical 9.10 spelling of a claim state: `open outcome`. The legacy
 * machine spelling `open_outcome` is accepted on input and normalized, so a
 * claim opened, transitioned, settled or bucketed under either spelling
 * behaves identically (9.10).
 */
export const CLAIM_STATE_ALIASES = deepFreeze({ open_outcome: 'open outcome' });

/** Normalize one claim-state spelling to the canonical 9.10 form. */
export function normalizeClaimState(state) {
  if (typeof state !== 'string') return state;
  return CLAIM_STATE_ALIASES[state] ?? state;
}

/** A bounded, exception-safe rendering of a caller value for error messages. */
function boundedValue(value, limit = 40) {
  let text;
  if (typeof value === 'string') text = value;
  else {
    try {
      text = JSON.stringify(value);
    } catch {
      text = undefined;
    }
    if (text === undefined) {
      try {
        text = String(value);
      } catch {
        text = '[unprintable]';
      }
    }
  }
  return text.length <= limit ? text : `[value of ${text.length} chars]`;
}

/**
 * Move a record to its next state. The result is a new frozen record with the
 * same id and content; the original is untouched. A state outside the kind's
 * 9.10 states throws; a claim state alias is normalized to its canonical
 * spelling.
 */
export function transitionRecord(record, nextState, { now } = {}) {
  const canonicalState = normalizeClaimState(nextState);
  const definition = getRecordKind(record.kind);
  if (definition && !definition.states.includes(canonicalState)) {
    throw new TypeError(`state ${boundedValue(nextState)} is not a state of ${boundedValue(record.kind)}`);
  }
  return Object.freeze({
    id: record.id,
    kind: record.kind,
    state: canonicalState,
    createdAt: record.createdAt,
    updatedAt: now,
    content: record.content,
  });
}

/**
 * A correction is a new record that links the original and states what was
 * wrong. The original is untouched.
 */
export function makeCorrection({ original, whatWasWrong, now, id, correction }) {
  return createRecord({
    kind: CORRECTION_KIND,
    id: id ?? freshId('correction'),
    now,
    content: {
      corrects: original.id,
      correctsKind: original.kind,
      whatWasWrong,
      correction,
    },
  });
}

/** Append a record to a list, returning a new frozen list; the input is not mutated. */
export function appendRecord(records, record) {
  return Object.freeze([...records, record]);
}

/** Whether the record's state is one of its kind's terminal states. */
export function isTerminal(record) {
  const definition = getRecordKind(record.kind);
  return Boolean(definition && definition.terminalStates.includes(record.state));
}
