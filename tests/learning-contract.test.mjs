/**
 * inc3 / T-15 (R-015, R-029, R-038, R-042, R-064) — durable static contract for
 * `reference/learning-loop.md`, the human-readable learning-loop contract
 * derived from design FR-16 to FR-20 and FR-35, read against the 9.9 spine.
 *
 * CONTRACT
 *   The document is titled as the Market Desk learning-loop reference and
 *   carries exactly these section headings (case-insensitive):
 *     Explanation before reveal | Successful and complete | Re-teach and
 *     retries | Admission and the weekly allowance | Demonstration and the
 *     re-check | Diagnostic and prior knowledge | Deferral | Spine placement
 *   It names FR-16, FR-17, FR-18, FR-19, FR-20 and FR-35.
 *
 *   It states, as normative sentences:
 *   - the reader's written explanation comes before the system explanation is
 *     shown, which is revealed after the attempt (FR-16);
 *   - successful = channel + at least one reacting actor + consistency with
 *     observed prices, with no recorded price move in the item's period
 *     contradicting the stated direction (FR-16);
 *   - complete = channel + at least one reacting actor, each stated link's
 *     direction checked, a missing or incorrect direction recorded but not by
 *     itself making the explanation incomplete, checked only against that
 *     item's chain (FR-16);
 *   - successful implies complete; only successful explanations count toward
 *     demonstration; a complete but inconsistent explanation is recorded
 *     contradicted and earns no credit (FR-16);
 *   - a missing link is an explanation gap record quoting the reader's words;
 *     an unattempted item is unread with its explanation withheld and the
 *     weekly account records the gap (FR-16);
 *   - an incomplete explanation queues a simpler re-teach and retries at two
 *     days, one week and one month, then waits for natural recurrence (FR-17);
 *   - admission needs every 9.9 prerequisite introduced and demonstrated; an
 *     urgent event (high-impact release, policy surprise or FR-24 large move)
 *     admits immediately with skipped prerequisites recorded pending and the
 *     week's allowance consumed; at most one genuinely new concept is admitted
 *     per week; diagnostic and prior-knowledge admissions do not consume the
 *     allowance (FR-18);
 *   - demonstration is two successful explanations on separate days, a
 *     prior-knowledge pass or the first-run diagnostic; every demonstrated
 *     concept is re-checked exactly once at the next quarterly review; the
 *     re-check result records the demonstration route and whether that route
 *     gates the unlocking of the next concept; a failed re-check reopens the
 *     concept on every route and schedules a retry without revoking
 *     demonstrated dependants, and a reopened concept no longer counts as
 *     demonstrated so a dependent cannot be admitted until it is demonstrated
 *     again (FR-19);
 *   - the diagnostic covers the first six mechanisms, stops when each tested
 *     concept has two correct answers or one wrong answer, re-places without
 *     admitting concepts, and is offered on the first run and after more than
 *     thirty days' absence; a prior-knowledge claim concerns only the next
 *     concept, is graded against that concept's 9.9 statement and is tested
 *     once (FR-20);
 *   - deferral records a reason, deprioritises, does not count as demonstrated
 *     and re-offers at the next monthly cadence with the reason; a prerequisite
 *     of a pending concept cannot be deferred; a dependent becoming pending
 *     suspends an existing deferral (FR-35).
 *
 *   The Spine placement section lists the twelve 9.9 mechanisms in order and
 *   states that each decoded term is placed at its prerequisite-ordered spine
 *   position and that each item carries at most one primary spine concept
 *   (FR-7).
 *
 *   It also states the decode-at-first-use rule (FR-7): every specialized
 *   term's first use carries a plain-language decode, and the concept the
 *   decoded term names is placed in the ordered spine at its
 *   prerequisite-ordered position.
 *
 * The document exists and the earlier clauses pass; the decode-at-first-use
 * clause added for the inc3 fix loop is RED until the implementation states it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { SPINE } from '../scripts/lib/parameters.mjs';

function read(relativePath) {
  return fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8');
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
    `learning-loop.md must state ${label}; no sentence matched all of ${patterns.map(String).join(', ')}`,
  );
  return found;
}

function has(document, pattern, label) {
  assert.match(normalize(document), pattern, `learning-loop.md must state ${label}`);
}

const REQUIRED_HEADINGS = [
  'Explanation before reveal',
  'Successful and complete',
  'Re-teach and retries',
  'Admission and the weekly allowance',
  'Demonstration and the re-check',
  'Diagnostic and prior knowledge',
  'Deferral',
  'Spine placement',
];

test('learning-loop.md is the Market Desk learning-loop reference with the required headings', () => {
  const document = read('../reference/learning-loop.md');
  const headings = [...document.matchAll(/^#{1,4}\s+(.+?)\s*$/gm)].map((match) =>
    normalize(match[1]),
  );

  assert.ok(headings.length > 0, 'the document has Markdown headings');
  assert.match(headings[0], /market\s+desk.*learning\s+loop/i, 'the title names the learning loop');
  for (const required of REQUIRED_HEADINGS) {
    assert.ok(
      headings.some((heading) => heading.toLowerCase() === required.toLowerCase()),
      `learning-loop.md is missing the "${required}" heading (headings: ${JSON.stringify(headings)})`,
    );
  }
});

test('learning-loop.md names the requirements it states', () => {
  const document = read('../reference/learning-loop.md');
  for (const requirement of ['FR-16', 'FR-17', 'FR-18', 'FR-19', 'FR-20', 'FR-35']) {
    has(document, new RegExp(requirement.replace('-', '\\-')), `the requirement ${requirement}`);
  }
});

test('the reader writes before the system explanation is revealed', () => {
  const document = read('../reference/learning-loop.md');

  hasSentence(
    document,
    [/reader/i, /(written|write|writes|attempt)/i, /before/i, /(system|desk)/i, /explanation/i],
    'the reader writes an explanation before the system explanation is shown',
  );
  hasSentence(
    document,
    [/reveal/i, /after/i, /attempt/i],
    'the system explanation is revealed after the attempt',
  );
});

test('successful and complete are defined, including the direction check and its limit', () => {
  const document = read('../reference/learning-loop.md');

  hasSentence(
    document,
    [/successful/i, /channel/i, /(reacting\s+)?actor/i, /(consistent|consistency)/i, /(observed\s+)?prices?/i],
    'the successful definition (channel, reacting actor and price consistency)',
  );
  hasSentence(
    document,
    [/recorded\s+price\s+move/i, /period/i, /contradict/i],
    'the price-consistency rule (no recorded move in the period contradicts the direction)',
  );
  hasSentence(
    document,
    [/complete/i, /channel/i, /(reacting\s+)?actor/i, /direction/i, /(stated\s+)?link/i],
    'the complete definition (channel, reacting actor and per-link direction)',
  );
  hasSentence(
    document,
    [/(missing|incorrect)/i, /direction/i, /(not|does not|doesn't)/i, /incomplete/i],
    'a missing or incorrect direction does not by itself make the explanation incomplete',
  );
  hasSentence(
    document,
    [/check/i, /(only|against)/i, /item'?s?\s+chain/i],
    'the check is made only against that item’s chain',
  );
});

test('the verdict relation and the gap quoting rule are stated', () => {
  const document = read('../reference/learning-loop.md');

  has(document, /successful[^.]{0,80}(is|are)[^.]{0,30}(also\s+)?complete/i, 'a successful explanation is also complete');
  has(document, /only\s+successful[^.]{0,80}(count|credit|demonstrat)/i, 'only successful explanations count toward demonstration');
  has(
    document,
    /complete[^.]{0,140}(inconsistent|contradict)[^.]{0,140}(contradicted|no\s+credit)/i,
    'a complete but inconsistent explanation is contradicted and earns no credit',
  );
  hasSentence(document, [/missing\s+link/i, /(explanation\s+)?gap/i], 'a missing link is an explanation gap');
  hasSentence(document, [/quot(e|es|ing)/i, /reader'?s\s+words/i], "a gap quotes the reader's words");
});

test('a correction from a contract roll, reconstructed bar or official-settlement revision reviews the linked explanation and grants no credit for the false move', () => {
  const document = read('../reference/learning-loop.md');
  hasSentence(
    document,
    [
      /correct(?:ed|ion)/i,
      /review/i,
      /(pending\s+admission|verdict|credit)/i,
    ],
    'a correction of a prior artifact reviews the linked explanation verdict, pending admission and credit',
  );
  hasSentence(
    document,
    [
      /no\s+credit/i,
      /corrected/i,
      /(false\s+move|move)/i,
    ],
    'no credit is granted for an explanation of a corrected false move',
  );
  hasSentence(
    document,
    [
      /official[- ]settlement/i,
      /(magnitude|headline)/i,
      /correct(?:ed|ion)/i,
      /review/i,
    ],
    'an official-settlement revision of a published item magnitude or headline is corrected and its linked explanation reviewed',
  );
  assert.match(
    document,
    /correction\s+record\s+names?\s+the\s+affected\s+item[^.]{0,160}linked\s+explanation\s+record[^.]{0,120}review/i,
    'the correction record names the affected item and linked explanation records for review',
  );
});

test('an unattempted item is unread with the explanation withheld and is a weekly gap', () => {
  const document = read('../reference/learning-loop.md');

  hasSentence(
    document,
    [/(not\s+attempted|unattempted)/i, /unread/i, /withheld/i],
    'an unattempted item is unread with the explanation withheld',
  );
  hasSentence(
    document,
    [/weekly/i, /(account|review)/i, /gap/i],
    'the weekly account records the unread item as a gap',
  );
});

test('the re-teach and retry spacing is stated, ending in natural recurrence', () => {
  const document = read('../reference/learning-loop.md');

  hasSentence(document, [/incomplete/i, /(re-?teach|simpler)/i], 'an incomplete explanation queues a simpler re-teach');
  hasSentence(document, [/two\s+days/i, /one\s+week/i, /one\s+month/i], 'the two-day, one-week, one-month spacing');
  hasSentence(
    document,
    [/(after\s+the\s+last\s+attempt|after\s+the\s+final\s+attempt)/i, /(natural\s+recurrence|recurs\s+naturally)/i],
    'after the last attempt the concept waits for natural recurrence',
  );
});

test('admission requires introduced and demonstrated prerequisites, in spine order', () => {
  const document = read('../reference/learning-loop.md');

  hasSentence(document, [/admi(t|ssion)/i, /prerequisite/i, /(introduced|demonstrated)/i], 'admission requires its prerequisites');
  has(
    document,
    /prerequisites?[^.]{0,140}(introduced\s+and\s+demonstrated|introduced[^.]{0,40}demonstrated)/i,
    'every prerequisite introduced and demonstrated',
  );
  hasSentence(document, [/spine/i, /(order|prerequisite)/i], 'the spine order and its prerequisites');
});

test('the urgent-event exception and the weekly allowance are stated', () => {
  const document = read('../reference/learning-loop.md');

  hasSentence(document, [/urgent\s+event/i, /(immediately|immediate)/i], 'an urgent event admits immediately');
  hasSentence(document, [/(high-impact|high impact)/i, /(release)/i], 'a high-impact scheduled release is an urgent event');
  has(document, /policy\s+surprise/i, 'a policy surprise is an urgent event');
  has(document, /(2|two)\s+standard\s+deviations|large\s+market\s+move/i, 'an FR-24 large market move is an urgent event');
  hasSentence(document, [/skipped/i, /prerequisite/i, /pending/i], 'skipped prerequisites are recorded pending');
  hasSentence(document, [/allowance/i, /(consumed|used|spent)/i], "the week's allowance is consumed");
  hasSentence(document, [/at\s+most\s+one/i, /(new|genuinely\s+new)/i, /(concept|admission)/i, /week/i], 'at most one genuinely new admission per week');
  hasSentence(
    document,
    [/diagnostic/i, /prior[- ]knowledge/i, /(not|do not|does not|never)/i, /consume/i],
    'diagnostic and prior-knowledge admissions do not consume the allowance',
  );
});

test('the demonstration routes and the quarterly re-check are stated', () => {
  const document = read('../reference/learning-loop.md');

  hasSentence(document, [/two\s+successful/i, /separate\s+days/i], 'two successful explanations on separate days');
  has(document, /prior[- ]knowledge/i, 'a prior-knowledge route');
  has(document, /first[- ]run\s+diagnostic/i, 'the first-run diagnostic route');
  hasSentence(document, [/once/i, /quarterly\s+review/i], 'exactly once at the next quarterly review');
  hasSentence(
    document,
    [/quarterly\s+re-?check\s+result/i, /(gate|unlock)/i, /next\s+concept/i],
    'the re-check result records the route that gates the unlocking of the next concept',
  );
  hasSentence(document, [/failed\s+re-?check/i, /(re-?open|reopens)/i], 'a failed re-check reopens the concept');
  hasSentence(
    document,
    [/failed\s+re-?check/i, /(re-?open|reopens)/i, /every\s+route/i],
    'a failed re-check reopens the concept on every route',
  );
  hasSentence(document, [/failed\s+re-?check|re-?check/i, /retry/i], 'a failed re-check schedules a retry');
  hasSentence(document, [/dependants?|dependents?/i, /(not|without|never)/i, /revok/i], 'demonstrated dependants are not revoked');
  hasSentence(
    document,
    [/reopened\s+concept/i, /no\s+longer/i, /demonstrated/i, /cannot\s+be\s+admitted/i],
    'a reopened concept no longer counts as demonstrated and blocks dependent admission',
  );
});

test('the deferral rules are stated', () => {
  const document = read('../reference/learning-loop.md');

  hasSentence(document, [/deferr/i, /reason/i], 'a deferral records a reason');
  hasSentence(document, [/deferr/i, /deprioriti/i], 'a deferred concept is deprioritised');
  hasSentence(document, [/deferr/i, /(not|never)/i, /demonstrated/i], 'a deferral is not counted as demonstrated');
  hasSentence(document, [/re-?offer/i, /monthly/i, /reason/i], 're-offered monthly with the original reason');
  hasSentence(
    document,
    [/prerequisite/i, /pending/i, /(cannot|may\s+not|must\s+not)/i, /deferr/i],
    'a prerequisite of a pending concept cannot be deferred',
  );
  hasSentence(
    document,
    [/dependent|dependants?/i, /pending/i, /deferr/i, /suspend/i],
    'a dependent becoming pending suspends an existing deferral',
  );
});

test('the diagnostic conduct is stated', () => {
  const document = read('../reference/learning-loop.md');

  hasSentence(document, [/first\s+six/i, /(mechanisms?|concepts?)/i], 'the first six mechanisms');
  hasSentence(document, [/(two\s+correct|2\s+correct)/i, /(one\s+wrong|1\s+wrong)/i], 'stopping at two correct or one wrong');
  hasSentence(document, [/short/i, /written/i], 'the diagnostic is short and written');
  hasSentence(document, [/re-?place/i, /(without|admits?\s+no)/i, /concepts?/i], 're-places without admitting concepts');
  hasSentence(document, [/prior[- ]knowledge/i, /next\s+concept/i], 'a prior-knowledge claim concerns only the next concept');
  hasSentence(document, [/graded?/i, /(9\.9|statement)/i], 'graded against the concept’s 9.9 statement');
  has(document, /tested\s+once/i, 'a prior-knowledge claim is tested once');
  has(document, /(30|thirty)\s+days/i, "after more than thirty days' absence");
  hasSentence(document, [/first[- ]run/i, /diagnostic/i], 'the first-run diagnostic');
});

test('decoded terms sit at their prerequisite-ordered spine position, one primary concept per item', () => {
  const document = read('../reference/learning-loop.md');
  const placementAt = document.search(/^##\s+Spine\s+placement\s*$/im);
  assert.ok(placementAt >= 0, 'learning-loop.md has a Spine placement section');
  const section = document.slice(placementAt);

  let cursor = -1;
  for (const entry of SPINE) {
    const at = section.indexOf(entry.mechanism, cursor + 1);
    assert.ok(
      at > cursor,
      `the Spine placement section lists "${entry.mechanism}" after the previous mechanism, in 9.9 order`,
    );
    cursor = at;
  }

  hasSentence(
    document,
    [/(decoded|speciali[sz]ed)/i, /terms?/i, /spine/i, /(prerequisite|position|order)/i],
    'each decoded term is placed at its prerequisite-ordered spine position',
  );
  hasSentence(
    document,
    [/at\s+most\s+one/i, /primary\s+spine\s+concept/i, /item/i],
    'each item carries at most one primary spine concept',
  );
});

test('specialized terms are decoded at first use, and the decoded concept enters the spine', () => {
  const document = read('../reference/learning-loop.md');

  // The existing placement clause: the decoded term's concept enters the
  // ordered spine at its prerequisite-ordered (dependency-ordered) position.
  hasSentence(
    document,
    [/(decoded?|speciali[sz]ed)\s+terms?/i, /spine/i, /(prerequisite|dependency)[- ]ordered/i],
    "each decoded term's concept is placed in the spine at its prerequisite-ordered position",
  );

  // The decode-at-first-use clause: every specialized term's first use
  // carries a plain-language decode.
  hasSentence(
    document,
    [/speciali[sz]ed\s+terms?/i, /first\s+use/i, /(decode|decoded|gloss|plain[- ]language)/i],
    "every specialized term's first use carries a decode",
  );
  has(
    document,
    /(plain[- ]language|plain\s+(english|terms)|gloss|jargon[- ]free|everyday\s+language)/i,
    'the decode is a plain-language gloss',
  );
});

test('legacy queued retries for unadmitted concepts are reconciled by filtering, never edited or presented as due (H2)', () => {
  const document = read('../reference/learning-loop.md');

  hasSentence(
    document,
    [
      /legacy/i,
      /queued\s+retry/i,
      /unadmitted/i,
      /append-only/i,
      /not\s+edited[^.]{0,80}(closed|rewritten)/i,
      /(not\s+carried\s+as\s+due|never\s+presented\s+as\s+due)/i,
    ],
    'legacy queued retry records for unadmitted concepts remain in the append-only log, are not edited, closed, rewritten or carried as due, and are never presented as due',
  );
  has(document, /dueRetries/, 'the due-retry computation helper is named');
  hasSentence(
    document,
    [/filter/i, /concept\s+admission/i],
    'the due-retry computation filters on concept admission',
  );
  hasSentence(
    document,
    [/filtered/i, /concept_?not_?admitted/i],
    'a queued retry for an unadmitted concept goes to filtered with reason concept_not_admitted',
  );
  hasSentence(
    document,
    [/prior[- ]knowledge/i, /pending\s+next\s+concept/i, /(eligible|unadmitted)/i],
    'a prior-knowledge retry for the pending next concept stays eligible while unadmitted',
  );
  hasSentence(
    document,
    [/attemptsCompleted/i, /due/i, /upcoming/i],
    'the next uncompleted attempt is due or upcoming from the schedule',
  );
  hasSentence(
    document,
    [/filterStatement/i, /admission\s+filter/i, /count/i, /FR-17/i, /FR-20/i],
    'the filter statement states the admission filter and the count, naming FR-17 and FR-20',
  );
  hasSentence(
    document,
    [/observation/i, /retryNote/i, /filter\s+statement/i],
    'the run records the filter in its observation and sets the daily artifact optional retryNote',
  );
  hasSentence(
    document,
    [/retryNote/i, /Retry\s+filter:/i, /Due\s+retries\s+and\s+rehearsal\s+prompts/i],
    'the renderer draws retryNote as a Retry filter line in the daily retries section',
  );
});

test('learning-loop.md states cross-record retry closure, filter reasons and the prior-knowledge origin (H2)', () => {
  const document = read('../reference/learning-loop.md');

  hasSentence(
    document,
    [/append-only/i, /new retry record/i, /attemptsCompleted/i],
    'attempts and closures are new retry records carrying attemptsCompleted, never edits',
  );
  hasSentence(
    document,
    [/retry_?closed/i, /concept_?demonstrated/i, /concept_?not_?admitted/i],
    'the closure filter reasons retry_closed and concept_demonstrated and the unadmitted reason are stated',
  );
  hasSentence(
    document,
    [/closed retry record/i, /same concept/i, /demonstrated/i],
    'a closed retry record closes retries for the same concept and a demonstrated concept closes a retry',
  );
  hasSentence(
    document,
    [/priorKnowledgeTest/i, /origin/i, /prior_?knowledge/i, /frozen/i],
    'priorKnowledgeTest tags its returned retry with the frozen prior_knowledge origin',
  );
});
