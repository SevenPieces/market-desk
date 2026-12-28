/**
 * Market Desk — the learning loop (design FR-16 to FR-20, FR-35, 9.3, 9.9).
 *
 * Pure functions over plain records. The module reads no clock, writes no file
 * and holds no mutable state: every time is passed in by the caller as an ISO
 * 8601 instant in the one declared zone, Asia/Shanghai (+08:00). Calendar
 * arithmetic preserves the wall clock and the declared offset; a calendar-month
 * step clamps to the target month's last day rather than overflowing.
 *
 * Concepts are plain `{ order, state }` entries, where `state` is one of
 * 'admitted', 'demonstrated' or 'deferred'; a concept with no entry has not been
 * introduced. The pending concept is the lowest spine order that is not
 * introduced.
 */
import { RETRY_SPACING, SPINE } from './parameters.mjs';
import { boundedValue, isTimestamp, toMillis } from './time.mjs';
/** Exception-safe numeric comparator for spine/order sorting. */
function safeOrderNumber(value) {
  try {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  } catch {
    return null;
  }
}

function compareOrders(left, right) {
  const a = safeOrderNumber(left);
  const b = safeOrderNumber(right);
  if (a === null || b === null) return 0;
  return a - b;
}


const ZONE_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * DAY_MS;

/** The first six spine mechanisms, which the adaptive diagnostic covers. */
export const DIAGNOSTIC_MECHANISMS = Object.freeze([1, 2, 3, 4, 5, 6]);

/** The three urgent events of FR-18 and FR-24. */
export const URGENT_EVENT_KINDS = Object.freeze([
  'high_impact_release',
  'policy_surprise',
  'large_move',
]);

const INTRODUCED_STATES = Object.freeze(['admitted', 'demonstrated', 'deferred']);
const RETRY_STATES = Object.freeze(['queued', 'attempted', 'closed']);

/** Exception-safe property read for caller records with throwing getters. */
function safeRead(target, key) {
  try {
    return target === null || target === undefined ? undefined : target[key];
  } catch {
    return undefined;
  }
}

/**
 * The spine is closed (FR-41): a concept order is an integer from 1 to the
 * twelve mechanisms. An order outside it is refused with a descriptive error
 * instead of being treated as a prerequisite-free or ungraded concept.
 */

function assertSpineOrder(order) {
  if (!Number.isInteger(order) || order < 1 || order > SPINE.length) {
    throw new TypeError(
      `invalid spine concept order: ${boundedValue(order)}; the spine is closed at ${SPINE.length} (orders 1..${SPINE.length})`,
    );
  }
}

function zonedDate(ms) {
  return new Date(ms + ZONE_OFFSET_MS);
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function fromZoned(year, month, day, hours, minutes, seconds, millis) {
  return Date.UTC(year, month, day, hours, minutes, seconds, millis) - ZONE_OFFSET_MS;
}

function toDeclaredOffset(ms) {
  const d = zonedDate(ms);
  const base =
    `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}` +
    `T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
  const millis = d.getUTCMilliseconds();
  return `${base}${millis === 0 ? '' : `.${String(millis).padStart(3, '0')}`}+08:00`;
}

/** The Shanghai calendar day an instant falls on. */
function declaredDay(iso) {
  const d = zonedDate(toMillis(iso, 'at'));
  return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
}

function addSpacing(now, spacer) {
  const d = zonedDate(toMillis(now, 'now'));
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const day = d.getUTCDate();
  const hours = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const seconds = d.getUTCSeconds();
  const millis = d.getUTCMilliseconds();

  if (spacer.unit === 'days' || spacer.unit === 'weeks') {
    const days = spacer.unit === 'weeks' ? spacer.count * 7 : spacer.count;
    return toDeclaredOffset(fromZoned(year, month, day + days, hours, minutes, seconds, millis));
  }
  if (spacer.unit === 'months') {
    const targetIndex = month + spacer.count;
    const targetYear = year + Math.floor(targetIndex / 12);
    const targetMonth = ((targetIndex % 12) + 12) % 12;
    const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
    const targetDay = Math.min(day, lastDay);
    return toDeclaredOffset(
      fromZoned(targetYear, targetMonth, targetDay, hours, minutes, seconds, millis),
    );
  }
  throw new TypeError(`unknown retry spacing unit: ${boundedValue(spacer.unit)}`);
}

function conceptFor(concepts, order) {
  return (concepts ?? []).find((concept) => concept.order === order) ?? null;
}

function stateByOrder(concepts) {
  return new Map((concepts ?? []).map((concept) => [concept.order, concept.state]));
}

function isIntroduced(concepts, order) {
  const state = stateByOrder(concepts).get(order);
  return INTRODUCED_STATES.includes(state);
}

function pendingConceptOrder(concepts) {
  const states = stateByOrder(concepts);
  for (const entry of SPINE) {
    if (!INTRODUCED_STATES.includes(states.get(entry.order))) return entry.order;
  }
  return null;
}

/** Every order a concept transitively depends on, not including itself. */
function prerequisiteClosure(order) {
  const closure = new Set();
  const rootOrder = safeOrderNumber(order);
  if (
    rootOrder === null ||
    !Number.isInteger(rootOrder) ||
    rootOrder < 1 ||
    rootOrder > SPINE.length
  ) {
    return closure;
  }
  const visit = (candidate) => {
    const candidateOrder = safeOrderNumber(candidate);
    if (
      candidateOrder === null ||
      !Number.isInteger(candidateOrder) ||
      candidateOrder < 1 ||
      candidateOrder > SPINE.length
    ) {
      return;
    }
    const entry = SPINE[candidateOrder - 1];
    if (entry === undefined) return;
    for (const prerequisite of entry.prerequisites) {
      if (closure.has(prerequisite)) continue;
      closure.add(prerequisite);
      visit(prerequisite);
    }
  };
  visit(rootOrder);
  return closure;
}

function hasWeeklyAdmission(weekAdmissions) {
  return (weekAdmissions ?? []).some(
    (admission) => admission?.source === 'normal' || admission?.source === 'urgent',
  );
}

function withinPeriod(move, item) {
  const period = item?.period;
  if (period === undefined || period === null) return false;
  const start = toMillis(period.start, 'period.start');
  const end = toMillis(period.end, 'period.end');
  return (
    toMillis(move.start, 'move.start') >= start && toMillis(move.end, 'move.end') <= end
  );
}

function baseAdmission() {
  return {
    admitted: false,
    consumedAllowance: false,
    alreadyIntroduced: false,
    skippedPrerequisites: [],
    pendingPrerequisites: [],
  };
}

/**
 * Compare the reader's written explanation with the item's system explanation
 * (FR-16). An unattempted item is unread with its explanation withheld; an item
 * read but not explained, or carried only by an abandoned attempt, is
 * read-unexplained and is recorded as a gap without any comparison; a
 * successful explanation names the channel, at least one reacting actor and
 * contradicts no recorded move in the item's period.
 */
/**
 * Build the frozen pendingAdmission field recorded on an item record for a
 * successful explanation of an unadmitted concept (ADV4-6): the concept order
 * is an integer spine order and the explanation time is a real timestamp.
 */
export function pendingAdmission({ conceptOrder, at } = {}) {
  if (
    !Number.isInteger(conceptOrder) ||
    conceptOrder < 1 ||
    conceptOrder > SPINE.length
  ) {
    throw new TypeError(
      `pendingAdmission requires a conceptOrder integer from 1 to ${SPINE.length}`,
    );
  }
  if (typeof at !== 'string' || !isTimestamp(at)) {
    throw new TypeError('pendingAdmission requires a real explanation timestamp at');
  }
  return Object.freeze({ conceptOrder, at });
}

export function reviewExplanation({
  item,
  attempt,
  read = false,
  concepts,
  conceptOrder = null,
  at = null,
}) {
  const chain = item?.chain ?? [];
  const moves = item?.moves ?? [];
  const itemActors = item?.actors ?? [];
  const itemId = item?.id ?? null;
  const unread = attempt === null || attempt === undefined;
  const abandoned = !unread && attempt.abandoned === true;
  const uncompared = unread || abandoned;
  const partlyRead = unread ? read === true : abandoned;
  const statedLinks = uncompared ? [] : (attempt.links ?? []);
  const statedIds = new Set(statedLinks.map((link) => link.id));

  const directionChecks = chain.map((link) => {
    const stated = statedLinks.find((candidate) => candidate.id === link.id);
    const statedDirection = stated?.direction ?? null;
    const recorded = moves.filter(
      (move) => move.measure === link.measure && withinPeriod(move, item),
    );
    const recordedDirection = recorded.length === 0 ? null : (recorded[0].direction ?? null);

    let status;
    if (stated === undefined) {
      status = 'unchecked';
    } else if (statedDirection === null) {
      status = 'missing';
    } else if (recorded.length === 0) {
      status = 'unchecked';
    } else if (recorded.some((move) => move.direction !== statedDirection)) {
      status = 'contradicted';
    } else {
      status = 'consistent';
    }

    return {
      linkId: link.id,
      measure: link.measure,
      statedDirection,
      recordedDirection,
      status,
    };
  });

  let gaps;
  if (uncompared) {
    gaps = [
      {
        kind: 'explanation_gap',
        itemId,
        linkId: null,
        quote: abandoned ? (attempt.text ?? null) : null,
        missing: partlyRead ? 'unexplained' : 'unattempted',
      },
    ];
  } else {
    gaps = chain
      .filter((link) => !statedIds.has(link.id))
      .map((link) => ({
        kind: 'explanation_gap',
        itemId,
        linkId: link.id,
        quote: attempt.text ?? null,
        missing: 'link',
      }));
  }

  const channelNamed = !uncompared && attempt.channel === item?.channel;
  const reactingActorNamed =
    !uncompared && (attempt.actors ?? []).some((actor) => itemActors.includes(actor));
  const complete = channelNamed && reactingActorNamed;
  const contradicted = directionChecks.some((check) => check.status === 'contradicted');
  const successful = complete && !contradicted;
  const verdict = uncompared
    ? 'unread'
    : !complete
      ? 'incomplete'
      : contradicted
        ? 'contradicted'
        : 'successful';

  const pendingConcept = conceptOrder ?? item?.conceptOrder ?? null;
  if (pendingConcept !== null && pendingConcept !== undefined) {
    if (!Array.isArray(concepts)) {
      throw new TypeError('reviewExplanation requires concepts when the item carries a concept order');
    }
  } else if (concepts !== undefined && !Array.isArray(concepts)) {
    throw new TypeError('reviewExplanation requires concepts to be an array of concept states');
  }
  const conceptStates = Array.isArray(concepts) ? concepts : [];
  // A successful explanation of an unadmitted concept is pending admission: it
  // demonstrates only once the concept is admitted and queues no retry yet; the
  // run records the pendingAdmission field on the item record (ADV-10/ADV2-4).
  const unadmitted =
    pendingConcept !== null &&
    pendingConcept !== undefined &&
    !isAdmittedConcept(conceptStates, pendingConcept);
  const pendingAdmission = successful && unadmitted;
  const explanationAt = at ?? attempt?.at ?? null;
  if (pendingAdmission && !isTimestamp(explanationAt)) {
    throw new TypeError(
      'pending admission requires a real explanation timestamp: pass at or attempt.at',
    );
  }
  return {
    itemId,
    itemState: uncompared ? (partlyRead ? 'read-unexplained' : 'unread') : 'explained',
    verdict,
    complete,
    successful,
    contradicted,
    credit: successful,
    channelNamed,
    reactingActorNamed,
    systemExplanation: uncompared ? null : (item?.systemExplanation ?? null),
    explanationWithheld: uncompared,
    directionChecks,
    gaps,
    reTeachQueued: verdict === 'incomplete',
    pendingAdmission,
    pendingAdmissionConcept: pendingAdmission ? pendingConcept : null,
    pendingAdmissionAt: pendingAdmission ? explanationAt : null,
  };
}

/**
 * The FR-17 retry schedule: a simpler re-teach, then two days, one week and one
 * month, then natural recurrence only.
 */
function isAdmittedConcept(concepts, conceptOrder) {
  const state = stateByOrder(concepts).get(conceptOrder);
  return state === 'admitted' || state === 'demonstrated';
}

/** The three-step spaced retry schedule shared by FR-17 and FR-20 retries. */
function retrySchedule(conceptOrder, now) {
  return {
    conceptOrder,
    reTeach: { simpler: true },
    steps: RETRY_SPACING.map((spacing, index) => ({
      index: index + 1,
      spacing: spacing.id,
      dueAt: addSpacing(now, spacing),
    })),
    afterLast: { waitForNaturalRecurrence: true, laterScheduledAttempts: 0 },
  };
}

export function retryPlan({ conceptOrder, now, concepts }) {
  assertSpineOrder(conceptOrder);
  if (!Array.isArray(concepts)) {
    throw new TypeError('retryPlan requires concepts to be an array of concept states');
  }
  // A retry after an incomplete explanation exists only for an admitted
  // concept (FR-17, FR-19); an unadmitted concept queues no retry until
  // admitted. A failed prior-knowledge test keeps its retry per FR-20 (see
  // priorKnowledgeTest).
  if (!isAdmittedConcept(concepts, conceptOrder)) {
    return Object.freeze({ conceptOrder, queued: false, reason: 'concept_not_admitted' });
  }
  return Object.freeze({ queued: true, ...retrySchedule(conceptOrder, now) });
}

function isAdmittedState(state) {
  return state === 'admitted' || state === 'demonstrated';
}

function conceptStatesForDueRetries(concepts) {
  const states = new Map();
  for (const concept of concepts) {
    if (concept === null || typeof concept !== 'object') {
      throw new TypeError(
        `dueRetries requires concepts to be an array of concept states; saw ${boundedValue(concept)}`,
      );
    }
    const order = safeOrderNumber(safeRead(concept, 'order'));
    assertSpineOrder(order);
    const state = safeRead(concept, 'state');
    if (!INTRODUCED_STATES.includes(state)) {
      throw new TypeError(
        `dueRetries requires a known concept state for order ${order}; saw ${boundedValue(state)}`,
      );
    }
    states.set(order, state);
  }
  return states;
}

function pendingOrderFromStates(states) {
  for (const entry of SPINE) {
    if (!INTRODUCED_STATES.includes(states.get(entry.order))) return entry.order;
  }
  return null;
}

function resolveRetryConceptOrder(entry, content, index) {
  const rawOrder = safeRead(content, 'conceptOrder') ?? safeRead(entry, 'conceptOrder');
  if (rawOrder !== undefined && rawOrder !== null) {
    assertSpineOrder(rawOrder);
    return rawOrder;
  }
  const rawName = safeRead(content, 'concept') ?? safeRead(entry, 'concept');
  if (typeof rawName === 'string') {
    const normalized = rawName.trim().toLowerCase();
    const found = SPINE.find((spine) => spine.mechanism.toLowerCase() === normalized);
    if (found !== undefined) return found.order;
  }
  throw new TypeError(
    `dueRetries cannot resolve the spine concept of retry entry ${index + 1}: ${boundedValue(rawName)}`,
  );
}

function retryStateOf(entry, content) {
  const state = safeRead(content, 'state') ?? safeRead(entry, 'state') ?? 'queued';
  if (!RETRY_STATES.includes(state)) {
    throw new TypeError(
      `dueRetries requires a retry state of queued, attempted or closed; saw ${boundedValue(state)}`,
    );
  }
  return state;
}

function retryAttemptsCompleted(entry, content, conceptOrder) {
  const raw =
    safeRead(content, 'attemptsCompleted') ?? safeRead(entry, 'attemptsCompleted') ?? 0;
  if (!Number.isInteger(raw) || raw < 0) {
    throw new TypeError(
      `dueRetries requires attemptsCompleted to be a non-negative integer for concept order ${conceptOrder}; saw ${boundedValue(raw)}`,
    );
  }
  return raw;
}

function optionalRetryConceptOrder(entry, content, index) {
  const rawOrder = safeRead(content, 'conceptOrder') ?? safeRead(entry, 'conceptOrder');
  const rawName = safeRead(content, 'concept') ?? safeRead(entry, 'concept');
  const hasOrder = rawOrder !== undefined && rawOrder !== null;
  const hasName = typeof rawName === 'string' && rawName.trim() !== '';
  if (!hasOrder && !hasName) return null;
  return resolveRetryConceptOrder(entry, content, index);
}

function retryScheduleEntries(entry, content, conceptOrder) {
  const raw =
    safeRead(content, 'schedule') ??
    safeRead(content, 'steps') ??
    safeRead(entry, 'schedule') ??
    safeRead(entry, 'steps');
  if (!Array.isArray(raw)) {
    throw new TypeError(
      `dueRetries requires a retry schedule array for concept order ${conceptOrder}`,
    );
  }
  return raw.map((item, position) => {
    if (item === null || typeof item !== 'object') {
      throw new TypeError(
        `dueRetries requires each retry schedule entry to be an object for concept order ${conceptOrder}`,
      );
    }
    const rawDue = safeRead(item, 'due') ?? safeRead(item, 'dueAt');
    if (typeof rawDue !== 'string' || !isTimestamp(rawDue)) {
      throw new TypeError(
        `dueRetries requires each retry schedule entry to carry a valid due timestamp for concept order ${conceptOrder}; saw ${boundedValue(rawDue)}`,
      );
    }
    const dueMs = toMillis(rawDue);
    const rawAttempt = safeRead(item, 'attempt') ?? safeRead(item, 'index');
    const attempt = Number.isInteger(rawAttempt) && rawAttempt >= 1 ? rawAttempt : position + 1;
    const rawSpacing = safeRead(item, 'spacing');
    const spacing = typeof rawSpacing === 'string' ? rawSpacing : null;
    return { dueMs, attempt, spacing, dueAt: toDeclaredOffset(dueMs) };
  });
}

function retryFilterStatement(filtered) {
  if (filtered.length === 0) {
    return 'Due retries are filtered on concept admission and retry closure (FR-17: a retry exists only for an admitted concept; FR-20 prior-knowledge retries are exempt; 9.10: a retry is terminal when its concept is demonstrated or recurs naturally, and a closed retry record closes queued or attempted retries for the concept)';
  }
  const counts = {
    queuedUnadmitted: 0,
    attemptedUnadmitted: 0,
    retryClosed: 0,
    conceptDemonstrated: 0,
  };
  for (const entry of filtered) {
    if (entry.reason === 'retry_closed') counts.retryClosed += 1;
    else if (entry.reason === 'concept_demonstrated') counts.conceptDemonstrated += 1;
    else if (entry.state === 'attempted') counts.attemptedUnadmitted += 1;
    else counts.queuedUnadmitted += 1;
  }
  const clauses = [];
  if (counts.queuedUnadmitted > 0) {
    clauses.push(
      `${counts.queuedUnadmitted} queued retry record(s) for unadmitted concepts are not due (FR-17: a retry exists only for an admitted concept; FR-20 prior-knowledge retries are exempt)`,
    );
  }
  if (counts.attemptedUnadmitted > 0) {
    clauses.push(
      `${counts.attemptedUnadmitted} attempted retry record(s) for unadmitted concepts are not due (FR-17: a retry exists only for an admitted concept; FR-20 prior-knowledge retries are exempt)`,
    );
  }
  if (counts.retryClosed > 0) {
    clauses.push(
      `${counts.retryClosed} stale retry record(s) for concepts with a closed retry record are not due (reason retry_closed: closure reconciles across retry records for the concept)`,
    );
  }
  if (counts.conceptDemonstrated > 0) {
    clauses.push(
      `${counts.conceptDemonstrated} stale retry record(s) for demonstrated concepts are not due (reason concept_demonstrated: 9.10 a retry is terminal when its concept is demonstrated or recurs naturally)`,
    );
  }
  return clauses.join('; ');
}

/**
 * The admission-filtered due-retry computation (FR-17, FR-20, H2). Legacy
 * queued retry records created under an earlier revision for unadmitted
 * concepts remain in the append-only log untouched; they are filtered into
 * `filtered` with reason `concept_not_admitted` and are never due. A
 * prior-knowledge retry (origin `prior_knowledge` or priorKnowledge true) for
 * the pending next concept stays eligible while that concept is unadmitted.
 * Closure reconciles across the supplied retry records by concept: a queued or
 * attempted retry is stale and filtered with reason `retry_closed` when a
 * closed retry record for the same concept exists, or with reason
 * `concept_demonstrated` when the concept state is demonstrated (9.10: a retry
 * is terminal when the concept is demonstrated or recurs naturally).
 * `retry_closed` takes precedence over `concept_demonstrated`, which takes
 * precedence over `concept_not_admitted`. The next uncompleted schedule attempt
 * is due at or before `now`, upcoming after it, and after the last attempt the
 * concept waits for natural recurrence. `filterStatement` states every
 * applicable filter and, when filtered records exist, the count for each
 * reason with the record's queued or attempted state stated accurately.
 */
export function dueRetries({ retries, concepts, now } = {}) {
  if (!Array.isArray(retries)) {
    throw new TypeError(
      `dueRetries requires retries to be an array of retry records; saw ${boundedValue(retries)}`,
    );
  }
  if (!Array.isArray(concepts)) {
    throw new TypeError(
      `dueRetries requires concepts to be an array of concept states; saw ${boundedValue(concepts)}`,
    );
  }
  if (typeof now !== 'string' || !isTimestamp(now)) {
    throw new TypeError(
      `dueRetries requires now to be a valid timestamp; saw ${boundedValue(now)}`,
    );
  }
  const nowMs = toMillis(now, 'now');
  const states = conceptStatesForDueRetries(concepts);
  const pendingOrder = pendingOrderFromStates(states);
  const closedConceptOrders = new Set();

  retries.forEach((entry, index) => {
    if (entry === null || typeof entry !== 'object') {
      throw new TypeError(
        `dueRetries requires retry records; entry ${index + 1} is ${boundedValue(entry)}`,
      );
    }
    const kind = safeRead(entry, 'kind');
    if (kind !== undefined && kind !== null && kind !== 'retry') {
      throw new TypeError(
        `dueRetries requires retry records; entry ${index + 1} has kind ${boundedValue(kind)}`,
      );
    }
    const rawContent = safeRead(entry, 'content');
    const content = rawContent !== null && typeof rawContent === 'object' ? rawContent : entry;
    const state = retryStateOf(entry, content);
    if (state !== 'closed') return;
    const conceptOrder = optionalRetryConceptOrder(entry, content, index);
    if (conceptOrder !== null) closedConceptOrders.add(conceptOrder);
  });

  const due = [];
  const upcoming = [];
  const filtered = [];

  retries.forEach((entry, index) => {
    if (entry === null || typeof entry !== 'object') {
      throw new TypeError(
        `dueRetries requires retry records; entry ${index + 1} is ${boundedValue(entry)}`,
      );
    }
    const kind = safeRead(entry, 'kind');
    if (kind !== undefined && kind !== null && kind !== 'retry') {
      throw new TypeError(
        `dueRetries requires retry records; entry ${index + 1} has kind ${boundedValue(kind)}`,
      );
    }
    const rawContent = safeRead(entry, 'content');
    const content = rawContent !== null && typeof rawContent === 'object' ? rawContent : entry;
    const state = retryStateOf(entry, content);
    if (state === 'closed') return;

    const conceptOrder = resolveRetryConceptOrder(entry, content, index);
    const schedule = retryScheduleEntries(entry, content, conceptOrder);
    const attemptsCompleted = retryAttemptsCompleted(entry, content, conceptOrder);
    const rawId = safeRead(entry, 'id');
    const id = typeof rawId === 'string' ? rawId : null;
    const concept = SPINE[conceptOrder - 1].mechanism;
    const filter = (reason) => {
      filtered.push(Object.freeze({ id, conceptOrder, concept, state, reason }));
    };
    if (closedConceptOrders.has(conceptOrder)) {
      filter('retry_closed');
      return;
    }
    if (states.get(conceptOrder) === 'demonstrated') {
      filter('concept_demonstrated');
      return;
    }
    const admitted = isAdmittedState(states.get(conceptOrder));
    const priorKnowledge =
      safeRead(content, 'origin') === 'prior_knowledge' ||
      safeRead(content, 'priorKnowledge') === true;
    if (!admitted && !(priorKnowledge && conceptOrder === pendingOrder)) {
      filter('concept_not_admitted');
      return;
    }

    if (attemptsCompleted >= schedule.length) return;
    const next = schedule[attemptsCompleted];
    const target = next.dueMs <= nowMs ? due : upcoming;
    target.push(
      Object.freeze({
        id,
        conceptOrder,
        concept,
        state,
        attempt: next.attempt,
        spacing: next.spacing,
        dueAt: next.dueAt,
      }),
    );
  });

  return Object.freeze({
    due: Object.freeze(due),
    upcoming: Object.freeze(upcoming),
    filtered: Object.freeze(filtered),
    filterStatement: retryFilterStatement(filtered),
  });
}

/**
 * Admit a spine concept (FR-18). A normal admission needs every 9.9
 * prerequisite demonstrated; an urgent event admits at once with the skipped
 * prerequisites recorded pending and the week's allowance consumed.
 */
export function admitConcept({
  order,
  concepts,
  source = 'normal',
  event = null,
  weekAdmissions = [],
  diagnosticPending = false,
}) {
  assertSpineOrder(order);
  if (diagnosticPending) {
    return { ...baseAdmission(), reason: 'diagnostic_required' };
  }

  const existing = conceptFor(concepts, order);
  if (existing !== null && INTRODUCED_STATES.includes(existing.state)) {
    return {
      ...baseAdmission(),
      admitted: true,
      alreadyIntroduced: true,
      concept: { ...existing },
    };
  }

  const entry = SPINE[order - 1];
  const prerequisites = entry === undefined ? [] : entry.prerequisites;
  const states = stateByOrder(concepts);
  const pendingPrerequisites = prerequisites.filter(
    (prerequisite) => states.get(prerequisite) !== 'demonstrated',
  );

  const urgent =
    source === 'urgent' && event !== null && URGENT_EVENT_KINDS.includes(event.kind);
  const allowanceExempt = source === 'diagnostic' || source === 'prior_knowledge';

  if (!urgent && pendingPrerequisites.length > 0) {
    return {
      ...baseAdmission(),
      reason: 'prerequisites_not_demonstrated',
      pendingPrerequisites,
    };
  }
  if (!allowanceExempt && hasWeeklyAdmission(weekAdmissions)) {
    return {
      ...baseAdmission(),
      reason: 'weekly_allowance_exhausted',
      skippedPrerequisites: urgent ? pendingPrerequisites : [],
      pendingPrerequisites: urgent ? pendingPrerequisites : [],
    };
  }

  return {
    admitted: true,
    consumedAllowance: !allowanceExempt,
    alreadyIntroduced: false,
    concept: { order, state: 'admitted' },
    skippedPrerequisites: urgent ? pendingPrerequisites : [],
    pendingPrerequisites: urgent ? pendingPrerequisites : [],
  };
}

/**
 * Attach an introduced concept to an item (FR-18). An item carries at most one
 * primary spine concept; no concept is attached before a required re-placement.
 */
export function attachConcept({ item, order, concepts, diagnosticPending = false }) {
  assertSpineOrder(order);
  if (diagnosticPending) {
    return { attached: false, reason: 'diagnostic_required' };
  }
  const existing = conceptFor(concepts, order);
  if (existing === null || !INTRODUCED_STATES.includes(existing.state)) {
    return { attached: false, reason: 'concept_not_introduced' };
  }
  const current = item?.primaryConcept;
  if (current !== undefined && current !== null && current !== order) {
    return { attached: false, reason: 'one_primary_concept_per_item' };
  }
  return {
    attached: true,
    item: { ...(item ?? {}), primaryConcept: order },
    concept: { ...existing },
  };
}

/**
 * A pass indicator is a real pass only when it says so: the boolean `true`, or
 * a test result whose `demonstrated`/`passed` flag is true. A false boolean, a
 * failed result (`{demonstrated:false}` / `{passed:false}`), null or undefined
 * is not a pass (FR-19, FR-20).
 */
function isDemonstrationPass(value) {
  if (value === true) return true;
  if (value === null || value === undefined || typeof value !== 'object') return false;
  return value.demonstrated === true || value.passed === true;
}

/**
 * Demonstration (FR-19): two successful explanations on separate Shanghai
 * calendar days, a prior-knowledge pass, or a first-run diagnostic pass. Only
 * the two-explanation route gates the next concept at the re-check.
 */
export function assessDemonstration({
  conceptOrder,
  explanations = [],
  corrections = [],
  priorKnowledgePass = null,
  diagnosticPass = null,
  concepts,
}) {
  assertSpineOrder(conceptOrder);
  if (!Array.isArray(concepts)) {
    throw new TypeError('assessDemonstration requires concepts to be an array of concept states');
  }
  const successes = explanations.filter((explanation) => explanation.verdict === 'successful');
  const successCount = successes.length;
  const days = new Set(successes.map((explanation) => declaredDay(explanation.at)));
  const distinctDays = days.size >= 2;
  const admitted = isAdmittedConcept(concepts, conceptOrder);

  // Prior-knowledge and diagnostic passes still demonstrate directly.
  let passRoute = null;
  if (isDemonstrationPass(priorKnowledgePass)) passRoute = 'prior_knowledge';
  else if (isDemonstrationPass(diagnosticPass)) passRoute = 'diagnostic';

  if (passRoute !== null) {
    return Object.freeze({
      conceptOrder,
      demonstrated: true,
      route: passRoute,
      successCount,
      distinctDays,
      progress: true,
      pendingAdmission: false,
      reCheck: {
        at: 'next_quarterly_review',
        count: 1,
        gatesNextConcept: false,
      },
    });
  }

  // A successful explanation of an unadmitted concept is recorded as pending
  // admission; it demonstrates only once the concept is admitted (FR-17/FR-19,
  // glossary Pending admission).
  if (!admitted) {
    return Object.freeze({
      conceptOrder,
      demonstrated: false,
      route: null,
      successCount,
      distinctDays,
      progress: successCount > 0 || corrections.length > 0,
      pendingAdmission: successCount > 0,
      reCheck: null,
    });
  }

  const route = successCount >= 2 && distinctDays ? 'two_explanations' : null;
  const demonstrated = route !== null;

  return Object.freeze({
    conceptOrder,
    demonstrated,
    route,
    successCount,
    distinctDays,
    progress: demonstrated || successCount > 0 || corrections.length > 0,
    pendingAdmission: false,
    reCheck: demonstrated
      ? {
          at: 'next_quarterly_review',
          count: 1,
          gatesNextConcept: route === 'two_explanations',
        }
      : null,
  });
}

/**
 * The quarterly re-check (FR-19). A failed re-check reopens the concept and
 * schedules the FR-17 retry without revoking demonstrated dependants.
 */
export function quarterlyRecheck({ conceptOrder, route, passed, at, concepts }) {
  assertSpineOrder(conceptOrder);
  if (!Array.isArray(concepts)) {
    throw new TypeError('quarterlyRecheck requires concepts to be an array of concept states');
  }
  if (!isAdmittedConcept(concepts, conceptOrder)) {
    return Object.freeze({
      conceptOrder,
      rechecked: false,
      reason: 'concept_not_admitted',
      retry: null,
    });
  }
  const gatesNextConcept = route === 'two_explanations';
  const demonstratedDependants = concepts
    .filter(
      (concept) =>
        concept.order !== conceptOrder &&
        concept.state === 'demonstrated' &&
        prerequisiteClosure(concept.order).has(conceptOrder),
    )
    .map((concept) => concept.order)
    .sort(compareOrders);

  return {
    conceptOrder,
    route,
    checks: 1,
    passed,
    reopened: !passed,
    conceptState: passed ? 'demonstrated' : 'admitted',
    retry: passed ? null : retryPlan({ conceptOrder, now: at, concepts }),
    gatesNextConcept,
    nextConceptUnlocked: passed || !gatesNextConcept,
    dependantsRevoked: false,
    demonstratedDependants,
  };
}

/** Whether a short written diagnostic is offered (FR-20). */
export function diagnosticRequirement({ lastRunAt = null, now }) {
  const mechanisms = DIAGNOSTIC_MECHANISMS;
  if (lastRunAt === null || lastRunAt === undefined) {
    return { required: true, reason: 'first_run', mechanisms };
  }
  const absence = toMillis(now, 'now') - toMillis(lastRunAt, 'lastRunAt');
  if (absence > THIRTY_DAYS_MS) {
    return { required: true, reason: 'absence_over_30_days', mechanisms };
  }
  return { required: false, reason: null, mechanisms };
}

/** One diagnostic concept stops at two correct answers or one wrong answer. */
export function diagnosticStep({ mechanism, answers = [] }) {
  let correct = 0;
  let wrong = 0;
  let answered = 0;
  let stop = false;
  let reason = null;

  for (const answer of answers) {
    answered += 1;
    if (answer) correct += 1;
    else wrong += 1;
    if (correct >= 2) {
      stop = true;
      reason = 'two_correct';
      break;
    }
    if (wrong >= 1) {
      stop = true;
      reason = 'one_wrong';
      break;
    }
  }

  return { mechanism, answered, correct, wrong, stop, reason };
}

/**
 * Re-placement (FR-20): the first six mechanisms only, admitting no concepts and
 * reopening no prior retries; previously demonstrated concepts stay so.
 */
export function diagnosticPlacement({ outcomes = [], priorConcepts = [] }) {
  const demonstrated = new Set();
  for (const outcome of outcomes) {
    const order = safeOrderNumber(outcome?.order);
    const correct = safeOrderNumber(outcome?.correct);
    if (
      order !== null &&
      DIAGNOSTIC_MECHANISMS.includes(order) &&
      correct !== null &&
      correct >= 2
    ) {
      demonstrated.add(order);
    }
  }
  for (const concept of priorConcepts) {
    const order = safeOrderNumber(concept?.order);
    if (
      concept !== null &&
      typeof concept === 'object' &&
      concept.state === 'demonstrated' &&
      order !== null &&
      DIAGNOSTIC_MECHANISMS.includes(order)
    ) {
      demonstrated.add(order);
    }
  }

  let placement = 7;
  for (const mechanism of DIAGNOSTIC_MECHANISMS) {
    if (!demonstrated.has(mechanism)) {
      placement = mechanism;
      break;
    }
  }

  return {
    placement,
    demonstrated: [...demonstrated].sort(compareOrders),
    admitted: [],
    revoked: [],
    retriesReopened: [],
  };
}

/**
 * A prior-knowledge claim (FR-20): only the next concept, graded against its 9.9
 * statement, tested once; a pass demonstrates, a failure schedules the retry.
 */
export function priorKnowledgeTest({ claimedOrder, nextOrder, attempts = 0, passed, now }) {
  assertSpineOrder(claimedOrder);
  assertSpineOrder(nextOrder);
  const entry = SPINE[nextOrder - 1];
  const gradedAgainst = entry === undefined ? null : entry.statement;

  if (claimedOrder !== nextOrder) {
    return {
      accepted: false,
      reason: 'not_next_concept',
      demonstrated: false,
      testCount: attempts,
      gradedAgainst,
      retry: null,
    };
  }
  if (attempts > 0) {
    return {
      accepted: false,
      reason: 'already_tested',
      demonstrated: false,
      testCount: attempts,
      gradedAgainst,
      retry: null,
    };
  }

  return {
    accepted: true,
    reason: null,
    demonstrated: passed === true,
    testCount: attempts + 1,
    gradedAgainst,
    // FR-20: a failed prior-knowledge test still schedules its three-step
    // retry (the pending next concept), independent of the FR-17 admission
    // guard that applies to the incomplete-explanation retry queue. The
    // returned retry carries the prior_knowledge origin so a retry record
    // written from this builder stays eligible through dueRetries.
    retry:
      passed === true
        ? null
        : Object.freeze({ origin: 'prior_knowledge', ...retrySchedule(claimedOrder, now) }),
  };
}

/**
 * Deferral (FR-35). A prerequisite of the pending concept cannot be deferred;
 * a deferral is not a demonstration and is re-offered monthly with its reason.
 */
export function deferConcept({ order, concepts, reason }) {
  assertSpineOrder(order);
  const trimmed = typeof reason === 'string' ? reason.trim() : '';
  if (trimmed === '') {
    return { deferred: false, reason: 'reason_required' };
  }

  const pendingOrder = pendingConceptOrder(concepts);
  if (pendingOrder !== null && prerequisiteClosure(pendingOrder).has(order)) {
    return {
      deferred: false,
      reason: 'prerequisite_of_pending_concept',
      pendingOrder,
    };
  }

  const existing = conceptFor(concepts, order) ?? { order, state: 'admitted' };
  const reOffer = { cadence: 'monthly', reason };
  return {
    deferred: true,
    concept: {
      ...existing,
      order,
      state: 'deferred',
      reason,
      demonstrated: false,
      reOffer,
    },
    deprioritised: true,
    reOffer,
  };
}

/**
 * Suspend the deferral of a prerequisite when a dependent concept becomes
 * pending, re-offering it at the next run (FR-35).
 */
export function reconcileDeferrals({ concepts }) {
  const list = concepts ?? [];
  for (const concept of list) {
    if (concept !== null && typeof concept === 'object' && concept.order !== undefined) {
      assertSpineOrder(concept.order);
    }
  }
  const pendingOrder = pendingConceptOrder(list);
  const suspended = [];
  if (pendingOrder === null) {
    return { suspended, concepts: list.map((concept) => ({ ...concept })) };
  }

  const dependencies = prerequisiteClosure(pendingOrder);
  const reconciled = list.map((concept) => {
    if (concept.state === 'deferred' && dependencies.has(concept.order)) {
      suspended.push({
        conceptOrder: concept.order,
        reason: concept.reason ?? null,
        reOffer: 'next_run',
      });
      return {
        ...concept,
        state: 'admitted',
        deferralSuspended: true,
        reOffer: 'next_run',
      };
    }
    return { ...concept };
  });

  return { suspended, concepts: reconciled };
}
