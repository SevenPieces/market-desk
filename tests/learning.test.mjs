/**
 * inc3 / T-14 (R-029, R-038, R-039, R-040, R-041, R-042, R-057) — durable
 * behavioural contract for `scripts/lib/learning.mjs`, the learning loop of
 * design FR-16 to FR-20 and FR-35.
 *
 * The module is a set of pure functions over plain records. It reads no clock,
 * writes no file and holds no mutable state; every time is an ISO 8601 instant
 * in the one declared time zone, Asia/Shanghai (+08:00). A missing module fails
 * at import (RED) until T-14 implements it.
 *
 * CONTRACT (named exports, plain functions/objects, no classes)
 *
 *   DIAGNOSTIC_MECHANISMS : frozen number[6] = [1, 2, 3, 4, 5, 6], the first six
 *                           mechanisms the adaptive diagnostic covers.
 *   URGENT_EVENT_KINDS    : frozen string[3] = ['high_impact_release',
 *                           'policy_surprise', 'large_move'].
 *
 *   reviewExplanation({ item, attempt, read = false }) -> verdict object
 *   (FR-16, 9.7).
 *     item    : { id, channel, actors: string[], period: { start, end },
 *                 chain: { id, measure }[], moves: { measure, direction,
 *                 start, end }[], systemExplanation, primaryConcept? }
 *               `direction` is 'up' or 'down'; a move is in the item's period
 *               when its start/end lie within item.period.
 *     attempt : null, or { text, channel, actors: string[],
 *                 links: { id, direction: 'up'|'down'|null }[],
 *                 abandoned?: boolean }.
 *     read    : boolean, default false; true when the reader read the item but
 *               wrote no explanation (only meaningful when attempt is null).
 *     returns : {
 *       itemId,
 *       itemState: 'unread' | 'read-unexplained' | 'explained',
 *       verdict: 'unread' | 'incomplete' | 'contradicted' | 'successful',
 *       complete: boolean,       // channel named and >= 1 reacting actor named
 *       successful: boolean,     // complete and no recorded move contradicts
 *       contradicted: boolean,   // a stated direction contradicts a recorded move
 *       credit: boolean,         // true only for successful (counts to demonstration)
 *       channelNamed: boolean,   // attempt.channel matches item.channel
 *       reactingActorNamed: boolean, // attempt names an actor from item.actors
 *       systemExplanation: string | null, // revealed only after a completed attempt
 *       explanationWithheld: boolean,     // true when no explanation was completed
 *                                         // (no attempt, or an abandoned attempt)
 *       directionChecks: { linkId, measure, statedDirection, recordedDirection,
 *                          status: 'consistent'|'contradicted'|'missing'|'unchecked' }[],
 *       gaps: { kind: 'explanation_gap', itemId, linkId: string|null,
 *               quote: string|null, missing: 'link'|'unattempted'|'unexplained' }[],
 *       reTeachQueued: boolean   // true exactly when verdict is 'incomplete'
 *     }
 *     A missing link is a gap whose quote is attempt.text verbatim. An
 *     unattempted item is unread, its systemExplanation is null and withheld,
 *     and it carries one gap with missing: 'unattempted'. Directions are
 *     checked only against the item's own chain and period.
 *
 *     Partly read (9.7): with attempt null and read true, the item is recorded
 *     itemState 'read-unexplained' instead of 'unread'. Its explanation is still
 *     withheld, no comparison is made (verdict 'unread', complete, successful,
 *     contradicted and channelNamed all false, credit false, reTeachQueued
 *     false), and it carries one gap with missing: 'unexplained', linkId null
 *     and quote null. An attempt flagged abandoned: true is recorded the same
 *     way — itemState 'read-unexplained', explanation withheld, no comparison,
 *     verdict 'unread', credit false, reTeachQueued false — and carries one gap
 *     with missing: 'unexplained' whose quote is attempt.text. Both cases are
 *     gaps in the weekly account; an item not read at all stays 'unread' with
 *     missing: 'unattempted'.
 *
 *   retryPlan({ conceptOrder, now }) -> {
 *     conceptOrder,
 *     reTeach: { simpler: true },
 *     steps: [ { index: 1, spacing: 'two_days', dueAt },
 *              { index: 2, spacing: 'one_week', dueAt },
 *              { index: 3, spacing: 'one_month', dueAt } ],
 *     afterLast: { waitForNaturalRecurrence: true, laterScheduledAttempts: 0 }
 *   }
 *     `dueAt` is an ISO 8601 instant with the same wall clock as `now` plus the
 *     spacing; there is no fourth scheduled attempt.
 *
 *   dueRetries({ retries, concepts, now }) -> frozen {
 *     due: { id, conceptOrder, concept, state, attempt, spacing, dueAt }[],
 *     upcoming: same[],
 *     filtered: { id, conceptOrder, concept, state,
 *                 reason: 'concept_not_admitted'|'retry_closed'|
 *                         'concept_demonstrated' }[],
 *     filterStatement
 *   }
 *     retries are retry records or entries of shape { kind: 'retry',
 *     content: { state, conceptOrder, concept, schedule, ... } }; state is
 *     read from content.state ?? entry.state, closed retries are ignored and
 *     the concept order resolves from conceptOrder or the concept name in the
 *     spine. A queued or attempted retry is stale and filtered with reason
 *     'retry_closed' when a closed retry record for the same concept exists in
 *     the supplied retries, or with reason 'concept_demonstrated' when the
 *     concept state is demonstrated (9.10); retries for unadmitted concepts
 *     are filtered with reason 'concept_not_admitted' (FR-17), except a
 *     prior-knowledge retry (origin 'prior_knowledge' or priorKnowledge true)
 *     for the pending next concept (FR-20). Using attemptsCompleted (default
 *     0), the next uncompleted schedule attempt is due at or before now,
 *     upcoming after now, and after the last attempt it waits for natural
 *     recurrence. filterStatement states every applicable filter and, when
 *     filtered is non-empty, the count for each reason with the queued or
 *     attempted state stated accurately. Legacy records are not edited, closed
 *     or rewritten.
 *
 *   Concepts are plain { order: number, state: 'admitted'|'demonstrated'|
 *   'deferred', reason?: string } entries. A concept not listed is not
 *   introduced. The pending concept is the lowest spine order that is not
 *   introduced (not admitted, demonstrated or deferred).
 *
 *   admitConcept({ order, concepts, source = 'normal', event = null,
 *                  weekAdmissions = [], diagnosticPending = false }) -> {
 *     admitted, reason?, concept?, alreadyIntroduced, consumedAllowance,
 *     skippedPrerequisites, pendingPrerequisites
 *   }
 *     source is 'normal' | 'urgent' | 'diagnostic' | 'prior_knowledge'.
 *     event is { kind: 'high_impact_release'|'policy_surprise'|'large_move' }.
 *     A normal admission needs every 9.9 prerequisite demonstrated; otherwise
 *     reason 'prerequisites_not_demonstrated' and pendingPrerequisites lists
 *     them. An urgent event admits immediately, lists the undemonstrated
 *     prerequisites as skippedPrerequisites and pendingPrerequisites, and
 *     consumes the week's allowance. Normal and urgent admissions are limited
 *     to one per week; a weekAdmissions entry with source normal or urgent
 *     exhausts it (reason 'weekly_allowance_exhausted'). Diagnostic and
 *     prior-knowledge admissions never consume the allowance. diagnosticPending
 *     refuses any admission with reason 'diagnostic_required'. An already
 *     introduced concept is returned with alreadyIntroduced: true and consumes
 *     nothing.
 *
 *   attachConcept({ item, order, concepts, diagnosticPending = false }) -> {
 *     attached, reason?, item?, concept?
 *   }
 *     An already introduced concept may attach to any item at any time. A
 *     concept that is not introduced is refused ('concept_not_introduced'); an
 *     item carries at most one primary spine concept, so attaching a different
 *     concept to an item that already has one is refused
 *     ('one_primary_concept_per_item'); diagnosticPending refuses with
 *     'diagnostic_required'.
 *
 *   assessDemonstration({ conceptOrder, explanations = [], corrections = [],
 *                         priorKnowledgePass = null, diagnosticPass = null }) -> {
 *     conceptOrder, demonstrated, route: 'two_explanations'|'prior_knowledge'|
 *     'diagnostic'|null, successCount, distinctDays, progress,
 *     reCheck: null | { at: 'next_quarterly_review', count: 1,
 *                       gatesNextConcept: boolean }
 *   }
 *     explanations are { at, verdict }; only verdict 'successful' counts.
 *     Two successes on separate calendar days demonstrate by
 *     'two_explanations'; a priorKnowledgePass or diagnosticPass demonstrates
 *     by that route only when it is a true pass (boolean true, `{ passed: true
 *     }`, `{ demonstrated: true }`, or an FR-19 priorKnowledgeTest pass
 *     object); a false or failed pass demonstrates nothing and has no route
 *     (H-4). A correction is progress but never demonstrates. Only the
 *     two-explanation route gates the next concept at the re-check.
 *
 *   quarterlyRecheck({ conceptOrder, route, passed, at, concepts = [] }) -> {
 *     conceptOrder, route, checks: 1, passed, reopened,
 *     conceptState: 'demonstrated'|'admitted',
 *     retry: null | retryPlan-shaped object,
 *     gatesNextConcept, nextConceptUnlocked, dependantsRevoked: false,
 *     demonstratedDependants: number[]
 *   }
 *     Every demonstrated concept is re-checked exactly once at the next
 *     quarterly review. A failed re-check reopens the concept and schedules the
 *     FR-17 retry; demonstrated dependants are not revoked. The check gates the
 *     next concept only for the two-explanation route.
 *
 *   diagnosticRequirement({ lastRunAt = null, now }) -> {
 *     required, reason: 'first_run'|'absence_over_30_days'|null, mechanisms
 *   }
 *     Required on the first run and after more than thirty days' absence; not
 *     required at exactly thirty days.
 *
 *   diagnosticStep({ mechanism, answers = [] }) -> {
 *     mechanism, answered, correct, wrong, stop,
 *     reason: 'two_correct'|'one_wrong'|null
 *   }
 *     answers is a boolean[] in order. A tested concept stops at two correct
 *     answers or one wrong answer.
 *
 *   diagnosticPlacement({ outcomes = [], priorConcepts = [] }) -> {
 *     placement, demonstrated: number[], admitted: [], revoked: [],
 *     retriesReopened: []
 *   }
 *     outcomes are { order, correct, wrong }; a concept passed when correct >= 2.
 *     The diagnostic covers the first six mechanisms, re-places without
 *     admitting concepts, keeps previously demonstrated concepts demonstrated
 *     and reopens no retry. placement is the first order not demonstrated, or 7
 *     when all six are demonstrated.
 *
 *   priorKnowledgeTest({ claimedOrder, nextOrder, attempts = 0, passed, now }) -> {
 *     accepted, reason: 'not_next_concept'|'already_tested'|null,
 *     demonstrated, testCount, gradedAgainst, retry
 *   }
 *     A prior-knowledge claim may concern only the next concept, is graded
 *     against that concept's 9.9 statement and is tested once. A pass
 *     demonstrates with no further explanations; a failure schedules the FR-17
 *     retry (tagged frozen origin 'prior_knowledge' so a retry record written
 *     from it stays eligible through dueRetries per FR-20) and does not
 *     demonstrate.
 *
 *   deferConcept({ order, concepts, reason }) -> {
 *     deferred, reason?, concept?, deprioritised?, reOffer?
 *   }
 *     A deferral records a non-empty reason, deprioritises the concept, does
 *     not demonstrate it and re-offers it at the next monthly cadence with the
 *     reason. A reason is required ('reason_required'). A prerequisite of the
 *     pending concept cannot be deferred
 *     ('prerequisite_of_pending_concept', with pendingOrder).
 *
 *   reconcileDeferrals({ concepts }) -> { suspended, concepts }
 *     When a dependent concept is pending, a deferred prerequisite's deferral is
 *     suspended and the prerequisite is re-offered at the next run; the updated
 *     concept returns to state 'admitted' with deferralSuspended: true and
 *     reOffer: 'next_run'. suspended entries are
 *     { conceptOrder, reason, reOffer: 'next_run' }.
 *
 * A missing module fails at import (RED); these assertions are not to be
 * weakened.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import * as LEARNING from '../scripts/lib/learning.mjs';
import { SPINE } from '../scripts/lib/parameters.mjs';

const DAY = '2026-12-08';
const NEXT_DAY = '2026-12-09';

const BASE_ITEM = {
  id: 'item-1',
  channel: 'credit',
  actors: ['banks', 'corporate borrowers'],
  period: {
    start: `${DAY}T00:00:00+08:00`,
    end: `${DAY}T23:59:59+08:00`,
  },
  chain: [
    { id: 'l1', measure: 'US 10-year yield' },
    { id: 'l2', measure: 'S&P 500' },
  ],
  moves: [
    {
      measure: 'US 10-year yield',
      direction: 'up',
      start: `${DAY}T09:00:00+08:00`,
      end: `${DAY}T15:00:00+08:00`,
    },
    {
      measure: 'S&P 500',
      direction: 'down',
      start: `${DAY}T09:00:00+08:00`,
      end: `${DAY}T15:00:00+08:00`,
    },
  ],
  systemExplanation:
    'Tighter policy raised the risk-free rate, lifting yields and weighing on credit-sensitive equities.',
};

const BASE_ATTEMPT = {
  text: 'Policy tightening raised the risk-free rate, so yields rose and credit-sensitive equities fell.',
  channel: 'credit',
  actors: ['banks'],
  links: [
    { id: 'l1', direction: 'up' },
    { id: 'l2', direction: 'down' },
  ],
};

function item(overrides = {}) {
  return { ...BASE_ITEM, ...overrides };
}

function attempt(overrides = {}) {
  return { ...BASE_ATTEMPT, ...overrides };
}

function checksByLink(result) {
  return Object.fromEntries(result.directionChecks.map((check) => [check.linkId, check]));
}

function allDemonstrated(upTo) {
  return Array.from({ length: upTo }, (_, index) => ({
    order: index + 1,
    state: 'demonstrated',
  }));
}

const NOW = '2026-12-01T09:00:00+08:00';

test('an unattempted item is unread, withholds the explanation and records a weekly gap', () => {
  const result = LEARNING.reviewExplanation({ item: item(), attempt: null });

  assert.equal(result.itemId, 'item-1');
  assert.equal(result.itemState, 'unread');
  assert.equal(result.verdict, 'unread');
  assert.equal(result.complete, false);
  assert.equal(result.successful, false);
  assert.equal(result.credit, false);
  assert.equal(result.systemExplanation, null);
  assert.equal(result.explanationWithheld, true);
  assert.equal(result.reTeachQueued, false);
  assert.equal(result.gaps.length, 1);
  assert.equal(result.gaps[0].kind, 'explanation_gap');
  assert.equal(result.gaps[0].missing, 'unattempted');
  assert.equal(result.gaps[0].linkId, null);
  assert.equal(result.gaps[0].quote, null);
});

test('a successful explanation names the channel and a reacting actor and is price-consistent', () => {
  const result = LEARNING.reviewExplanation({ item: item(), attempt: attempt() });

  assert.equal(result.itemState, 'explained');
  assert.equal(result.verdict, 'successful');
  assert.equal(result.complete, true, 'a successful explanation is also complete');
  assert.equal(result.successful, true);
  assert.equal(result.contradicted, false);
  assert.equal(result.credit, true, 'only a successful explanation earns credit');
  assert.equal(result.channelNamed, true);
  assert.equal(result.reactingActorNamed, true);
  assert.equal(result.systemExplanation, BASE_ITEM.systemExplanation);
  assert.equal(result.explanationWithheld, false);
  assert.deepEqual(result.directionChecks.map((check) => check.status), [
    'consistent',
    'consistent',
  ]);
  assert.deepEqual(result.gaps, []);
});

test('a missing channel makes the explanation incomplete and queues a simpler re-teach', () => {
  const result = LEARNING.reviewExplanation({ item: item(), attempt: attempt({ channel: null }) });

  assert.equal(result.channelNamed, false);
  assert.equal(result.complete, false);
  assert.equal(result.successful, false);
  assert.equal(result.verdict, 'incomplete');
  assert.equal(result.credit, false);
  assert.equal(result.reTeachQueued, true);
  assert.equal(result.explanationWithheld, false, 'the system explanation is revealed after the attempt');
});

test('a missing reacting actor makes the explanation incomplete', () => {
  const result = LEARNING.reviewExplanation({ item: item(), attempt: attempt({ actors: [] }) });

  assert.equal(result.reactingActorNamed, false);
  assert.equal(result.complete, false);
  assert.equal(result.verdict, 'incomplete');
  assert.equal(result.reTeachQueued, true);
});

test('an actor that is not reacting does not satisfy the actor requirement', () => {
  const result = LEARNING.reviewExplanation({
    item: item(),
    attempt: attempt({ actors: ['households'] }),
  });

  assert.equal(result.reactingActorNamed, false);
  assert.equal(result.complete, false);
  assert.equal(result.verdict, 'incomplete');
});

test('a missing direction is recorded but does not make the explanation incomplete', () => {
  const result = LEARNING.reviewExplanation({
    item: item(),
    attempt: attempt({
      links: [
        { id: 'l1', direction: null },
        { id: 'l2', direction: 'down' },
      ],
    }),
  });

  assert.equal(result.complete, true);
  assert.equal(result.contradicted, false);
  const checks = checksByLink(result);
  assert.equal(checks.l1.status, 'missing');
  assert.equal(checks.l1.statedDirection, null);
  assert.equal(checks.l1.recordedDirection, 'up');
  assert.equal(checks.l2.status, 'consistent');
});

test('a complete but price-inconsistent explanation is recorded contradicted and earns no credit', () => {
  const result = LEARNING.reviewExplanation({
    item: item(),
    attempt: attempt({
      links: [
        { id: 'l1', direction: 'down' },
        { id: 'l2', direction: 'down' },
      ],
    }),
  });

  assert.equal(result.complete, true);
  assert.equal(result.verdict, 'contradicted');
  assert.equal(result.contradicted, true);
  assert.equal(result.successful, false);
  assert.equal(result.credit, false);
  assert.equal(result.reTeachQueued, false, 'only an incomplete explanation re-teaches');
  const checks = checksByLink(result);
  assert.equal(checks.l1.status, 'contradicted');
  assert.equal(checks.l1.statedDirection, 'down');
  assert.equal(checks.l1.recordedDirection, 'up');
});

test("a missing link is recorded as an explanation gap quoting the reader's words", () => {
  const missing = attempt({ links: [{ id: 'l1', direction: 'up' }] });
  const result = LEARNING.reviewExplanation({ item: item(), attempt: missing });

  assert.equal(result.complete, true, 'complete needs the channel and a reacting actor, not every link');
  assert.equal(result.gaps.length, 1);
  assert.equal(result.gaps[0].kind, 'explanation_gap');
  assert.equal(result.gaps[0].linkId, 'l2');
  assert.equal(result.gaps[0].missing, 'link');
  assert.equal(result.gaps[0].quote, missing.text, "the gap quotes the reader's words verbatim");
});

test("price consistency ignores recorded moves outside the item's period", () => {
  const outOfPeriod = {
    measure: 'S&P 500',
    direction: 'up',
    start: '2026-12-07T09:00:00+08:00',
    end: '2026-12-07T15:00:00+08:00',
  };
  const result = LEARNING.reviewExplanation({
    item: item({ moves: [...BASE_ITEM.moves, outOfPeriod] }),
    attempt: attempt(),
  });

  assert.equal(result.contradicted, false);
  assert.equal(result.successful, true);
  assert.equal(result.credit, true);
});

test("the direction check is made only against the item's own chain", () => {
  const result = LEARNING.reviewExplanation({
    item: item(),
    attempt: attempt({
      links: [
        { id: 'l1', direction: 'up' },
        { id: 'l2', direction: 'down' },
        { id: 'l9', direction: 'up' },
      ],
    }),
  });

  assert.equal(result.directionChecks.length, 2);
  assert.equal(checksByLink(result).l9, undefined);
  assert.equal(result.contradicted, false);
});

test('an item read but not explained is recorded read-unexplained as a gap', () => {
  const result = LEARNING.reviewExplanation({ item: item(), attempt: null, read: true });

  assert.equal(result.itemId, 'item-1');
  assert.equal(result.itemState, 'read-unexplained');
  assert.equal(result.verdict, 'unread', 'no explanation was compared');
  assert.equal(result.complete, false);
  assert.equal(result.successful, false);
  assert.equal(result.contradicted, false);
  assert.equal(result.credit, false);
  assert.equal(result.channelNamed, false);
  assert.equal(result.reactingActorNamed, false);
  assert.equal(result.systemExplanation, null);
  assert.equal(result.explanationWithheld, true);
  assert.equal(result.reTeachQueued, false, 'a partly-read item is a gap, not an incomplete explanation');
  assert.equal(result.gaps.length, 1);
  assert.equal(result.gaps[0].kind, 'explanation_gap');
  assert.equal(result.gaps[0].itemId, 'item-1');
  assert.equal(result.gaps[0].linkId, null);
  assert.equal(result.gaps[0].quote, null);
  assert.equal(result.gaps[0].missing, 'unexplained');

  const unattempted = LEARNING.reviewExplanation({ item: item(), attempt: null });
  assert.equal(unattempted.itemState, 'unread', 'reading the item is what distinguishes the two states');
  assert.equal(unattempted.gaps[0].missing, 'unattempted');
});

test('an abandoned explanation attempt is recorded read-unexplained with a gap quoting the partial words', () => {
  const partial = attempt({
    text: 'Tighter policy raised the risk-free rate, so',
    links: [],
    abandoned: true,
  });
  const result = LEARNING.reviewExplanation({ item: item(), attempt: partial });

  assert.equal(result.itemState, 'read-unexplained');
  assert.equal(result.verdict, 'unread', 'an abandoned attempt is not a compared explanation');
  assert.equal(result.complete, false);
  assert.equal(result.successful, false);
  assert.equal(result.credit, false);
  assert.equal(result.systemExplanation, null);
  assert.equal(result.explanationWithheld, true, 'the system explanation is not revealed to an abandoned attempt');
  assert.equal(result.reTeachQueued, false);
  assert.equal(result.gaps.length, 1);
  assert.equal(result.gaps[0].kind, 'explanation_gap');
  assert.equal(result.gaps[0].itemId, 'item-1');
  assert.equal(result.gaps[0].linkId, null);
  assert.equal(result.gaps[0].missing, 'unexplained');
  assert.equal(result.gaps[0].quote, partial.text, "the gap quotes the reader's partial words");
});

test('both read-unexplained cases count as gaps and earn no credit', () => {
  const partlyRead = LEARNING.reviewExplanation({
    item: item({ id: 'item-read' }),
    attempt: null,
    read: true,
  });
  const abandoned = LEARNING.reviewExplanation({
    item: item({ id: 'item-abandoned' }),
    attempt: attempt({ text: 'Policy tightening raised', links: [], abandoned: true }),
  });

  assert.equal(partlyRead.itemState, 'read-unexplained');
  assert.equal(abandoned.itemState, 'read-unexplained');
  assert.equal(partlyRead.credit, false);
  assert.equal(abandoned.credit, false);

  const weeklyGaps = [...partlyRead.gaps, ...abandoned.gaps];
  assert.equal(weeklyGaps.length, 2, 'both read-unexplained cases are gaps in the account');
  assert.deepEqual(weeklyGaps.map((gap) => gap.kind), ['explanation_gap', 'explanation_gap']);
  assert.deepEqual(weeklyGaps.map((gap) => gap.itemId), ['item-read', 'item-abandoned']);
  assert.deepEqual(weeklyGaps.map((gap) => gap.missing), ['unexplained', 'unexplained']);
});

test('a correction is progress but does not demonstrate the concept', () => {
  const result = LEARNING.assessDemonstration({
    conceptOrder: 4,
    explanations: [{ at: `${DAY}T10:00:00+08:00`, verdict: 'successful' }],
    corrections: [
      { at: `${NEXT_DAY}T10:00:00+08:00`, text: 'The channel was credit, not currency.' },
    ],
    concepts: [{ order: 4, state: 'admitted' }],
  });

  assert.equal(result.progress, true);
  assert.equal(result.demonstrated, false);
  assert.equal(result.successCount, 1);
  assert.equal(result.route, null);
});

test('an incomplete explanation retries at two days, one week and one month, then waits for natural recurrence', () => {
  const plan = LEARNING.retryPlan({
    conceptOrder: 3,
    now: NOW,
    concepts: [{ order: 3, state: 'admitted' }],
  });

  assert.equal(plan.queued, true);
  assert.equal(plan.conceptOrder, 3);
  assert.deepEqual(plan.reTeach, { simpler: true });
  assert.equal(plan.steps.length, 3);
  assert.deepEqual(plan.steps.map((step) => step.spacing), ['two_days', 'one_week', 'one_month']);
  assert.deepEqual(plan.steps.map((step) => step.index), [1, 2, 3]);
  assert.equal(Date.parse(plan.steps[0].dueAt), Date.parse('2026-12-03T09:00:00+08:00'));
  assert.equal(Date.parse(plan.steps[1].dueAt), Date.parse('2026-12-08T09:00:00+08:00'));
  assert.equal(Date.parse(plan.steps[2].dueAt), Date.parse('2027-01-01T09:00:00+08:00'));
  assert.deepEqual(plan.afterLast, {
    waitForNaturalRecurrence: true,
    laterScheduledAttempts: 0,
  });
});

test('a concept is not admitted while a prerequisite is not introduced', () => {
  const concepts = allDemonstrated(4); // orders 1-4; order 5 is missing
  const result = LEARNING.admitConcept({ order: 6, concepts });

  assert.equal(result.admitted, false);
  assert.equal(result.reason, 'prerequisites_not_demonstrated');
  assert.deepEqual(result.pendingPrerequisites, [5]);
  assert.equal(result.consumedAllowance, false);
});

test('a concept is not admitted while a prerequisite is introduced but not demonstrated', () => {
  const concepts = [
    { order: 1, state: 'demonstrated' },
    { order: 2, state: 'demonstrated' },
    { order: 3, state: 'admitted' },
    { order: 4, state: 'demonstrated' },
    { order: 5, state: 'demonstrated' },
  ];
  const result = LEARNING.admitConcept({ order: 6, concepts });

  assert.equal(result.admitted, false);
  assert.equal(result.reason, 'prerequisites_not_demonstrated');
  assert.deepEqual(result.pendingPrerequisites, [3]);
});

test('an urgent event admits the concept immediately with skipped prerequisites pending and the allowance consumed', () => {
  const concepts = [
    { order: 1, state: 'demonstrated' },
    { order: 2, state: 'demonstrated' },
    { order: 3, state: 'admitted' },
  ];
  const result = LEARNING.admitConcept({
    order: 6,
    concepts,
    source: 'urgent',
    event: { kind: 'high_impact_release' },
  });

  assert.equal(result.admitted, true);
  assert.equal(result.concept.order, 6);
  assert.equal(result.concept.state, 'admitted');
  assert.deepEqual(result.skippedPrerequisites, [3, 4, 5]);
  assert.deepEqual(result.pendingPrerequisites, [3, 4, 5]);
  assert.equal(result.consumedAllowance, true, "the week's allowance is consumed");
  assert.equal(result.alreadyIntroduced, false);
});

test('at most one genuinely new admission is allowed per week', () => {
  const first = LEARNING.admitConcept({
    order: 2,
    concepts: [{ order: 1, state: 'demonstrated' }],
    weekAdmissions: [],
  });
  assert.equal(first.admitted, true);
  assert.equal(first.consumedAllowance, true);

  const second = LEARNING.admitConcept({
    order: 2,
    concepts: [{ order: 1, state: 'demonstrated' }],
    weekAdmissions: [{ order: 1, source: 'normal' }],
  });
  assert.equal(second.admitted, false);
  assert.equal(second.reason, 'weekly_allowance_exhausted');
  assert.equal(second.consumedAllowance, false);
});

test('diagnostic and prior-knowledge admissions do not consume the weekly allowance', () => {
  const weekAdmissions = [{ order: 1, source: 'normal' }];
  for (const source of ['diagnostic', 'prior_knowledge']) {
    const result = LEARNING.admitConcept({
      order: 2,
      concepts: [{ order: 1, state: 'demonstrated' }],
      source,
      weekAdmissions,
    });
    assert.equal(result.admitted, true, `${source} admission is not blocked by the allowance`);
    assert.equal(result.consumedAllowance, false, `${source} does not consume the allowance`);
  }
});

test('an already-introduced concept attaches to any item, while a pending concept does not', () => {
  const concepts = [{ order: 4, state: 'admitted' }];

  const attached = LEARNING.attachConcept({ item: { id: 'item-1' }, order: 4, concepts });
  assert.equal(attached.attached, true);
  assert.equal(attached.item.primaryConcept, 4);

  const refused = LEARNING.attachConcept({ item: { id: 'item-1' }, order: 5, concepts });
  assert.equal(refused.attached, false);
  assert.equal(refused.reason, 'concept_not_introduced');
});

test('no concept is admitted or attached before a required re-placement', () => {
  const admitted = LEARNING.admitConcept({
    order: 2,
    concepts: [{ order: 1, state: 'demonstrated' }],
    diagnosticPending: true,
  });
  assert.equal(admitted.admitted, false);
  assert.equal(admitted.reason, 'diagnostic_required');

  const attached = LEARNING.attachConcept({
    item: { id: 'item-1' },
    order: 1,
    concepts: [{ order: 1, state: 'admitted' }],
    diagnosticPending: true,
  });
  assert.equal(attached.attached, false);
  assert.equal(attached.reason, 'diagnostic_required');
});

test('two successful explanations on separate days demonstrate a concept', () => {
  const result = LEARNING.assessDemonstration({
    conceptOrder: 4,
    explanations: [
      { at: `${DAY}T10:00:00+08:00`, verdict: 'successful' },
      { at: `${NEXT_DAY}T10:00:00+08:00`, verdict: 'successful' },
    ],
    concepts: [{ order: 4, state: 'admitted' }],
  });

  assert.equal(result.demonstrated, true);
  assert.equal(result.route, 'two_explanations');
  assert.equal(result.pendingAdmission, false);
  assert.equal(result.successCount, 2);
  assert.equal(result.distinctDays, true);
  assert.equal(result.reCheck.count, 1);
  assert.equal(result.reCheck.at, 'next_quarterly_review');
  assert.equal(result.reCheck.gatesNextConcept, true);
});

test('two successes on the same day do not demonstrate the concept', () => {
  const result = LEARNING.assessDemonstration({
    conceptOrder: 4,
    explanations: [
      { at: `${DAY}T10:00:00+08:00`, verdict: 'successful' },
      { at: `${DAY}T15:00:00+08:00`, verdict: 'successful' },
    ],
    concepts: [{ order: 4, state: 'admitted' }],
  });

  assert.equal(result.demonstrated, false);
  assert.equal(result.route, null);
  assert.equal(result.distinctDays, false);
  assert.equal(result.successCount, 2);
});

test('a prior-knowledge pass demonstrates the concept without further explanations', () => {
  const result = LEARNING.assessDemonstration({
    conceptOrder: 4,
    priorKnowledgePass: { at: `${DAY}T10:00:00+08:00`, demonstrated: true },
    concepts: [{ order: 4, state: 'admitted' }],
  });

  assert.equal(result.demonstrated, true);
  assert.equal(result.route, 'prior_knowledge');
  assert.equal(result.reCheck.count, 1);
  assert.equal(result.reCheck.gatesNextConcept, false);
});

test('a first-run diagnostic pass demonstrates the concept', () => {
  const result = LEARNING.assessDemonstration({
    conceptOrder: 4,
    diagnosticPass: { at: `${DAY}T10:00:00+08:00`, demonstrated: true },
    concepts: [{ order: 4, state: 'admitted' }],
  });

  assert.equal(result.demonstrated, true);
  assert.equal(result.route, 'diagnostic');
  assert.equal(result.reCheck.count, 1);
  assert.equal(result.reCheck.gatesNextConcept, false);
});

test('a false or failed prior-knowledge/diagnostic pass does not demonstrate (H-4)', () => {
  const failed = [
    ['priorKnowledgePass false', { priorKnowledgePass: false }],
    ['priorKnowledgePass passed:false', { priorKnowledgePass: { passed: false } }],
    ['priorKnowledgePass demonstrated:false', { priorKnowledgePass: { demonstrated: false } }],
    [
      'priorKnowledgeTest failed composition',
      {
        priorKnowledgePass: LEARNING.priorKnowledgeTest({
          claimedOrder: 4,
          nextOrder: 4,
          attempts: 0,
          passed: false,
          now: `${DAY}T10:00:00+08:00`,
        }),
      },
    ],
    ['diagnosticPass false', { diagnosticPass: false }],
    ['diagnosticPass passed:false', { diagnosticPass: { passed: false } }],
    ['diagnosticPass demonstrated:false', { diagnosticPass: { demonstrated: false } }],
  ];

  for (const [label, passes] of failed) {
    const result = LEARNING.assessDemonstration({
      conceptOrder: 4,
      ...passes,
      concepts: [{ order: 4, state: 'admitted' }],
    });
    assert.equal(result.demonstrated, false, `${label} does not demonstrate`);
    assert.equal(result.route, null, `${label} has no route`);
    assert.equal(result.successCount, 0, `${label} has no successes`);
  }
});

test('a true prior-knowledge or diagnostic pass still demonstrates with its route (H-4)', () => {
  for (const [key, route] of [
    ['priorKnowledgePass', 'prior_knowledge'],
    ['diagnosticPass', 'diagnostic'],
  ]) {
    for (const pass of [true, { passed: true }, { demonstrated: true }]) {
      const result = LEARNING.assessDemonstration({
        conceptOrder: 4,
        [key]: pass,
        concepts: [{ order: 4, state: 'admitted' }],
      });
      assert.equal(result.demonstrated, true, `${key}=${JSON.stringify(pass)} demonstrates`);
      assert.equal(result.route, route, `${key}=${JSON.stringify(pass)} has route ${route}`);
    }
  }

  // The FR-19 priorKnowledgeTest pass object composes into a demonstration.
  const passed = LEARNING.priorKnowledgeTest({
    claimedOrder: 4,
    nextOrder: 4,
    attempts: 0,
    passed: true,
    now: `${DAY}T10:00:00+08:00`,
  });
  assert.equal(passed.demonstrated, true);
  const composed = LEARNING.assessDemonstration({
    conceptOrder: 4,
    priorKnowledgePass: passed,
    concepts: [{ order: 4, state: 'admitted' }],
  });
  assert.equal(composed.demonstrated, true);
  assert.equal(composed.route, 'prior_knowledge');
});

test('a demonstrated concept is re-checked exactly once at the next quarterly review', () => {
  const result = LEARNING.quarterlyRecheck({
    conceptOrder: 4,
    route: 'two_explanations',
    passed: true,
    at: '2027-04-01T10:00:00+08:00',
    concepts: [{ order: 4, state: 'demonstrated' }],
  });

  assert.equal(result.checks, 1, 'exactly one re-check');
  assert.equal(result.passed, true);
  assert.equal(result.reopened, false);
  assert.equal(result.conceptState, 'demonstrated');
  assert.equal(result.retry, null);
  assert.equal(result.gatesNextConcept, true);
  assert.equal(result.nextConceptUnlocked, true);
  assert.equal(result.dependantsRevoked, false);
});

test('a failed re-check reopens the concept and schedules a retry without revoking demonstrated dependants', () => {
  const result = LEARNING.quarterlyRecheck({
    conceptOrder: 4,
    route: 'two_explanations',
    passed: false,
    at: '2027-04-01T10:00:00+08:00',
    concepts: [
      { order: 4, state: 'demonstrated' },
      { order: 6, state: 'demonstrated' },
    ],
  });

  assert.equal(result.checks, 1);
  assert.equal(result.reopened, true);
  assert.equal(result.conceptState, 'admitted');
  assert.equal(result.retry.conceptOrder, 4);
  assert.equal(result.retry.steps.length, 3);
  assert.equal(result.retry.steps[0].spacing, 'two_days');
  assert.equal(result.dependantsRevoked, false);
  assert.deepEqual(result.demonstratedDependants, [6]);
  assert.equal(result.nextConceptUnlocked, false);
});

test('the re-check gates the next concept only for the two-explanation route', () => {
  const twoExplanations = LEARNING.quarterlyRecheck({
    conceptOrder: 4,
    route: 'two_explanations',
    passed: false,
    at: '2027-04-01T10:00:00+08:00',
    concepts: [{ order: 4, state: 'demonstrated' }],
  });
  assert.equal(twoExplanations.gatesNextConcept, true);
  assert.equal(twoExplanations.nextConceptUnlocked, false);

  for (const route of ['prior_knowledge', 'diagnostic']) {
    const other = LEARNING.quarterlyRecheck({
      conceptOrder: 4,
      route,
      passed: false,
      at: '2027-04-01T10:00:00+08:00',
      concepts: [{ order: 4, state: 'demonstrated' }],
    });
    assert.equal(other.gatesNextConcept, false, `${route} does not gate the next concept`);
    assert.equal(other.nextConceptUnlocked, true, `${route} keeps the next concept unlocked`);
  }
});

test('the diagnostic covers exactly the first six mechanisms', () => {
  assert.ok(Object.isFrozen(LEARNING.DIAGNOSTIC_MECHANISMS));
  assert.deepEqual([...LEARNING.DIAGNOSTIC_MECHANISMS], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...LEARNING.URGENT_EVENT_KINDS], [
    'high_impact_release',
    'policy_surprise',
    'large_move',
  ]);
});

test('the diagnostic stops at two correct answers or one wrong answer per tested concept', () => {
  const twoCorrect = LEARNING.diagnosticStep({ mechanism: 1, answers: [true, true] });
  assert.equal(twoCorrect.stop, true);
  assert.equal(twoCorrect.reason, 'two_correct');
  assert.equal(twoCorrect.correct, 2);
  assert.equal(twoCorrect.wrong, 0);

  const oneCorrect = LEARNING.diagnosticStep({ mechanism: 1, answers: [true] });
  assert.equal(oneCorrect.stop, false);
  assert.equal(oneCorrect.reason, null);

  const oneWrong = LEARNING.diagnosticStep({ mechanism: 1, answers: [true, false] });
  assert.equal(oneWrong.stop, true);
  assert.equal(oneWrong.reason, 'one_wrong');
  assert.equal(oneWrong.correct, 1);
  assert.equal(oneWrong.wrong, 1);
});

test('the first-run diagnostic re-places without admitting concepts', () => {
  const result = LEARNING.diagnosticPlacement({
    outcomes: [
      { order: 1, correct: 2, wrong: 0 },
      { order: 2, correct: 1, wrong: 1 },
      { order: 3, correct: 2, wrong: 0 },
    ],
  });

  assert.equal(result.placement, 2, 'the spine starts at the first concept not demonstrated');
  assert.deepEqual(result.demonstrated, [1, 3]);
  assert.deepEqual(result.admitted, [], 'the diagnostic admits no concepts');
  assert.deepEqual(result.revoked, []);
  assert.deepEqual(result.retriesReopened, []);
});

test('a repeat diagnostic keeps demonstrated concepts and reopens no prior retries', () => {
  const result = LEARNING.diagnosticPlacement({
    outcomes: [
      { order: 1, correct: 2, wrong: 0 },
      { order: 2, correct: 1, wrong: 1 },
      { order: 3, correct: 2, wrong: 0 },
    ],
    priorConcepts: [{ order: 2, state: 'demonstrated' }],
  });

  assert.deepEqual(result.demonstrated, [1, 2, 3], 'demonstrated concepts stay demonstrated');
  assert.equal(result.placement, 4, 're-placement changes only where the spine starts');
  assert.deepEqual(result.admitted, []);
  assert.deepEqual(result.revoked, []);
  assert.deepEqual(result.retriesReopened, []);
});

test('a prior-knowledge claim may concern only the next concept and is tested once', () => {
  const accepted = LEARNING.priorKnowledgeTest({
    claimedOrder: 2,
    nextOrder: 2,
    attempts: 0,
    passed: true,
    now: NOW,
  });
  assert.equal(accepted.accepted, true);
  assert.equal(accepted.demonstrated, true);
  assert.equal(accepted.testCount, 1);
  assert.equal(accepted.gradedAgainst, SPINE[1].statement);

  const notNext = LEARNING.priorKnowledgeTest({
    claimedOrder: 3,
    nextOrder: 2,
    attempts: 0,
    passed: true,
    now: NOW,
  });
  assert.equal(notNext.accepted, false);
  assert.equal(notNext.reason, 'not_next_concept');
  assert.equal(notNext.demonstrated, false);

  const alreadyTested = LEARNING.priorKnowledgeTest({
    claimedOrder: 2,
    nextOrder: 2,
    attempts: 1,
    passed: true,
    now: NOW,
  });
  assert.equal(alreadyTested.accepted, false);
  assert.equal(alreadyTested.reason, 'already_tested');
  assert.equal(alreadyTested.demonstrated, false);
});

test('a prior-knowledge pass demonstrates and a failed test schedules a retry', () => {
  const failed = LEARNING.priorKnowledgeTest({
    claimedOrder: 2,
    nextOrder: 2,
    attempts: 0,
    passed: false,
    now: NOW,
  });

  assert.equal(failed.accepted, true);
  assert.equal(failed.demonstrated, false);
  assert.equal(failed.retry.conceptOrder, 2);
  assert.equal(failed.retry.origin, 'prior_knowledge');
  assert.equal(Object.isFrozen(failed.retry), true, 'the prior-knowledge retry is frozen');
  assert.equal(failed.retry.steps.length, 3);
  assert.equal(failed.retry.steps[2].spacing, 'one_month');
});

test("a diagnostic is offered on the first run and after more than thirty days' absence", () => {
  const first = LEARNING.diagnosticRequirement({ lastRunAt: null, now: '2026-12-09T09:00:00+08:00' });
  assert.equal(first.required, true);
  assert.equal(first.reason, 'first_run');
  assert.deepEqual([...first.mechanisms], [1, 2, 3, 4, 5, 6]);

  const absent = LEARNING.diagnosticRequirement({
    lastRunAt: '2026-11-08T09:00:00+08:00',
    now: '2026-12-09T09:00:00+08:00',
  });
  assert.equal(absent.required, true);
  assert.equal(absent.reason, 'absence_over_30_days');

  const exactlyThirty = LEARNING.diagnosticRequirement({
    lastRunAt: '2026-11-09T09:00:00+08:00',
    now: '2026-12-09T09:00:00+08:00',
  });
  assert.equal(exactlyThirty.required, false);
  assert.equal(exactlyThirty.reason, null);
});

test('a deferral records a reason, deprioritises, does not demonstrate and re-offers monthly with the reason', () => {
  const concepts = [
    ...allDemonstrated(6),
    { order: 7, state: 'admitted' },
  ]; // orders 1-7 introduced, so the pending concept is 8
  const reason = 'This month is already full.';
  const result = LEARNING.deferConcept({ order: 7, concepts, reason });

  assert.equal(result.deferred, true);
  assert.equal(result.concept.order, 7);
  assert.equal(result.concept.state, 'deferred');
  assert.equal(result.concept.reason, reason);
  assert.equal(result.concept.demonstrated, false, 'a deferral is not counted as demonstrated');
  assert.equal(result.deprioritised, true);
  assert.equal(result.reOffer.cadence, 'monthly');
  assert.equal(result.reOffer.reason, reason, 'the original reason is shown on re-offer');
});

test('a deferral without a reason is refused', () => {
  const concepts = [...allDemonstrated(6), { order: 7, state: 'admitted' }];
  const result = LEARNING.deferConcept({ order: 7, concepts, reason: '   ' });

  assert.equal(result.deferred, false);
  assert.equal(result.reason, 'reason_required');
});

test('a prerequisite of a pending concept cannot be deferred', () => {
  const concepts = [
    ...allDemonstrated(6),
    { order: 7, state: 'admitted' },
  ]; // pending 8, whose prerequisites are orders 2, 3 and 5
  const result = LEARNING.deferConcept({
    order: 5,
    concepts,
    reason: 'Not this month.',
  });

  assert.equal(result.deferred, false);
  assert.equal(result.reason, 'prerequisite_of_pending_concept');
  assert.equal(result.pendingOrder, 8);
});

test('a dependent becoming pending suspends an existing deferral and re-offers the prerequisite at the next run', () => {
  const reason = 'Parked while the monthly review was due.';
  const concepts = [
    { order: 1, state: 'demonstrated' },
    { order: 2, state: 'demonstrated' },
    { order: 3, state: 'deferred', reason },
    { order: 4, state: 'admitted' },
    { order: 5, state: 'admitted' },
    { order: 6, state: 'admitted' },
  ]; // orders 1-6 introduced, so the pending concept is 7, whose prerequisites are 1 and 3
  const result = LEARNING.reconcileDeferrals({ concepts });

  assert.equal(result.suspended.length, 1);
  assert.deepEqual(
    { conceptOrder: result.suspended[0].conceptOrder, reOffer: result.suspended[0].reOffer },
    { conceptOrder: 3, reOffer: 'next_run' },
  );
  assert.equal(result.suspended[0].reason, reason);

  const three = result.concepts.find((concept) => concept.order === 3);
  assert.equal(three.state, 'admitted');
  assert.equal(three.deferralSuspended, true);
  assert.equal(three.reOffer, 'next_run');
  assert.equal(result.concepts.find((concept) => concept.order === 1).state, 'demonstrated');
  assert.equal(result.concepts.find((concept) => concept.order === 2).state, 'demonstrated');
});


test('a spine concept order outside 1..12 is refused by every learning entry point (A-4)', () => {
  const calls = (order) => ({
    admit: () => LEARNING.admitConcept({ order, concepts: [] }),
    attach: () =>
      LEARNING.attachConcept({ order, item: {}, concepts: [{ order, state: 'admitted' }] }),
    defer: () => LEARNING.deferConcept({ order, concepts: [], reason: 'not now' }),
    priorKnowledge: () =>
      LEARNING.priorKnowledgeTest({
        claimedOrder: order,
        nextOrder: order,
        attempts: 0,
        passed: true,
        now: `${DAY}T10:00:00+08:00`,
      }),
  });

  for (const order of [0, 13, 99, 1.5, '3']) {
    for (const [name, call] of Object.entries(calls(order))) {
      let result = null;
      let error = null;
      try {
        result = call();
      } catch (caught) {
        error = caught;
      }

      if (error !== null) {
        assert.ok(error instanceof TypeError, `${name} order ${String(order)} throws a TypeError`);
        assert.match(String(error.message), /order|spine|1\.\.12|1-12/i, `${name} names the closed order range`);
        continue;
      }
      const refused =
        result.admitted === false ||
        result.attached === false ||
        result.deferred === false ||
        result.accepted === false;
      assert.ok(refused, `${name} refuses order ${String(order)}`);
    }
  }
});

test('every spine order 1..12 still works across admission, attachment, deferral and prior knowledge (A-4)', () => {
  for (let order = 1; order <= SPINE.length; order += 1) {
    const prerequisites = SPINE[order - 1].prerequisites.map((prerequisite) => ({
      order: prerequisite,
      state: 'demonstrated',
    }));
    const admitted = LEARNING.admitConcept({ order, concepts: prerequisites });
    assert.equal(admitted.admitted, true, `order ${order} is admitted with its prerequisites demonstrated`);

    const attached = LEARNING.attachConcept({
      order,
      item: {},
      concepts: [{ order, state: 'admitted' }],
    });
    assert.equal(attached.attached, true, `order ${order} attaches to an item`);

    const deferred = LEARNING.deferConcept({ order, concepts: [], reason: 'not now' });
    assert.equal(deferred.deferred, true, `order ${order} can be deferred with a reason`);

    const priorKnowledge = LEARNING.priorKnowledgeTest({
      claimedOrder: order,
      nextOrder: order,
      attempts: 0,
      passed: true,
      now: `${DAY}T10:00:00+08:00`,
    });
    assert.equal(priorKnowledge.accepted, true, `order ${order} accepts a prior-knowledge test`);
    assert.equal(priorKnowledge.demonstrated, true, `order ${order} demonstrates on a pass`);
  }
});


test('spine-bound demonstration and re-check entry points refuse an out-of-spine order (B-8)', () => {
  for (const order of [0, 13, 99]) {
    assert.throws(
      () => LEARNING.assessDemonstration({ conceptOrder: order, explanations: [], concepts: [] }),
      TypeError,
      `assessDemonstration refuses order ${order}`,
    );
    assert.throws(
      () =>
        LEARNING.quarterlyRecheck({
          conceptOrder: order,
          route: 'two_explanations',
          passed: true,
          at: `${DAY}T10:00:00+08:00`,
          concepts: [],
        }),
      TypeError,
      `quarterlyRecheck refuses order ${order}`,
    );
    assert.throws(
      () =>
        LEARNING.retryPlan({ conceptOrder: order, now: `${DAY}T10:00:00+08:00`, concepts: [] }),
      TypeError,
      `retryPlan refuses order ${order}`,
    );
    assert.throws(
      () => LEARNING.reconcileDeferrals({ concepts: [{ order, state: 'deferred', reason: 'reason' }] }),
      TypeError,
      `reconcileDeferrals refuses order ${order}`,
    );
  }
});


test('an unadmitted concept queues no retry plan (D5)', () => {
  const unadmitted = LEARNING.retryPlan({ conceptOrder: 3, now: NOW, concepts: [] });
  assert.equal(unadmitted.queued, false);
  assert.equal(unadmitted.reason, 'concept_not_admitted');
  assert.equal(unadmitted.steps, undefined, 'no retry steps are queued for an unadmitted concept');

  for (const state of ['admitted', 'demonstrated']) {
    const plan = LEARNING.retryPlan({
      conceptOrder: 3,
      now: NOW,
      concepts: [{ order: 3, state }],
    });
    assert.equal(plan.queued, true, `a ${state} concept queues a retry plan`);
    assert.equal(plan.steps.length, 3, `a ${state} concept queues the three spaced steps`);
    assert.deepEqual(plan.steps.map((step) => step.spacing), ['two_days', 'one_week', 'one_month']);
  }
});

test('two explanations of an unadmitted concept are recorded as pending admission, not demonstrated (D5)', () => {
  const explanations = [
    { at: `${DAY}T10:00:00+08:00`, verdict: 'successful' },
    { at: `${NEXT_DAY}T10:00:00+08:00`, verdict: 'successful' },
  ];

  const pending = LEARNING.assessDemonstration({ conceptOrder: 4, explanations, concepts: [] });
  assert.equal(pending.demonstrated, false);
  assert.equal(pending.route, null);
  assert.equal(pending.pendingAdmission, true);
  assert.equal(pending.reCheck, null);

  const admitted = LEARNING.assessDemonstration({
    conceptOrder: 4,
    explanations,
    concepts: [{ order: 4, state: 'admitted' }],
  });
  assert.equal(admitted.demonstrated, true);
  assert.equal(admitted.route, 'two_explanations');
  assert.equal(admitted.pendingAdmission, false);
  assert.equal(admitted.reCheck.count, 1);

  for (const [key, route] of [
    ['priorKnowledgePass', 'prior_knowledge'],
    ['diagnosticPass', 'diagnostic'],
  ]) {
    const pass = LEARNING.assessDemonstration({ conceptOrder: 4, [key]: true, concepts: [] });
    assert.equal(pass.demonstrated, true, `${key} still demonstrates an unadmitted concept`);
    assert.equal(pass.route, route, `${key} keeps its route`);
  }
});

test('the quarterly recheck of an unadmitted concept reports it and changes no state (D5)', () => {
  const concepts = [];
  const result = LEARNING.quarterlyRecheck({
    conceptOrder: 4,
    route: 'two_explanations',
    passed: false,
    at: '2027-04-01T10:00:00+08:00',
    concepts,
  });
  assert.equal(result.rechecked, false);
  assert.equal(result.reason, 'concept_not_admitted');
  assert.equal(result.retry, null);
  assert.notEqual(result.reopened, true, 'the concept is not reopened');
  assert.notEqual(result.conceptState, 'admitted', 'the concept state is not changed');
  assert.deepEqual(concepts, [], 'the concepts list is not mutated');

  const admitted = LEARNING.quarterlyRecheck({
    conceptOrder: 4,
    route: 'two_explanations',
    passed: true,
    at: '2027-04-01T10:00:00+08:00',
    concepts: [{ order: 4, state: 'admitted' }],
  });
  assert.equal(admitted.checks, 1);
  assert.equal(admitted.passed, true);
  assert.equal(admitted.reopened, false);
  assert.equal(admitted.retry, null);
});


test('learning order validation errors stay bounded for a long conceptOrder (D5)', () => {
  const longString = 'x'.repeat(5000);
  const longObject = { toString: () => 'y'.repeat(5000) };
  const calls = [
    ['retryPlan', (bad) => LEARNING.retryPlan({ conceptOrder: bad, now: NOW })],
    [
      'assessDemonstration',
      (bad) => LEARNING.assessDemonstration({ conceptOrder: bad, explanations: [] }),
    ],
    [
      'quarterlyRecheck',
      (bad) =>
        LEARNING.quarterlyRecheck({
          conceptOrder: bad,
          route: 'two_explanations',
          passed: true,
          at: '2027-04-01T10:00:00+08:00',
          concepts: [],
        }),
    ],
    [
      'priorKnowledgeTest claimedOrder',
      (bad) =>
        LEARNING.priorKnowledgeTest({
          claimedOrder: bad,
          nextOrder: 2,
          attempts: 0,
          passed: true,
          now: NOW,
        }),
    ],
    [
      'priorKnowledgeTest nextOrder',
      (bad) =>
        LEARNING.priorKnowledgeTest({
          claimedOrder: 2,
          nextOrder: bad,
          attempts: 0,
          passed: true,
          now: NOW,
        }),
    ],
  ];
  for (const bad of [longString, longObject]) {
    for (const [label, call] of calls) {
      assert.throws(
        () => call(bad),
        (error) => {
          assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
          const message = String(error.message);
          assert.ok(message.length <= 250, `${label}: bounded message (saw ${message.length} chars)`);
          assert.ok(!/x{64,}/.test(message), `${label}: the long string payload is not echoed`);
          assert.ok(!/y{64,}/.test(message), `${label}: the long toString payload is not echoed`);
          return true;
        },
      );
    }
  }
});

test('learning helpers refuse a missing or non-array concepts list (ADV-10)', () => {
  const validExplanations = [
    { at: `${DAY}T10:00:00+08:00`, verdict: 'successful' },
    { at: `${NEXT_DAY}T10:00:00+08:00`, verdict: 'successful' },
  ];
  const calls = [
    ['retryPlan', (concepts) => LEARNING.retryPlan({ conceptOrder: 4, now: NOW, concepts })],
    [
      'assessDemonstration',
      (concepts) =>
        LEARNING.assessDemonstration({ conceptOrder: 4, explanations: validExplanations, concepts }),
    ],
    [
      'quarterlyRecheck',
      (concepts) =>
        LEARNING.quarterlyRecheck({
          conceptOrder: 4,
          route: 'two_explanations',
          passed: true,
          at: '2027-04-01T10:00:00+08:00',
          concepts,
        }),
    ],
  ];
  for (const [label, call] of calls) {
    for (const bad of [undefined, null, 'admitted', {}, 4]) {
      assert.throws(
        () => call(bad),
        (error) => {
          assert.ok(error instanceof TypeError, `${label} with concepts=${JSON.stringify(bad)} throws a TypeError`);
          return true;
        },
      );
    }
  }
});

test('a successful explanation of an unadmitted concept returns pending admission (ADV-10)', () => {
  const unadmitted = LEARNING.reviewExplanation({
    item: item({ conceptOrder: 4 }),
    attempt: attempt({ at: '2026-12-09T10:00:00+08:00' }),
    concepts: [],
  });
  assert.equal(unadmitted.pendingAdmissionAt, '2026-12-09T10:00:00+08:00');
  assert.equal(unadmitted.successful, true);
  assert.equal(unadmitted.pendingAdmission, true, 'the success is recorded as pending admission');
  assert.equal(unadmitted.pendingAdmissionConcept, 4, 'the pending concept order is returned');
  assert.equal(unadmitted.credit, true, 'the explanation itself is still successful');

  const admitted = LEARNING.reviewExplanation({
    item: item({ conceptOrder: 4 }),
    attempt: attempt(),
    concepts: [{ order: 4, state: 'admitted' }],
  });
  assert.equal(admitted.successful, true);
  assert.equal(admitted.pendingAdmission, false);
  assert.equal(admitted.pendingAdmissionConcept, null);

  // A non-concept or unsuccessful review is not pending admission.
  const noConcept = LEARNING.reviewExplanation({ item: item(), attempt: attempt(), concepts: [] });
  assert.equal(noConcept.pendingAdmission, false);
  const incomplete = LEARNING.reviewExplanation({
    item: item({ conceptOrder: 4 }),
    attempt: attempt({ channel: null }),
    concepts: [],
  });
  assert.equal(incomplete.successful, false);
  assert.equal(incomplete.pendingAdmission, false);
});

test('reviewExplanation requires concepts for a concept item and reports pendingAdmissionAt (ADV2-4)', () => {
  assert.throws(
    () => LEARNING.reviewExplanation({ item: item({ conceptOrder: 4 }), attempt: attempt() }),
    (error) => {
      assert.ok(error instanceof TypeError, 'concepts omitted for a concept item throws');
      return true;
    },
  );
  const admitted = LEARNING.reviewExplanation({
    item: item({ conceptOrder: 4 }),
    attempt: attempt(),
    concepts: [{ order: 4, state: 'admitted' }],
  });
  assert.equal(admitted.successful, true);
  assert.equal(admitted.pendingAdmission, false);

  const pending = LEARNING.reviewExplanation({
    item: item({ conceptOrder: 4 }),
    attempt: attempt({ at: '2026-12-09T10:00:00+08:00' }),
    concepts: [],
  });
  assert.equal(pending.pendingAdmission, true);
  assert.equal(typeof pending.pendingAdmissionAt, 'string', 'pendingAdmissionAt is present');
  assert.ok(Number.isFinite(Date.parse(pending.pendingAdmissionAt)), 'pendingAdmissionAt is a timestamp');
});

test('pending admission requires an explanation time and carries it (ADV3-7)', () => {
  const noPeriod = item({ conceptOrder: 4, period: undefined });
  const pending = LEARNING.reviewExplanation({
    item: noPeriod,
    attempt: attempt({ at: '2026-12-09T10:00:00+08:00' }),
    concepts: [],
  });
  assert.equal(pending.pendingAdmission, true);
  assert.equal(pending.pendingAdmissionAt, '2026-12-09T10:00:00+08:00');

  const explicit = LEARNING.reviewExplanation({
    item: noPeriod,
    attempt: attempt(),
    concepts: [],
    at: '2026-12-09T11:00:00+08:00',
  });
  assert.equal(explicit.pendingAdmissionAt, '2026-12-09T11:00:00+08:00');

  assert.throws(
    () =>
      LEARNING.reviewExplanation({
        item: noPeriod,
        attempt: attempt(),
        concepts: [],
      }),
    (error) => {
      assert.ok(error instanceof TypeError, 'a pending admission without an at time is refused');
      return true;
    },
  );
});

const LEGACY_QUEUED_RETRIES = [
  {
    id: 'record-252bcb26',
    kind: 'retry',
    content: {
      state: 'queued',
      item: 4,
      concept: 'Fiscal policy',
      conceptOrder: 7,
      schedule: [
        { attempt: 1, due: '2026-12-18', spacing: 'two days' },
        { attempt: 2, due: '2026-12-23', spacing: 'one week' },
        { attempt: 3, due: '2027-01-16', spacing: 'one month' },
      ],
      afterLastAttempt: 'waits for natural recurrence',
    },
  },
  {
    id: 'record-b7e064e4',
    kind: 'retry',
    content: {
      state: 'queued',
      item: 5,
      concept: 'Commodity supply shocks',
      conceptOrder: 12,
      schedule: [
        { attempt: 1, due: '2026-12-20', spacing: 'two days' },
        { attempt: 2, due: '2026-12-25', spacing: 'one week' },
        { attempt: 3, due: '2027-01-18', spacing: 'one month' },
      ],
      afterLastAttempt: 'waits for natural recurrence',
    },
  },
];

test('legacy queued retries for unadmitted concepts are filtered, never due and never edited (H2)', () => {
  const retries = structuredClone(LEGACY_QUEUED_RETRIES);
  const concepts = [{ order: 1, state: 'demonstrated' }];
  const snapshot = JSON.stringify({ retries, concepts });
  const result = LEARNING.dueRetries({
    retries,
    concepts,
    now: '2026-12-22T09:00:00+08:00',
  });

  assert.deepEqual(result.due, [], 'legacy unadmitted retries are never carried as due');
  assert.deepEqual(result.upcoming, [], 'legacy unadmitted retries are not upcoming either');
  assert.deepEqual(result.filtered.map((entry) => entry.conceptOrder), [7, 12]);
  assert.deepEqual(result.filtered.map((entry) => entry.id), ['record-252bcb26', 'record-b7e064e4']);
  for (const entry of result.filtered) {
    assert.equal(entry.reason, 'concept_not_admitted');
    assert.equal(entry.state, 'queued');
    assert.equal(Object.isFrozen(entry), true, 'a filtered entry is frozen');
  }
  assert.equal(
    result.filterStatement,
    '2 queued retry record(s) for unadmitted concepts are not due (FR-17: a retry exists only for an admitted concept; FR-20 prior-knowledge retries are exempt)',
  );
  assert.equal(Object.isFrozen(result), true, 'the result is frozen');
  assert.equal(Object.isFrozen(result.due), true, 'due is frozen');
  assert.equal(Object.isFrozen(result.upcoming), true, 'upcoming is frozen');
  assert.equal(Object.isFrozen(result.filtered), true, 'filtered is frozen');
  assert.equal(
    JSON.stringify({ retries, concepts }),
    snapshot,
    'legacy records are not edited, closed or rewritten',
  );
});

test('dueRetries computes due and upcoming attempts from the schedule and stops after the last attempt (H2)', () => {
  const schedule = [
    { attempt: 1, due: '2026-12-11', spacing: 'two days' },
    { attempt: 2, due: '2026-12-16', spacing: 'one week' },
    { attempt: 3, due: '2027-01-10', spacing: 'one month' },
  ];
  const record = (overrides = {}) => ({
    id: `record-retry-${overrides.attemptsCompleted ?? 0}`,
    kind: 'retry',
    content: {
      state: 'queued',
      concept: 'Policy rates and money',
      conceptOrder: 1,
      schedule,
      ...overrides,
    },
  });
  const concepts = [{ order: 1, state: 'admitted' }];

  const boundary = LEARNING.dueRetries({
    retries: [record()],
    concepts,
    now: '2026-12-11T00:00:00+08:00',
  });
  assert.equal(boundary.due.length, 1, 'due at now is due');
  assert.equal(boundary.due[0].conceptOrder, 1);
  assert.equal(boundary.due[0].concept, 'Policy rates and money');
  assert.equal(boundary.due[0].attempt, 1);
  assert.equal(boundary.due[0].spacing, 'two days');
  assert.equal(boundary.due[0].dueAt, '2026-12-11T00:00:00+08:00');
  assert.equal(boundary.due[0].id, 'record-retry-0');
  assert.deepEqual(boundary.upcoming, []);
  assert.deepEqual(boundary.filtered, []);
  assert.match(boundary.filterStatement, /admission|admitted/i);
  assert.match(boundary.filterStatement, /FR-17/);
  assert.match(boundary.filterStatement, /FR-20/);

  const future = LEARNING.dueRetries({
    retries: [record()],
    concepts,
    now: '2026-12-10T23:59:59+08:00',
  });
  assert.deepEqual(future.due, []);
  assert.equal(future.upcoming.length, 1);
  assert.equal(future.upcoming[0].conceptOrder, 1);
  assert.equal(future.upcoming[0].dueAt, '2026-12-11T00:00:00+08:00');

  const second = LEARNING.dueRetries({
    retries: [record({ attemptsCompleted: 1 })],
    concepts,
    now: '2026-12-16T00:00:00+08:00',
  });
  assert.equal(second.due.length, 1);
  assert.equal(second.due[0].attempt, 2);
  assert.equal(second.due[0].spacing, 'one week');
  assert.equal(second.due[0].dueAt, '2026-12-16T00:00:00+08:00');

  const exhausted = LEARNING.dueRetries({
    retries: [record({ attemptsCompleted: 3 })],
    concepts,
    now: '2027-02-01T00:00:00+08:00',
  });
  assert.deepEqual(exhausted.due, [], 'after the last attempt the concept waits for natural recurrence');
  assert.deepEqual(exhausted.upcoming, []);
  assert.deepEqual(exhausted.filtered, []);

  const demonstrated = LEARNING.dueRetries({
    retries: [record()],
    concepts: [{ order: 1, state: 'demonstrated' }],
    now: '2026-12-11T00:00:00+08:00',
  });
  assert.deepEqual(demonstrated.due, [], 'a retry for a demonstrated concept is terminal and not due');
  assert.deepEqual(demonstrated.upcoming, []);
  assert.deepEqual(
    demonstrated.filtered.map((entry) => [entry.conceptOrder, entry.reason]),
    [[1, 'concept_demonstrated']],
  );

  const attemptedSecond = LEARNING.dueRetries({
    retries: [record({ state: 'attempted', attemptsCompleted: 1 })],
    concepts,
    now: '2026-12-16T00:00:00+08:00',
  });
  assert.equal(attemptedSecond.due.length, 1, 'attemptsCompleted advances an attempted record');
  assert.equal(attemptedSecond.due[0].attempt, 2);
  assert.equal(attemptedSecond.due[0].state, 'attempted');
});

test('a stale legacy queued retry is reconciled closed by a closed retry record and a demonstrated concept (H2)', () => {
  const retries = [
    {
      id: 'record-152d6786-2127-4b8f-9645-ef286fdbb3ac',
      kind: 'retry',
      content: {
        state: 'queued',
        item: 2,
        concept: 'Policy rates and money',
        reason: 'incomplete explanation: no channel transmission, no reacting actor, no direction',
        schedule: [
          { attempt: 1, due: '2026-12-13', spacing: 'two days' },
          { attempt: 2, due: '2026-12-18', spacing: 'one week' },
          { attempt: 3, due: '2027-01-11', spacing: 'one month' },
        ],
        afterLastAttempt: 'waits for natural recurrence',
      },
    },
    {
      id: 'record-c58b8134-14f7-4783-bfb9-49a67032868c',
      kind: 'retry',
      content: {
        state: 'closed',
        concept: 'Policy rates and money',
        conceptOrder: 1,
        item: 2,
        reason: 'concept demonstrated on 2026-12-16',
        closedAt: '2026-12-16T20:15:38+08:00',
      },
    },
  ];
  const concepts = [
    {
      order: 1,
      state: 'demonstrated',
      note: 'the queued retry for order 1 is closed',
    },
  ];
  const snapshot = JSON.stringify({ retries, concepts });
  const result = LEARNING.dueRetries({
    retries,
    concepts,
    now: '2026-12-28T13:00:00+08:00',
  });

  assert.deepEqual(result.due, [], 'the stale queued retry is not due');
  assert.deepEqual(result.upcoming, [], 'the stale queued retry is not upcoming');
  assert.equal(result.filtered.length, 1);
  assert.equal(result.filtered[0].id, 'record-152d6786-2127-4b8f-9645-ef286fdbb3ac');
  assert.equal(result.filtered[0].conceptOrder, 1, 'the name-only record resolves to order 1');
  assert.equal(result.filtered[0].state, 'queued');
  assert.equal(result.filtered[0].reason, 'retry_closed');
  assert.equal(Object.isFrozen(result.filtered[0]), true, 'the filtered entry is frozen');
  assert.match(result.filterStatement, /retry_closed/);
  assert.match(result.filterStatement, /closed retry record/i);
  assert.equal(
    JSON.stringify({ retries, concepts }),
    snapshot,
    'input retry records and concept states are not edited, closed or rewritten',
  );
});

test('a closed retry record closes a queued retry for the same concept even when the concept is admitted (H2)', () => {
  const schedule = [
    { attempt: 1, due: '2026-12-13', spacing: 'two days' },
    { attempt: 2, due: '2026-12-18', spacing: 'one week' },
  ];
  const retries = [
    {
      id: 'record-queued-1',
      kind: 'retry',
      content: { state: 'queued', concept: 'Policy rates and money', schedule },
    },
    {
      id: 'record-closed-1',
      kind: 'retry',
      content: { state: 'closed', conceptOrder: 1 },
    },
  ];
  const result = LEARNING.dueRetries({
    retries,
    concepts: [{ order: 1, state: 'admitted' }],
    now: '2026-12-28T13:00:00+08:00',
  });
  assert.deepEqual(result.due, []);
  assert.deepEqual(result.upcoming, []);
  assert.deepEqual(
    result.filtered.map((entry) => [entry.id, entry.reason]),
    [['record-queued-1', 'retry_closed']],
  );
  assert.match(result.filterStatement, /1 stale retry record\(s\) for concepts with a closed retry record/);
});

test('an attempted retry for an unadmitted concept is filtered without being called queued (H2, Minor 1)', () => {
  const retries = [
    {
      id: 'record-attempted-7',
      kind: 'retry',
      content: {
        state: 'attempted',
        attemptsCompleted: 1,
        conceptOrder: 7,
        concept: 'Fiscal policy',
        schedule: [
          { attempt: 1, due: '2026-12-18', spacing: 'two days' },
          { attempt: 2, due: '2026-12-23', spacing: 'one week' },
        ],
      },
    },
  ];
  const result = LEARNING.dueRetries({
    retries,
    concepts: [{ order: 1, state: 'demonstrated' }],
    now: '2026-12-28T13:00:00+08:00',
  });
  assert.deepEqual(result.due, []);
  assert.deepEqual(
    result.filtered.map((entry) => [entry.conceptOrder, entry.state, entry.reason]),
    [[7, 'attempted', 'concept_not_admitted']],
  );
  assert.match(result.filterStatement, /1 attempted retry record\(s\) for unadmitted concepts/);
  assert.doesNotMatch(result.filterStatement, /queued retry record/);
});

test('a prior-knowledge retry for the pending next concept is eligible while unadmitted (FR-20)', () => {
  const schedule = [{ attempt: 1, due: '2026-12-18', spacing: 'two days' }];
  const concepts = [{ order: 1, state: 'demonstrated' }];
  const prior = {
    id: 'record-pk-origin',
    kind: 'retry',
    content: { state: 'queued', conceptOrder: 2, origin: 'prior_knowledge', schedule },
  };
  const flagged = {
    id: 'record-pk-flag',
    kind: 'retry',
    content: { state: 'queued', concept: 'Inflation', priorKnowledge: true, schedule },
  };
  const result = LEARNING.dueRetries({
    retries: [prior, flagged],
    concepts,
    now: '2026-12-19T09:00:00+08:00',
  });
  assert.deepEqual(result.due.map((entry) => entry.conceptOrder), [2, 2]);
  assert.equal(result.due[0].dueAt, '2026-12-18T00:00:00+08:00');
  assert.equal(result.due[0].concept, 'Inflation');
  assert.deepEqual(result.filtered, []);

  const beyondPending = {
    id: 'record-pk-beyond',
    kind: 'retry',
    content: { state: 'queued', conceptOrder: 5, origin: 'prior_knowledge', schedule },
  };
  const beyond = LEARNING.dueRetries({
    retries: [beyondPending],
    concepts,
    now: '2026-12-19T09:00:00+08:00',
  });
  assert.deepEqual(beyond.due, [], 'the FR-20 exception covers only the pending next concept');
  assert.deepEqual(
    beyond.filtered.map((entry) => [entry.conceptOrder, entry.reason]),
    [[5, 'concept_not_admitted']],
  );
});

test('priorKnowledgeTest retry carries origin prior_knowledge and stays eligible through dueRetries (FR-20, H2)', () => {
  const failed = LEARNING.priorKnowledgeTest({
    claimedOrder: 2,
    nextOrder: 2,
    attempts: 0,
    passed: false,
    now: '2026-12-20T10:00:00+08:00',
  });
  assert.equal(failed.retry.origin, 'prior_knowledge');
  assert.equal(Object.isFrozen(failed.retry), true);

  const record = {
    id: 'record-pk-roundtrip',
    kind: 'retry',
    content: { state: 'queued', ...failed.retry },
  };
  const concepts = [{ order: 1, state: 'demonstrated' }];

  const due = LEARNING.dueRetries({
    retries: [record],
    concepts,
    now: '2026-12-22T10:00:00+08:00',
  });
  assert.deepEqual(due.filtered, [], 'the prior-knowledge retry is never filtered as unadmitted');
  assert.equal(due.due.length, 1);
  assert.equal(due.due[0].conceptOrder, 2);
  assert.equal(due.due[0].concept, 'Inflation');
  assert.equal(due.due[0].attempt, 1);
  assert.equal(due.due[0].spacing, 'two_days');
  assert.equal(due.due[0].dueAt, '2026-12-22T10:00:00+08:00');

  const future = LEARNING.dueRetries({
    retries: [record],
    concepts,
    now: '2026-12-21T00:00:00+08:00',
  });
  assert.deepEqual(future.due, []);
  assert.deepEqual(future.filtered, []);
  assert.equal(future.upcoming.length, 1);
  assert.equal(future.upcoming[0].conceptOrder, 2);
  assert.equal(future.upcoming[0].concept, 'Inflation');
  assert.equal(future.upcoming[0].dueAt, '2026-12-22T10:00:00+08:00');

  const untagged = {
    id: 'record-pk-untagged',
    kind: 'retry',
    content: { state: 'queued', conceptOrder: 2, steps: failed.retry.steps },
  };
  const filtered = LEARNING.dueRetries({
    retries: [untagged],
    concepts,
    now: '2026-12-22T10:00:00+08:00',
  });
  assert.deepEqual(filtered.due, []);
  assert.deepEqual(
    filtered.filtered.map((entry) => [entry.conceptOrder, entry.reason]),
    [[2, 'concept_not_admitted']],
  );
});

test('closed retries are ignored and the concept order resolves from the concept name (H2)', () => {
  const schedule = [{ attempt: 1, due: '2026-12-10', spacing: 'two days' }];
  const closedContent = {
    id: 'record-closed-content',
    kind: 'retry',
    content: { state: 'closed', conceptOrder: 7, schedule },
  };
  const closedTopLevel = {
    id: 'record-closed-top',
    kind: 'retry',
    state: 'closed',
    content: { conceptOrder: 7, schedule },
  };
  const admittedByName = {
    id: 'record-name',
    kind: 'retry',
    content: { state: 'queued', concept: 'Policy rates and money', schedule },
  };
  const result = LEARNING.dueRetries({
    retries: [closedContent, closedTopLevel, admittedByName],
    concepts: [{ order: 1, state: 'admitted' }],
    now: '2026-12-11T00:00:00+08:00',
  });
  assert.deepEqual(result.due.map((entry) => entry.conceptOrder), [1]);
  assert.deepEqual(result.filtered, []);
  assert.deepEqual(result.upcoming, []);
});

test('dueRetries refuses malformed inputs with bounded TypeErrors (H2)', () => {
  const validRetry = {
    id: 'record-ok',
    kind: 'retry',
    content: { state: 'queued', conceptOrder: 1, schedule: [{ attempt: 1, due: '2026-12-10' }] },
  };
  const validConcepts = [{ order: 1, state: 'admitted' }];
  const now = '2026-12-11T00:00:00+08:00';
  const long = 'x'.repeat(5000);
  const cases = [
    ['retries missing', () => LEARNING.dueRetries({ concepts: validConcepts, now })],
    ['retries not array', () => LEARNING.dueRetries({ retries: 'records', concepts: validConcepts, now })],
    ['concepts missing', () => LEARNING.dueRetries({ retries: [], now })],
    ['concepts not array', () => LEARNING.dueRetries({ retries: [], concepts: {}, now })],
    ['now missing', () => LEARNING.dueRetries({ retries: [], concepts: validConcepts })],
    ['now invalid', () => LEARNING.dueRetries({ retries: [], concepts: validConcepts, now: 'not-a-time' })],
    ['now long', () => LEARNING.dueRetries({ retries: [], concepts: validConcepts, now: long })],
    ['null retry', () => LEARNING.dueRetries({ retries: [null], concepts: validConcepts, now })],
    [
      'non-retry kind',
      () =>
        LEARNING.dueRetries({
          retries: [
            {
              kind: 'claim',
              content: { state: 'queued', conceptOrder: 1, schedule: [{ due: '2026-12-10' }] },
            },
          ],
          concepts: validConcepts,
          now,
        }),
    ],
    [
      'retry without concept',
      () =>
        LEARNING.dueRetries({
          retries: [
            { kind: 'retry', content: { state: 'queued', schedule: [{ due: '2026-12-10' }] } },
          ],
          concepts: validConcepts,
          now,
        }),
    ],
    [
      'unresolvable concept name',
      () =>
        LEARNING.dueRetries({
          retries: [
            {
              kind: 'retry',
              content: { state: 'queued', concept: 'Unknown', schedule: [{ due: '2026-12-10' }] },
            },
          ],
          concepts: validConcepts,
          now,
        }),
    ],
    [
      'bad concept order',
      () =>
        LEARNING.dueRetries({
          retries: [
            {
              kind: 'retry',
              content: {
                state: 'queued',
                concept: 'Fiscal policy',
                conceptOrder: 13,
                schedule: [{ due: '2026-12-10' }],
              },
            },
          ],
          concepts: validConcepts,
          now,
        }),
    ],
    [
      'missing schedule',
      () =>
        LEARNING.dueRetries({
          retries: [{ kind: 'retry', content: { state: 'queued', conceptOrder: 1 } }],
          concepts: validConcepts,
          now,
        }),
    ],
    [
      'malformed due',
      () =>
        LEARNING.dueRetries({
          retries: [
            {
              kind: 'retry',
              content: { state: 'queued', conceptOrder: 1, schedule: [{ due: 'soon' }] },
            },
          ],
          concepts: validConcepts,
          now,
        }),
    ],
    [
      'bad attemptsCompleted',
      () =>
        LEARNING.dueRetries({
          retries: [
            {
              kind: 'retry',
              content: {
                state: 'queued',
                conceptOrder: 1,
                attemptsCompleted: -1,
                schedule: [{ due: '2026-12-10' }],
              },
            },
          ],
          concepts: validConcepts,
          now,
        }),
    ],
    [
      'bad retry state',
      () =>
        LEARNING.dueRetries({
          retries: [
            {
              kind: 'retry',
              content: {
                state: 'lost',
                conceptOrder: 1,
                schedule: [{ due: '2026-12-10' }],
              },
            },
          ],
          concepts: validConcepts,
          now,
        }),
    ],
    [
      'bad concept entry',
      () =>
        LEARNING.dueRetries({
          retries: [validRetry],
          concepts: [{ order: 0, state: 'admitted' }],
          now,
        }),
    ],
    [
      'unknown concept state',
      () =>
        LEARNING.dueRetries({
          retries: [validRetry],
          concepts: [{ order: 1, state: 'pending' }],
          now,
        }),
    ],
  ];
  for (const [label, call] of cases) {
    assert.throws(
      call,
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.ok(message.length <= 250, `${label}: bounded message (saw ${message.length} chars)`);
        assert.ok(!message.includes('x'.repeat(64)), `${label}: long payload is not echoed`);
        assert.match(
          message,
          /dueRetries|invalid spine|retry state|concept state/i,
          `${label}: the error names the refused input`,
        );
        return true;
      },
    );
  }
});
